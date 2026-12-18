import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');

const QA_PAGE_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>MakeSenseCheck Full QA Matrix</title>
  <style>
    body { font-family: sans-serif; padding: 32px; background: #ffffff; color: #0f172a; transition: background 120ms; }
    body.dark-host { background: #0f172a; color: #f8fafc; }
    .card { border: 1px solid #cbd5e1; border-radius: 10px; padding: 16px; margin-bottom: 20px; max-width: 560px; background: #fff; }
    body.dark-host .card { border-color: #334155; background: #1e293b; }
    label { display: block; margin-bottom: 6px; font-weight: 600; font-size: 14px; }
    input[type="text"], textarea, [contenteditable="true"] {
      display: block; width: 100%; box-sizing: border-box; padding: 10px; border: 1px solid #94a3b8;
      border-radius: 8px; background: inherit; color: inherit; font-size: 15px; line-height: 1.5;
    }
    textarea { min-height: 110px; }
    [contenteditable="true"] { min-height: 90px; }
  </style>
</head>
<body>
  <div class="card">
    <label for="inp-single" id="lbl-single">Тема письма</label>
    <input id="inp-single" type="text" placeholder="Однострочное поле" />
  </div>

  <div class="card">
    <label for="ta-main" id="lbl-ta">Сообщение</label>
    <textarea id="ta-main" spellcheck="true"></textarea>
  </div>

  <div class="card">
    <label>Богатый редактор</label>
    <div id="ce-rich" contenteditable="true"></div>
  </div>

  <p id="readonly-para">Это текст для чтения с ошыбка на обычной странице.</p>
  <button id="toggle-dark" type="button" onclick="document.body.classList.toggle('dark-host')">Toggle Dark</button>
</body>
</html>`;

let server: http.Server;
let baseUrl = '';
let context: BrowserContext;
let extensionId = '';
const externalRequests: string[] = [];

test.beforeAll(async () => {
  server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(QA_PAGE_HTML);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to start QA fixture server');
  baseUrl = `http://127.0.0.1:${addr.port}/`;

  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
    ],
  });

  context.on('request', (req) => {
    const url = req.url();
    if (/^https?:\/\//i.test(url) && !url.startsWith('http://127.0.0.1:')) {
      externalRequests.push(`${req.method()} ${url}`);
    }
  });

  let [sw] = context.serviceWorkers();
  if (!sw) {
    sw = await context.waitForEvent('serviceworker', { timeout: 15_000 });
  }
  extensionId = new URL(sw.url()).host;
});

test.afterAll(async () => {
  await context?.close();
  await new Promise<void>((resolve) => server?.close(() => resolve()));
});

