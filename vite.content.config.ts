import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const tailwindcss = require('tailwindcss');
const autoprefixer = require('autoprefixer');
const baseTailwindConfig = require('./tailwind.config.cjs');

/**
 * Self-contained ES module UI bundle dynamically imported by `content-loader.js`
 * only when the user actually interacts with an editable field or runs a command.
 */
export default defineConfig({
  plugins: [react()],
  css: {
    postcss: {
      plugins: [
        tailwindcss({
          ...baseTailwindConfig,
          content: [
            './src/content/**/*.{ts,tsx,css}',
            './src/shared/**/*.{ts,tsx}',
            './src/core/constants.ts',
          ],
        }),
        autoprefixer(),
      ],
    },
  },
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
      preserveEntrySignatures: 'exports-only',
      output: {
        format: 'es',
        entryFileNames: 'content-ui.js',
        inlineDynamicImports: true,
      },
    },
  },
});
