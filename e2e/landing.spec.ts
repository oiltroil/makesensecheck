import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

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
