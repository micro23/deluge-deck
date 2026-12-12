// A single slow disk read must not hold up the rest of the review queue
// after the user removes its torrent. FileReader can cancel the actual I/O.
export async function readTorrentBytes(blob, signal) {
  signal.throwIfAborted();
  const reader = typeof FileReader === 'function' ? new FileReader() : null;
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => {
        reject(signal.reason);
        reader?.abort();
      };
      signal.addEventListener('abort', abort, { once: true });
      if (!reader) {
        // Blob-only runtimes can still release the queue immediately.
        blob.arrayBuffer().then(resolve, reject);
        return;
      }
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
