import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

test('На телефоне правка не закрывает кнопки, а свинка видна при смене состояния', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(pathToFileURL(path.resolve('docs/index.html')).href);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({width, height:568});
    await page.locator('.nav-mobile-link[href="#demo"]').click();
    await page.locator('#demo-badge').click();
    const card = page.locator('#demo-popover');
    await expect(card).toBeVisible();
    expect(await card.evaluate(el => el.getBoundingClientRect().top >=
      document.querySelector('.demo-composer-footer')!.getBoundingClientRect().bottom)).toBe(true);
    await expect(page.locator('#popover-close')).toBeInViewport({ratio:1});
    await page.locator('#popover-close').click();
    const nav = page.locator('.nav-mobile-link[href="#mascot"]');
    await nav.click();
    await expect(nav).toHaveAttribute('aria-current','location');
    for (const mood of ['alert','happy','error','idle','thinking']) {
      await page.locator('#mood-tab-' + mood).click();
      const svg = page.locator('#mood-mascot-svg');
      await expect(svg).toHaveAttribute('data-mood',mood);
      await expect(svg).toBeInViewport({ratio:1});
      expect(await svg.evaluate(el => el.getBoundingClientRect().top >=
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
  const grid = page.locator('#features .capabilities-grid');
  await expect(grid.locator('ol.capabilities-list > li.capability-row')).toHaveCount(9);
  for (const [width, height] of [[320,720], [390,844], [768,900], [960,800], [961,700], [1024,600], [1280,800], [1776,1120]]) {
    await page.setViewportSize({width, height});
    await page.evaluate(() => document.fonts.ready);
    const problems = await grid.evaluate(el => {
      const intro = el.querySelector('.capabilities-lead')!;
      const list = el.querySelector('ol')!;
      const errors: string[] = [];
      for (const row of list.children) {
        row.scrollIntoView({block: 'center', behavior: 'instant'});
        const a = intro.getBoundingClientRect();
        const b = row.getBoundingClientRect();
        if (b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top) {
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
  for (const width of [320, 360, 768, 1280]) {
    await page.setViewportSize({width, height:800});
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.fonts.check('16px "Golos Text"', 'Проверка'))).toBe(true);
    await expect(page.getByRole('heading', {level:1})).toBeVisible();
    await expect(page.locator('#download-btn')).toBeVisible();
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
  await expect(page.locator('#demo-editor')).toContainText('Мы, к сожалению,');
  await page.locator('#demo-undo').click();
  await expect(issue).toHaveText('Мы к сожалению');
  await page.locator('#tab-scenario-support').press('ArrowRight');
  await expect(issue).toHaveText('Ghbdtn');
  await page.locator('#demo-fix-all').click();
  await expect(page.locator('#demo-editor')).toContainText('Привет, коллеги!');
  await expect(page.locator('#demo-badge')).toBeDisabled();
  await page.locator('#demo-reset').click();
  await expect(issue).toHaveText('Ghbdtn');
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
  const mascot = page.locator('#mood-mascot-svg');
  await expect(mascot).toHaveAttribute('data-mood', 'alert');
  expect(await mascot.evaluate(el => el.getAnimations().length)).toBe(0);
  await page.locator('.pencil').click();
  await expect(page).toHaveURL(/#demo$/);
  await page.locator('#demo-fix-all').click();
  await expect(page.locator('.demo-fixed')).toHaveCount(3);
  expect(await page.locator('.demo-fixed').first().evaluate(el => getComputedStyle(el).animationName)).toBe('none');
});
