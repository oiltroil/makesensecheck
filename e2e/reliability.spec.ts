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
let customHandler: ((raw: string) => Promise<unknown> | unknown) | null = null;
let requests: string[];
let baseUrl: string;

test.beforeAll(async () => {
  // Isolated fixture. No real providers, credentials or user documents.
  server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    requests.push(raw);
    const payload = customHandler ? await customHandler(raw) : answer;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: { content: JSON.stringify(payload) }, done: true }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Fixture unavailable');
  baseUrl = 'http://127.0.0.1:' + address.port;
});
test.afterAll(() => { server.close(); });
test.beforeEach(async () => {
  answer = { issues: [] };
  customHandler = null;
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

test('ИИ не отмечает правильный текст и не навязывает лишние правки', async () => {
  const cases = [
    issue('зависит от того, кто на смене', [], 'style', 'Фраза корректна, правка не требуется.'),
    issue('жжёный', ['жжёный'], 'spelling', 'Написание верное.'),
    issue('Всегда пожалуйста,', ['Всегда, пожалуйста,']),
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
  answer = { issues: [issue(pair, [], 'logic', 'Статусы противоречат друг другу.')] };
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

test('возвращает вариант перефразирования ИИ автору без ложных блокировок', async () => {
  const text = 'В доме внезапно отключили электричество, и я продолжил досматривать кино до самого конца.';
  const rewrite = (rewritten: string): Promise<ParaphraseResult> => {
    answer = { rewritten };
    return options.evaluate(text => chrome.runtime.sendMessage({ type: 'msc:paraphrase',
      requestId: crypto.randomUUID(), style: 'clearer', text }), text);
  };
  const simplified = 'В доме отключили свет, но я не перестал смотреть фильм и досмотрел его до конца.';
  const res = await rewrite(simplified);
  expect(res.error).toBeUndefined();
  expect(res.rewritten).toBe(simplified);

  // LLM-introduced Russian spelling typo ("мераприятие") is auto-repaired offline before returning
  const typoSource = 'К сожалению, к завтрашнему дню я не смогу приехать на данное мероприятие.';
  answer = {
    rewritten: 'К сожалению, завтра я не смогу приехать на это мераприятие.',
    notes: 'Убрал канцелярит и сохранил смысл.',
  };
  const repairedRes = await options.evaluate(
    (src) =>
      chrome.runtime.sendMessage({
        type: 'msc:paraphrase',
        requestId: crypto.randomUUID(),
        style: 'clearer',
        text: src,
      }) as Promise<ParaphraseResult>,
    typoSource
  );
  expect(repairedRes.error).toBeUndefined();
  expect(repairedRes.rewritten).toBe('К сожалению, завтра я не смогу приехать на это мероприятие.');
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

test('карточка перефразирования показывает пословный diff «было → стало», переключатель видов, Escape и замену', async () => {
  const original = 'Вы опять прислали кривой отчёт! Без акта до пятницы мы не переведём 45 000 ₽.';
  const rewritten = 'Вы снова прислали отчёт с замечаниями. Без акта до пятницы мы не переведём 45 000 ₽.';
  answer = { rewritten, notes: 'Смягчён тон с сохранением сроков и суммы.' };

  await options.evaluate(url => chrome.storage.local.set({
    msc_settings: {
      offlineOnly: false,
      mode: 'manual',
      enableSelectionToolbar: true,
      primaryProvider: 'ollama',
      providers: { ollama: { baseUrl: url, model: 'fixture' } },
    },
  }), baseUrl);

  await context.route('http://127.0.0.1/diff-card-test', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><html lang="ru"><meta charset="utf-8"><body style="padding:120px"><textarea id="ta" style="width:520px;height:140px;font-size:16px"></textarea></body></html>',
  }));

  const page = await context.newPage();
  await page.goto('http://127.0.0.1/diff-card-test');
  const ta = page.locator('#ta');
  await ta.click();
  await ta.fill(original);

  const host = page.locator('#msc-shadow-host');
  await expect(host.locator('[data-msc-badge="true"]')).toBeVisible({ timeout: 10_000 });

  // Select text inside textarea and fire mouseup to open SelectionToolbar
  const selectAllAndOpen = async () => {
    await page.evaluate(() => {
      const el = document.getElementById('ta') as HTMLTextAreaElement;
      el.focus();
      el.setSelectionRange(0, el.value.length);
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
  };

  await selectAllAndOpen();
  const openBtn = host.getByRole('button', { name: 'Перефразировать' });
  await expect(openBtn).toBeVisible({ timeout: 10_000 });

  // Escape closes the selection toolbar
  await page.keyboard.press('Escape');
  await expect(openBtn).toHaveCount(0);

  // Re-open, request paraphrase, inspect clean text first then switch to word-level diff
  await selectAllAndOpen();
  await expect(openBtn).toBeVisible({ timeout: 10_000 });
  await openBtn.click();
  await host.getByRole('button', { name: 'Смягчить' }).click();

  const cleanView = host.locator('[data-msc-paraphrase-view="clean"]');
  const diffView = host.locator('[data-msc-paraphrase-view="diff"]');
  const cleanTab = host.getByRole('button', { name: 'Готовый текст' });
  const diffTab = host.getByRole('button', { name: 'Сравнение' });

  // Clean rewritten text opens by default, with "Готовый текст" tab first before "Сравнение"
  await expect(cleanView).toBeVisible({ timeout: 10_000 });
  await expect(cleanTab).toHaveAttribute('aria-pressed', 'true');
  await expect(diffTab).toHaveAttribute('aria-pressed', 'false');
  await expect(cleanView).toContainText(rewritten);
  await expect(cleanView.locator('del')).toHaveCount(0);
  const tabLabels = await host
    .getByRole('group', { name: 'Режим просмотра перефразирования' })
    .locator('button')
    .allTextContents();
  expect(tabLabels).toEqual(['Готовый текст', 'Сравнение']);

  // Switching to "Сравнение" shows word-level diff, and switching back returns clean text
  await diffTab.click();
  await expect(diffTab).toHaveAttribute('aria-pressed', 'true');
  await expect(diffView).toBeVisible();
  await expect(diffView.locator('del')).toContainText(['опять']);
  await expect(diffView.locator('ins')).toContainText(['снова']);
  await expect(diffView).toContainText('45 000 ₽');
  await cleanTab.click();
  await expect(cleanView).toBeVisible();

  // Apply replacement into textarea
  await host.getByRole('button', { name: 'Заменить' }).click();
  await expect(ta).toHaveValue(rewritten);
  await page.close();
});

test('прогрессивная выдача замечаний показывает результаты первого батча до завершения второго', async () => {
  const sentences = [
    'Первый блок содержит неверный абонемент для входа.',
    'Вторая строка описывает текущий план работ команды.',
    'Третья строка фиксирует дату ближайшей встречи.',
    'Четвёртая строка уточняет список ответственных лиц.',
    'Пятая строка подводит итоги прошлой недели.',
    'Шестая строка перечисляет ключевые метрики сервиса.',
    'Седьмая строка напоминает про обновление документации.',
    'Восьмая строка закрывает первый пакет проверки.',
    'Девятая строка открывает второй пакет проверки.',
    'Десятая строка содержит лишний прецедентный дубль.',
  ];
  const fullText = sentences.join(' ');

  let batchCalls = 0;
  let releaseBatch2!: () => void;
  const batch2Gate = new Promise<void>((resolve) => {
    releaseBatch2 = resolve;
  });

  customHandler = async () => {
    batchCalls++;
    if (batchCalls === 1) {
      return {
        issues: [
          issue('абонемент', ['абонент'], 'logic', 'Вероятно, имелся в виду абонент.'),
        ],
      };
    }
    await batch2Gate;
    return {
      issues: [
        issue('прецедентный дубль', ['повтор'], 'style', 'Упростите формулировку.'),
      ],
    };
  };

  await options.evaluate(url => chrome.storage.local.set({
    msc_settings: {
      offlineOnly: false,
      mode: 'manual',
      primaryProvider: 'ollama',
      providers: { ollama: { baseUrl: url, model: 'fixture' } },
    },
  }), baseUrl);

  await context.route('http://127.0.0.1/progressive-test', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><html lang="ru"><meta charset="utf-8"><body style="padding:120px"><textarea id="ta" style="width:620px;height:220px;font-size:15px"></textarea></body></html>',
  }));

  const page = await context.newPage();
  await page.goto('http://127.0.0.1/progressive-test');
  const ta = page.locator('#ta');
  await ta.click();
  await ta.fill(fullText);

  const host = page.locator('#msc-shadow-host');
  await expect(host.locator('[data-msc-badge="true"]')).toBeVisible({ timeout: 10_000 });

  // Trigger deep check (splits 10 sentences into 2 batches: 8 + 2)
  await page.keyboard.press('Control+Shift+E');

  // While batch 2 is still blocked, badge must show 1/2 progress AND batch 1 underline must already appear!
  await expect(host.locator('[data-msc-deep-progress="1/2"]')).toBeVisible({ timeout: 10_000 });
  await expect(host.locator('.msc-underline--logic')).toHaveCount(1, { timeout: 10_000 });

  // Release batch 2 and verify final merged state (2 issues, progress cleared)
  releaseBatch2();
  await expect(host.locator('[data-msc-deep-progress]')).toHaveCount(0, { timeout: 10_000 });
  await expect(host.locator('[data-msc-badge="true"]')).toContainText('2', { timeout: 10_000 });
  await host.locator('[data-msc-badge="true"]').click();
  await expect(host).toContainText('абонент', { timeout: 10_000 });
  await expect(host).toContainText('повтор', { timeout: 10_000 });
  await page.close();
});

test('снимает заголовок Origin: chrome-extension:// для кастомного OpenAI-шлюза в реальном Chromium', async () => {
  let receivedOrigin: string | undefined = '__unset__';
  const strictServer = http.createServer(async (req, res) => {
    for await (const _chunk of req) { /* drain */ }
    receivedOrigin = req.headers.origin;
    if (req.headers.origin) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'internal_error', message: 'Внутренняя ошибка сервиса' } }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'resp_fixture',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: '{"status":"ok","lang":"ru"}' }, finish_reason: 'stop' }],
      })
    );
  });
  // declarativeNetRequestWithHostAccess applies only to origins with granted host permission
  // (manifest.json declares http://127.0.0.1:1234/* and http://127.0.0.1:11434/*).
  const listenOnPermittedPort = async (ports: number[]): Promise<number> => {
    for (const port of ports) {
      try {
        await new Promise<void>((resolve, reject) => {
          strictServer.once('error', reject);
          strictServer.listen(port, '127.0.0.1', () => {
            strictServer.off('error', reject);
            resolve();
          });
        });
        return port;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
      }
    }
    throw new Error('No permitted loopback port (1234/11434) available for fixture');
  };
  const port = await listenOnPermittedPort([1234, 11434]);
  const strictBaseUrl = `http://127.0.0.1:${port}/v1`;

  try {
    const result = await options.evaluate(url =>
      chrome.runtime.sendMessage({
        type: 'msc:test-provider',
        provider: 'custom',
        overrideConfig: {
          baseUrl: url,
          apiKey: 'sk-fixture-strict-origin',
          model: 'gpt-6.2-sol',
        },
      }), strictBaseUrl) as { ok: boolean; message: string };

    expect(result.ok, result.message).toBe(true);
    expect(receivedOrigin).toBeUndefined();
  } finally {
    strictServer.close();
  }
});
