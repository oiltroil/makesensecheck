import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const HARNESS_ENTRY = path.resolve(__dirname, 'fixtures/real-editors-harness.tsx');

// Minimal valid 1-page PDF for testing extension dormancy on browser PDF viewer
const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n' +
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n' +
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n' +
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >> endobj\n' +
    'xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n' +
    'trailer << /Size 4 /Root 1 0 R >>\nstartxref\n183\n%%EOF\n',
  'ascii'
);

const HARNESS_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>MakeSenseCheck Real Editors E2E</title>
  <style>
    body { font-family: sans-serif; padding: 28px; background: #f8fafc; color: #0f172a; }
    section { margin-bottom: 28px; }
    h2 { font-size: 14px; margin: 0 0 6px; color: #475569; }
    .editor-box, .ck-editor__editable {
      display: block;
      width: 560px;
      min-height: 76px;
      padding: 12px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      font-size: 15px;
      line-height: 1.5;
      outline: none;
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
  <section><h2>TipTap / ProseMirror</h2><div id="host-tiptap"></div></section>
  <section><h2>TipTap / YouGile @-mention</h2><div id="host-tiptap-yougile"></div></section>
  <section><h2>Lexical</h2><div id="editor-lexical" class="editor-box" contenteditable="true"></div></section>
  <section><h2>Quill 2</h2><div id="host-quill"></div></section>
  <section><h2>CKEditor 5</h2><div id="host-ckeditor5"></div></section>
  <section><h2>Slate</h2><div id="host-slate"></div></section>
  <section>
    <h2>UseDesk multi-inline-tag</h2>
    <div id="editor-usedesk" class="editor-box" contenteditable="true"><p>Действуем <b>согласно</b> <i>приказа</i> и нашли <b>ошы</b><i>бка</i> в тикете.</p></div>
  </section>
  <section>
    <h2>Pachca ZWSP + mention</h2>
    <div id="editor-pachca" class="editor-box" contenteditable="true"><p><span class="mention" contenteditable="false">@Ольга</span><span>&#8203;</span><span>, </span><span>мы проверили ош&#8203;ыбка сегодня.</span></p></div>
  </section>
  <script src="/bundle.js"></script>
</body>
</html>`;

let server: http.Server;
let baseUrl = '';
let context: BrowserContext;
let bundleJs = '';

async function openHarnessPage(): Promise<Page> {
  const page = await context.newPage();
  await page.goto(baseUrl);
  await page.waitForFunction(
    () => Boolean((window as any).__REAL_EDITORS_READY__ || (window as any).__REAL_EDITORS_ERROR__),
    null,
    { timeout: 15_000 }
  );
  const initErr = await page.evaluate(() => (window as any).__REAL_EDITORS_ERROR__);
  if (initErr) throw new Error(`Harness failed to mount editors: ${initErr}`);
  return page;
}

async function applyFixAllInEditor(page: Page, selector: string, expectedCountPattern = /[1-9]/): Promise<void> {
  const ed = page.locator(selector);
  await ed.scrollIntoViewIfNeeded();
  await ed.click();
  await ed.dispatchEvent('input');

  const badge = page.locator('#msc-shadow-host [data-msc-badge="true"]');
  await expect(badge).toContainText(expectedCountPattern, { timeout: 10_000 });
  await badge.click();

  const fixAll = page.locator('#msc-shadow-host button', { hasText: 'Исправить всё' });
  await expect(fixAll).toBeVisible({ timeout: 5_000 });
  await fixAll.click();
}

async function clickUndoToast(page: Page): Promise<void> {
  const undoBtn = page.locator('#msc-shadow-host [role="status"] button', { hasText: 'Отменить' });
  await expect(undoBtn).toBeVisible({ timeout: 5_000 });
  await undoBtn.click();
}

test.beforeAll(async () => {
  const built = await build({
    absWorkingDir: ROOT_DIR,
    entryPoints: [HARNESS_ENTRY],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.css': 'empty', '.svg': 'text' },
  });
  bundleJs = built.outputFiles[0].text;

  server = http.createServer((req, res) => {
    if (req.url === '/bundle.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(bundleJs);
      return;
    }
    if (req.url === '/sample.pdf') {
      res.writeHead(200, { 'Content-Type': 'application/pdf' });
      res.end(MINIMAL_PDF);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HARNESS_HTML);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind real-editors server');
  baseUrl = `http://127.0.0.1:${addr.port}/`;

  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
    ],
  });

  if (!context.serviceWorkers().length) {
    await context.waitForEvent('serviceworker', { timeout: 15_000 });
  }
});

