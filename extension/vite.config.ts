import { cp, copyFile } from 'node:fs/promises';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from 'tailwindcss';
import { defineConfig } from 'vite';
import manifest from './manifest.json' with { type: 'json' };

const root = import.meta.dirname;
const outDir = path.resolve(root, '../dist-extension');

export default defineConfig({
  root,
  base: './',
  publicDir: false,
  define: {
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify(new URL(manifest.host_permissions[0]).origin),
  },
  css: {
    postcss: {
      plugins: [tailwindcss({ content: [root + '/**/*.{html,tsx}', root + '/../components/{DownloadCard,Button}.tsx'] })],
    },
  },
  build: { outDir, emptyOutDir: true, target: 'chrome116' },
  plugins: [
    react(),
    {
      name: 'extension-files',
      async writeBundle() {
        await Promise.all([
          ...['manifest.json', 'background.js', 'post-link.js'].map(file => copyFile(path.join(root, file), path.join(outDir, file))),
          cp(path.join(root, 'icons'), path.join(outDir, 'icons'), { recursive: true }),
        ]);
      },
    },
  ],
});
