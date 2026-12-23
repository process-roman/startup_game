// Run with Node Playwright and Chromium, using only in-memory test cohorts.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { invite, report } = require('./study');
const { createServer } = require('./serve');
const { open } = require('./founders');

async function setup(t) {
  const db = open(':memory:');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  let server,
    port = 0;
  const stage = async (flag) => {
    if (server) await new Promise((r) => server.close(r));
    server = createServer(db, { DISTRICTS_STAGE: flag });
    await new Promise((r) => server.listen(port, '127.0.0.1', r));
    port = server.address().port;
  };
  await stage('preview');
  const url = 'http://127.0.0.1:' + port;
  const errors = [];
  const phone = async () => {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    p.on('pageerror', (e) => errors.push(e.message));
    p.setDefaultTimeout(6000);
    return p;
  };
  t.after(async () => {
    await browser.close();
    await new Promise((r) => server.close(r));
    db.close();
    assert.deepEqual(errors, []);
  });
  return { db, stage, url, phone };
}

async function select(p, fields) {
  for (const [name, value] of Object.entries(fields)) await p.selectOption('[name=' + name + ']', value);
}
const firstAnswers = { company: 'Orbit', direction: 'down', rival: 'Hypeloop', gray: 'browsing' };
const finalAnswers = { customers: 'B', profit: 'A', winner: 'stake', help: 'alone' };
const submit = (p) => p.tap('main form button');
const saves = (p) =>
  p.evaluate(() =>
    Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('marketfit:')))
  );

test('rehearsal shows a single timed map, then the active reports in both orders without study requests or saves', async (t) => {
  const { url, phone } = await setup(t);
  const p = await phone();
  const requests = [];
  p.on('request', (req) => {
    if (req.url().includes('/api/')) requests.push(req.url());
  });
  const time = Date.now();
  await p.clock.install({ time: new Date(time) });
  await p.clock.pauseAt(new Date(time + 5000));
  await p.goto(url + '/playtest.html');
  for (const mode of ['premium', 'growth']) {
    const still = mode === 'growth';
    await p.emulateMedia({ reducedMotion: still ? 'reduce' : 'no-preference' });
    await select(p, { first: mode });
    if (still) await p.check('[name=still]');
    await submit(p);
    await p.waitForSelector('#look canvas');
    assert.equal(await p.isVisible('.district-head'), false);
    assert.equal(await p.isVisible('#inspection'), false);
    assert.equal(await p.innerText('#month'), still ? 'Month 4' : 'Month 5');
    await p.clock.runFor(2000);
    assert.equal(await p.innerText('#month'), 'Month 5');
    await p.clock.runFor(2900);
    assert.equal(await p.isVisible('#look canvas'), true);
    await p.clock.runFor(180);
    assert.equal(await p.locator('canvas').count(), 0);
    assert.equal(await p.isVisible('[name=company]'), true);
    await select(p, firstAnswers);
    await submit(p);
    const amounts = await p.locator('.study-pair').innerText();
    assert.ok(amounts.includes('$71.1K') && amounts.includes('$22.2K'));
    assert.equal(amounts.indexOf('7,905') < amounts.indexOf('4,079'), still);
    await select(p, finalAnswers);
    await submit(p);
    assert.match(await p.innerText('main'), still ? /gained 1,553/ : /lost 2,273/);
    await p.tap('[data-plan="1"]');
    assert.match(await p.innerText('#inspection'), still ? /4,079/ : /7,905/);
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [430, 932],
      [1280, 880],
    ]) {
      await p.setViewportSize({ width, height });
      await p.clock.runFor(32);
      assert.ok(
        await p.evaluate(() => {
          const controls = document.querySelector('.district-controls');
          return (
            document.documentElement.scrollWidth <= innerWidth &&
            controls.scrollWidth <= controls.clientWidth + 1
          );
        }),
        String(width)
      );
    }
    await p.tap('#restart');
  }
  assert.deepEqual(requests, []);
  assert.equal(await p.evaluate(() => localStorage.length), 0);
});

