import { defineConfig } from 'vite';
import { resolve } from 'path';

/**
 * Ultra-lightweight IIFE bootstrap script injected on <all_urls> / all_frames.
 * Keeps per-frame memory and parse overhead near zero until an editable field is focused.
 */
export default defineConfig({
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      input: resolve(__dirname, 'src/content/loader.ts'),
      output: {
        format: 'iife',
        name: 'MakeSenseCheckLoader',
        entryFileNames: 'content-loader.js',
        inlineDynamicImports: true,
      },
    },
  },
});
