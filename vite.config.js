import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { themeBuildPlugin } from './scripts/theme-build-plugin.mjs';
import { compressCompanionAssets } from './scripts/companion-assets.mjs';

export default defineConfig({
  plugins: [react(), themeBuildPlugin(), compressCompanionAssets()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8118',
        // The companion compares Origin with Host on browser POST requests.
        changeOrigin: false,
      },
    },
  },
});
