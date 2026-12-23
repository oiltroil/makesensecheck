import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import http from 'node:http';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import type { CheckResult, ParaphraseResult } from '../src/types';

const extension = process.env.MSC_TEST_EXTENSION || path.resolve('dist');
let context: BrowserContext;
let options: Page;
let server: http.Server;
let answer: unknown;
let requests: string[];
let baseUrl: string;

test.beforeAll(async () => {
  // Isolated fixture. No real providers, credentials or user documents.
  server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    requests.push(raw);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: { content: JSON.stringify(answer) }, done: true }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Fixture unavailable');
  baseUrl = 'http://127.0.0.1:' + address.port;
});
test.afterAll(() => { server.close(); });
test.beforeEach(async () => {
  answer = { issues: [] };
  requests = [];
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  options = await context.newPage();
  await options.goto(new URL('/options.html', worker.url()).href);
  await options.evaluate(url => chrome.storage.local.set({
    msc_settings: { offlineOnly: false, primaryProvider: 'ollama',
      providers: { ollama: { baseUrl: url, model: 'fixture' } } },
    msc_onboarding_done: true,
  }), baseUrl);
  await options.reload();
});
test.afterEach(async () => { await context?.close(); });

async function deep(text: string, forceRefresh = true): Promise<CheckResult> {
  const result = await options.evaluate(({ text, forceRefresh }) =>
    chrome.runtime.sendMessage({ type: 'msc:deep-check', text, forceRefresh, fieldId: 'regression',
      requestId: crypto.randomUUID() }), { text, forceRefresh });
  return result;
}
function issue(originalFragment: string, replacements: string[], category = 'punctuation',
  explanation = 'Проверьте формулировку.') {
  return { originalFragment, replacements, category, explanation };
}

test('ИИ не отмечает правильный текст и не навязывает канцелярскую формулировку', async () => {
  const cases = [
    issue('зависит от того, кто на смене', [], 'style', 'Фраза корректна, правка не требуется.'),
    issue('жжёный', ['жжёный'], 'spelling', 'Написание верное.'),
    issue('Всегда пожалуйста,', ['Всегда, пожалуйста,']),
    issue('Уже начислили акцию', ['Акция уже начислена'], 'style'),
    issue('Предполагаем, у вас баг', ['Предполагаем, что у вас баг']),
  ];
  for (const i of cases) {
    answer = { issues: [i] };
    const result = await deep(i.originalFragment);
    expect(result.error).toBeUndefined();
    expect(result.issues).toEqual([]);
  }
  expect(requests).toHaveLength(cases.length);
});

test('режим без точки сохраняется после перезагрузки и не скрывает пропущенные запятые', async () => {
  const end = 'до последней версии и очистить кэш';
  const text = 'Пожалуйста обновите приложение ' + end;
  answer = { issues: [issue(end, [end + '.'])] };
  await options.getByRole('button', { name: 'Проверка и стиль' }).click();
  const toggle = options.locator('#msc-allow-missing-final-period');
  await expect(toggle).not.toBeChecked();
  const first = await deep(text, false);
  expect(first.issues.some(i => i.replacements.includes(end + '.'))).toBe(true);
  await toggle.check();
  await expect.poll(() => options.evaluate(async () =>
    (await chrome.storage.local.get('msc_settings')).msc_settings.allowMissingFinalPeriod)).toBe(true);
  await options.reload();
  await options.getByRole('button', { name: 'Проверка и стиль' }).click();
  await expect(toggle).toBeChecked();
  const second = await deep(text, false);
  expect(second.error).toBeUndefined();
  expect(second.issues.flatMap(i => i.replacements)).toEqual(['Пожалуйста, обновите']);
  expect(requests).toHaveLength(2);
  expect(requests[1]).toContain('допустимо отсутствие точки');
  const middle = await deep(text + '\nЗатем войдите снова');
  expect(middle.issues.some(i => i.replacements.includes(end + '.'))).toBe(true);
});

test('пустой, повреждённый или конфликтующий ответ не скрывает известную опечатку', async () => {
  for (const [data, invalid] of [
    [{ issues: [] }, false], [{ status: 'ok' }, true], [{ issues: [{}] }, true],
    [{ issues: [issue('Пожалуста', ['Срочно'], 'style')] }, false],
  ] as const) {
    answer = data;
    const result = await deep('Пожалуста, проверьте сумму перевода.');
    expect(result.errorCode).toBe(invalid ? 'BAD_RESPONSE' : undefined);
    expect(result.issues).toMatchObject([{ source: 'local', replacements: ['Пожалуйста'] }]);
  }
});

