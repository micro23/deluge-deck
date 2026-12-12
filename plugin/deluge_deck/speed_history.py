"""Bounded aggregate transfer telemetry; no torrent names, paths or credentials."""
import json
import math
import os
import stat
import tempfile
from collections import deque

DAY = 86400000
TIERS = ((2000, 3600000), (60000, 2 * DAY), (900000, 90 * DAY))
MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024


def number(value, low, high):
    try:
        value = float(value)
        return int(max(low, min(high, value))) if math.isfinite(value) else low
    except (TypeError, ValueError, OverflowError):
        return low


def aggregate_row(bucket):
    return [bucket[4], bucket[1], bucket[2], bucket[3]]


def average(row):
    timestamp, down, up, count = row
    return [timestamp, round(down / count), round(up / count)]


def restore_aggregate(row, detail, step):
    if (isinstance(detail, list) and len(detail) == 3 and
            all(type(v) is int for v in detail) and 0 < detail[2] <= step and
            all(0 <= v <= (2**53 - 1) * detail[2] for v in detail[:2]) and
            average([row[0]] + detail) == row):
        return [row[0]] + detail
    # Older snapshots only retain the average. Give those aggregates
    # the weight of one regular sampling bucket.
    count = step // TIERS[0][0]
    return [row[0], row[1] * count, row[2] * count, count]


