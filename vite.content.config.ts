import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

/**
 * Separate single-file IIFE build for MV3 content script.
 * Ensures zero ES module chunk loading issues on arbitrary websites
 * and allows Tailwind CSS to be imported with ?inline directly into Shadow DOM.
 */
export default defineConfig({
  plugins: [react()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    target: 'es2022',
    cssCodeSplit: false,
    rollupOptions: {
      input: resolve(__dirname, 'src/content/index.tsx'),
      output: {
        format: 'iife',
        name: 'MakeSenseCheckContent',
        entryFileNames: 'content.js',
        inlineDynamicImports: true,
      },
    },
  },
});
