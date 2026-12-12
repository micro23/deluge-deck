// Schedule from completion, so slow requests never overlap the next poll.
export function createPoller({ refresh, delay, visible, schedule = setTimeout, cancel = clearTimeout }) {
  let stopped = false;
  let running = false;
  let hiddenDuringRequest = false;
  let timer;
  const wake = async () => {
    cancel(timer);
    if (stopped) return;
    if (!visible()) {
      hiddenDuringRequest = running;
      return;
    }
    if (running) return;
    hiddenDuringRequest = false;
    running = true;
    try {
      await refresh();
    } finally {
      running = false;
      // If the tab returned while the old request was outstanding, honor
      // that wake once. Its stale response can otherwise impose a full
      // offline backoff even though the browser has already reconnected.
      if (!stopped && visible()) timer = schedule(wake, hiddenDuringRequest ? 0 : delay());
    }
  };
  return {
    wake,
    stop() { stopped = true; cancel(timer); },
  };
}