test('invitation locks first impressions, counts intentional Daily play only, shares chosen feedback and supports deletion', async (t) => {
  const { url, phone, db } = await setup(t);
  const tokens = invite(db, 'pilot', 6);
  const p = await phone();
  const calls = [];
  p.on('request', (req) => {
    if (req.url().endsWith('/api/playtest')) calls.push(req.postDataJSON());
  });
  const study = url + '/playtest.html#' + tokens[1];
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.goto(study);
  await select(p, { experience: 'new', founder: 'software', device: 'phone' });
  await p.check('[name=follow]');
  await submit(p);
  assert.equal(report(db, 'pilot').enrolled, 0);
  await p.check('[name=consent]');
  await submit(p);
  await p.waitForSelector('#look canvas');
  await p.reload();
  await p.waitForSelector('[name=company]');
  assert.equal(await p.locator('canvas').count(), 0);
  await select(p, firstAnswers);
  await submit(p);
  await p.waitForSelector('[name=profit]');
  await p.reload();
  await select(p, finalAnswers);
  await p.fill('textarea', 'Try a smaller ad budget');
  await submit(p);
  await p.waitForSelector('#review canvas');
  assert.equal(report(db, 'pilot').comprehension.yes, 1);
  assert.deepEqual(await saves(p), {});
  await p.tap('#tryGame');
  await p.waitForSelector('.hero canvas');
  // Move only the test enrollment to yesterday. Both the game and server use today's real date.
  const yesterday = await p.evaluate(() => {
    const key = 'mf:playtest',
      entry = JSON.parse(localStorage.getItem(key));
    const d = new Date();
    d.setDate(d.getDate() - 1);
    entry.day = Sim.todayKey(d);
    localStorage.setItem(key, JSON.stringify(entry));
    return entry.day;
  });
  db.prepare("UPDATE playtests SET record=json_set(record,'$.day',?) WHERE token=?").run(
    yesterday,
    tokens[1]
  );
  await p.reload();
  await p.tap('#practiceBtn');
  await p.waitForSelector('#board canvas');
  await p.tap('#endMonth');
  await p.tap('#closeReport');
  await p.tap('[data-go=home]');
  assert.equal(calls.filter((c) => c.action === 'visit').length, 0);
  await p.tap('#startDaily');
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('mf:playtest')).last === Sim.todayKey());
  await p.reload();
  for (let month = 1; month <= 12; month++) {
    await p.tap('#endMonth');
    await p.tap('#closeReport');
  }
  await p.waitForSelector('#finalBoard canvas');
  assert.equal(calls.filter((c) => c.action === 'visit').length, 1);
  assert.deepEqual(report(db, 'pilot').sessions[0].visits, [true, false, false]);
  await p.tap('[data-fb=matter][data-ans=Y]');
  await p.tap('[data-fb=again][data-ans=N]');
  await p.fill('#fbNote', 'This must stay private');
  assert.equal(calls.filter((c) => c.action === 'feedback').length, 0);
  await p.tap('#studyFeedback');
  await p.waitForFunction(() => document.getElementById('feedbackStatus').innerText.includes('saved'));
  assert.deepEqual(calls.at(-1), { token: tokens[1], action: 'feedback', answers: 'Y-N' });
  assert.ok(!(await p.inputValue('#shareText')).includes(tokens[1]));
  const before = await saves(p);
  await p.click('a[href^="playtest.html"]');
  await p.tap('#leave');
  await p.tap('button[value=leave]');
  await p.waitForSelector('h1:has-text("Participation ended")');
  assert.equal(await p.evaluate(() => localStorage.getItem('mf:playtest')), null);
  assert.equal(report(db, 'pilot').enrolled, 0);
  assert.deepEqual(await saves(p), before);
});

test('staged defaults respect explicit preferences and forced Classic preserves a live turn', async (t) => {
  const { url, phone, stage } = await setup(t);
  const p = await phone();
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.goto(url);
  await p.waitForSelector('#town');
  await stage('practice');
  await p.reload();
  await p.waitForSelector('#town');
  await p.tap('#practiceBtn');
  await p.waitForSelector('#board canvas');
  await p.tap('#endMonth');
  await p.waitForSelector('#reveal canvas');
  const save = await saves(p);
  await p.evaluate(() => localStorage.setItem('mf:practice-map', '"districts"'));
  await stage('classic');
  await p.reload();
  await p.waitForSelector('#reveal #town');
  assert.deepEqual(await saves(p), save);
  await p.tap('#closeReport');
  await p.tap('[data-tab=company]');
  assert.equal(await p.locator('#practiceMap').count(), 0);
  assert.equal(await p.evaluate(() => localStorage.getItem('mf:practice-map')), '"districts"');
  await stage('daily');
  const host = await phone(),
    guest = await phone();
  await host.goto(url);
  await host.waitForSelector('.hero canvas');
  await host.selectOption('#practiceMap', 'classic');
  await host.reload();
  await host.waitForSelector('#town');
  await host.selectOption('#practiceMap', 'auto');
  await host.tap('[data-go=rooms]');
  await host.tap('#create');
  await host.waitForSelector('#invite');
  await guest.goto(await host.inputValue('#invite'));
  await guest.tap('#join');
  await guest.waitForSelector('#invite');
  await host.reload();
  await host.tap('#launch');
  await host.waitForSelector('#board #town');
  await stage('rooms');
  await guest.reload();
  await guest.waitForSelector('#board canvas');
  await host.reload();
  await host.waitForSelector('#board canvas');
});
