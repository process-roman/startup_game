// Optional integration suite. Run with Playwright and Chromium, see README.md.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const Districts = require('./districts');
const { orbit, growth, premium } = require('./districts.fixture');
const { createServer } = require('./serve');
const { open } = require('./founders');

const key = 'marketfit:v2:practice';
const readGame = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);

async function setup(t, db = open(':memory:')) {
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
  t.after(() => assert.deepEqual(errors, []));
  return async function phone() {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    page.setDefaultTimeout(7500);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    return page;
  };
}

const button = (action) => `.districts [data-action="${action}"]`;
const atZoom = (page, zoom) =>
  page.waitForFunction((zoom) => document.querySelector('.districts output')?.value === zoom + '%', zoom);

test('Practice maps share the same saved game, drafts and results', async (t) => {
  const phone = await setup(t);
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

  await atZoom(page, 100);
  await page.tap(button('home'));
  await atZoom(page, 185);
  await page.tap(button('market'));
  await atZoom(page, 100);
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
  await page.tap('#reveal [data-action=skip]');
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
  await page.waitForSelector('[data-action=motion][aria-label=Play]');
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
});

// Native touch input exercises Chrome's scrolling, pointer capture and cancellation.
test('HQ tour, controls, pinch, scrolling and camera restoration never change a turn', async (t) => {
  const phone = await setup(t);
  const page = await phone();
  const name = 'Megacorp & Sons 12345678';
  await page.fill('#coName', name);
  await page.selectOption('#practiceMap', 'districts');
  await page.tap('#practiceBtn');
  const initial = await readGame(page);
  const canvas = page.locator('.districts canvas');
  const atMarket = () => page.waitForSelector('[data-action=market][aria-pressed=true]');
  const atHome = () => page.waitForSelector('[data-action=home][aria-pressed=true]');
  const zoom = () => page.locator('.districts output').evaluate((el) => parseInt(el.value));
  const selected = () => page.inputValue('.district-company select');
  await atHome();
  await page.tap(button('in'));
  await atZoom(page, 259);
  await page.waitForTimeout(2500);
  assert.equal(await zoom(), 259, 'player input interrupts the opening pullback');
  await page.reload();
  await atMarket();
  assert.equal(await page.innerText('.district-company strong'), name);
  await page.tap(button('motion'));
  await canvas.press('h');
  await atHome();
  await canvas.press('m');
  await atMarket();
  await canvas.press('+');
  await atZoom(page, 140);
  await canvas.press('ArrowLeft');
  await canvas.press('-');
  await atMarket();
  await page.selectOption('.district-company select', '3');
  await atZoom(page, 205);
  await page.tap('[data-tab=rivals]');
  await page.tap('[data-tab=decide]');
  await atZoom(page, 205);
  assert.equal(await selected(), '3');
  await page.tap(button('home'));
  await atHome();
  assert.equal(await selected(), '0');
  await page.tap('#expand');
  await atHome();
  await page.tap(button('market'));
  await atMarket();
  const { x, y, width, height } = await canvas.boundingBox();
  const cx = x + width / 2,
    cy = y + height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -130);
  await page.waitForFunction(() => !document.querySelector('[data-action=out]').disabled);
  assert.ok((await zoom()) > 100);
  await page.tap(button('market'));
  await atMarket();
  const beforeZoom = await canvas.screenshot();
  const session = await page.context().newCDPSession(page);
  const touch = (type, points = []) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  const pinch = (d) => [
    [cx - d, cy],
    [cx + d, cy],
  ];
  await touch('touchStart', pinch(45));
  await touch('touchMove', pinch(65));
  await touch('touchMove', pinch(90));
  await touch('touchEnd');
  await atZoom(page, 200);
  const afterZoom = await canvas.screenshot();
  await touch('touchStart', [[cx, cy]]);
  await touch('touchMove', [[cx + 60, cy + 105]]);
  await touch('touchEnd');
  assert.equal(await zoom(), 200);
  assert.notDeepEqual(beforeZoom, afterZoom);
  assert.notDeepEqual(await canvas.screenshot(), afterZoom);
  assert.equal(await selected(), '0');
  await page.tap(button('market'));
  await page.tap('#expand');
  await atMarket();
  await page.evaluate(() => window.scrollTo(0, 0));
  await touch('touchStart', pinch(45));
  await touch('touchMove', pinch(65));
  await touch('touchMove', pinch(90));
  await touch('touchEnd');
  await atZoom(page, 200);
  await page.tap(button('market'));
  await atMarket();
  await touch('touchStart', [[cx, cy]]);
  await touch('touchMove', [[cx, cy - 30]]);
  await touch('touchMove', [[cx, cy - 120]]);
  await touch('touchEnd');
  await page.waitForFunction(() => scrollY > 20);
  assert.equal(await zoom(), 100);
  assert.deepEqual(await readGame(page), initial);
});

