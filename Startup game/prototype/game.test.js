'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('./sim');
const { open, founders, transact, DAY } = require('./founders');
const { roomRequest } = require('./rooms');
const { createServer } = require('./serve');

test('All industries conserve buyers, preserve switching records and replay deterministically', () => {
  for (const { id } of S.INDUSTRIES) {
    const options = { seed: 'launch', industry: id, positioning: 'simple' };
    const a = S.newGame(options),
      b = S.newGame(options);
    while (!a.finished) {
      const before = S.standings(a);
      const d = { projects: [{ type: 'winback', seg: 'bargain' }], mktTarget: 'power', message: 'demo' };
      const r = S.advance(a, d, { whatIf: true });
      S.advance(b, d);
      const report = S.reportData(a, r.rec, 0, before);
      assert.ok(
        Math.abs(Object.values(report.routes).reduce((n, f) => n + f.in - f.out, 0) - report.kpis.dCustomers) <
          1e-6
      );
      for (const seg of S.SEGS) {
        const total = a.companies.reduce((n, c) => n + c.cust[seg], 0);
        assert.ok(total > 0 && total <= a.market.size[seg]);
        assert.ok(a.companies.every((c) => c.loyalty[seg] >= 0 && c.loyalty[seg] <= 1));
      }
    }
    assert.deepEqual(a, b);
  }
});

test('Final price hike is no longer a universal win and late projects cannot consume cash', () => {
  const slots = ['marketer', 'perfectionist', 'lowcost', 'trust', 'research', 'balanced'];
  let wins = 0;
  for (let i = 0; i < 40; i++) {
    const s = S.newGame({ seed: 'price-' + i, slots });
    while (s.round < 11) S.advance(s, null);
    assert.equal(S.inTime(s, 'efficiency'), false);
    assert.equal(S.inTime(s, 'service'), true);
    S.advance(s, null);
    for (const t of ['quality', 'study', 'service', 'pitch', 'pulse', 'intel'])
      assert.equal(S.inTime(s, t), false);
    const moves = s.companies.map((c) => S.botDecide(s, c));
    for (let j = 0; j < 6; j++) {
      const g = S.clone(s);
      const d = moves.slice();
      d[j] = { ...d[j], price: s.industry.basePrice * 3 };
      S.resolveRound(g, d);
      wins += Number(S.standings(g)[0].id === j);
    }
  }
  assert.ok(wins < 6 * 40 * 0.3);
});

test('Intel has a simultaneous snapshot, campaign comparisons use the same opponents', () => {
  const s = S.newGame({ seed: 'timing', positioning: 'premium' });
  const moves = s.companies.map(() => ({ projects: [{ type: 'intel' }, { type: 'quality' }] }));
  const rec = S.resolveRound(s, moves);
  for (const r of Object.values(rec.byCo))
    for (const rv of Object.values(r.reports[0].rivals)) assert.deepEqual(rv.projects, []);
  const a = S.newGame({ seed: 'ads', positioning: 'simple' });
  const b = S.clone(a);
  const r = S.advance(
    a,
    { message: 'quality', projects: [{ type: 'pulse', seg: 'power', group: 'prospects' }] },
    { whatIf: true }
  );
  S.advance(b, { message: 'ease', projects: [{ type: 'pulse', seg: 'power', group: 'prospects' }] });
  assert.equal(r.rec.byCo[0].reports[0].group, 'prospects');
  assert.equal(
    r.whatIfs.find((v) => v.label.includes('Easiest')).dCust,
    S.totalCust(b.companies[0]) - S.totalCust(a.companies[0])
  );
});

