import workerUrl from './torrent-inspection-worker.js?worker&url';
import { assetUrl } from './api.js';
import { MAX_TORRENT_FILE_BYTES } from '../../server/hosted-contracts.mjs';
import { decodeTorrentMetadata } from './torrent-metadata.js';
import { readTorrentBytes } from './torrent-reader.js';

async function inspectInWorker(file, signal, getVersion) {
  let worker;
  try {
    worker = new Worker(assetUrl(workerUrl), { type: 'module', name: 'torrent-inspection' });
  } catch {
    // Some embedded browsers disallow workers. They can still review the file.
    return null;
  }

  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      worker.onerror = event => {
        event.preventDefault();
        resolve(null);
      };
      worker.onmessage = async ({ data }) => {
        if (data.needsVersion) {
          try {
            const version = await getVersion();
            if (!signal.aborted) worker.postMessage({ version });
          } catch (error) {
            reject(error);
          }
        } else if (data.error) reject(new Error(data.error));
        else resolve(data.files);
      };
      worker.onmessageerror = () => resolve(null);
      try { worker.postMessage(file); } catch { resolve(null); }
    });
  } finally {
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}

export async function inspectTorrentFile(file, signal, getVersion) {
  signal.throwIfAborted();
  if (file.size > MAX_TORRENT_FILE_BYTES) throw new Error('This torrent metadata file is too large.');
  // Small metainfo is cheaper to read locally than to start a worker.
  if (file.size >= 128 * 1024) {
    const files = await inspectInWorker(file, signal, getVersion);
    if (files) return files;
  }
  const bytes = await readTorrentBytes(file, signal);
  signal.throwIfAborted();
  return decodeTorrentMetadata(bytes, getVersion);
}