class SpeedHistory:
    def __init__(self):
        self.rows = [deque(maxlen=keep // step + 2) for step, keep in TIERS]
        self.pending = [None, None]

    def _raw_bucket(self, key, step):
        """Recover an unfinished aggregate from the newest retained raw samples."""
        rows = self.rows[0]
        if not rows or rows[-1][0] // step != key:
            return None
        down_total = up_total = count = 0
        for timestamp, down, up in reversed(rows):
            if timestamp // step != key:
                break
            down_total += down
            up_total += up
            count += 1
        return [key, down_total, up_total, count, rows[-1][0]]

    def _reopen_bucket(self, index, key, step):
        # Prefer raw observations, especially in older snapshots which only
        # stored rounded averages. If the raw hour expired, a closed bucket
        # ending before the corrected time can still supply its saved totals.
        bucket = self._raw_bucket(key, step)
        rows = self.rows[index + 1]
        while rows and rows[-1][0] // step == key:
            end, down, up, count = rows.pop()
            if bucket is None:
                bucket = [key, down, up, count, end]
        self.pending[index] = bucket

    def add(self, timestamp, down, up):
        t = number(timestamp, -1, 2**53 - 1)
        if t < 0:
            return
        down, up = number(down, -1, 2**53 - 1), number(up, -1, 2**53 - 1)
        if down < 0 or up < 0:
            return
        # The raw hour can expire during a sampling pause. A clock correction
        # must still discard future readings from the two longer-lived tiers.
        latest = max([rows[-1][0] for rows in self.rows if rows] +
                     [bucket[4] for bucket in self.pending if bucket], default=-1)
        if t == latest:
            return
        if t < latest:
            while self.rows[0] and self.rows[0][-1][0] >= t:
                self.rows[0].pop()
            for i, (step, _) in enumerate(TIERS[1:]):
                key = t // step
                rows = self.rows[i + 1]
                while rows and rows[-1][0] >= t:
                    rows.pop()
                self._reopen_bucket(i, key, step)
        self.rows[0].append([t, down, up])
        for i, (step, _) in enumerate(TIERS[1:]):
            key = t // step
            bucket = self.pending[i]
            if bucket and key != bucket[0]:
                self.rows[i + 1].append(aggregate_row(bucket))
                bucket = None
            if bucket is None:
                bucket = [key, 0, 0, 0, t]
            bucket[1] += down
            bucket[2] += up
            bucket[3] += 1
            bucket[4] = t
            self.pending[i] = bucket
        self.trim(t)

    def trim(self, now):
        for rows, (_, keep) in zip(self.rows, TIERS):
            while rows and rows[0][0] < now - keep:
                rows.popleft()

    def query(self, now, span=300000, points=600):
        span = number(span, 60000, 90 * DAY)
        points = number(points, 2, 1200)
        self.trim(now)
        tier = next(i for i, (_, keep) in enumerate(TIERS) if keep >= span)
        step = TIERS[tier][0]
        samples = [r for r in self.rows[tier] if now - span <= r[0] <= now]
        if tier and self.pending[tier - 1]:
            b = self.pending[tier - 1]
            if now - span <= b[4] <= now:
                samples.append(aggregate_row(b))
        # Uniform time buckets bound the RPC response without fabricating gaps.
        if len(samples) > points:
            step = max(step, math.ceil(span / (points - 1)))
            groups = {}
            for row in samples:
                t, down, up = row[:3]
                count = row[3] if tier else 1
                group = groups.setdefault(t // step, [0, 0, 0, 0])
                group[0] += t * count
                group[1] += down
                group[2] += up
                group[3] += count
            samples = [[round(g[i] / g[3]) for i in range(3)] for g in groups.values()]
        else:
            samples = [average(row) if tier else row[:] for row in samples]
        return {'now': now, 'interval': step, 'samples': samples}

    def load(self, path, now):
        # Reading a pipe can block the daemon's event loop during startup.
        if not stat.S_ISREG(os.lstat(path).st_mode):
            return

        def open_snapshot(name, flags):
            # Guard against replacement between the metadata check and open.
            return os.open(name, flags | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_NONBLOCK', 0))

        with open(path, 'rb', opener=open_snapshot) as source:
            if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
                return
            data = source.read(MAX_SNAPSHOT_BYTES + 1)
        if len(data) > MAX_SNAPSHOT_BYTES:
            raise ValueError('Speed history file is too large')
        try:
            data = json.loads(data.decode('utf8'))
        except RecursionError as error:
            # Core.enable recovers from malformed snapshots via ValueError.
            raise ValueError('Speed history file is nested too deeply') from error
        if not isinstance(data, dict) or data.get('version') != 1:
            return
        tiers = data.get('tiers')
        if not isinstance(tiers, list):
            return
        totals = data.get('aggregate_totals')
        for i, rows in enumerate(tiers[:3]):
            if not isinstance(rows, list):
                continue
            valid = []
            stored = totals[i - 1] if i and isinstance(totals, list) and len(totals) >= i else None
            start = max(0, len(rows) - self.rows[i].maxlen)
            for index in range(start, len(rows)):
                row = rows[index]
                if (isinstance(row, list) and len(row) == 3 and
                        all(type(v) is int and 0 <= v <= 2**53 - 1 for v in row) and
                        now - TIERS[i][1] <= row[0] <= now):
                    if i:
                        detail = stored[index] if isinstance(stored, list) and index < len(stored) else None
                        row = restore_aggregate(row, detail, TIERS[i][0])
                    valid.append(row)
            self.rows[i].extend(sorted({r[0]: r for r in valid}.values()))
        pending = data.get('pending')
        if isinstance(pending, list):
            for i, bucket in enumerate(pending[:2]):
                step, _ = TIERS[i + 1]
                rows = self.rows[i + 1]
                if (isinstance(bucket, list) and len(bucket) == 5 and
                        all(type(v) is int and 0 <= v <= (2**53 - 1) * step for v in bucket) and
                        0 < bucket[3] <= step and bucket[0] == bucket[4] // step and
                        rows and average(rows[-1]) == average(aggregate_row(bucket))):
                    # Restore the accumulator and remove its compatibility snapshot.
                    rows.pop()
                    self.pending[i] = bucket
        # A restart can move the daemon clock into a bucket that the snapshot
        # had already closed, or before the last sample of its pending bucket.
        # Reconstruct the current bucket after dropping future samples.
        for i, (step, _) in enumerate(TIERS[1:]):
            if self.pending[i] is None:
                self._reopen_bucket(i, now // step, step)

    def save(self, path):
        try:
            mode = os.lstat(path).st_mode
        except FileNotFoundError:
            pass
        else:
            # Atomic replacement safely replaces a link without following it.
            # Do not overwrite a pipe or device skipped during startup.
            if not (stat.S_ISREG(mode) or stat.S_ISLNK(mode)):
                raise OSError('Not a regular speed history file')
        # mkstemp creates a private file and cannot follow an attacker-made .tmp.
        fd, temporary = tempfile.mkstemp(prefix='.deck-history-', dir=os.path.dirname(path))
        try:
            with os.fdopen(fd, 'w', encoding='utf8') as target:
                tiers = [list(self.rows[0])]
                totals = []
                for i, b in enumerate(self.pending):
                    rows = list(self.rows[i + 1])
                    if b:
                        rows.append(aggregate_row(b))
                    tiers.append([average(row) for row in rows])
                    totals.append([row[1:] for row in rows])
                # Retain the triplets older builds read; preserve exact sample
                # totals separately so sparse buckets keep their proper weight.
                target.write(json.dumps({'version': 1, 'tiers': tiers, 'pending': self.pending, 'aggregate_totals': totals},
                                        separators=(',', ':')))
            os.replace(temporary, path)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
