#!/usr/bin/env node
/**
 * Real Chromium MV3 Profiler for MakeSenseCheck:
 * Measures Service Worker cold start (dictionaries + Az.Morph), Content UI lazy mount,
 * and end-to-end input -> highlight latency across 5 realistic web page profiles
 * (plain textarea, rich contenteditable webmail, TipTap/ProseMirror, Lexical, heavy SPA DOM).
 *
 * Usage:
 *   npm run build
 *   node scripts/profile-chromium.mjs
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const HARNESS_ENTRY = path.resolve(ROOT_DIR, 'e2e/fixtures/real-editors-harness.tsx');

if (!fs.existsSync(path.join(DIST_DIR, 'manifest.json'))) {
  console.error('dist/manifest.json not found. Run `npm run build` first.');
  process.exit(1);
}

const SHORT_SAMPLE =
  'Привет колега! Мы проверили ошыбка в отчёте и знаем что сервер возращает код 404. Согласно приказа всё готово.';

const LONG_SAMPLE = Array.from({ length: 22 }, (_, i) =>
  `Абзац ${i + 1}: мы проверили документы по заказу №${1000 + i}, уточнили детали доставки и убедились, что всё оформлено корректно. ` +
  (i % 7 === 0
    ? 'Однако осталась одна ошыбка в тексте и мы знаем что её нужно исправить.'
    : 'Команда подтвердила сроки отгрузки и направила подтверждение клиенту.')
).join('\n');

const HEAVY_SPA_NODES = Array.from(
  { length: 2200 },
  (_, i) => `<div class="feed-row" data-row="${i}"><span>Элемент ленты #${i}</span><em>ok</em></div>`
).join('');

function buildPages(bundleCode) {
  return {
    '/bundle.js': { type: 'application/javascript; charset=utf-8', body: bundleCode },
    '/textarea': {
      type: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Support Form</title>
      <style>body{font-family:sans-serif;padding:24px} textarea{width:640px;height:220px;font-size:15px;padding:12px}</style>
      </head><body><h1>Тикет поддержки</h1><textarea id="field">Добрый день!</textarea></body></html>`,
    },
    '/webmail': {
      type: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Webmail Compose</title>
      <style>body{font-family:sans-serif;padding:24px} #field{width:640px;min-height:220px;border:1px solid #cbd5e1;padding:12px;font-size:15px;line-height:1.5}</style>
      </head><body><h1>Новое письмо</h1><div id="field" contenteditable="true"><p>Добрый день!</p></div></body></html>`,
    },
    '/editors': {
      type: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Real Editors</title>
      <style>body{font-family:sans-serif;padding:24px}.editor-box,.ck-editor__editable{width:640px;min-height:120px;border:1px solid #cbd5e1;padding:12px;font-size:15px;line-height:1.5}</style>
      </head><body>
        <div id="host-tiptap"></div>
        <div id="host-tiptap-yougile"></div>
        <div id="editor-lexical" class="editor-box" contenteditable="true"></div>
        <div id="host-quill"></div>
        <div id="host-ckeditor5"></div>
        <div id="host-slate"></div>
        <script src="/bundle.js"></script>
      </body></html>`,
    },
    '/heavy-spa': {
      type: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Heavy SPA</title>
      <style>body{font-family:sans-serif;padding:24px}.feed{max-height:140px;overflow:auto;border:1px solid #e2e8f0;margin-bottom:16px}.feed-row{padding:2px 8px;font-size:12px}#field{width:640px;min-height:180px;border:1px solid #cbd5e1;padding:12px;font-size:15px}</style>
      </head><body><div class="feed">${HEAVY_SPA_NODES}</div><div id="field" contenteditable="true"><p>Добрый день!</p></div></body></html>`,
    },
  };
}

async function startServer(pages) {
  const server = http.createServer((req, res) => {
    const entry = pages[req.url || '/'];
    if (!entry) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': entry.type });
    res.end(entry.body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function launchFreshContext() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msc-profile-'));
  const tLaunch = performance.now();
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
      '--no-sandbox',
    ],
  });
  let sw = context.serviceWorkers()[0];
  if (!sw) {
    sw = await context.waitForEvent('serviceworker', { timeout: 15_000 });
  }
  const swSpawnMs = Math.round((performance.now() - tLaunch) * 10) / 10;
  return { context, sw, swSpawnMs, userDataDir };
}

async function measureSwColdAndWarm(baseUrl) {
  const { context, sw, swSpawnMs, userDataDir } = await launchFreshContext();
  try {
    const page = await context.newPage();
    await page.goto(`${baseUrl}/textarea`);

    // Probe SW directly via extension popup page (which has chrome.runtime.sendMessage)
    const extId = new URL(sw.url()).host;
    const probePage = await context.newPage();
    await probePage.goto(`chrome-extension://${extId}/popup.html`);

    const cold = await probePage.evaluate(async (sample) => {
      const t0 = performance.now();
      const res = await chrome.runtime.sendMessage({
        type: 'msc:local-check',
        requestId: 'prof-cold-1',
        text: sample,
      });
      const ipcMs = Math.round((performance.now() - t0) * 10) / 10;
      return {
        ipcMs,
        durationMs: res?.durationMs ?? -1,
        issueCount: res?.issues?.length ?? 0,
        timing: res?.timing ?? null,
      };
    }, SHORT_SAMPLE);

    const warmShort = await probePage.evaluate(async (sample) => {
      const runs = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        const res = await chrome.runtime.sendMessage({
          type: 'msc:local-check',
          requestId: `prof-warm-s-${i}`,
          text: sample,
        });
        runs.push({
          ipcMs: Math.round((performance.now() - t0) * 10) / 10,
          durationMs: res?.durationMs ?? -1,
          timing: res?.timing ?? null,
        });
      }
      return runs;
    }, SHORT_SAMPLE);

    const warmLong = await probePage.evaluate(async (sample) => {
      const runs = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        const res = await chrome.runtime.sendMessage({
          type: 'msc:local-check',
          requestId: `prof-warm-l-${i}`,
          text: sample,
        });
        runs.push({
          ipcMs: Math.round((performance.now() - t0) * 10) / 10,
          durationMs: res?.durationMs ?? -1,
          issueCount: res?.issues?.length ?? 0,
          timing: res?.timing ?? null,
        });
      }
      return runs;
    }, LONG_SAMPLE);

    await page.close();
    await probePage.close();
    return { swSpawnMs, cold, warmShort, warmLong };
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

async function measureSiteLatency(context, baseUrl, site) {
  const page = await context.newPage();
  await page.goto(`${baseUrl}${site.path}`);
  if (site.waitReady) {
    await page.waitForFunction(() => Boolean(window.__REAL_EDITORS_READY__), null, {
      timeout: 15_000,
    });
  }
  // Ensure the welcome onboarding tab does not push our measured tab into background rAF throttling
  await page.bringToFront();

  // 1. Measure cold UI mount on first focusin
  const tFocus0 = performance.now();
  const field = page.locator(site.selector);
  await field.click();
  await page.locator('#msc-shadow-host [data-msc-badge="true"]').waitFor({
    state: 'visible',
    timeout: 10_000,
  });
  const uiMountMs = Math.round((performance.now() - tFocus0) * 10) / 10;

  // 2. Measure warm input -> highlight latency
  const measureInput = async (sampleText, expectedMinIssues) => {
    await field.click();
    if (site.isTextarea) {
      await page.evaluate(
        ({ sel, text }) => {
          const el = document.querySelector(sel);
          el.focus();
          el.value = text;
          el.dispatchEvent(new Event('input', { bubbles: true }));
        },
        { sel: site.selector, text: sampleText }
      );
    } else {
      await page.keyboard.press('Control+A');
      await page.keyboard.press('Backspace');
      await page.keyboard.insertText(sampleText);
    }
    const start = await page.evaluate(() => performance.now());

    const endMs = await page.evaluate(
      async ({ t0, minIssues, usesCssHighlight, sel, siteName }) => {
        const deadline = performance.now() + 6000;
        let lastCount = 0;
        let lastHl = 0;
        while (performance.now() < deadline) {
          const host = document.getElementById('msc-shadow-host');
          const badge = host?.shadowRoot?.querySelector('[data-msc-badge="true"]');
          const count = parseInt(badge?.textContent?.match(/\d+/)?.[0] ?? '0', 10);
          lastCount = count;
          const hlCount = usesCssHighlight && CSS?.highlights
            ? ['msc-spelling', 'msc-punctuation', 'msc-logic', 'msc-style'].reduce(
                (sum, k) => sum + (CSS.highlights.get(k)?.size ?? 0),
                0
              )
            : 0;
          lastHl = hlCount;
          const hasUnderline =
            (host?.shadowRoot?.querySelectorAll('.msc-underline').length ?? 0) > 0;
          if (count >= minIssues && (usesCssHighlight ? (hlCount > 0 || Boolean(document.getElementById('msc-highlight-styles'))) : hasUnderline)) {
            return {
              totalMs: Math.round((performance.now() - t0) * 10) / 10,
              count,
              cssHighlights: hlCount,
            };
          }
          await new Promise((r) => requestAnimationFrame(r));
        }
        const el = document.querySelector(sel);
        throw new Error(
          `Timed out on ${siteName}: count=${lastCount}, hlCount=${lastHl}, text=${JSON.stringify((el?.value ?? el?.textContent ?? '').slice(0, 80))}`
        );
      },
      { t0: start, minIssues: expectedMinIssues, usesCssHighlight: !site.isTextarea, sel: site.selector, siteName: site.name }
    );
    return endMs;
  };

  // Clear first so every measurement starts from clean badge
  await field.click();
  if (site.isTextarea) {
    await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      el.value = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, site.selector);
  } else {
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
  }
  await page.waitForTimeout(260);

  const shortRun = await measureInput(SHORT_SAMPLE, 3);
  const longRun = await measureInput(LONG_SAMPLE, 3);

  await page.close();
  return {
    site: site.name,
    uiMountMs,
    shortTotalMs: shortRun.totalMs,
    shortAfterDebounceMs: Math.round((shortRun.totalMs - 180) * 10) / 10,
    shortIssues: shortRun.count,
    longTotalMs: longRun.totalMs,
    longAfterDebounceMs: Math.round((longRun.totalMs - 180) * 10) / 10,
    longIssues: longRun.count,
    longCssHighlights: longRun.cssHighlights,
  };
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

async function main() {
  const built = await build({
    entryPoints: [HARNESS_ENTRY],
    bundle: true,
    format: 'iife',
    write: false,
    platform: 'browser',
    target: 'chrome120',
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.css': 'empty' },
  });
  const pages = buildPages(built.outputFiles[0].text);
  const { server, baseUrl } = await startServer(pages);

  try {
    const swMetrics = await measureSwColdAndWarm(baseUrl);

    const { context, userDataDir } = await launchFreshContext();
    // Dismiss the one-time welcome tab opened on fresh install so it doesn't background-throttle site #1
    context.on('page', (p) => {
      if (p.url().includes('options.html?welcome=1')) {
        void p.close().catch(() => {});
      }
    });
    await new Promise((r) => setTimeout(r, 350));
    for (const p of context.pages()) {
      if (p.url().includes('options.html?welcome=1')) {
        await p.close().catch(() => {});
      }
    }
    const siteResults = [];
    try {
      const sites = [
        { name: '1. Textarea (support form)', path: '/textarea', selector: '#field', isTextarea: true },
        { name: '2. Webmail (contenteditable)', path: '/webmail', selector: '#field', isTextarea: false },
        { name: '3. TipTap / ProseMirror', path: '/editors', selector: '#editor-tiptap', isTextarea: false, waitReady: true, kind: 'tiptap' },
        { name: '4. Lexical', path: '/editors', selector: '#editor-lexical', isTextarea: false, waitReady: true, kind: 'lexical' },
        { name: '5. Heavy SPA (2.2k DOM nodes)', path: '/heavy-spa', selector: '#field', isTextarea: false },
      ];
      for (const site of sites) {
        siteResults.push(await measureSiteLatency(context, baseUrl, site));
      }
    } finally {
      await context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }

    const summary = {
      measuredAt: new Date().toISOString(),
      shortChars: SHORT_SAMPLE.length,
      longChars: LONG_SAMPLE.length,
      serviceWorker: {
        swSpawnMs: swMetrics.swSpawnMs,
        coldIpcMs: swMetrics.cold.ipcMs,
        coldDurationMs: swMetrics.cold.durationMs,
        coldTiming: swMetrics.cold.timing,
        warmShortMedian: {
          ipcMs: median(swMetrics.warmShort.map((r) => r.ipcMs)),
          settingsMs: median(swMetrics.warmShort.map((r) => r.timing?.settingsMs ?? 0)),
          engineMs: median(swMetrics.warmShort.map((r) => r.timing?.engineMs ?? 0)),
        },
        warmLongMedian: {
          ipcMs: median(swMetrics.warmLong.map((r) => r.ipcMs)),
          settingsMs: median(swMetrics.warmLong.map((r) => r.timing?.settingsMs ?? 0)),
          engineMs: median(swMetrics.warmLong.map((r) => r.timing?.engineMs ?? 0)),
        },
      },
      sites: siteResults,
    };

    fs.mkdirSync(path.join(ROOT_DIR, 'tmp'), { recursive: true });
    fs.writeFileSync(
      path.join(ROOT_DIR, 'tmp/chromium-profile.json'),
      JSON.stringify(summary, null, 2)
    );

    console.log('\n=== MakeSenseCheck Chromium MV3 Profile ===');
    console.log('Service Worker Cold Start:');
    console.log(`  SW boot -> first check IPC: ${summary.serviceWorker.coldIpcMs} ms (handler: ${summary.serviceWorker.coldDurationMs} ms)`);
    console.log(`  Breakdown:`, summary.serviceWorker.coldTiming);
    console.log(`Warm SW Short (${SHORT_SAMPLE.length} chars) median:`, summary.serviceWorker.warmShortMedian);
    console.log(`Warm SW Long  (${LONG_SAMPLE.length} chars) median:`, summary.serviceWorker.warmLongMedian);
    console.log('\nInput -> Highlight Latency across 5 real sites (includes 180 ms debounce):');
    console.table(siteResults);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