test('all six lots can be inspected on phones and desktop, including with reduced motion', async (t) => {
  const phone = await setup(t);
  const page = await phone();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const name = 'Invisible Cities & Co';
  await page.fill('#coName', name);
  await page.selectOption('#practiceMarket', 'devtools');
  await page.selectOption('#practiceMap', 'districts');
  await page.tap('#practiceBtn');
  await atZoom(page, 100);
  const game = await readGame(page);
  const canvas = page.locator('#board canvas');
  const select = page.locator('.district-company select');
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [430, 932],
    [1280, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    const box = await canvas.boundingBox();
    const dock = await page.locator('#dock').boundingBox();
    assert.ok(box.y + box.height <= dock.y);
    const { cells, W, H } = Districts.layout(
      Districts.snapshot(game.state),
      box.width > box.height,
      1,
      Math.max(960, Math.round((1500 * box.width) / box.height))
    );
    for (const c of cells) {
      await canvas.tap({ position: { x: (c.x * box.width) / W, y: (c.y * box.height) / H } });
      assert.equal(await select.inputValue(), String(c.id));
      assert.equal(await page.innerText('.district-company strong'), game.state.companies[c.id].name);
      await page.tap(button('market'));
      await atZoom(page, 100);
    }
    await select.press('Home');
    assert.equal(await page.innerText('.district-company strong'), name);
    await page.tap(button('market'));
  }
  assert.deepEqual(await readGame(page), game);
});

test('paused, skipped, completed and reduced motion results agree after reload', async (t) => {
  const phone = await setup(t);
  const page = await phone();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:05Z'));
  await page.selectOption('#practiceMap', 'districts');
  await page.selectOption('#practiceMarket', 'devtools');
  await page.tap('#practiceBtn');
  await page.tap('#endMonth');
  const saved = await readGame(page);
  const canvas = page.locator('#reveal canvas');
  const meter = page.locator('.district-progress');
  const read = () => page.locator('.district-flows, #inspection').allInnerTexts();
  const expected = await read();
  await page.clock.runFor(640);
  await page.tap(button('motion'));
  const paused = await canvas.screenshot();
  await page.clock.runFor(700);
  assert.ok(paused.equals(await canvas.screenshot()));
  assert.ok(await meter.isVisible());
  const skip = await page.locator(button('skip')).boundingBox();
  assert.ok(
    skip.x >= 0 &&
      skip.x + skip.width <= 320 &&
      skip.y + skip.height <= (await page.locator('#closeReport').boundingBox()).y
  );
  await page.tap(button('skip'));
  assert.ok(await meter.isHidden());
  assert.deepEqual(await read(), expected);
  await page.tap(button('replay'));
  await page.clock.runFor(5100);
  assert.ok(await meter.isHidden());
  assert.deepEqual(await read(), expected);
  assert.deepEqual(await readGame(page), saved);
  await page.reload();
  await page.clock.runFor(500);
  assert.ok(await meter.isVisible());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.runFor(100);
  await meter.waitFor({ state: 'hidden' });
  assert.deepEqual(await read(), expected);
  assert.deepEqual(await readGame(page), saved);
  // The plan action is usable before the replay ends.
  await page.tap(button('replay'));
  await page.clock.runFor(160);
  assert.ok(await meter.isVisible());
  await page.tap('#closeReport');
  assert.equal((await readGame(page)).moves.length, 1);
  await page.waitForSelector('#board canvas');
});

async function loadOrbit(page, plan) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(
    ([key, game]) => {
      localStorage.setItem(key, JSON.stringify(game));
      localStorage.setItem('mf:practice-map', '"districts"');
      location.hash = 'practice';
    },
    [key, orbit(plan)]
  );
  await page.reload();
  await page.waitForSelector('#board canvas');
}