test.afterAll(async () => {
  await context?.close();
  await new Promise<void>((resolve) => server?.close(() => resolve()));
});

test.describe('MakeSenseCheck E2E: реальные npm-сборки редакторов', () => {
  test('ProseMirror / TipTap: правит опечатку в <strong> и вставляет запятую в модели документа + отмена', async () => {
    const page = await openHarnessPage();
    await applyFixAllInEditor(page, '#editor-tiptap', '2');

    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.tiptap.getText()))
      .toBe('Мы проверили ошибка и знаем, что всё готово.');

    const htmlAfter = await page.evaluate(() => (window as any).__REAL_EDITORS__.tiptap.getHTML());
    expect(htmlAfter).toContain('<strong>ошибка</strong>');

    await clickUndoToast(page);
    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.tiptap.getText()))
      .toBe('Мы проверили ошыбка и знаем что всё готово.');

    await page.close();
  });

  test('YouGile-сценарий (TipTap + атомный @-mention): сохраняет узел @Никита и <strong> при правке и отмене', async () => {
    const page = await openHarnessPage();
    await applyFixAllInEditor(page, '#editor-tiptap-yougile', '1');

    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.tiptapYougile.getHTML()))
      .toContain('<strong>ошибка</strong>');

    const json = await page.evaluate(() => (window as any).__REAL_EDITORS__.tiptapYougile.getJSON());
    const serialized = JSON.stringify(json);
    expect(serialized).toContain('"type":"mention"');
    expect(serialized).toContain('@Никита');
    expect(serialized).toContain('ошибка');
    expect(serialized).not.toContain('ошыбка');

    await clickUndoToast(page);
    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.tiptapYougile.getHTML()))
      .toContain('<strong>ошыбка</strong>');
    await page.close();
  });

  test('Lexical: обновляет EditorState, сохраняет bold-форматирование и корректно откатывает правку', async () => {
    const page = await openHarnessPage();
    await applyFixAllInEditor(page, '#editor-lexical', '2');

    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.lexical.getText()))
      .toBe('Мы проверили ошибка и знаем, что всё готово.');

    const leaves = await page.evaluate(() => (window as any).__REAL_EDITORS__.lexical.getLeaves());
    expect(leaves.some((l: { text: string; format: number }) => l.text === 'ошибка' && (l.format & 1) === 1)).toBe(true);

    await clickUndoToast(page);
    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.lexical.getText()))
      .toBe('Мы проверили ошыбка и знаем что всё готово.');

    await page.close();
  });

  test('Quill 2: правит опечатку и управление через <b> + <i> в Delta-модели с сохранением атрибутов + отмена', async () => {
    const page = await openHarnessPage();
    await applyFixAllInEditor(page, '#editor-quill', '2');

    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.quill.getText().trim()))
      .toBe('Мы проверили ошибка согласно приказу.');

    const ops = await page.evaluate(() => (window as any).__REAL_EDITORS__.quill.getOps());
    expect(ops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ insert: 'ошибка', attributes: expect.objectContaining({ bold: true }) }),
        expect.objectContaining({ insert: 'согласно', attributes: expect.objectContaining({ bold: true }) }),
        expect.objectContaining({ insert: 'приказу', attributes: expect.objectContaining({ italic: true }) }),
      ])
    );

    await clickUndoToast(page);
    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.quill.getText().trim()))
      .toBe('Мы проверили ошыбка согласно приказа.');

    await page.close();
  });

  test('CKEditor 5: обновляет внутреннюю модель (getData), сохраняет <strong> и поддерживает отмену', async () => {
    const page = await openHarnessPage();
    await applyFixAllInEditor(page, '.ck-editor__editable', '2');

    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.ckeditor5.getData()))
      .toBe('<p>Мы проверили <strong>ошибка</strong> и знаем, что всё готово.</p>');

    await clickUndoToast(page);
    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.ckeditor5.getData()))
      .toBe('<p>Мы проверили <strong>ошыбка</strong> и знаем что всё готово.</p>');

    await page.close();
  });

  test('Slate: обновляет React-модель editor.children, сохраняет bold leaf и поддерживает отмену', async () => {
    const page = await openHarnessPage();
    await applyFixAllInEditor(page, '#editor-slate', '2');

    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.slate.getText()))
      .toBe('Мы проверили ошибка и знаем, что всё готово.');

    const children = await page.evaluate(() => (window as any).__REAL_EDITORS__.slate.getChildren());
    expect(JSON.stringify(children)).toContain('"text":"ошибка","bold":true');

    await clickUndoToast(page);
    await expect
      .poll(() => page.evaluate(() => (window as any).__REAL_EDITORS__.slate.getText()))
      .toBe('Мы проверили ошыбка и знаем что всё готово.');

    await page.close();
  });

  test('UseDesk (фразы через несколько инлайн-тегов <b>/<i>) и Pachca (\\u200B + @-mention): сохраняют разметку', async () => {
    const page = await openHarnessPage();

    // UseDesk: "согласно" in <b>, "приказа" in <i>, "ошы" in <b>, "бка" in <i>
    await applyFixAllInEditor(page, '#editor-usedesk', '2');
    const usedesk = page.locator('#editor-usedesk');
    await expect(usedesk).toHaveText('Действуем согласно приказу и нашли ошибка в тикете.');
    await expect(usedesk.locator('b').first()).toHaveText('согласно');
    await expect(usedesk.locator('i').first()).toHaveText('приказу');
    await expect(usedesk.locator('b').nth(1)).toHaveText('оши');
    await expect(usedesk.locator('i').nth(1)).toHaveText('бка');

    // Pachca: ZWSP inside word + adjacent @-mention chip
    await applyFixAllInEditor(page, '#editor-pachca', '1');
    const pachca = page.locator('#editor-pachca');
    await expect(pachca.locator('.mention')).toHaveText('@Ольга');
    const cleaned = await pachca.evaluate((el) => (el.textContent ?? '').replace(/\u200B/g, ''));
    expect(cleaned).toBe('@Ольга, мы проверили ошибка сегодня.');

    await page.close();
  });

  test('Служебные страницы (chrome://version и PDF): расширение не монтирует UI и не бросает ошибок', async () => {
    const errors: string[] = [];

    const chromePage = await context.newPage();
    chromePage.on('pageerror', (e) => errors.push(`chrome pageerror: ${e.message}`));
    await chromePage.goto('chrome://version');
    await chromePage.waitForTimeout(300);
    await expect(chromePage.locator('#msc-shadow-host')).toHaveCount(0);
    await chromePage.close();

    const pdfPage = await context.newPage();
    pdfPage.on('pageerror', (e) => errors.push(`pdf pageerror: ${e.message}`));
    await pdfPage.goto(`${baseUrl}sample.pdf`);
    await pdfPage.waitForTimeout(400);
    await expect(pdfPage.locator('#msc-shadow-host')).toHaveCount(0);
    await pdfPage.close();

    expect(errors).toEqual([]);
  });
});
