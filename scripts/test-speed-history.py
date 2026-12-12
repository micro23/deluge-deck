"""Exercise persistence, bounds, downsampling and untrusted history files."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('speed_history', Path(__file__).resolve().parents[1] / 'plugin/deluge_deck/speed_history.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class HistoryTests(unittest.TestCase):
    def test_retention_and_rpc_bounds(self):
        h = module.SpeedHistory()
        for t in range(1, 7200001, 2000):
            h.add(t, 100, 50)
        self.assertLessEqual(len(h.rows[0]), 1802)
        self.assertTrue(all(row[0] >= h.rows[0][-1][0] - 3600000 for row in h.rows[0]))
        r = h.query(7200000, 3600000, 20)
        self.assertLessEqual(len(r['samples']), 20)
        self.assertTrue(all(row[1:] == [100, 50] for row in r['samples']))
        self.assertLessEqual(len(h.query(7200000, float('inf'), -1)['samples']), 2)

    def test_long_range_restart_and_gap(self):
        h = module.SpeedHistory()
        h.add(100000, 100, 50)
        h.add(102000, 200, 100)
        h.add(900000, 300, 150)
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, 'history.json')
            h.save(path)
            self.assertEqual(os.stat(path).st_mode & 0o777, 0o600)
            other = module.SpeedHistory()
            other.load(path, 902000)
            result = other.query(902000, 7200000, 600)
            self.assertEqual([row[0] for row in result['samples']], [102000, 900000])
            self.assertEqual(result['samples'][0][1:], [150, 75])
            self.assertGreater(result['samples'][1][0] - result['samples'][0][0], result['interval'] * 2.5)

    def test_compressed_sparse_buckets_weight_original_samples_across_restarts(self):
        for step, span in ((60000, 7200000), (900000, 3 * module.DAY)):
            history = module.SpeedHistory()
            for t in range(0, 60000, 2000):
                history.add(t, 0, 0)
            history.add(step, 3100, 1550)
            history.add(step * 2, 0, 0)
            result = history.query(step * 2, span, 2)
            self.assertEqual([row[1:] for row in result['samples']], [[97, 48]])
            with tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / 'history.json'
                history.save(path)
                legacy_tiers = json.loads(path.read_text())['tiers']
                self.assertTrue(all(len(row) == 3 for rows in legacy_tiers for row in rows))
                restored = module.SpeedHistory()
                restored.load(path, step * 2)
                self.assertEqual(restored.query(step * 2, span, 2), result)

    def test_restart_continues_the_same_bucket_without_duplicate_points(self):
        history = module.SpeedHistory()
        history.add(100000, 100, 50)
        history.add(102000, 200, 100)
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, 'history.json')
            history.save(path)
            history = module.SpeedHistory()
            history.load(path, 104000)
            history.add(104000, 300, 150)
            history.add(900000, 600, 300)
            for span in (7200000, 3 * module.DAY):
                self.assertEqual(history.query(902000, span)['samples'],
                                 [[104000, 200, 100], [900000, 600, 300]])

    def test_time_correction_resumes_sampling_and_replaces_future_aggregates(self):
        history = module.SpeedHistory()
        for timestamp, down in ((98000, 100), (100000, 200), (122000, 800), (902000, 900)):
            history.add(timestamp, down, down // 2)
        history.add(100000, 300, 150)
        history.add(102000, 200, 100)
        history.add(122000, 400, 200)
        self.assertEqual(history.query(902000, 3600000)['samples'],
                         [[98000, 100, 50], [100000, 300, 150], [102000, 200, 100], [122000, 400, 200]])
        self.assertEqual(history.query(902000, 7200000)['samples'],
                         [[102000, 200, 100], [122000, 400, 200]])
        self.assertEqual(history.query(902000, 3 * module.DAY)['samples'],
                         [[122000, 250, 125]])

    def test_rollback_after_raw_history_expires_discards_future_buckets(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'history.json'
            for restart in (False, True):
                with self.subTest(restart=restart):
                    history = module.SpeedHistory()
                    history.add(500000, 1, 1)
                    history.add(2000000, 10, 1)
                    history.add(3000000, 12, 3)
                    # A query during a long sampling pause trims all raw
                    # points. Closed and pending coarse buckets still exist.
                    history.query(10000000)
                    self.assertFalse(history.rows[0])
                    if restart:
                        history.save(path)
                        history = module.SpeedHistory()
                        history.load(path, 10000000)
                    history.add(1000000, 255, 60)
                    history.add(1002000, 245, 40)
                    for span in (7200000, 3 * module.DAY):
                        self.assertEqual(history.query(3200000, span)['samples'],
                                         [[500000, 1, 1], [1002000, 250, 50]])

    def test_rollback_reopens_elapsed_bucket_even_without_its_raw_samples(self):
        history = module.SpeedHistory()
        history.add(1000000, 80, 40)
        history.add(1002000, 100, 50)
        history.add(3000000, 255, 60)
        history.query(10000000)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'history.json'
            history.save(path)
            restored = module.SpeedHistory()
            restored.load(path, 1004000)
            for recorder in (history, restored):
                recorder.add(1004000, 120, 60)
                for span in (7200000, 3 * module.DAY):
                    self.assertEqual(recorder.query(3200000, span)['samples'], [[1004000, 100, 50]])

    def test_older_history_file_resumes_its_partial_buckets(self):
        # Older version-1 snapshots only stored tiers, including the average
        # of the last unfinished bucket as the last row of each coarse tier.
        tiers = [[[100000, 100, 50], [102000, 200, 100]], [[102000, 150, 75]], [[102000, 150, 75]]]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'history.json'
            path.write_text(json.dumps({'version': 1, 'tiers': tiers}))
            history = module.SpeedHistory()
            history.load(path, 104000)
            history.add(104000, 300, 150)
            for span in (7200000, 3 * module.DAY):
                self.assertEqual(history.query(104000, span)['samples'], [[104000, 200, 100]])

    def test_clock_rollback_across_restart_keeps_only_elapsed_samples_in_the_current_bucket(self):
        with tempfile.TemporaryDirectory() as directory:
            snapshot = Path(directory) / 'history.json'
            for future in (30000, 80000, 920000):
                with self.subTest(future=future):
                    history = module.SpeedHistory()
                    history.add(1000, 1000, 100)
                    history.add(future, 800, 80)
                    history.save(snapshot)
                    restored = module.SpeedHistory()
                    restored.load(snapshot, 20000)
                    for span in (7200000, 3 * module.DAY):
                        self.assertEqual(restored.query(20000, span)['samples'], [[1000, 1000, 100]])
                    restored.add(21000, 0, 0)
                    restored.save(snapshot)
                    again = module.SpeedHistory()
                    again.load(snapshot, 22000)
                    for span in (7200000, 3 * module.DAY):
                        self.assertEqual(again.query(22000, span)['samples'], [[21000, 500, 50]])

    def test_full_retention_snapshot_reloads_within_file_limit(self):
        history = module.SpeedHistory()
        now = 1800000000000
        limit = 2**53 - 1
        for i, (step, keep) in enumerate(module.TIERS):
            count = step // 2000
            for timestamp in range(now - keep, now, step):
                row = [timestamp, limit, limit] if i == 0 else [timestamp, limit * count, limit * count, count]
                history.rows[i].append(row)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'history.json'
            history.save(path)
            self.assertLess(path.stat().st_size, 2 * 1024 * 1024)
            restored = module.SpeedHistory()
            restored.load(path, now)
            samples = restored.query(now, 90 * module.DAY, 600)['samples']
            self.assertTrue(590 <= len(samples) <= 600)
            self.assertTrue(all(row[1:] == [limit, limit] for row in samples))

    def test_invalid_rates_corrupt_file_and_symlink(self):
        h = module.SpeedHistory()
        h.add(1000, -1, float('nan'))
        h.add(2000, 999, None)
        h.add(3000, 0, 0)
        h.add(3000, 999, 999)
        h.add(None, 999, 999)
        self.assertEqual(list(h.rows[0]), [[3000, 0, 0]])
        with tempfile.TemporaryDirectory() as directory:
            target = os.path.join(directory, 'target')
            link = os.path.join(directory, 'history')
            Path(target).write_text('sensitive')
            os.symlink(target, link)
            h.load(link, 2000)
            h.save(link)
            self.assertEqual(Path(target).read_text(), 'sensitive')
            self.assertFalse(os.path.islink(link))
            Path(link).write_text(json.dumps({'version': 1, 'tiers': [[[1000, 'evil', 2], [99999999, 1, 2]]]}))
            other = module.SpeedHistory()
            other.load(link, 2000)
            self.assertEqual(list(other.rows[0]), [])
            Path(link).write_text('x' * (2 * 1024 * 1024 + 1))
            with self.assertRaises(ValueError):
                other.load(link, 2000)

    def test_unreadable_snapshots_do_not_prevent_recording(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'history.json'
            history = module.SpeedHistory()
            # Core.enable handles ValueError and OSError for broken snapshots.
            for payload in ('[' * 10000, '"' + 'é' * 1100000 + '"'):
                path.write_text(payload, encoding='utf8')
                with self.assertRaises(ValueError):
                    history.load(path, 1000)
            history.add(2000, 300, 400)
            history.save(path)
            restored = module.SpeedHistory()
            restored.load(path, 2200)
            self.assertEqual(restored.query(2200)['samples'], [[2000, 300, 400]])

    @unittest.skipUnless(hasattr(os, 'mkfifo'), 'Named pipes are not available')
    def test_non_regular_snapshot_does_not_block_startup(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'history.json'
            os.mkfifo(path)
            history = module.SpeedHistory()
            with patch('builtins.open', side_effect=AssertionError('Opening a pipe can block the daemon')):
                history.load(path, 1000)
            with self.assertRaises(OSError):
                history.save(path)
            self.assertTrue(path.is_fifo())


if __name__ == '__main__':
    unittest.main()
