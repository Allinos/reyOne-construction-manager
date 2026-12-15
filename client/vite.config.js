import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The web app is served by the API server on one port:
// - `npm run build` writes straight into server/public (no copying);
// - `npm run dev` in the project root runs this app inside the API server.
// `npm run dev` here (port 5173, proxying /api) still works on its own.
const outDir = path.resolve(__dirname, '../server/public');

// server/public keeps its README and .gitignore, so instead of emptying the
// folder, remove only the previous build before writing the new one.
const cleanPreviousBuild = () => ({
  name: 'clean-previous-build',
  apply: 'build',
  buildStart() {
    for (const name of ['index.html', 'assets']) fs.rmSync(path.join(outDir, name), { recursive: true, force: true });
  },
});

export default defineConfig({
  plugins: [react(), cleanPreviousBuild()],
  build: {
    outDir,
    emptyOutDir: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_PROXY_TARGET || 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});