test('Private simultaneous seasons hide decisions, expire, validate and finish', () => {
  const db = open(':memory:');
  const call = (who, data, time = 1000) => transact(db, () => roomRequest(db, who, data, time));
  const { id } = call('a', { action: 'create', name: 'A', positioning: 'premium', rounds: 21, minutes: 2 });
  assert.throws(() => call('x', { action: 'resume', id }));
  call('b', { action: 'join', id, name: 'B', positioning: 'simple' });
  assert.throws(() => call('b', { action: 'start', id }));
  const start = call('a', { action: 'start', id });
  assert.equal(start.game.state.market.needs, undefined);
  assert.equal(start.game.state.companies[1].cash, undefined);
  assert.equal(start.game.state.seed, undefined);
  const first = call('a', {
    action: 'move',
    id,
    round: 1,
    condition: 'cash',
    decision: { price: 13, mktSpend: 22 },
  });
  assert.equal(first.ready, true);
  assert.throws(() => call('a', { action: 'move', id, round: 1 }));
  const second = call('b', { action: 'move', id, round: 1, decision: {} });
  assert.equal(second.round, 2);
  assert.equal(second.game.state.companies[1].isPlayer, true);
  const own = call('a', { action: 'resume', id });
  assert.equal(own.game.decisions[0].m, 22);
  assert.equal(own.game.decisions.length, 1);
  const late = call('a', { action: 'move', id, round: 2 }, 122000);
  assert.ok(late.stale && late.round === 3);
  assert.match(late.game.reports.at(-1).explain[0].text, /queued/);
  const end = call('b', { action: 'resume', id }, DAY);
  assert.equal(end.game.reports.length, 21);
  assert.ok(end.game.state.finished);
  db.close();
});

function profile(api, owner, n) {
  api.submit(
    owner,
    {
      action: 'card',
      name: 'Builder ' + n,
      url: 'https://example.org/' + n,
      description: 'An invoicing tool for businesses',
    },
    0
  );
  api.review('cards', n, 'approve');
}

test('Five private reviews create distinct 24-hour public features, separate from banner inventory', () => {
  const db = open(':memory:');
  const api = founders(db, {});
  const user = 'buyer',
    now = Date.UTC(2027, 0, 1);
  profile(api, user, 1);
  const ad = { action: 'order', kind: 'weekly', day: '2027-01-03', text: 'Try our product' };
  api.submit(user, ad, now);
  api.review('orders', 1, 'approve', now);
  assert.throws(() => api.submit(user, { ...ad, day: '2027-01-08', kind: 'daily' }, now));
  assert.equal(api.home('guest', now + 3 * DAY).banner, undefined);
  api.review('orders', 1, 'paid', now);
  api.submit(user, { ...ad, day: '2027-01-10', kind: 'daily' }, now);
  api.review('orders', 2, 'approve', now);
  api.review('orders', 2, 'paid', now);
  api.submit(
    user,
    { action: 'order', kind: 'research', audience: 'Makers', text: 'What would you improve in onboarding?' },
    now
  );
  api.review('orders', 3, 'approve', now);
  api.review('orders', 3, 'paid', now);
  const reply = {
    action: 'reply',
    brief: 3,
    consent: true,
    text: 'Private response with one concrete point of friction about the first onboarding form.',
  };
  assert.throws(() => api.submit(user, reply, now));
  for (let i = 1; i <= 5; i++) {
    const reviewer = 'r' + i;
    profile(api, reviewer, i + 1);
    assert.throws(() => api.submit(reviewer, { ...reply, consent: false }, now));
    api.submit(reviewer, { ...reply, topic: i <= 3 ? 'Pricing' : 'Trust' }, now);
    assert.throws(() => api.submit(reviewer, reply, now));
    api.review('replies', i, 'approve', now);
  }
  profile(api, 'six', 7);
  assert.throws(() => api.submit('six', reply, now));
  const publicView = api.home('visitor', now + 2 * DAY);
  assert.equal(publicView.spotlight.name, 'Builder 4');
  assert.equal(publicView.banner.name, 'Builder 1');
  assert.equal(publicView.briefs.length, 0);
  assert.ok(!JSON.stringify(publicView).includes('Private response'));
  assert.equal(api.home('visitor', now + 5 * DAY).spotlight, undefined);
  assert.equal(api.home('visitor', now + 9 * DAY).banner.ends, now + 10 * DAY);
  assert.equal(api.home('visitor', now + 10 * DAY).banner, undefined);
  const panel = api.home(user, now).orders[0];
  assert.equal(panel.replies.length, 5);
  assert.deepEqual(panel.summary, [
    { topic: 'Pricing', count: 3 },
    { topic: 'Trust', count: 2 },
  ]);
  const q = {
    action: 'followup',
    brief: panel.id,
    reply: panel.replies[0].id,
    question: 'What would make pricing clearer?',
  };
  assert.throws(() => api.submit('r2', q, now));
  assert.throws(() => api.submit(user, { ...q, reply: 88 }, now));
  api.submit(user, q, now);
  assert.throws(() => api.submit(user, q, now));
  assert.ok(!JSON.stringify(api.home('r1', now)).includes(q.question));
  api.review('followups', 1, 'approve', now);
  assert.equal(api.home('r1', now).earned[0].question, q.question);
  assert.ok(!JSON.stringify(api.home('r2', now)).includes(q.question));
  const answer = { action: 'answer', reply: q.reply, answer: 'Show the full annual price on the signup screen.' };
  assert.throws(() => api.submit('r2', answer, now));
  api.submit('r1', answer, now);
  assert.throws(() => api.submit('r1', answer, now));
  assert.equal(api.home(user, now).orders[0].followup.answer, answer.answer);
  assert.ok(!JSON.stringify(api.home('visitor', now)).includes(answer.answer));
  db.close();
});

