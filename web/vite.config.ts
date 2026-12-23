import vue from '@vitejs/plugin-vue';
import { defineConfig, type Plugin } from 'vite';

// The page loads PostgreSQL from web/public/postgres (see pack.ts), so PGlite's own copies are left out.
const dropCopies = (): Plugin => ({
  name: 'drop-copies',
  generateBundle(_, bundle) {
    for (const file of Object.keys(bundle)) if (/(pglite|initdb)\.(wasm|data)$/.test(file)) delete bundle[file];
  },
});

const names = { entryFileNames: 'assets/[name].js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' };
export default defineConfig({
  base: './',
  plugins: [vue(), dropCopies()],
  worker: { format: 'es', rollupOptions: { output: { ...names, inlineDynamicImports: true } } },
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0, rollupOptions: { output: names } },
});
