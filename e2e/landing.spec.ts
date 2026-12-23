import { test, expect } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

test('На телефоне правка не закрывает кнопки, а свинка видна при смене состояния', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({width, height:568});
    const menu = page.locator('#menu-switch');
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await page.locator('.nav-mobile-link[href="#demo"]').click();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(page).toHaveURL(/#demo$/);
    await page.locator('#demo-badge').click();
    const card = page.locator('#demo-popover');
    await expect(card).toBeVisible();
    await expect(card.locator('.issue-row')).toHaveCount(4);
    const footer = page.locator('.demo-composer-footer');
    const box = (await card.boundingBox())!;
    const controls = (await footer.boundingBox())!;
    expect(box.y + box.height <= controls.y || box.y >= controls.y + controls.height).toBe(true);
    await expect(page.locator('#popover-close')).toBeInViewport({ratio:1});
    await page.locator('#popover-close').click();
    const nav = page.locator('.nav-mobile-link[href="#mascot"]');
    await menu.click();
    await nav.click();
    await expect(page).toHaveURL(/#mascot$/);
    await expect(nav).toHaveAttribute('aria-current','location');
    const images = {alert:'found', happy:'clean', error:'error', idle:'idle', thinking:'analyzing'};
    for (const [mood, file] of Object.entries(images)) {
      await page.locator('#mood-tab-' + mood).click();
      const mascot = page.locator('#mood-mascot');
      await expect(mascot).toHaveAttribute('data-mood',mood);
      for (const img of [mascot, page.locator('#mood-live-pill img'), page.locator('#mood-tab-' + mood + ' img')]) {
        await expect(img).toHaveAttribute('src', './assets/mascots/' + file + '.png');
        await expect(img).toHaveJSProperty('naturalWidth', 256);
      }
      await expect(mascot).toBeInViewport({ratio:1});
      expect(await mascot.evaluate(el => el.getBoundingClientRect().top >=
        document.querySelector('header')!.getBoundingClientRect().bottom)).toBe(true);
    }
  }
});

test('Скачивания по версиям читаются без горизонтальной прокрутки', async ({page}) => {
  await page.route('https://api.github.com/**', route => route.fulfill({
    json: route.request().url().includes('/releases') ? [{
      tag_name:'v2.7.0', published_at:'2026-12-18T00:00:00Z',
      assets:[{name:'makesensecheck.zip', download_count:17, size:8100832}],
    }] : {stargazers_count:0, forks_count:0},
  }));
  await page.goto(pathToFileURL(path.resolve('docs/stats.html')).href);
  for (const width of [320,390,768,821,1440]) {
    await page.setViewportSize({width, height:720});
    const table = page.locator('#stats-table-wrap');
    await expect(table.locator('td:nth-child(2)')).toHaveText('17');
    expect(await table.evaluate(el => el.scrollWidth <= el.clientWidth), String(width)).toBe(true);
  }
});

test('При прокрутке список функций не перекрывает вводный текст', async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  await expect(page.locator('#features .daily-features-list > li')).toHaveCount(3);
  await page.getByRole('link', {name:'Все возможности', exact:true}).click();
  await expect(page).toHaveURL(/features\.html$/);
  const grid = page.locator('.capabilities-groups');
  await expect(grid.locator('ol.capabilities-list > li.capability-row')).toHaveCount(9);
  for (const [width, height] of [[320,720], [390,844], [768,900], [960,800], [961,700], [1024,600], [1280,800], [1776,1120]]) {
    await page.setViewportSize({width, height});
    await page.evaluate(() => document.fonts.ready);
    const problems = await grid.evaluate(el => {
      const title = document.querySelector('h1')!;
      const errors: string[] = [];
      for (const row of el.querySelectorAll('.capability-row')) {
        const intro = row.closest('.capabilities-group')!.querySelector('h2')!;
        row.scrollIntoView({block: 'center', behavior: 'instant'});
        const a = intro.getBoundingClientRect();
        const b = row.getBoundingClientRect();
        if (title.getBoundingClientRect().bottom > b.top || b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top) {
          errors.push('overlap: ' + row.querySelector('h3')?.textContent);
        }
        if (b.right > innerWidth || b.left < 0 || row.scrollWidth > row.clientWidth + 1) {
          errors.push('overflow: ' + row.querySelector('h3')?.textContent);
        }
      }
      return errors;
    });
    expect(problems, String(width)).toEqual([]);
  }
});

