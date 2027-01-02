import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';

const extension = process.env.MSC_TEST_EXTENSION || path.resolve('dist');
let context: BrowserContext;
let page: Page;

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  if (!context.serviceWorkers().length) await context.waitForEvent('serviceworker');
  await context.route('http://127.0.0.1/editor', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><html lang="ru"><meta charset="utf-8">
      <style>textarea, input, div[contenteditable] {display:block;width:500px;min-height:60px;margin:60px}</style>
      <textarea></textarea><input type="text"><div id="rich" contenteditable="true">Текст.</div></html>`,
  }));
});
test.beforeEach(async () => {
  page = await context.newPage();
  await page.goto('http://127.0.0.1/editor');
});
test.afterEach(async () => { await page?.close(); });
test.afterAll(async () => { await context?.close(); });

const badge = () => page.locator('#msc-shadow-host [data-msc-badge="true"]');
const fix = () => page.locator('#msc-shadow-host button', { hasText: 'Исправить всё' });
const undo = () => page.locator('#msc-shadow-host [role="status"] button', { hasText: 'Отменить' });

async function openIssues() {
  await expect(badge()).toContainText(/[1-9]/, { timeout: 10_000 });
  await badge().click();
  await expect(fix()).toBeVisible();
}

test('Одна транзакция на пакет, сохраняет обратное выделение и восстанавливает его при отмене', async () => {
  const ta = page.locator('textarea');
  const before = 'Наш програмист уверен. Это ошыбка в письме.';
  await ta.fill(before);
  await openIssues();
  await ta.evaluate((el: HTMLTextAreaElement) => {
    el.setSelectionRange(el.value.indexOf('в письме'), el.value.length, 'backward');
    el.dataset.inputs = '0';
    el.addEventListener('input', () => { el.dataset.inputs = String(Number(el.dataset.inputs) + 1); });
  });
  const selection = () => ta.evaluate((el: HTMLTextAreaElement) =>
    [el.value.slice(el.selectionStart, el.selectionEnd), el.selectionDirection]);
  await fix().click();
  await expect(ta).toHaveValue('Наш программист уверен. Это ошибка в письме.');
  await expect(ta).toHaveAttribute('data-inputs', '1');
  expect(await selection()).toEqual(['в письме.', 'backward']);
  await undo().click();
  await expect(ta).toHaveValue(before);
  expect(await selection()).toEqual(['в письме.', 'backward']);
});

test('Отмена никогда не затирает текст, введённый вслед за исправлением', async () => {
  const ta = page.locator('textarea');
  await ta.fill('Ошыбка.');
  await openIssues();
  await fix().click();
  await expect(ta).toHaveValue('Ошибка.');
  await ta.press('End');
  await page.keyboard.insertText(' Мой ответ.');
  await undo().click();
  await expect(ta).toHaveValue('Ошибка. Мой ответ.');
  await expect(page.locator('#msc-shadow-host')).toContainText('Не удалось отменить');
});

test('Старая диагностика не применяется, если скрипт страницы подменил контекст без input', async () => {
  const ta = page.locator('textarea');
  await ta.fill('Это ошыбка.');
  await openIssues();
  await ta.evaluate((el: HTMLTextAreaElement) => { el.value = 'Это ошыбка в другом тексте.'; });
  await fix().click();
  await expect(ta).toHaveValue('Это ошыбка в другом тексте.');
});

test('Динамический rich text перепроверяется без input и сохраняет разметку и курсор', async () => {
  const rich = page.locator('#rich');
  await rich.click();
  await expect(badge()).toBeVisible();
  await rich.evaluate(el => {
    el.innerHTML = '<p>Здесь <strong>ошы</strong>бка и <a href="#x">ссылка</a>.</p>';
    window.getSelection()!.collapse(el.querySelector('a')!.firstChild!, 2);
  });
  await openIssues();
  await fix().click();
  await expect(rich.locator('strong')).toHaveText('оши');
  await expect(rich.locator('a')).toHaveAttribute('href', '#x');
  const caret = () => page.evaluate(() => {
    const sel = getSelection()!;
    return [sel.anchorNode?.textContent, sel.anchorOffset];
  });
  expect(await caret()).toEqual(['ссылка', 2]);
  await undo().click();
  await expect(rich.locator('strong')).toHaveText('ошы');
  expect(await caret()).toEqual(['ссылка', 2]);
});

test('Поле, ставшее паролем, отсоединяется вместе с ожидающими проверками', async () => {
  const input = page.locator('input');
  await input.fill('Ошыбка.');
  await expect(badge()).toContainText('1', { timeout: 10_000 });
  await input.evaluate((el: HTMLInputElement) => { el.type = 'password'; });
  await expect(badge()).toHaveCount(0);
  await expect(input).not.toHaveAttribute('spellcheck', 'false');
});

test('Отказ beforeinput останавливает замену и не вызывает принудительный обход', async () => {
  for (const field of [page.locator('textarea'), page.locator('#rich')]) {
    await field.fill('Ошыбка.');
    await openIssues();
    await field.evaluate(el => el.addEventListener('beforeinput', ev => ev.preventDefault()));
    await fix().click();
    await expect(page.locator('#msc-shadow-host')).toContainText('Редактор отклонил правку');
    expect(await field.evaluate(el => el instanceof HTMLTextAreaElement ? el.value : el.textContent))
      .toBe('Ошыбка.');
  }
});

test('Синтетические клики страницы и события клавиатуры не подтверждают изменения', async () => {
  const ta = page.locator('textarea');
  await ta.fill('ghbdtn');
  await openIssues();
  await fix().evaluate((el: HTMLButtonElement) => el.click());
  await ta.dispatchEvent('keydown', { key: 'l', code: 'KeyL', altKey: true });
  await expect(ta).toHaveValue('ghbdtn');
  await fix().click();
  await expect(ta).toHaveValue(/привет/i);
});

test('При смене поля уведомление отмены закрывается и не затрагивает другой черновик', async () => {
  const a = page.locator('textarea');
  const b = page.locator('input');
  await a.fill('Ошыбка.');
  await openIssues();
  await fix().click();
  await expect(undo()).toBeVisible();
  await b.fill('Другой текст.');
  await expect(undo()).toHaveCount(0);
  await expect(a).toHaveValue('Ошибка.');
  await expect(b).toHaveValue('Другой текст.');
});

test('Боковая панель сбрасывает старые предложения и защищает новый ввод при отмене', async () => {
  const worker = context.serviceWorkers()[0];
  await page.goto(new URL('/popup.html?panel=1', worker.url()).href);
  const input = page.locator('#msc-quick-check-input');
  const offline = page.getByRole('button', { name: 'Проверить офлайн', exact: true });
  const accept = page.getByRole('button', { name: 'Принять все' });
  const back = page.getByRole('button', { name: 'Назад', exact: true });
  await input.fill('Ошыбка в письме.');
  await offline.click();
  await expect(accept).toBeVisible();
  await expect(input).toHaveValue('Ошыбка в письме.');
  await input.fill('Другой текст.');
  await expect(accept).toHaveCount(0);
  await input.fill('Ошыбка в ответе.');
  await offline.click();
  await accept.click();
  await expect(input).toHaveValue('Ошибка в ответе.');
  await back.click();
  await expect(input).toHaveValue('Ошыбка в ответе.');
  await offline.click();
  await accept.click();
  await input.fill('Новый черновик.');
  await expect(back).toHaveCount(0);
  await expect(input).toHaveValue('Новый черновик.');
});

test('Игнорирует служебные поля маршрута/поиска/автодополнения и закрывает панель «Синонимы» при уходе фокуса', async () => {
  const worker = context.serviceWorkers()[0];
  const opts = await context.newPage();
  await opts.goto(new URL('/options.html', worker.url()).href);
  await opts.evaluate(() => chrome.storage.local.set({
    msc_settings: { enableSelectionToolbar: true, offlineOnly: true },
  }));
  await opts.close();

  await context.route('http://127.0.0.1/travel-and-selection', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><html lang="ru"><meta charset="utf-8">
      <style>input, textarea, button {display:block;width:360px;height:40px;margin:24px}</style>
      <input id="origin" type="text" placeholder="Откуда" data-test-id="origin-input" />
      <input id="region" type="text" aria-autocomplete="list" placeholder="Город, адрес, метро" />
      <input id="subject" type="text" placeholder="Тема обращения" />
      <button id="date-btn" type="button">Когда</button>
    </html>`,
  }));

  await page.goto('http://127.0.0.1/travel-and-selection');

  // Travel & region autocomplete inputs must NOT mount the MakeSenseCheck badge
  await page.locator('#origin').fill('Ошыбка');
  await page.waitForTimeout(350);
  await expect(badge()).toHaveCount(0);

  await page.locator('#region').fill('Ошыбка');
  await page.waitForTimeout(350);
  await expect(badge()).toHaveCount(0);

  // Negative control: normal text input DOES attach and checks spelling
  const subject = page.locator('#subject');
  await subject.fill('Отличный ошыбка ответ');
  await expect(badge()).toContainText('1', { timeout: 10_000 });

  // Open SelectionToolbar ("Синонимы") on a selected word, then click another control -> pill MUST close
  await page.evaluate(() => {
    const el = document.getElementById('subject') as HTMLInputElement;
    el.focus();
    el.setSelectionRange(0, 8);
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  const synBtn = page.locator('#msc-shadow-host button', { hasText: 'Синонимы' });
  await expect(synBtn).toBeVisible({ timeout: 5_000 });

  await page.locator('#date-btn').click();
  await expect(synBtn).toHaveCount(0);
});

