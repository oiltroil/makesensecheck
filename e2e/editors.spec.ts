import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');

const TEST_PAGE_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>MakeSenseCheck E2E Test Harness</title>
  <style>
    body { font-family: sans-serif; padding: 32px; background: #f8fafc; color: #0f172a; }
    textarea, [contenteditable="true"] {
      display: block;
      width: 560px;
      min-height: 90px;
      padding: 12px;
      margin-bottom: 24px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      font-size: 15px;
      line-height: 1.5;
    }
    .mention {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 4px;
      background: #e0f2fe;
      color: #0369a1;
      user-select: none;
    }
  </style>
</head>
<body>
  <textarea id="ta" placeholder="Введите текст"></textarea>

  <div id="ce-mention" contenteditable="true"><span contenteditable="false" class="mention">@Никита</span>, привет! Мы проверили ошыбка в заказе.</div>

  <div id="ce-zwsp" contenteditable="true"><p><span>Привет</span><span>&#8203;</span><span>, </span><span>мы проверили ошыбка</span><span>&#8203;</span><span> сегодня.</span></p></div>

  <div id="ce-zwsp-inside" contenteditable="true"><p>Мы проверили ош&#8203;ыбка сегодня.</p></div>

  <div id="ce-pm" contenteditable="true"><p>Привет как дела?</p></div>
</body>
</html>`;

let server: http.Server;
let baseUrl = '';
let context: BrowserContext;
let extensionId = '';

test.beforeAll(async () => {
  server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(TEST_PAGE_HTML);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to start E2E fixture server');
  }
  baseUrl = `http://127.0.0.1:${addr.port}/`;

  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
    ],
  });

  // Wait for MV3 Service Worker to register so we can read the extension ID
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