test('Checkout requires server confirmation of buyer, session, amount, currency and payment', async () => {
  const db = open(':memory:');
  const response = {
    id: 'cs_example',
    payment_status: 'unpaid',
    client_reference_id: '1',
    amount_total: 799,
    currency: 'usd',
  };
  const mock = async (url, opts) => ({
    ok: true,
    json: async () =>
      opts.method === 'POST' ? { id: 'cs_example', url: 'https://checkout.stripe.com/example' } : response,
  });
  const api = founders(db, { STRIPE_SECRET_KEY: 'stub', PUBLIC_URL: 'https://example.org' }, mock);
  api.submit('a', { action: 'order', kind: 'studio', price: 1 }, 0);
  assert.equal(api.home('a', 0).orders[0].price, 799);
  const order = { action: 'checkout', id: 1 };
  await api.checkout('a', order, 0);
  await assert.rejects(api.checkout('b', order, 0));
  await assert.rejects(api.checkout('a', order, 0));
  response.payment_status = 'paid';
  response.amount_total = 10;
  await assert.rejects(api.checkout('a', order, 0));
  assert.ok(!api.hasPack('a'));
  response.amount_total = 799;
  await api.checkout('a', order, 0);
  assert.ok(api.hasPack('a') && !api.hasPack('b'));
  db.close();
});

test('HTTP serves only the client and keeps identities in separate HTTP-only sessions', async (t) => {
  const db = open(':memory:');
  const server = createServer(db, {});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    db.close();
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  const html = await (await fetch(url)).text();
  assert.match(html, /src="district-traffic\.js"[\s\S]*src="districts\.js"[\s\S]*src="town\.js"[\s\S]*src="season-map\.js"/);
  for (const path of ['/playtest.html', '/playtest.js', '/playtest.css', '/orbit.js'])
    assert.equal((await fetch(url + path)).status, 200);
  const season = await fetch(url + '/season-map.js');
  assert.equal(season.status, 200);
  assert.match(season.headers.get('content-type'), /javascript/);
  const traffic = await fetch(url + '/district-traffic.js');
  assert.equal(traffic.status, 200);
  assert.match(traffic.headers.get('content-type'), /javascript/);
  const districts = await fetch(url + '/districts.js');
  assert.equal(districts.status, 200);
  assert.match(districts.headers.get('content-type'), /javascript/);
  for (const file of ['/serve.js', '/.data/marketfit.sqlite', '/moderate.js', '/districts.test.js', '/districts.browser.js', '/districts.fixture.js', '/season-map.test.js', '/rooms.js', '/study.js', '/study.test.js', '/study.browser.js'])
    assert.equal((await fetch(url + file)).status, 404);
  const post = (data, cookie = '') =>
    fetch(url + '/api/founders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify(data),
    });
  const r = await post({
    action: 'card',
    name: 'Tool',
    url: 'https://example.org',
    description: 'A startup product',
  });
  const cookie = r.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.equal((await (await post({ action: 'home' }, cookie.split(';')[0])).json()).card.name, 'Tool');
  assert.equal((await (await post({ action: 'home' })).json()).card, undefined);
  const account = (data, token = '') =>
    fetch(url + '/api/account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: token },
      body: JSON.stringify(data),
    });
  const { recovery } = await (await account({ action: 'backup' }, cookie.split(';')[0])).json();
  const restore = await account({ action: 'restore', code: recovery });
  const recovered = restore.headers.get('set-cookie').split(';')[0];
  assert.equal((await (await post({ action: 'home' }, recovered)).json()).card.name, 'Tool');
  assert.equal((await account({ action: 'restore', code: recovery })).status, 400);
});