test('both Orbit plans explain profit, rank and founder stake and open the leading transfer', async (t) => {
  const phone = await setup(t);
  for (const plan of [growth, premium]) {
    const page = await phone();
    const grows = plan === growth;
    await loadOrbit(page, plan);
    const text = (selector) => page.innerText(selector).then((s) => s.replace(/\s+/g, ' '));
    assert.match(await text('.district-stage'), /Office.*2\/3 months.*HQ needs 5.7%/);
    await page.tap('#endMonth');
    const resolved = await readGame(page);
    const r = resolved.reports.at(-1);
    assert.equal(resolved.moves.length, 5);
    assert.equal(resolved.moves.at(-1).projects.length, grows ? 1 : 0);
    assert.equal(
      await text('.district-score'),
      grows
        ? 'Customers 7,905 +1,553 Profit $22.2K −$15.4K Your stake $5.65M +$321.6K'
        : 'Customers 4,079 −2,273 Profit $71.1K +$33.6K Your stake $6.04M +$704.5K'
    );
    assert.match(await text('.district-stage'), grows ? /Office → HQ.*1\/3 months/ : /Office.*0\/3 months/);
    assert.match(
      await text('.district-facts'),
      grows
        ? /More customers, lower profit.*Operating costs rose by \$16.8K.*Cash \$123.8K Rank #1/
        : /Fewer customers, higher profit.*Operating costs fell by \$26.5K.*Cash \$180.7K Rank #1/
    );
    assert.match(
      await text('.district-test'),
      grows ? /424 fewer customers and \$16.8K more profit/ : /910 more customers and \$3.0K less profit/
    );
    assert.ok((await text('#sheet')).includes(r.explain[0].text));
    await page.tap('.district-facts summary');
    assert.match(
      await text('.district-facts .pl'),
      grows ? /3.47.*Your stake \$5.65M/ : /3.62.*Your stake \$6.04M/
    );
    await page.evaluate(() => (document.querySelector('#sheet').scrollTop = 0));
    assert.match(
      await text('.district-lead'),
      grows ? /1,455 first-time.*710/ : /2,065 buyers.*671 to Hypeloop/
    );
    const flows = await page.locator('.district-flows').boundingBox();
    assert.ok(flows.y + flows.height <= (await page.locator('#closeReport').boundingBox()).y);
    await page.tap('.district-lead');
    await page.waitForSelector('#inspection details[open] table');
    assert.equal(await page.inputValue('.district-company select'), grows ? '0' : '1');
    const route = r.routes[grows ? 'station' : 1];
    const expected = Object.values(route.bySegment).map((f) => [Math.round(f.in), Math.round(f.out)]);
    assert.deepEqual(
      await page
        .locator('#inspection tbody tr')
        .evaluateAll((rows) =>
          rows.map((tr) =>
            Array.from(tr.querySelectorAll('.n'), (n) => Number(n.textContent.replace(',', '')))
          )
        ),
      expected
    );
    assert.deepEqual(await readGame(page), resolved);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => (document.querySelector('#sheet').scrollTop = 0));
    const compact = await page.locator('.district-flows').boundingBox();
    assert.ok(compact.y + compact.height <= (await page.locator('#closeReport').boundingBox()).y);
    await page.tap('#expand');
    assert.equal(await text(button('next')), 'Plan month 6');
    await page.tap(button('next'));
    await page.waitForSelector('#board canvas');
    assert.equal((await readGame(page)).moves.length, 5);
  }
});

test('the shared building rule requires three consecutive qualifying shares at every tier', async (t) => {
  const page = await (await setup(t))();
  const progress = (shares) =>
    page.evaluate((shares) => Town.progression({ history: shares.map((share) => ({ share })) }), shares);
  assert.equal((await progress([0.025, 0.025, 0.5])).level, 0);
  for (const [i, share] of [0.034, 0.057, 0.087, 0.12].entries()) {
    const dip = share - 0.000001;
    const before = await progress([share, dip, share, share]);
    assert.equal(before.level, i);
    assert.equal(before.target, share);
    assert.equal(before.months, 2);
    const after = await progress([dip, share, share, share]);
    assert.equal(after.previous, i);
    assert.equal(after.level, i + 1);
    assert.equal((await progress([share, share, share, dip])).level, i);
  }
});

