import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { copyFileSync, existsSync, mkdirSync } from 'fs';

/**
 * Copies Russian Hunspell dictionary files (dictionary-ru) into dist/dictionaries
 * so the MV3 Service Worker can load them offline with zero external requests.
 */
function copyRussianDictionaryPlugin(): Plugin {
  return {
    name: 'msc-copy-russian-dictionary',
    closeBundle() {
      if (process.env.VITEST) return;
      const dictSrcDir = resolve(__dirname, 'node_modules/dictionary-ru');
      const dictDestDir = resolve(__dirname, 'dist/dictionaries');

      if (!existsSync(dictSrcDir)) {
        console.warn('[MakeSenseCheck] Папка node_modules/dictionary-ru не найдена.');
        return;
      }

      mkdirSync(dictDestDir, { recursive: true });
      const affSrc = resolve(dictSrcDir, 'index.aff');
      const dicSrc = resolve(dictSrcDir, 'index.dic');

      if (existsSync(affSrc) && existsSync(dicSrc)) {
        copyFileSync(affSrc, resolve(dictDestDir, 'ru.aff'));
        copyFileSync(dicSrc, resolve(dictDestDir, 'ru.dic'));
        console.log('[MakeSenseCheck] Русский словарь (ru.aff, ru.dic) скопирован в dist/dictionaries/');
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), copyRussianDictionaryPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'popup.html'),
        options: resolve(__dirname, 'options.html'),
        background: resolve(__dirname, 'src/background/background.ts'),
      },
      output: {
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === 'background') {
            return 'background.js';
          }
          return 'assets/[name]-[hash].js';
        },
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
      },
    },
  },
});