test.describe('MakeSenseCheck QA Matrix: приватность, шрифты, геометрия, стресс и тёмная тема', () => {
  test('чистая установка делает 0 внешних сетевых запросов; Golos Text загружен локально; Side Panel без переполнения на 320px и 520px', async () => {
    const errors: string[] = [];

    const optPage = await context.newPage();
    optPage.on('pageerror', (e) => errors.push(e.message));
    await optPage.goto(`chrome-extension://${extensionId}/options.html`);
    await optPage.evaluate(() => document.fonts.ready);

    const optFonts = await optPage.evaluate(() =>
      Array.from(document.fonts)
        .filter((f) => f.status === 'loaded')
        .map((f) => f.family.replace(/['"]/g, ''))
    );
    expect(optFonts).toContain('Golos Text');
    await optPage.close();

    // Side Panel fluid check at 320px and 520px
    const panelPage = await context.newPage();
    panelPage.on('pageerror', (e) => errors.push(e.message));
    await panelPage.setViewportSize({ width: 320, height: 700 });
    await panelPage.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);
    await panelPage.evaluate(() => document.fonts.ready);

    const overflow320 = await panelPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      hasPanelClass: document.documentElement.classList.contains('msc-panel'),
    }));
    expect(overflow320.hasPanelClass).toBe(true);
    expect(overflow320.scrollW).toBeLessThanOrEqual(overflow320.clientW + 1);

    await panelPage.setViewportSize({ width: 520, height: 700 });
    const panelWidth520 = await panelPage.evaluate(() => ({
      bodyW: document.body.getBoundingClientRect().width,
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    }));
    expect(panelWidth520.bodyW).toBeGreaterThanOrEqual(500);
    expect(panelWidth520.scrollW).toBeLessThanOrEqual(panelWidth520.clientW + 1);
    await panelPage.close();

    expect(errors).toEqual([]);
    expect(externalRequests).toEqual([]);
  });

  test('бейджик не перекрывает первую строку textarea и label над input; нативный spellcheck подавляется и восстанавливается', async () => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(baseUrl);

    const ta = page.locator('#ta-main');
    await ta.click();
    await ta.fill('Первая строка текста с ошыбка для проверки геометрии.');

    const badge = page.locator('#msc-shadow-host button[data-msc-badge="true"]');
    await expect(badge).toBeVisible({ timeout: 10_000 });
    await expect(badge).toContainText('1', { timeout: 10_000 });

    // Native spellcheck must be suppressed while active
    await expect(ta).toHaveAttribute('spellcheck', 'false');

    // Badge anchors cleanly above the active field's top-right edge (never covering text, Send buttons, or sidebars)
    const geom = await page.evaluate(() => {
      const taEl = document.getElementById('ta-main')!;
      const host = document.getElementById('msc-shadow-host')!;
      const badgeBtn = host.shadowRoot!.querySelector('button[data-msc-badge="true"]')!;
      const taRect = taEl.getBoundingClientRect();
      const bRect = badgeBtn.getBoundingClientRect();
      return {
        taTop: taRect.top,
        taRight: taRect.right,
        bBottom: bRect.bottom,
        bRight: bRect.right,
      };
    });
    expect(geom.bBottom).toBeLessThanOrEqual(geom.taTop + 2);
    expect(Math.abs(geom.bRight - geom.taRight)).toBeLessThanOrEqual(24);

    // Switching focus to single-line <input> restores textarea's original spellcheck="true"
    // and keeps badge anchored above the input's right edge (clear of the left-aligned <label>)
    const inp = page.locator('#inp-single');
    await inp.click();
    await inp.fill('Очень длинная однострочная фраза с ошыбка для проверки горизонтального скролла поля ввода');
    await expect(ta).toHaveAttribute('spellcheck', 'true');
    await expect(badge).toContainText('1', { timeout: 10_000 });

    const inpGeom = await page.evaluate(() => {
      const inpEl = document.getElementById('inp-single')!;
      const host = document.getElementById('msc-shadow-host')!;
      const bRect = host.shadowRoot!.querySelector('button[data-msc-badge="true"]')!.getBoundingClientRect();
      const iRect = inpEl.getBoundingClientRect();
      return {
        iTop: iRect.top,
        iRight: iRect.right,
        bBottom: bRect.bottom,
        bRight: bRect.right,
      };
    });
    expect(inpGeom.bBottom).toBeLessThanOrEqual(inpGeom.iTop + 2);
    expect(Math.abs(inpGeom.bRight - inpGeom.iRight)).toBeLessThanOrEqual(24);

    // Horizontal caret movement via Home / ArrowRight must not throw errors
    await inp.press('Home');
    await inp.press('ArrowRight');
    await page.waitForTimeout(150);

    expect(errors).toEqual([]);
    await page.close();
  });

  test('contenteditable использует нативный CSS.highlights API и реактивно переключает тёмную тему хоста', async () => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(baseUrl);

    const ce = page.locator('#ce-rich');
    await ce.click();
    await ce.evaluate((el) => {
      el.innerHTML = 'Привет, <b>програмист</b>!';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const badge = page.locator('#msc-shadow-host button[data-msc-badge="true"]');
    await expect(badge).toContainText('1', { timeout: 10_000 });

    // Verify native CSS.highlights registered msc-spelling (no floating overlay divs for contenteditable)
    const hlInfo = await page.evaluate(() => {
      const hl = 'highlights' in CSS ? CSS.highlights.get('msc-spelling') : undefined;
      return { supported: 'highlights' in CSS, size: hl?.size ?? 0 };
    });
    if (hlInfo.supported) {
      expect(hlInfo.size).toBeGreaterThanOrEqual(1);
    }

    // Dynamically toggle host dark mode -> overlay root must gain .dark automatically!
    await page.locator('#toggle-dark').click();
    await expect(page.locator('#msc-shadow-host .msc-root')).toHaveClass(/dark/, { timeout: 5_000 });

    await page.locator('#toggle-dark').click();
    await expect(page.locator('#msc-shadow-host .msc-root')).not.toHaveClass(/dark/, { timeout: 5_000 });

    expect(errors).toEqual([]);
    await page.close();
  });

  test('стресс-тест 5000+ символов с повторяющимися опечатками и защита от спам-кликов', async () => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(baseUrl);

    const ta = page.locator('#ta-main');
    await ta.click();
    const bigText = 'Опытный програмист быстро проверил ошыбка в документе. '.repeat(95);
    expect(bigText.length).toBeGreaterThan(5000);

    const t0 = Date.now();
    await ta.fill(bigText);

    const badge = page.locator('#msc-shadow-host button[data-msc-badge="true"]');
    await expect(badge).toContainText(/\d{2,}/, { timeout: 10_000 });
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(3000);

    // Open drawer and spam-click "Исправить всё" twice rapidly -> must remain idempotent
    await badge.click();
    const fixAllBtn = page.locator('#msc-shadow-host button', { hasText: 'Исправить всё' });
    await expect(fixAllBtn).toBeVisible({ timeout: 5_000 });
    await fixAllBtn.dblclick();

    await expect(ta).not.toHaveValue(/програмист|ошыбка/, { timeout: 5_000 });
    expect(errors).toEqual([]);
    await page.close();
  });

  test('Ctrl+Shift+Y открывает модалку проверки выделенного текста на read-only странице', async () => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(baseUrl);

    // Select text inside non-editable paragraph
    await page.evaluate(() => {
      const p = document.getElementById('readonly-para')!;
      const range = document.createRange();
      range.selectNodeContents(p);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
    });

    await page.keyboard.press('Control+Shift+Y');
    const modalHeading = page.locator('#msc-shadow-host').getByText('Проверка выделенного текста');
    await expect(modalHeading).toBeVisible({ timeout: 10_000 });

    const fixAllBtn = page.locator('#msc-shadow-host button', { hasText: 'Исправить всё' });
    await expect(fixAllBtn).toBeVisible({ timeout: 5_000 });
    await fixAllBtn.click();
    await expect(page.locator('#msc-shadow-host')).toContainText('ошибка на обычной странице');

    expect(errors).toEqual([]);
    await page.close();
  });

  test('Pre-Send Guard: перехватывает первый Enter при опечатке и пропускает повторный Enter', async () => {
    // Enable Pre-Send Guard via Options UI
    const optPage = await context.newPage();
    await optPage.goto(`chrome-extension://${extensionId}/options.html`);
    await optPage.getByRole('button', { name: 'Проверка и стиль', exact: true }).click();
    const guardCheckbox = optPage.locator('#msc-presend-guard');
    await guardCheckbox.check();
    await expect(guardCheckbox).toBeChecked();
    await optPage.close();

    const page = await context.newPage();
    await page.goto(baseUrl);
    await page.evaluate(() => {
      (window as unknown as { __enterCount: number }).__enterCount = 0;
      document.getElementById('inp-single')!.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.defaultPrevented) {
          (window as unknown as { __enterCount: number }).__enterCount++;
        }
      });
    });

    const inp = page.locator('#inp-single');
    await inp.click();
    await inp.fill('Проверь ошыбка перед отправкой');
    const badge = page.locator('#msc-shadow-host button[data-msc-badge="true"]');
    await expect(badge).toContainText('1', { timeout: 10_000 });

    // First Enter MUST be intercepted by Pre-Send Guard and show warning toast
    await inp.press('Enter');
    await expect(page.locator('#msc-shadow-host')).toContainText('Перед отправкой', { timeout: 5_000 });
    expect(await page.evaluate(() => (window as unknown as { __enterCount: number }).__enterCount)).toBe(0);

    // Second Enter within 3.5s MUST pass through cleanly!
    await inp.press('Enter');
    expect(await page.evaluate(() => (window as unknown as { __enterCount: number }).__enterCount)).toBe(1);

    await page.close();
  });

  test('Alt+L -> Undo в rich contenteditable с @-чипом и <b> сохраняет HTML и не утекает U+FFFC', async () => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(baseUrl);

    const ce = page.locator('#ce-rich');
    await ce.click();
    await ce.evaluate((el) => {
      el.innerHTML = '<span contenteditable="false" class="mention">@Никита</span>, ghbdtn <b>мир</b>!';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const badge = page.locator('#msc-shadow-host button[data-msc-badge="true"]');
    await expect(badge).toContainText('1', { timeout: 10_000 });

    // Press Alt+L to fix QWERTY layout "ghbdtn" -> "привет"
    await page.keyboard.press('Alt+KeyL');
    await expect(ce).toContainText('привет');
    await expect(ce.locator('span.mention')).toHaveText('@Никита');
    await expect(ce.locator('b')).toHaveText('мир');

    // Click 1-click Undo in Toast -> must restore "ghbdtn", keep @Никита & <b>мир</b>, zero U+FFFC!
    const undoBtn = page.locator('#msc-shadow-host button', { hasText: 'Отменить' });
    await expect(undoBtn).toBeVisible({ timeout: 5_000 });
    await undoBtn.click();

    await expect(ce).toContainText('ghbdtn');
    await expect(ce.locator('span.mention')).toHaveText('@Никита');
    await expect(ce.locator('b')).toHaveText('мир');
    const rawText = await ce.evaluate((el) => el.textContent ?? '');
    expect(rawText.includes('\uFFFC')).toBe(false);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('Ctrl+Shift+E до фокуса любого поля монтирует Shadow DOM UI через loader без ошибок', async () => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(baseUrl);

    // Before pressing Ctrl+Shift+E, Shadow DOM host must not exist
    await expect(page.locator('#msc-shadow-host')).toHaveCount(0);

    // Press Ctrl+Shift+E before focusing any field -> loader must mount UI cleanly
    await page.keyboard.press('Control+Shift+KeyE');
    await expect(page.locator('#msc-shadow-host')).toHaveCount(1, { timeout: 10_000 });

    expect(errors).toEqual([]);
    await page.close();
  });

  test('компактное поле, тултип у левого края, модалка-лайтбокс и строгий CKEditor beforeinput(targetRanges)', async () => {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(baseUrl);

    // 1. Narrow left-aligned compact textarea (52px tall, 210px wide) -> badge docks OUTSIDE below field
    //    and hover tooltip flips to the RIGHT instead of clipping off the left viewport edge
    await page.evaluate(() => {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed; left:16px; top:120px; width:210px;';
      const ta = document.createElement('textarea');
      ta.id = 'ta-compact-left';
      ta.style.cssText = 'width:210px; height:52px; box-sizing:border-box;';
      box.appendChild(ta);
      document.body.appendChild(box);
    });

    const compactTa = page.locator('#ta-compact-left');
    await compactTa.click();
    await compactTa.fill('Проверили ошыбка тут.');

    const badge = page.locator('#msc-shadow-host button[data-msc-badge="true"]');
    await expect(badge).toContainText('1', { timeout: 10_000 });

    const compactGeom = await page.evaluate(() => {
      const taRect = document.getElementById('ta-compact-left')!.getBoundingClientRect();
      const bRect = document
        .getElementById('msc-shadow-host')!
        .shadowRoot!.querySelector('button[data-msc-badge="true"]')!
        .getBoundingClientRect();
      return {
        taTop: taRect.top,
        taRight: taRect.right,
        bBottom: bRect.bottom,
        bRight: bRect.right,
      };
    });
    expect(compactGeom.bBottom).toBeLessThanOrEqual(compactGeom.taTop + 2);
    expect(Math.abs(compactGeom.bRight - compactGeom.taRight)).toBeLessThanOrEqual(24);

    // Hover badge -> tooltip must remain inside viewport (left >= 4)
    await badge.hover();
    await page.waitForTimeout(120);
    const tooltipLeft = await page.evaluate(() => {
      const host = document.getElementById('msc-shadow-host')!;
      const tip = host.shadowRoot!.querySelector('.msc-animate-in');
      return tip ? tip.getBoundingClientRect().left : -999;
    });
    expect(tooltipLeft).toBeGreaterThanOrEqual(4);

    // 2. Fullscreen lightbox modal covering the field -> badge must hide instead of floating over the photo
    await page.evaluate(() => {
      const modal = document.createElement('div');
      modal.id = 'test-lightbox';
      modal.style.cssText = 'position:fixed; inset:0; z-index:99999; background:rgba(0,0,0,0.85);';
      document.body.appendChild(modal);
    });
    await page.locator('#test-lightbox').click();
    await expect(badge).toHaveCount(0, { timeout: 5_000 });

    // Remove lightbox and test CKEditor-5-style beforeinput(targetRanges) editor
    await page.evaluate(() => {
      document.getElementById('test-lightbox')?.remove();
      const ce = document.createElement('div');
      ce.id = 'ce-ckeditor-sim';
      ce.contentEditable = 'true';
      ce.style.cssText = 'position:fixed; left:300px; top:120px; width:400px; height:120px; border:1px solid #ccc; padding:8px;';
      ce.innerHTML = '<p>Уточните пожалуйста, сохранился ли чек за ошыбка сегодня.</p>';
      // Simulate CKEditor 5 / HelpDeskEddy: cancel execCommand beforeinput if no targetRanges, handle insertText with targetRanges
      ce.addEventListener('beforeinput', (ev) => {
        const ie = ev as InputEvent;
        const ranges = typeof ie.getTargetRanges === 'function' ? ie.getTargetRanges() : [];
        if (ie.inputType === 'insertText' && ie.data && ranges.length > 0) {
          ev.preventDefault();
          const sr = ranges[0];
          const r = document.createRange();
          r.setStart(sr.startContainer, sr.startOffset);
          r.setEnd(sr.endContainer, sr.endOffset);
          r.deleteContents();
          r.insertNode(document.createTextNode(ie.data));
          ce.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
      document.body.appendChild(ce);
    });

    const ck = page.locator('#ce-ckeditor-sim');
    await ck.click();
    await ck.dispatchEvent('input');
    // Both the missing comma and the typo are actionable. Applying the first
    // through targetRanges must preserve the second at its shifted position.
    await expect(badge).toHaveText('2', { timeout: 10_000 });
    await badge.click();
    await page.getByRole('button', { name: 'Уточните, пожалуйста,', exact: true }).click();
    await expect(ck).toHaveText('Уточните, пожалуйста, сохранился ли чек за ошыбка сегодня.');
    await page.getByRole('button', { name: 'Закрыть панель' }).click();
    await expect(badge).toContainText('1', { timeout: 10_000 });
    await badge.click();
    const fixAllBtn = page.locator('#msc-shadow-host button', { hasText: 'Исправить всё' });
    await expect(fixAllBtn).toBeVisible({ timeout: 5_000 });
    await fixAllBtn.click();
    await expect(ck).toContainText('ошибка', { timeout: 5_000 });

    // 3. Strict MAIN-world CKEditor 5 mock: blocks execCommand/beforeinput AND reverts raw DOM edits,
    //    allowing updates ONLY via `el.ckeditorInstance.model.change(...)` from content-bridge.js (world: MAIN)!
    await page.evaluate(() => {
      document.getElementById('ce-ckeditor-sim')?.remove();
      const ce = document.createElement('div');
      ce.id = 'ce-ck5-main';
      ce.contentEditable = 'true';
      ce.style.cssText = 'position:fixed; left:300px; top:120px; width:400px; height:120px; border:1px solid #ccc; padding:8px;';
      let modelText = 'Ошыбка в ответе.';
      ce.innerHTML = `<p>${modelText}</p>`;
      // Block native beforeinput so execCommand cannot mutate model
      ce.addEventListener('beforeinput', (ev) => ev.preventDefault());
      // Revert any unsanctioned direct DOM edits on next frame (like CKEditor 5 MutationObserver)
      const mo = new MutationObserver(() => {
        if ((ce.textContent ?? '') !== modelText) {
          ce.innerHTML = `<p>${modelText}</p>`;
        }
      });
      mo.observe(ce, { childList: true, subtree: true, characterData: true });
      // Expose official CKEditor 5 instance on the DOM node in MAIN world
      (ce as unknown as Record<string, unknown>).ckeditorInstance = {
        editing: {
          view: {
            focus: () => ce.focus(),
            domConverter: {
              domRangeToView: (domRange: Range) => ({
                start: domRange.startOffset,
                end: domRange.endOffset,
              }),
            },
          },
          mapper: {
            toModelRange: (vr: { start: number; end: number }) => vr,
          },
        },
        model: {
          document: { selection: { start: 0, end: 6 } },
          change: (cb: (writer: { createText: (t: string) => string }) => void) => {
            cb({ createText: (t: string) => t });
          },
          insertContent: (text: string, range: { start: number; end: number }) => {
            modelText = modelText.slice(0, range.start) + text + modelText.slice(range.end);
            ce.innerHTML = `<p>${modelText}</p>`;
          },
        },
      };
      document.body.appendChild(ce);
    });

    const ck5 = page.locator('#ce-ck5-main');
    await ck5.click();
    await ck5.dispatchEvent('input');
    await expect(badge).toContainText('1', { timeout: 10_000 });
    await badge.click();
    await expect(fixAllBtn).toBeVisible({ timeout: 5_000 });
    await fixAllBtn.click();
    await page.waitForTimeout(150);
    await expect(ck5).toContainText('Ошибка в ответе.', { timeout: 5_000 });

    expect(errors).toEqual([]);
    await page.close();
  });
});