test('проверяет новую пару предложений и сохраняет предупреждение для этой пары', async () => {
  const a = 'Заказ отправлен.', b = 'Заказ не отправлен.';
  await deep(a, false);
  await deep(b, false);
  const pair = a + ' ' + b;
  answer = { issues: [issue(pair, ['Заказ отправлен.'], 'logic', 'Статусы противоречат друг другу.')] };
  for (let i = 0; i < 2; i++) {
    const result = await deep(pair, false);
    expect(result.issues).toMatchObject([{ originalFragment: pair, source: 'llm', replacements: [] }]);
    expect(result.cachedSentences).toBe(i * 2);
  }
  expect(requests).toHaveLength(3);
  answer = { issues: [] };
  expect((await deep(b + ' ' + a, false)).issues).toEqual([]);
  expect(requests).toHaveLength(4);
});

test('не возвращает подмену факта для замены выделенного текста', async () => {
  const text = 'Анна не согласовала возврат 1 270 ₽ по заказу АБ-42 до 18 мая.';
  const rewrite = (rewritten: string): Promise<ParaphraseResult> => {
    answer = { rewritten };
    return options.evaluate(text => chrome.runtime.sendMessage({ type: 'msc:paraphrase',
      requestId: crypto.randomUUID(), style: 'soften', text }), text);
  };
  const safe = 'До 18 мая Анна не согласовала возврат 1 270 ₽ по заказу АБ-42.';
  expect((await rewrite(safe)).rewritten).toBe(safe);
  for (const changed of [text.replace('270', '720'), text.replace('Анна', 'Алина'), text.replace('18', '19'),
    text.replace('не ', ''), text.replace('42', '24'), text.replace('не согласовала', 'гарантирует')]) {
    const result = await rewrite(changed);
    expect(result.rewritten).toBe('');
    expect(result.error).toContain('отклонён');
  }
});

test('сжатый командный пакет копируется и возвращает словарь в Chromium', async () => {
  await options.evaluate(async () => {
    await chrome.storage.local.set({ msc_custom_dictionary: Array.from({ length: 60 }, (_, i) => 'слово' + i) });
  });
  await options.reload();
  await options.getByRole('button', { name: /Словарь \(/ }).click();
  // Capture the clipboard call without touching the workstation clipboard.
  await options.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (s: string) => { document.body.dataset.pack = s; },
    });
  });
  await options.getByRole('button', { name: /Скопировать пакет/ }).click();
  await expect(options.locator('body')).toHaveAttribute('data-pack', /^msc-pack:v1:/);
  const pack = (await options.locator('body').getAttribute('data-pack'))!;
  const raw = inflateRawSync(Buffer.from(pack.slice('msc-pack:v1:'.length), 'base64url'));
  expect(JSON.parse(raw.toString()).d).toHaveLength(60);
  await options.evaluate(() => chrome.storage.local.set({ msc_custom_dictionary: [] }));
  await options.reload();
  await options.getByRole('button', { name: /Словарь \(/ }).click();
  await options.locator('#msc-team-pack-input').fill(pack);
  await options.getByRole('button', { name: /Применить пакет/ }).click();
  await expect(options.getByText(/Пакет правил применён/)).toBeVisible();
  expect(await options.evaluate(async () =>
    (await chrome.storage.local.get('msc_custom_dictionary')).msc_custom_dictionary)).toHaveLength(60);
});