test('Сайт работает с локальными шрифтами без сети на телефоне и компьютере', async ({page}) => {
  const fonts: string[] = [];
  await page.route(/^https?:/, route => {
    if (route.request().resourceType() === 'font') fonts.push(route.request().url());
    return route.abort();
  });
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  for (const width of [320, 360, 768, 780, 781, 1280]) {
    await page.setViewportSize({width, height:800});
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(async () =>
      (await document.fonts.load('16px "Golos Text"', 'Проверка')).length)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.fonts.check('16px "Golos Text"', 'Проверка'))).toBe(true);
    await expect(page.getByRole('heading', {level:1})).toBeVisible();
    const download = page.locator('#download-btn');
    const install = page.locator('.hero-install-cta');
    await expect(download).toHaveAttribute('href', 'https://github.com/oiltroil/makesensecheck/releases/latest/download/makesensecheck.zip');
    if (width <= 780) {
      await expect(download).toBeHidden();
      await expect(install).toBeVisible();
      await expect(install).toHaveAttribute('href', '#install');
      await expect(page.locator('#install a[href$="/makesensecheck.zip"]')).toBeVisible();
    } else {
      await expect(download).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.MSC_SCREENSHOTS) await page.screenshot({path:'tmp/site-' + width + '.png'});
  }
  const landscape = page.locator('.endplate img');
  await landscape.scrollIntoViewIfNeeded();
  await expect(landscape).toHaveAttribute('src', './assets/dusk-field.webp');
  await landscape.evaluate((img: HTMLImageElement) => img.decode());
  expect(await landscape.evaluate(async (img: HTMLImageElement) => {
    const source = new Image();
    source.src = img.currentSrc;
    await source.decode();
    return source.naturalWidth;
  })).toBe(2172);
  expect(fonts).toEqual([]);
  const old = await page.locator('html').getAttribute('class');
  await page.locator('#theme-toggle').click();
  expect(await page.locator('html').getAttribute('class')).not.toBe(old);
});

