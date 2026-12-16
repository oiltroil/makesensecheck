import { defineConfig } from 'vite';
import { resolve } from 'path';

/**
 * Ultra-lightweight MAIN-world editor replacement bridge (~2 KB IIFE).
 * Runs idle until MakeSenseCheck dispatches `msc:main-replace` for strict rich-text editors
 * (CKEditor 5/4, Quill, ProseMirror/TipTap, TinyMCE, Froala, Draft.js, Slate).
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
      input: resolve(__dirname, 'src/content/bridge.ts'),
      output: {
        format: 'iife',
        name: 'MakeSenseCheckBridge',
        entryFileNames: 'content-bridge.js',
        inlineDynamicImports: true,
      },
    },
  },
});
