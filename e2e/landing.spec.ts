import { test, expect } from '@playwright/test';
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

test('При уменьшенном движении выноски и выбор настроения работают без анимации', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:360,height:800});
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  await expect(page.locator('.specimen img')).toHaveJSProperty('complete',true);
  expect(await page.locator('.specimen img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await page.locator('.fauna').click();
  await expect(page).toHaveURL(/#mascot$/);
  await page.locator('#mood-tab-thinking').press('ArrowRight');
  const mascot = page.locator('#mood-mascot');
  await expect(mascot).toHaveAttribute('data-mood', 'alert');
  expect(await mascot.evaluate(el => el.getAnimations().length)).toBe(0);
  await page.locator('.pencil').click();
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
