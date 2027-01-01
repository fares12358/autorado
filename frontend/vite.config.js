import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
// One id per build (BUILD_ID from the deploy if set). The page compares it with /version.json to know a newer build is live.
const BUILD = process.env.BUILD_ID || new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
const version = { version: pkg.version, build: BUILD, at: new Date().toISOString() };

// Writes version.json and the service worker (with this build's id) into the build.
const release = () => ({
  name: 'autorado-release',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(version) });
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync(new URL('./sw.template.js', import.meta.url), 'utf8').replaceAll('__BUILD__', BUILD) });
  },
});

// In dev the browser talks to /api on the same origin (proxied to the backend), so cookies just work.
export default defineConfig({
  plugins: [react(), tailwindcss(), release()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __APP_BUILD__: JSON.stringify(BUILD) },
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000' } },
});
