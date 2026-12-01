import { decodeTorrentMetadata } from './torrent-metadata.js';

// One worker inspects one file. Only v2 layouts need to ask the UI for the
// daemon's libtorrent version, which keeps authentication on the main thread.
self.onmessage = async ({ data: file }) => {
  try {
    const getVersion = () => new Promise(resolve => {
      self.onmessage = ({ data }) => resolve(data.version);
      self.postMessage({ needsVersion: true });
    });
    const files = await decodeTorrentMetadata(await file.arrayBuffer(), getVersion);
    self.postMessage({ files });
  } catch (error) {
    self.postMessage({ error: error.message || 'Could not read torrent contents.' });
  }
};