test('разделяет OFFLINE_ONLY и CONSENT_REQUIRED, валидирует switch-provider и не зацикливает Ctrl+Shift+Y', async () => {
  await options.evaluate(async () => {
    await chrome.storage.local.set({
      msc_settings: { offlineOnly: true, cloudConsentGranted: false, primaryProvider: 'pollinations' },
    });
  });

  // 1. Direct deep-check in offlineOnly mode returns OFFLINE_ONLY without error and finds local typo
  const offlineRes = await deep('Мы проверили ошыбка в заказе.');
  expect(offlineRes.errorCode).toBe('OFFLINE_ONLY');
  expect(offlineRes.error).toBeUndefined();
  expect(offlineRes.issues).toMatchObject([{ source: 'local', originalFragment: 'ошыбка' }]);
  expect(requests).toHaveLength(0);

  // 2. Ctrl+Shift+Y in offlineOnly shows local result without false CONSENT_REQUIRED error loop
  await context.route('http://127.0.0.1/selection-test', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><html lang="ru"><meta charset="utf-8"><p id="src">Мы проверили ошыбка в заказе.</p></html>',
  }));
  const webPage = await context.newPage();
  await webPage.goto('http://127.0.0.1/selection-test');
  await webPage.evaluate(() => {
    const p = document.getElementById('src')!;
    const range = document.createRange();
    range.selectNodeContents(p);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await webPage.keyboard.press('Control+Shift+Y');
  const modal = webPage.locator('#msc-shadow-host');
  await expect(modal).toContainText('Проверка выделенного текста', { timeout: 10_000 });
  await expect(modal).toContainText('ошибка', { timeout: 10_000 });
  await expect(modal).toContainText('Только офлайн');
  await expect(modal.getByRole('button', { name: 'Разрешить отправку' })).toHaveCount(0);
  await webPage.close();

  // 3. Invalid provider in msc:switch-provider is rejected without modifying settings
  const invalidSwitch = await options.evaluate(() =>
    chrome.runtime.sendMessage({ type: 'msc:switch-provider', provider: 'nonexistent-provider' })
  ) as { ok: boolean };
  expect(invalidSwitch.ok).toBe(false);
  expect(await options.evaluate(async () =>
    (await chrome.storage.local.get('msc_settings')).msc_settings.primaryProvider
  )).toBe('pollinations');

  // 4. Cloud mode without consent returns CONSENT_REQUIRED; granting consent unlocks both flags consistently
  await options.evaluate(async () => {
    await chrome.storage.local.set({
      msc_settings: { offlineOnly: false, cloudConsentGranted: false, primaryProvider: 'pollinations' },
    });
  });
  const consentRes = await deep('Мы проверили ошыбка в заказе.');
  expect(consentRes.errorCode).toBe('CONSENT_REQUIRED');
  expect(consentRes.error).toBeTruthy();

  // Even if offlineOnly were true, msc:set-cloud-consent(true) clears offlineOnly atomically
  await options.evaluate(async () => {
    await chrome.storage.local.set({
      msc_settings: { offlineOnly: true, cloudConsentGranted: false, primaryProvider: 'pollinations' },
    });
  });
  const granted = await options.evaluate(() =>
    chrome.runtime.sendMessage({ type: 'msc:set-cloud-consent', granted: true })
  ) as { ok: boolean; cloudConsentGranted: boolean; offlineOnly: boolean };
  expect(granted).toMatchObject({ ok: true, cloudConsentGranted: true, offlineOnly: false });
  const stored = await options.evaluate(async () =>
    (await chrome.storage.local.get('msc_settings')).msc_settings
  ) as { cloudConsentGranted: boolean; offlineOnly: boolean };
  expect(stored.cloudConsentGranted).toBe(true);
  expect(stored.offlineOnly).toBe(false);
});

test('включённые фильтры Главреда, нейрослопа и редактуры работают в MV3 Service Worker без window is not defined', async () => {
  await options.evaluate(async () => {
    await chrome.storage.local.set({
      msc_settings: {
        offlineOnly: true,
        enableGlavredFilter: true,
        enableHumanizerFilter: true,
        enableFillerWords: true,
        enableEuphonyCheck: true,
        enableConsistencyCheck: true,
        teamStopWords: [{ word: 'промокодик', replacement: 'промокод' }],
      },
    });
  });

  const localRes = await options.evaluate(() =>
    chrome.runtime.sendMessage({
      type: 'msc:local-check',
      requestId: 'sw-filters-1',
      text: 'На сегодняшний день мы отправили вам промокодик и данный промокод важен в контексте решения.',
    })
  ) as { issues: Array<{ id: string; originalFragment: string }>; error?: string };

  expect(localRes.error).toBeUndefined();
  expect(localRes.issues.length).toBeGreaterThanOrEqual(2);
  expect(localRes.issues.some((i) => i.originalFragment.toLowerCase() === 'промокодик')).toBe(true);
  expect(
    localRes.issues.some((i) => i.originalFragment.toLowerCase().includes('сегодняшний день'))
  ).toBe(true);
});