test.describe('MakeSenseCheck Chromium E2E: редакторы и UI расширения', () => {
  test('textarea: лениво подгружает content-ui.js по фокусу, находит опечатку, применяет «Исправить всё» и откатывает через «Отменить»', async () => {
    const page = await context.newPage();
    await page.goto(baseUrl);

    // Before focusing any editable field, Shadow DOM UI must NOT be mounted (zero React overhead)
    await expect(page.locator('#msc-shadow-host')).toHaveCount(0);

    const ta = page.locator('#ta');
    await ta.click();
    await ta.fill('Мы проверили ошыбка в заказе.');

    // Wait for floating badge inside Shadow DOM to report 1 issue
    const badge = page.locator('#msc-shadow-host button').filter({ hasText: '1' }).first();
    await expect(badge).toBeVisible({ timeout: 10_000 });

    await badge.click();
    const fixAllBtn = page.locator('#msc-shadow-host button', { hasText: 'Исправить всё' });
    await expect(fixAllBtn).toBeVisible({ timeout: 5_000 });
    await fixAllBtn.click();

    await expect(ta).toHaveValue('Мы проверили ошибка в заказе.', { timeout: 5_000 });

    // Click 1-click Undo button in Toast
    const undoBtn = page.locator('#msc-shadow-host button', { hasText: 'Отменить' });
    await expect(undoBtn).toBeVisible({ timeout: 5_000 });
    await undoBtn.click();

    await expect(ta).toHaveValue('Мы проверили ошыбка в заказе.', { timeout: 5_000 });
    await page.close();
  });

  test('contenteditable с @-чипом: не трогает contenteditable="false" и точно чинит слово рядом', async () => {
    const page = await context.newPage();
    await page.goto(baseUrl);

    const ce = page.locator('#ce-mention');
    await ce.click();
    await ce.dispatchEvent('input');

    const badge = page.locator('#msc-shadow-host button').filter({ hasText: '1' }).first();
    await expect(badge).toBeVisible({ timeout: 10_000 });

    await badge.click();
    const fixAllBtn = page.locator('#msc-shadow-host button', { hasText: 'Исправить всё' });
    await expect(fixAllBtn).toBeVisible({ timeout: 5_000 });
    await fixAllBtn.click();

    // Mention chip must remain completely intact while "ошыбка" -> "ошибка"
    await expect(ce.locator('span.mention')).toHaveText('@Никита');
    await expect(ce).toContainText('ошибка в заказе.');
    await expect(ce).not.toContainText('ошыбка');
    await page.close();
  });

  test('contenteditable с невидимыми \\u200B (стиль ProseMirror/Pachca): точная замена без порчи соседних слов', async () => {
    const page = await context.newPage();
    await page.goto(baseUrl);

    const ce = page.locator('#ce-zwsp');
    await ce.click();
    await ce.dispatchEvent('input');

    const badge = page.locator('#msc-shadow-host button').filter({ hasText: '1' }).first();
    await expect(badge).toBeVisible({ timeout: 10_000 });

    await badge.click();
    const fixAllBtn = page.locator('#msc-shadow-host button', { hasText: 'Исправить всё' });
    await expect(fixAllBtn).toBeVisible({ timeout: 5_000 });
    await fixAllBtn.click();

    const cleanedText = await ce.evaluate((el) => (el.textContent ?? '').replace(/\u200B/g, ''));
    expect(cleanedText).toBe('Привет, мы проверили ошибка сегодня.');
    await page.close();
  });

  test('contenteditable с невидимым \\u200B внутри самого слова не срывает замену', async () => {
    const page = await context.newPage();
    await page.goto(baseUrl);

    const ce = page.locator('#ce-zwsp-inside');
    await ce.click();
    await ce.dispatchEvent('input');

    const badge = page.locator('#msc-shadow-host button').filter({ hasText: '1' }).first();
    await expect(badge).toBeVisible({ timeout: 10_000 });

    await badge.click();
    const fixAllBtn = page.locator('#msc-shadow-host button', { hasText: 'Исправить всё' });
    await expect(fixAllBtn).toBeVisible({ timeout: 5_000 });
    await fixAllBtn.click();

    const cleanedText = await ce.evaluate((el) => (el.textContent ?? '').replace(/\u200B/g, ''));
    expect(cleanedText).toBe('Мы проверили ошибка сегодня.');
    await page.close();
  });

  test('ProseMirror-адаптер в MAIN world применяет свёрнутую чистую вставку запятой (domFrom === domTo)', async () => {
    const page = await context.newPage();
    await page.goto(baseUrl);

    const ce = page.locator('#ce-pm');
    await ce.evaluate((el) => {
      const p = el.querySelector('p')!;
      const calls: Array<{ text: string; from: number; to: number }> = [];
      (window as unknown as { __pmCalls?: typeof calls }).__pmCalls = calls;
      const view = {
        focus: () => el.focus(),
        posAtDOM: (_node: Node, offset: number) => offset,
        state: {
          tr: {
            insertText: (text: string, from: number, to: number) => ({ text, from, to }),
          },
        },
        dispatch: (tr: { text: string; from: number; to: number }) => {
          calls.push(tr);
          const cur = p.textContent ?? '';
          p.textContent = cur.slice(0, tr.from) + tr.text + cur.slice(tr.to);
        },
      };
      (el as unknown as { pmViewDesc?: { view: typeof view } }).pmViewDesc = { view };
    });

    await ce.click();
    await ce.dispatchEvent('input');

    const badge = page.locator('#msc-shadow-host button').filter({ hasText: '1' }).first();
    await expect(badge).toBeVisible({ timeout: 10_000 });

    await badge.click();
    const applyCommaBtn = page.locator('#msc-shadow-host button', { hasText: 'Привет, как' });
    await expect(applyCommaBtn).toBeVisible({ timeout: 5_000 });
    await applyCommaBtn.click();

    await expect(ce).toHaveText('Привет, как дела?', { timeout: 5_000 });
    const pmCalls = await page.evaluate(
      () => (window as unknown as { __pmCalls?: Array<{ text: string; from: number; to: number }> }).__pmCalls ?? []
    );
    expect(pmCalls).toEqual([{ text: ',', from: 6, to: 6 }]);
    await page.close();
  });

  test('MV3 Service Worker OpenCorpora синтаксис: согласование падежей и обособление причастного оборота офлайн', async () => {
    const page = await context.newPage();
    await page.goto(baseUrl);

    const ta = page.locator('#ta');
    await ta.click();
    await ta.fill('Мы живём в большой городе. Книга написанная автором лежит на столе.');

    const badge = page.locator('#msc-shadow-host button').filter({ hasText: '2' }).first();
    await expect(badge).toBeVisible({ timeout: 10_000 });

    await badge.click();
    const fixAllBtn = page.locator('#msc-shadow-host button', { hasText: 'Исправить всё' });
    await expect(fixAllBtn).toBeVisible({ timeout: 5_000 });
    await fixAllBtn.click();

    await expect(ta).toHaveValue(
      'Мы живём в большом городе. Книга, написанная автором, лежит на столе.',
      { timeout: 5_000 }
    );
    await page.close();
  });

  test('OptionsApp и PopupApp: переключение режимов, вкладок, тем и свёрнутой «Быстрой проверки» без ошибок в консоли', async () => {
    const consoleErrors: string[] = [];

    // 1. Options page verification
    const optPage = await context.newPage();
    optPage.on('pageerror', (err) => consoleErrors.push(`options pageerror: ${err.message}`));
    optPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`options console: ${msg.text()}`);
    });

    await optPage.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(optPage.getByRole('heading', { name: 'MakeSenseCheck', exact: true })).toBeVisible();

    // Switch AI modes via accessible radiogroup
    await optPage.getByRole('radio', { name: /Только офлайн/ }).click();
    await expect(optPage.getByText('Полностью офлайн-режим активен')).toBeVisible();

    await optPage.getByRole('radio', { name: /Свой OpenAI API/ }).click();
    await expect(optPage.getByLabel(/Адрес API/)).toBeVisible();
    await optPage.locator('#msc-custom-preset').selectOption('DeepSeek');
    await expect(optPage.getByLabel(/Адрес API/)).toHaveValue('https://api.deepseek.com/v1');

    // Switch to Checking tab and expand Editorial accordion
    await optPage.getByRole('button', { name: 'Проверка и стиль', exact: true }).click();
    await expect(optPage.getByRole('heading', { name: 'Основные правила' })).toBeVisible();
    await expect(optPage.getByRole('heading', { name: 'Поведение в редакторах' })).toBeVisible();
    const editorialToggle = optPage.getByRole('button', { name: /Редактура/ });
    await expect(editorialToggle).toHaveAttribute('aria-expanded', 'false');
    await editorialToggle.click();
    await expect(editorialToggle).toHaveAttribute('aria-expanded', 'true');

    // Switch Dictionary and Domains tabs
    await optPage.getByRole('button', { name: /Словарь/ }).click();
    await expect(optPage.getByRole('heading', { name: /Личный словарь/ })).toBeVisible();
    await optPage.getByRole('button', { name: /Сайты/ }).click();
    await expect(optPage.getByRole('heading', { name: /Отключённые сайты/ })).toBeVisible();

    // Toggle dark theme and back to light
    await optPage.getByRole('button', { name: 'Тёмная тема' }).click();
    await expect(optPage.locator('html')).toHaveClass(/dark/);
    await optPage.getByRole('button', { name: 'Светлая тема' }).click();
    await expect(optPage.locator('html')).not.toHaveClass(/dark/);
    await optPage.close();

    // 2. Popup (Quick Check open immediately)
    const popupPage = await context.newPage();
    popupPage.setViewportSize({ width: 390, height: 520 });
    popupPage.on('pageerror', (err) => consoleErrors.push(`popup pageerror: ${err.message}`));
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popupPage.locator('#msc-quick-check-input')).toBeVisible();
    await expect(popupPage.locator('img[data-mood="idle"]')).toHaveJSProperty('naturalWidth', 48);
    await popupPage.close();

    // 3. Side Panel (?panel=1: Quick Check open immediately)
    const panelPage = await context.newPage();
    await panelPage.goto(`chrome-extension://${extensionId}/popup.html?panel=1`);
    await expect(panelPage.locator('#msc-quick-check-input')).toBeVisible();
    await panelPage.close();

    expect(consoleErrors).toEqual([]);
  });
});