test('Демо позволяет проверить подсказку с клавиатуры, отменить правку и сменить пример', async ({page}) => {
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  const issue = page.locator('#demo-editor .demo-issue').first();
  const card = page.locator('#demo-popover');
  await issue.press('Enter');
  await expect(card.locator('.demo-chip').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(issue).toBeFocused();
  await issue.press('Space');
  await page.keyboard.press('Enter');
  await expect(page.locator('#demo-editor')).toContainText('на 25 % больше');
  await page.locator('#demo-undo').click();
  await expect(issue).toHaveText('на 20 % больше');
  await page.locator('#tab-scenario-report').press('ArrowRight');
  await expect(issue).toHaveText('Восколько');
  await page.locator('#demo-fix-all').click();
  await expect(page.locator('#demo-editor')).toContainText('Во сколько начнётся показ? На сайте пусто. Если хочешь, я позвоню.');
  await expect(page.locator('#demo-badge')).toBeDisabled();
  await page.locator('#demo-reset').click();
  await expect(issue).toHaveText('Восколько');
});

test('При уменьшенном движении маскот в заголовке и выбор настроения работают без анимации', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:360,height:800});
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  await expect(page.locator('.meadow img')).toHaveJSProperty('complete',true);
  expect(await page.locator('.meadow img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('.specimen, .bloom, .callout, .grass')).toHaveCount(0);
  await expect(page.locator('.title-mascot img')).toHaveAttribute('src','./assets/mascots/idle.png');
  await page.locator('.title-mascot').click();
  await expect(page).toHaveURL(/#mascot$/);
  await page.locator('#mood-tab-thinking').press('ArrowRight');
  const mascot = page.locator('#mood-mascot');
  await expect(mascot).toHaveAttribute('data-mood', 'alert');
  expect(await mascot.evaluate(el => el.getAnimations().length)).toBe(0);
  await page.locator('.hero-demo-cta').click();
  await expect(page).toHaveURL(/#demo$/);
  await page.locator('#demo-fix-all').click();
  await expect(page.locator('.demo-fixed').first()).toHaveCSS('animation-name','none');
  await expect(page.locator('.demo-fixed')).toHaveText(['Чтобы', 'рост, мы']);
  await expect(page.locator('.demo-issue')).toHaveText(['на 20 % больше', 'процесса доставки заказов']);
  await expect(page.locator('#demo-badge-counter')).toHaveText('2');
  await page.locator('#tab-scenario-support').click();
  await page.locator('#demo-fix-all').click();
  await expect(page.locator('.demo-fixed')).toHaveText(['Если вам не сложно,', 'пришлите, пожалуйста, чек', 'свяжется']);
  expect(await page.locator('.demo-fixed').first().evaluate(el => getComputedStyle(el).animationName)).toBe('none');
});

test('Карта поля и результаты офлайн-проверки работают с клавиатуры и без сети', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({width, height:800});
    await page.evaluate(() => document.fonts.ready);
    const pins = page.locator('.trail-points button');
    await expect(pins).toHaveCount(5);
    await pins.first().focus();
    for (const [i, title] of ['Ошибки и опечатки','Стиль и ясность','Проверка в браузере','Свои правила и команда','Помощь ИИ по запросу'].entries()) {
      if (i) await page.keyboard.press('ArrowRight');
      else await page.keyboard.press('Home');
      await expect(pins.nth(i)).toBeFocused();
      await expect(pins.nth(i)).toHaveAttribute('aria-pressed','true');
      await expect(page.locator('#trail-title')).toHaveText(title);
      await expect(page.locator('.daily-features-list li')).toHaveCount(3);
    }
    await pins.first().click();
    await expect(page.locator('#trail-title')).toHaveText('Ошибки и опечатки');
    const chart = page.locator('#quality');
    await expect(chart.locator('li b')).toHaveText(['389','210','204','108']);
    await expect(chart.locator('li span')).toHaveText(['MakeSenseCheck 2.9.1','LanguageTool 6.6','Яндекс.Спеллер','Словарь nspell 2.1.5']);
    await chart.getByRole('button', { name: 'Чистые' }).click();
    await expect(chart.locator('li b')).toHaveText(['0','46','14','78']);
    await chart.getByRole('button', { name: 'Ошибки' }).click();
    await expect(chart.locator('[data-sample]')).toHaveCount(0);
    await chart.locator('summary').press('Enter');
    await expect(chart.locator('details p').first()).toBeVisible();
    await expect(chart.locator('details')).toContainText('274');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.locator('#quality summary').click();
  }
});

test('Широкий экран получает две панорамы шириной 3840 пикселей', async ({page}) => {
  await page.setViewportSize({width:3840,height:2160});
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  for (const selector of ['.meadow img','.endplate img']) {
    await page.locator(selector).scrollIntoViewIfNeeded();
    await page.locator(selector).evaluate((img:HTMLImageElement) => img.decode());
  }
  const widths = await page.evaluate(async () => {
    return Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>('.meadow img,.endplate img'), i=>i.currentSrc).map(async src => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img.naturalWidth;
    }));
  });
  expect(widths).toEqual([3840,3840]);
});

test('Пейзаж движется при прокрутке и реагирует на смену настроек движения', async ({page}) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  await expect(page.locator('.grass')).toBeVisible();
  await page.evaluate(() => scrollTo({top:250,behavior:'instant'}));
  const offset = () => page.locator('.meadow img').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m42);
  await expect.poll(offset).toBeGreaterThan(0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(page.locator('.grass')).toHaveCount(0);
  await expect.poll(offset).toBe(0);
  await page.locator('.trail-points button').last().click();
  await expect(page.locator('#trail-title')).toHaveText('Помощь ИИ по запросу');
  expect(errors).toEqual([]);
});