test('restoring a paid HQ style only repaints the building in a saved result', async (t) => {
  const phone = await setup(t);
  const page = await phone();
  await loadOrbit(page, premium);
  await page.tap('#endMonth');
  const saved = await readGame(page);
  const snapshot = () => page.locator('#reveal canvas').screenshot();
  const original = await snapshot();
  const facts = await page.innerText('#sheet');
  await page.evaluate(() => localStorage.setItem('mf:skin', 'plum'));
  let authorize;
  const allowed = new Promise((resolve) => (authorize = resolve));
  // Delay the account response until after the player has inspected a rival.
  await page.route('**/api/founders', async (route) => {
    await allowed;
    await route.fulfill({ json: { pack: true } });
  });
  await page.reload();
  await page.waitForSelector('#reveal canvas');
  assert.deepEqual(await snapshot(), original);
  await page.tap('.district-lead');
  await page.waitForSelector('#inspection details[open]');
  await atZoom(page, 205);
  authorize();
  await page.waitForSelector('html[data-theme=plum]');
  assert.equal(await page.inputValue('.district-company select'), '1');
  assert.ok(await page.locator('#inspection details[open]').isVisible());
  await atZoom(page, 205);
  await page.tap(button('home'));
  await page.tap(button('market'));
  await atZoom(page, 100);
  assert.notDeepEqual(await snapshot(), original);
  assert.equal(await page.innerText('#sheet'), facts);
  assert.deepEqual(await readGame(page), saved);
});

const official = (page) => page.evaluate(() => localStorage.getItem('marketfit:v2:daily:' + Sim.todayKey()));
const scrub = (page, month) =>
  page.locator('[aria-label="Review month"]').evaluate((slider, value) => {
    slider.value = value;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }, month);