test('Хелпдеск-редактор с &nbsp; вокруг эмодзи и разбитыми текстовыми узлами принимает правку и отмену без отказа', async () => {
  const rich = page.locator('#rich');
  await rich.click();
  await expect(badge()).toBeVisible();

  // Simulate helpdesk WYSIWYG DOM: split adjacent text nodes + &nbsp; before emoji + beforeinput normalizing spaces to &nbsp;
  await rich.evaluate((el) => {
    el.innerHTML = '';
    const p1 = document.createElement('p');
    p1.appendChild(document.createTextNode('Мы проверили '));
    p1.appendChild(document.createTextNode('ошыбка'));
    p1.appendChild(document.createTextNode('\u00A0💙'));
    const p2 = document.createElement('p');
    p2.textContent = 'Продолжим традицию в новом году.';
    el.appendChild(p1);
    el.appendChild(p2);

    el.addEventListener('input', () => {
      // Simulate Froala/CKEditor turning spaces next to emoji into &nbsp;
      for (const node of Array.from(p1.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE && node.nodeValue) {
          node.nodeValue = node.nodeValue.replace(/ 💙/g, '\u00A0💙');
        }
      }
    });
  });

  await openIssues();
  await fix().click();
  await expect(page.locator('#msc-shadow-host')).not.toContainText('Редактор отклонил правку');
  await expect(rich).toContainText('Мы проверили ошибка');
  await expect(rich).toContainText('💙');

  await undo().click();
  await expect(rich).toContainText('Мы проверили ошыбка');
});