test('При открытии ссылки карта остаётся под шапкой, светлая тема читаема на телефоне', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:390,height:844});
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href + '#features');
  await expect(page.locator('#demo-editor')).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(async () => page.locator('#features').evaluate(el =>
    Math.abs(el.getBoundingClientRect().top - document.querySelector('header')!.getBoundingClientRect().bottom)
  )).toBeLessThan(3);
  await page.locator('#theme-toggle').click();
  await expect(page.locator('#top .hero-subtitle')).toHaveCSS('color','rgb(32, 34, 22)');
  await expect(page.locator('#top .hero-install-cta')).toHaveCSS('color','rgb(32, 34, 22)');
  await expect(page.locator('#top .hero-title')).toHaveCSS('color','rgb(245, 240, 215)');
});

test('На страницах каталога, статистики и приватности загружается локальный Unbounded', async ({page}) => {
  await page.route(/^https?:/, route => route.abort());
  for (const name of ['features','stats','privacy']) {
    await page.goto(pathToFileURL(path.resolve('docs',name+'.html')).href);
    const fonts = await page.evaluate(async () => (await document.fonts.load('480 32px Unbounded','Поле A')).length);
    expect(fonts, name).toBeGreaterThan(0);
    for (const width of [320, 390, 1024]) {
      await page.setViewportSize({width,height:800});
      expect(await page.evaluate(() => document.documentElement.scrollWidth),name).toBeLessThanOrEqual(width);
    }
  }
});

test('Маршрут карты, кнопки шагов и разбор бенчмарка работают без ошибок в консоли', async ({page}) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  await page.getByRole('button', {name:'Следующая тема'}).click();
  await expect(page.locator('#trail-title')).toHaveText('Стиль и ясность');
  await expect(page.locator('.trail-mode-line')).toContainText('Офлайн');
  await page.locator('.trail-points button').nth(4).click();
  await expect(page.locator('#trail-title')).toHaveText('Помощь ИИ по запросу');
  await page.getByRole('button', {name:'Предыдущая тема'}).click();
  await expect(page.locator('#trail-title')).toHaveText('Свои правила и команда');
  const quality = page.locator('#quality');
  await expect(quality.locator('.quality-inline-facts')).toContainText('274 из 500');
  await expect(quality.locator('.quality-reality')).toContainText('382');
  await expect(quality.locator('.quality-reality')).toContainText('71,5 %');
  await page.locator('#theme-toggle').click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  expect(errors).toEqual([]);
});

test('На GitHub Pages в подпути /makesensecheck/ не ломаются картинки и ссылки на страницы', async ({page}) => {
  const mime: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.json': 'application/json',
  };
  const server = http.createServer((req, res) => {
    const clean = (req.url || '/').split('?')[0];
    if (!clean.startsWith('/makesensecheck')) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    let rel = clean.slice('/makesensecheck'.length);
    if (!rel || rel === '/') rel = '/index.html';
    const file = path.join(path.resolve('docs'), rel);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/makesensecheck/`;
  const failed: string[] = [];
  await page.route('https://api.github.com/repos/oiltroil/makesensecheck**', async route => {
    const isReleases = route.request().url().includes('/releases');
    const body = isReleases
      ? [
          {
            tag_name: 'v2.9.1',
            html_url: 'https://github.com/oiltroil/makesensecheck/releases/tag/v2.9.1',
            published_at: '2026-12-24T00:00:00Z',
            assets: [{ name: 'makesensecheck.zip', download_count: 42, size: 6007483 }],
          },
        ]
      : { stargazers_count: 10, forks_count: 2 };
    await route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(body),
    });
  });
  page.on('response', r => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  try {
    await page.goto(base, { waitUntil: 'networkidle' });
    expect(page.url()).toBe(base);
    await page.locator('.endplate img').scrollIntoViewIfNeeded();
    await expect.poll(() =>
      page.locator('.endplate img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)
    ).toBe(true);
    await page.getByRole('link', { name: 'Все возможности', exact: true }).click();
    await expect(page).toHaveURL(base + 'features.html');
    await expect(page.locator('h1')).toBeVisible();
    for (const sub of ['stats.html', 'privacy.html']) {
      const resp = await page.goto(base + sub, { waitUntil: 'networkidle' });
      expect(resp?.status(), sub).toBe(200);
    }
    expect(failed).toEqual([]);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
