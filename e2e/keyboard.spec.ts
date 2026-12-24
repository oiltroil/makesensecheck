import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';

const extension = process.env.MSC_TEST_EXTENSION || path.resolve('dist');
const original = 'Наш програмист уверен. Это ошыбка в письме.';
const corrected = 'Наш программист уверен. Это ошибка в письме.';
let context: BrowserContext;
let page: Page;

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  if (!context.serviceWorkers().length) await context.waitForEvent('serviceworker');
  await context.route('http://127.0.0.1/keyboard', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><meta charset="utf-8"><textarea style="width:550px;height:95px;margin:100px"></textarea>',
  }));
});

test.beforeEach(async () => { page = await context.newPage(); });
test.afterEach(async () => { await page?.close(); });
test.afterAll(async () => { await context?.close(); });

async function openDraft(text: string) {
  await page.goto('http://127.0.0.1/keyboard');
  const input = page.locator('textarea');
  await input.fill(text);
  const badge = page.locator('#msc-shadow-host [data-msc-badge]');
  await expect(badge).toContainText('2', { timeout: 10_000 });
  await expect(badge.locator('img[data-mood="alert"]')).toHaveJSProperty('naturalWidth', 48);
  return { input, badge };
}

test('Влево от начала открывает последнее замечание, Alt+Enter принимает только показанную замену', async () => {
  const { input } = await openDraft(original);
  await input.press('Alt+ArrowLeft');
  const popup = page.getByRole('dialog', { name: /Замечание 2 из 2/ });
  await expect(popup).toContainText('ошыбка');
  await expect(input).toHaveValue(original);
  await input.press('Alt+Enter');
  await expect(input).toHaveValue('Наш програмист уверен. Это ошибка в письме.');
  await expect(popup).toHaveCount(0);
});

test('Исправление последнего замечания одной категории не скрывает остальные', async () => {
  const { input, badge } = await openDraft('Это ошыбка. Мы сообщили о том что приедем.');
  await badge.click();
  const drawer = page.getByRole('dialog', { name: 'Замечания MakeSenseCheck' });
  await drawer.getByRole('button', { name: 'Пунктуация (1)' }).click();
  await drawer.getByRole('button', { name: 'Исправить выбранные (1)' }).click();
  await expect(input).toHaveValue('Это ошыбка. Мы сообщили о том, что приедем.');
  await expect(drawer.getByRole('button', { name: 'Исправить всё (1)' })).toBeVisible();
  await expect(drawer).toContainText('ошыбка');
  await expect(drawer).not.toContainText('Замечаний нет');
});

test('пакетная правка оставляет совет по стилю открытым до ручного подтверждения', async () => {
  const { input, badge } = await openDraft('Ошыбка в письме. В июле месяце запустим проект.');
  await badge.click();
  const drawer = page.getByRole('dialog', { name: 'Замечания MakeSenseCheck' });
  await drawer.getByRole('button', { name: 'Исправить явные (1)' }).click();
  await expect(input).toHaveValue('Ошибка в письме. В июле месяце запустим проект.');
  await expect(drawer).toContainText('На выбор');
  await expect(drawer.getByRole('button', { name: /Исправить (явные|всё)/ })).toHaveCount(0);
  await drawer.getByRole('button', { name: 'В июле', exact: true }).click();
  await expect(input).toHaveValue('Ошибка в письме. В июле запустим проект.');
});

test('пакет исправляет опечатку и зависимую запятую одной транзакцией', async () => {
  const { input, badge } = await openDraft('Я незнаю что делать.');
  await badge.click();
  await page.getByRole('button', { name: 'Исправить всё (2)' }).click();
  await expect(input).toHaveValue('Я не знаю, что делать.');
  await page.getByRole('button', { name: 'Отменить', exact: true }).click();
  await expect(input).toHaveValue('Я незнаю что делать.');
});

test('Во время композиции и последующего быстрого ввода нельзя принять устаревшие правки', async () => {
  const { input, badge } = await openDraft(original);
  await badge.click();
  const drawer = page.getByRole('dialog', { name: 'Замечания MakeSenseCheck' });
  await input.dispatchEvent('compositionstart');
  await expect(drawer).toHaveAttribute('aria-busy', 'true');
  await expect(drawer).toContainText('Проверяем текст');
  await expect(drawer.getByText('Исправить всё', { exact: false })).toHaveCount(0);
  await input.dispatchEvent('compositionend');
  await input.fill('Это ошыбка.');
  await input.fill('Ещё одна ошыбка.');
  await input.fill(corrected);
  await expect(drawer).toHaveAttribute('aria-busy', 'false');
  await expect(drawer).toContainText('Замечаний нет');
  await expect(badge).toHaveAccessibleName(/Офлайн-проверка завершена/);
  await expect(input).toHaveValue(corrected);
});