test('Daily, Yearbook, retries and rescue links share a map preference and isolate the official result', async (t) => {
  const page = await (await setup(t))();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.selectOption('#practiceMap', 'districts');
  await page.waitForSelector('.hero canvas');
  await page.fill('#coName', 'Cloud & Code');
  await page.tap('[data-pos=premium]');
  assert.equal(await page.innerText('.district-company strong'), 'Cloud & Code');
  assert.equal(await page.innerText('.district-head b'), 'Preview');
  await page.tap('#startDaily');
  for (let month = 1; month <= 12; month++) {
    await page.waitForSelector('#board canvas');
    assert.equal(await page.innerText('.district-head b'), 'Month ' + month);
    if (month === 5) await page.locator('#price').press('End');
    if (month === 7) await page.locator('#price').press('Home');
    await page.tap('#endMonth');
    await page.waitForSelector('#reveal canvas');
    if (month === 5) {
      const before = await official(page);
      await page.reload();
      await page.waitForSelector('#reveal canvas');
      assert.equal(await official(page), before);
    }
    await page.tap('#closeReport');
  }
  await page.waitForSelector('#finalBoard canvas');
  const result = await official(page);
  const { state, reports, moves } = JSON.parse(result);
  assert.equal(moves.length, 12);
  assert.ok(state.finished);
  const inspect = async (month, slot) => {
    await scrub(page, month);
    await page.selectOption('.district-company select', String(slot));
    const c = state.companies[slot];
    const h = c.history[month];
    const shown = await page.innerText('#inspection');
    assert.ok(shown.includes(Math.round(h.customers).toLocaleString('en-US') + ' buyers'));
    assert.ok(shown.includes((h.share * 100).toFixed(2) + '% share'));
    assert.ok(shown.includes('$' + reports[month - 1].scene.prices[slot].toFixed(2)));
    const stage = await page.evaluate(
      (history) => Town.stages[Town.stage({ history })],
      c.history.slice(0, month + 1)
    );
    assert.ok((await page.innerText('.district-company small')).includes(stage));
    assert.equal(await page.innerText('[data-month]'), 'Month ' + month);
    const localStage = await page.evaluate(
      (history) => Town.stages[Town.stage({ history })],
      state.companies[0].history.slice(0, month + 1)
    );
    assert.equal(await page.innerText('.district-head b'), localStage);
    assert.match(await page.getAttribute('.board canvas', 'aria-label'), /Cloud & Code \(you\)/);
  };
  await inspect(5, 0);
  await page.tap('[data-go=yearbook]');
  await page.tap('[data-watch]');
  await page.waitForSelector('#theater canvas');
  for (const [width, height, month, slot] of [
    [320, 568, 7, 0],
    [390, 844, 3, 3],
    [430, 932, 1, 0],
    [1280, 800, 11, 1],
  ]) {
    await page.setViewportSize({ width, height });
    await inspect(month, slot);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.tap('[data-step="-1"]');
  assert.equal(await page.innerText('[data-month]'), 'Month 10');
  await page.locator('[aria-label="Review month"]').press('ArrowRight');
  assert.equal(await page.innerText('[data-month]'), 'Month 11');
  await page.selectOption('#practiceMap', 'classic');
  await page.waitForSelector('#theater #town');
  assert.equal(await page.innerText('[data-month]'), 'Month 11');
  await page.selectOption('#practiceMap', 'districts');
  await page.waitForSelector('#theater canvas');
  assert.equal(await page.innerText('[data-month]'), 'Month 11');
  await page.tap('[data-fork]');
  await page.waitForSelector('#board canvas');
  assert.equal(await page.innerText('.district-head b'), 'Month 12');
  await page.reload();
  await page.waitForSelector('#board canvas');
  await page.tap('#endMonth');
  await page.tap('#closeReport');
  await page.waitForSelector('#finalBoard canvas');
  assert.equal(await official(page), result);
  await page.tap('#home');
  await page.tap('#viewResults');
  await page.selectOption('#retryMonth', '4');
  await page.tap('#rescue');
  const rescue = await page.inputValue('#challenge');
  await page.goto(rescue);
  await page.waitForSelector('#board canvas');
  assert.equal(await page.innerText('.district-head b'), 'Month 4');
  await page.tap('#endMonth');
  await page.waitForSelector('#reveal canvas');
  assert.equal(await official(page), result);
});

test('Yearbook plays at 4×, stops for inspection and scrubs through missing old reports', async (t) => {
  const page = await (await setup(t))();
  const g = orbit(growth);
  await page.evaluate(
    ([key, g]) => {
      while (!g.state.finished) {
        const state = g.state;
        const before = Sim.standings(state);
        const move = Sim.defaultDecision(state.companies[0]);
        const { rec, round } = Sim.advance(state, move);
        g.moves.push(move);
        g.reports.push({ round, ...Sim.reportData(state, rec, 0, before) });
      }
      g.reports[2] = null;
      delete g.reports[3].scene;
      g.showReport = 2;
      localStorage.setItem(key, JSON.stringify(g));
      localStorage.setItem('mf:practice-map', '"districts"');
      location.hash = 'practice';
    },
    [key, g]
  );
  await page.reload();
  await page.waitForSelector('#finalBoard canvas');
  const saved = await readGame(page);
  await scrub(page, 3);
  assert.match(await page.innerText('[data-caption]'), /No movement record/);
  assert.match(await page.innerText('#inspection'), /Price unavailable/);
  await scrub(page, 4);
  assert.match(await page.innerText('#inspection'), /Price unavailable/);
  await scrub(page, 12);
  await page.tap('[data-season]');
  await page.waitForSelector('[data-action=skip]');
  await page.waitForFunction(() => document.querySelector('[data-month]').textContent === 'Month 2');
  await page.tap('[data-action=market]');
  assert.equal(await page.getAttribute('[data-season]', 'aria-label'), 'Play season');
  await page.selectOption('[aria-label="Playback speed"]', '1');
  await page.tap('[data-season]');
  await page.tap('[data-season]');
  assert.deepEqual(await readGame(page), saved);
  await page.tap('#home');
  await page.selectOption('#practiceMap', 'classic');
  await page.tap('[data-go=yearbook]');
  await page.tap('[data-watch]');
  await page.waitForSelector('#theater #town');
  await scrub(page, 1);
  assert.match(await page.innerText('#theater [data-month]'), /Month 1/);
  assert.deepEqual(await readGame(page), saved);
});

test('a guest can reconnect, submit once, inspect the host and replay the finished private season', async (t) => {
  const db = open(':memory:');
  const phone = await setup(t, db);
  const host = await phone(),
    guest = await phone();
  for (const p of [host, guest]) {
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.tap('[data-go=rooms]');
    await p.selectOption('#practiceMap', 'districts');
  }
  await host.fill('#rname', 'Acme');
  await host.tap('#create');
  await host.waitForSelector('#launch');
  assert.ok(await host.isDisabled('#launch'));
  const invite = await host.inputValue('#invite');
  await guest.goto(invite);
  await guest.waitForSelector('#join');
  await guest.fill('#rname', 'B & B');
  await guest.tap('#join');
  await guest.waitForSelector('#invite');
  await host.reload();
  await host.tap('#launch');
  await host.waitForSelector('#board canvas');
  await guest.reload();
  await guest.waitForSelector('#board canvas');
  assert.equal(await guest.innerText('.district-company strong'), 'B & B');
  await guest.tap('[data-action=home]');
  await guest.tap('#endMonth');
  await guest.waitForSelector('#endMonth:disabled');
  await atZoom(guest, 185);
  await guest.reload();
  await guest.waitForSelector('#endMonth:disabled');
  await host.tap('#endMonth');
  await host.waitForSelector('#reveal canvas');
  await guest.reload();
  await guest.waitForSelector('#reveal canvas');
  assert.equal(await guest.innerText('.district-company strong'), 'B & B');
  await guest.selectOption('.district-company select', '1');
  assert.equal(await guest.innerText('.district-company strong'), 'Acme');
  await guest.tap('#inspection summary');
  assert.equal(await guest.locator('#inspection tbody tr').count(), 4);
  await guest.tap('#closeReport');
  // Expire the remaining turns in the test server without revealing server data to the pages.
  db.exec("UPDATE rooms SET data=json_set(data, '$.deadline', 0)");
  await guest.reload();
  await guest.waitForSelector('#reveal canvas');
  assert.equal(await guest.innerText('#closeReport'), 'See final results');
  await guest.tap('#closeReport');
  await guest.waitForSelector('#finalBoard canvas');
  assert.equal(await guest.locator('#fork, #rescue').count(), 0);
  await guest.tap('[data-go=yearbook]');
  assert.equal(await guest.locator('[data-fork]').count(), 0);
  await guest.tap('[data-watch]');
  await guest.waitForSelector('#theater canvas');
  await scrub(guest, 1);
  assert.equal(await guest.innerText('.district-company strong'), 'B & B');
  assert.equal(await guest.evaluate(() => JSON.parse(localStorage.getItem('mf:yearbook:2'))[0].replay), null);
});

test('a season waits offscreen and resumes at the selected speed without losing keyboard focus', async (t) => {
  const page = await (await setup(t))();
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:05Z'));
  await page.evaluate((season) => {
    const theater = document.querySelector('#app');
    theater.style.paddingBottom = '200vh';
    SeasonMap.mount(theater, season, { districts: true, autoplay: true, money: String });
  }, orbit(growth));
  await page.selectOption('[aria-label="Playback speed"]', '1');
  // Wait for the browser to report the map's actual visibility before moving the clock.
  const visible = (target) =>
    page.evaluate(
      (target) =>
        new Promise((resolve) => {
          const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting !== target) return;
            observer.disconnect();
            resolve();
          });
          observer.observe(document.querySelector('.districts canvas'));
          scrollTo(0, target ? 0 : document.body.scrollHeight);
        }),
      target
    );
  await visible(true);
  await page.clock.runFor(80);
  await visible(false);
  const meter = () => page.locator('.district-progress').evaluate((el) => el.style.transform);
  const before = await meter();
  await page.clock.fastForward(7500);
  assert.equal(await meter(), before);
  assert.equal(await page.innerText('[data-month]'), 'Month 1');
  await visible(true);
  await page.clock.fastForward(3000);
  assert.equal(await page.innerText('[data-month]'), 'Month 1');
  await page.clock.fastForward(3100);
  assert.equal(await page.innerText('[data-month]'), 'Month 2');
  await page.focus('.district-company select');
  await page.clock.fastForward(7000);
  assert.equal(await page.innerText('[data-month]'), 'Month 2');
  assert.equal(await page.locator('.district-company select:focus').count(), 1);
});
