import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const manifest = JSON.parse(readFileSync(resolve(ROOT, 'public/manifest.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));

describe('public/manifest.json: безопасность, хоткеи и двухэтапная загрузка', () => {
  it('версия в manifest.json совпадает с package.json', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.version).toBe(pkg.version);
  });

  it('инжектит только тонкие content-loader.js и content-bridge.js (MAIN) и открывает только content-ui.js в web_accessible_resources', () => {
    expect(manifest.content_scripts).toHaveLength(2);
    expect(manifest.content_scripts[0].js).toEqual(['content-loader.js']);
    expect(manifest.content_scripts[0].match_about_blank).toBe(true);
    expect(manifest.content_scripts[0].match_origin_as_fallback).toBe(true);
    expect(manifest.content_scripts[1].js).toEqual(['content-bridge.js']);
    expect(manifest.content_scripts[1].world).toBe('MAIN');
    expect(manifest.content_scripts[1].match_about_blank).toBe(true);
    expect(manifest.content_scripts[1].match_origin_as_fallback).toBe(true);
    expect(manifest.web_accessible_resources).toEqual([
      {
        resources: ['content-ui.js'],
        matches: ['<all_urls>'],
      },
    ]);

    const loaderDist = resolve(ROOT, 'dist/content-loader.js');
    if (existsSync(loaderDist)) {
      expect(statSync(loaderDist).size).toBeLessThan(10_000);
    }
    const bridgeDist = resolve(ROOT, 'dist/content-bridge.js');
    if (existsSync(bridgeDist)) {
      expect(statSync(bridgeDist).size).toBeLessThan(10_000);
    }
    // MV3 Service Worker forbids DOM globals (window/document) and dynamic import()
    const bgDist = resolve(ROOT, 'dist/background.js');
    if (existsSync(bgDist)) {
      const bgCode = readFileSync(bgDist, 'utf8');
      expect(bgCode).not.toMatch(/\bwindow\s*\./);
      expect(bgCode).not.toMatch(/\bdocument\s*\./);
      expect(bgCode).not.toMatch(/\bimport\s*\(/);
    }
  });

  it('горячие клавиши не конфликтуют с переключением раскладки Alt+Shift на Windows', () => {
    const deepCmd = manifest.commands?.['msc-deep-check']?.suggested_key;
    expect(deepCmd?.default).toBeTruthy();
    expect(deepCmd.default).not.toMatch(/Alt\+Shift/i);
    expect(deepCmd.mac).not.toMatch(/Alt\+Shift/i);
  });

  it('Side Panel открывает popup.html?panel=1 и нет лишних неиспользуемых host_permissions', () => {
    expect(manifest.side_panel?.default_path).toBe('popup.html?panel=1');
    const hosts: string[] = manifest.host_permissions ?? [];
    expect(hosts.some((h) => h.includes('yandex.net'))).toBe(false);
  });
});