async function panel() {
  await page.goto(new URL('/popup.html?panel=1', context.serviceWorkers()[0].url()).href);
  const input = page.locator('#msc-quick-check-input');
  await input.fill(original);
  await input.press('Control+Enter');
  await expect(page.getByRole('button', { name: 'Принять все' })).toBeVisible();
  return input;
}

test('В панели можно перейти к нужному слову, исправить два фрагмента и отменить по одному', async () => {
  const input = await panel();
  const back = page.getByRole('button', { name: 'Назад', exact: true });
  const selected = () => input.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd));
  await input.press('Alt+ArrowLeft');
  expect(await selected()).toBe('ошыбка');
  await input.press('Alt+Enter');
  await expect(input).toHaveValue('Наш програмист уверен. Это ошибка в письме.');
  await page.getByRole('button', { name: 'Показать в тексте: програмист' }).click();
  expect(await selected()).toBe('програмист');
  await input.press('Alt+Enter');
  await expect(input).toHaveValue(corrected);
  await back.click();
  await expect(input).toHaveValue('Наш програмист уверен. Это ошибка в письме.');
  expect(await selected()).toBe('програмист');
  await back.click();
  await expect(input).toHaveValue(original);
  expect(await selected()).toBe('ошыбка');
  await expect(back).toHaveCount(0);
});

test('Пакетная замена в панели сохраняет обратное выделение, ручной ввод очищает историю', async () => {
  const input = await panel();
  await input.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.indexOf('в письме'), el.value.length, 'backward'));
  await page.getByRole('button', { name: 'Принять все' }).click();
  await expect(input).toHaveValue(corrected);
  expect(await input.evaluate((el: HTMLTextAreaElement) =>
    [el.value.slice(el.selectionStart, el.selectionEnd), el.selectionDirection])).toEqual(['в письме.', 'backward']);
  await input.fill('Другой текст.');
  await expect(page.getByRole('button', { name: 'Назад', exact: true })).toHaveCount(0);
});

test('«Исправить явные» не выбирает между разными словами, ручная замена и отмена работают', async () => {
  const { input, badge } = await openDraft('Пожалуста, проверьте чек. Пришилите фото упаковки.');
  await badge.click();
  const drawer = page.getByRole('dialog', { name: 'Замечания MakeSenseCheck' });
  await drawer.getByRole('button', { name: 'Исправить явные (1)' }).click();
  const partial = 'Пожалуйста, проверьте чек. Пришилите фото упаковки.';
  await expect(input).toHaveValue(partial);
  await expect(drawer.getByRole('button', { name: /Исправить (явные|всё)/ })).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Пришлите', exact: true }).click();
  await expect(input).toHaveValue('Пожалуйста, проверьте чек. Пришлите фото упаковки.');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Отменить', exact: true }).first().click({ timeout: 3500 });
  await expect(input).toHaveValue(partial);
});

test('отчёт из «Пробы пера» работает офлайн, цифры и стиль меняются только по выбору автора', async () => {
  const draft = 'В мае мы получили 120 обращений, в июне — 150. Это на 20 % больше, чем в мае. Что бы понять, откуда взялся рост мы разобрали все июньские обращения. Половина вопросов касалась процесса доставки заказов.';
  const partial = draft.replace('Что бы', 'Чтобы').replace('рост мы', 'рост, мы');
  const verified = partial.replace('20 %', '25 %');
  await context.setOffline(true);
  try {
    await page.goto('http://127.0.0.1/keyboard');
    const input = page.locator('textarea');
    await input.fill(draft);
    const badge = page.locator('#msc-shadow-host [data-msc-badge]');
    await expect(badge).toContainText('4', { timeout: 10000 });
    await badge.click();
    const drawer = page.getByRole('dialog', { name: 'Замечания MakeSenseCheck' });
    await drawer.getByRole('button', { name: 'Исправить явные (2)' }).click();
    await expect(input).toHaveValue(partial);
    await expect(drawer.getByRole('button', { name: /Исправить (явные|всё)/ })).toHaveCount(0);
    await drawer.getByRole('button', { name: 'на 25 % больше', exact: true }).click();
    await expect(input).toHaveValue(verified);
    await drawer.getByRole('button', { name: 'доставки заказов', exact: true }).click();
    await expect(input).toHaveValue(verified.replace('процесса доставки', 'доставки'));
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Отменить', exact: true }).first().click();
    await expect(input).toHaveValue(verified);
  } finally {
    await context.setOffline(false);
  }
});

test('обе границы придаточного исправляются и отменяются одним действием', async () => {
  const text = 'Книгу которую ты советовал я уже прочитал.';
  const { input, badge } = await openDraft(text);
  await badge.click();
  const drawer = page.getByRole('dialog', { name: 'Замечания MakeSenseCheck' });
  await drawer.getByRole('button', { name: 'Исправить всё (2)' }).click();
  await expect(input).toHaveValue('Книгу, которую ты советовал, я уже прочитал.');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Отменить', exact: true }).first().click();
  await expect(input).toHaveValue(text);
});
