// Optional integration suite. Run with Playwright and Chromium, see README.md.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createServer } = require('./serve');
const { open } = require('./founders');

const key = 'marketfit:v2:practice';
const readGame = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);

test('Practice maps share the same saved game, drafts and results', async (t) => {
  const db = open(':memory:');
  const server = createServer(db, {});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    db.close();
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const errors = [];
  async function phone() {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    page.setDefaultTimeout(5000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    return page;
  }
  const page = await phone();
  const name = 'Sky & Sea <Labs>';
  assert.equal(await page.inputValue('#practiceMap'), 'classic');
  await page.fill('#coName', name);
  await page.selectOption('#practiceMarket', 'devtools');
  await page.selectOption('#practiceMap', 'districts');
  await page.tap('#practiceBtn');
  await page.waitForSelector('#board canvas');
  const initial = await readGame(page);
  assert.equal(initial.state.round, 1);
  assert.equal(initial.state.industry.id, 'devtools');
  assert.equal(initial.state.companies[0].name, name);
  assert.equal(await page.locator('#board option').count(), 6);
  assert.match(await page.innerText('#inspection'), /2,000 buyers/);
  assert.ok((await page.locator('#board option').first().textContent()).includes(name));

  // Resume the very same v2 save in a clean profile with no Districts preference.
  const classic = await phone();
  await classic.evaluate(([key, data]) => localStorage.setItem(key, JSON.stringify(data)), [key, initial]);
  await classic.reload();
  await classic.tap('#resumePractice');
  await classic.waitForSelector('#board #town');
  assert.deepEqual(await readGame(classic), initial);

  await page.tap('[data-action=focus]');
  assert.equal(await page.innerText('[data-action=focus]'), 'Market');
  await page.tap('[data-action=focus]');
  await page.tap('#expand');
  await page.waitForSelector('.fullmap canvas');
  await page.selectOption('#board select', '2');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.fullmap').count(), 0);
  await page.tap('[data-action=jump]');
  assert.ok(await page.locator('.top').evaluate((el) => el.getBoundingClientRect().top < 30));
  await page.tap('[data-tab=rivals]');
  await page.tap('[data-tab=decide]');
  assert.deepEqual(await readGame(page), initial);

  for (const p of [page, classic]) {
    await p.locator('#mkt').press('ArrowRight');
    await p.tap('#endMonth');
    await p.waitForSelector('#closeReport');
  }
  const resolved = await readGame(page);
  assert.equal(resolved.state.round, 2);
  assert.equal(resolved.moves.length, 1);
  assert.equal(resolved.moves[0].mktSpend, 11);
  assert.deepEqual(resolved, await readGame(classic));
  await page.tap('#reveal [data-action=motion]');
  await page.tap('#reveal [data-action=replay]');
  assert.deepEqual(await readGame(page), resolved);

  await page.reload();
  await page.waitForSelector('#reveal canvas');
  assert.deepEqual(await readGame(page), resolved);
  await page.tap('#reveal [data-action=jump]');
  assert.ok(await page.locator('#sheet').evaluate((el) => el.scrollTop > 0));
  await page.tap('#closeReport');
  await page.locator('#price').press('ArrowRight');
  const draft = await readGame(page);
  await page.reload();
  await page.waitForSelector('#board canvas');
  assert.deepEqual(await readGame(page), draft);
  assert.equal(Number(await page.inputValue('#price')), draft.draft.price);

  await page.tap('[data-tab=company]');
  await page.selectOption('#practiceMap', 'classic');
  await page.waitForSelector('#board #town');
  await page.selectOption('#practiceMap', 'districts');
  await page.waitForSelector('#board canvas');
  assert.deepEqual(await readGame(page), draft);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.querySelector('[data-action=motion]').textContent === 'Play');
  for (const [width, height] of [
    [320, 568],
    [430, 932],
    [800, 375],
    [1280, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.tap('#expand');
    const box = await page.locator('.fullmap canvas').boundingBox();
    assert.ok(box.width > 0 && box.height > 0 && box.y >= 0 && box.y + box.height <= height);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.tap('#expand');
  }
  // A canvas initialization failure must leave the session playable.
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.tap('[data-tab=market]');
  await page.waitForSelector('#board #town');
  assert.deepEqual(await readGame(page), draft);
  await page.tap('[data-go=home]');
  await page.tap('#startDaily');
  await page.waitForSelector('#board #town');
  assert.deepEqual(await readGame(page), draft);
  assert.deepEqual(errors, []);
});