test('Работает в открытом Shadow DOM, srcdoc-iframe и на тёмном oklch-фоне, не грузит UI на type=search и не перекрывает верхнюю строку', async () => {
  await context.route('http://127.0.0.1/field-audit-regressions', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><html lang="ru"><meta charset="utf-8">
      <style>
        body { margin: 0; font-family: sans-serif; background: #fff; }
        #sticky { position: fixed; top: 8px; left: 20px; width: 320px; height: 48px; }
        #search { display: block; margin: 90px 20px 16px; width: 300px; height: 36px; }
        .oklch-dark { background: oklch(0.18 0.01 260); padding: 16px; margin: 16px 20px; }
        .oklch-dark textarea { background: transparent; color: #f5f5f5; width: 360px; height: 60px; }
        #shadow-wrap { margin: 16px 20px; }
        iframe { display: block; margin: 16px 20px; width: 460px; height: 140px; border: 1px solid #999; }
      </style>
      <textarea id="sticky"></textarea>
      <input id="search" type="search" placeholder="Поиск" />
      <div class="oklch-dark"><textarea id="oklch-ta"></textarea></div>
      <div id="shadow-wrap"></div>
      <iframe id="srcdoc-ed" srcdoc="<!doctype html><html lang='ru'><body contenteditable='true' style='margin:8px;min-height:90px'>Мы проверили ошыбка в заявке.</body></html>"></iframe>
      <script>
        const sr = document.getElementById('shadow-wrap').attachShadow({ mode: 'open' });
        sr.innerHTML = '<style>textarea{width:360px;height:60px;display:block}</style><textarea id="s-ta"></textarea>';
      </script>
    </html>`,
  }));

  // 1. <input type="search"> must NOT even mount #msc-shadow-host
  await page.goto('http://127.0.0.1/field-audit-regressions');
  await page.locator('#search').fill('Ошыбка');
  await page.waitForTimeout(350);
  await expect(page.locator('#msc-shadow-host')).toHaveCount(0);

  // 2. Open Shadow DOM <textarea> mounts badge, fixes typo, and supports Undo
  const sTa = page.locator('#shadow-wrap >> #s-ta');
  await sTa.fill('Это ошыбка.');
  await openIssues();
  await fix().click();
  await expect(sTa).toHaveValue('Это ошибка.');
  await undo().click();
  await expect(sTa).toHaveValue('Это ошыбка.');

  // 3. oklch() dark surface switches overlay into dark theme
  const oklchTa = page.locator('#oklch-ta');
  await oklchTa.fill('Это ошыбка.');
  await expect(badge()).toContainText('1', { timeout: 10_000 });
  const isDark = await page.evaluate(() =>
    document.getElementById('msc-shadow-host')?.shadowRoot?.querySelector('.msc-root')?.classList.contains('dark')
  );
  expect(isDark).toBe(true);

  // 4. Sticky field near top edge (top: 8px) flips badge BELOW field instead of covering line 1
  const sticky = page.locator('#sticky');
  await sticky.fill('Это ошыбка.');
  await expect(badge()).toContainText('1', { timeout: 10_000 });
  const overlap = await page.evaluate(() => {
    const f = document.getElementById('sticky')!.getBoundingClientRect();
    const b = document.getElementById('msc-shadow-host')!.shadowRoot!.querySelector('[data-msc-badge]')!.getBoundingClientRect();
    return { badgeTop: b.top, fieldBottom: f.bottom };
  });
  expect(overlap.badgeTop).toBeGreaterThanOrEqual(overlap.fieldBottom);

  // 5. srcdoc <iframe> WYSIWYG editor mounts badge and applies replacement
  const frame = page.frameLocator('#srcdoc-ed');
  const frameBody = frame.locator('body');
  await frameBody.click();
  await frameBody.dispatchEvent('input');
  const frameBadge = frame.locator('#msc-shadow-host [data-msc-badge="true"]');
  await expect(frameBadge).toContainText('1', { timeout: 10_000 });
  await frameBadge.click();
  await frame.locator('#msc-shadow-host button', { hasText: 'Исправить всё' }).click();
  await expect(frameBody).toContainText('Мы проверили ошибка в заявке.');
});
