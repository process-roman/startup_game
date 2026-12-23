'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { open, DAY, transact } = require('./founders');
const { invite, studyRequest, report } = require('./study');
const { createServer } = require('./serve');
const { comparison } = require('./orbit');

const noon = Date.parse('2027-01-30T12:00Z');
const date = (d) => new Date(noon + d * DAY).toISOString().slice(0, 10);
const basics = {
  consent: true,
  follow: true,
  day: date(0),
  experience: 'new',
  founder: 'software',
  motion: 'animated',
  device: 'phone',
};
const recall = { company: 'Orbit', direction: 'up', gray: 'browsing', rival: 'Hypeloop' };
const compare = { profit: 'B', customers: 'A', winner: 'stake', next: 'Compare ad budgets', help: 'alone' };

function setup(t) {
  const db = open(':memory:');
  t.after(() => db.close());
  const tokens = invite(db, 'pilot', 8);
  const call = (i, action, fields = {}, d = 0) =>
    transact(db, () => studyRequest(db, { action, token: tokens[i], ...fields }, noon + d * DAY));
  const read = (d = 5) => report(db, 'pilot', noon + d * DAY);
  const session = (i, entry = {}, final = {}) => {
    call(i, 'join', { ...basics, ...entry });
    call(i, 'recall', { ...recall, direction: i % 2 ? 'down' : 'up' });
    call(i, 'compare', { ...compare, ...(i % 2 ? { profit: 'A', customers: 'B' } : {}), ...final });
  };
  return { db, tokens, call, read, session };
}

test('both presentation orders use the reference reports and the approved plans', () => {
  const a = comparison('growth'),
    b = comparison('premium');
  assert.deepEqual(a.pair, b.pair.toReversed());
  assert.deepEqual(a.correct, { ...recall, profit: 'B', customers: 'A', winner: 'stake' });
  assert.deepEqual(b.correct, { ...a.correct, direction: 'down', profit: 'A', customers: 'B' });
  const [growth, premium] = a.pair;
  assert.deepEqual(
    growth.state.companies[0].history.slice(0, 5),
    premium.state.companies[0].history.slice(0, 5)
  );
  for (const [game, customers, profit, stake] of [
    [growth, 7905, 22.2, 5.65],
    [premium, 4079, 71.1, 6.04],
  ]) {
    assert.equal(Math.round(game.report.kpis.customers), customers);
    assert.equal(+game.report.kpis.profit.toFixed(1), profit);
    assert.equal(+(game.report.kpis.stake / 1000).toFixed(2), stake);
  }
  assert.deepEqual(premium.draft.projects, []);
});

test('no enrollment without consent, no duplicate looks, no answer changes on refresh or retries', (t) => {
  const { db, call, read, tokens } = setup(t);
  assert.throws(() => invite(db, 'pilot', 6));
  assert.throws(() => invite(db, 'short', 5));
  assert.equal(call(0, 'status').step, 'intro');
  assert.equal(call(1, 'status').first, 'premium');
  assert.throws(() => call(0, 'join', { ...basics, consent: false }));
  assert.throws(() => call(0, 'join', { ...basics, day: '2027-02-31' }));
  assert.throws(() => call(0, 'feedback', { answers: 'YYY' }));
  assert.equal(read().enrolled, 0);
  assert.equal(call(0, 'join', { ...basics, follow: false, owner: 'ignore' }).look, true);
  assert.equal(call(0, 'join', basics).look, undefined);
  assert.throws(() => call(0, 'visit', { day: date(1) }, 1));
  assert.throws(() => call(0, 'compare', compare));
  assert.throws(() => call(0, 'recall', { ...recall, direction: 'invalid' }));
  assert.equal(call(0, 'recall', recall).step, 'compare');
  call(0, 'recall', { ...recall, direction: 'down' });
  assert.throws(() => call(0, 'compare', { ...compare, next: 'a'.repeat(181) }));
  call(0, 'compare', compare);
  call(0, 'compare', { ...compare, profit: 'A' });
  assert.equal(call(0, 'status').step, 'done');
  assert.equal(read().comprehension.yes, 1);
  assert.equal(read().retention.unknown, 1);
  assert.ok(!JSON.stringify(read()).includes(tokens[0]));
  assert.ok(!JSON.stringify(read()).includes('ignore'));
  assert.deepEqual(call(0, 'withdraw'), { step: 'withdrawn' });
  assert.throws(() => call(0, 'status'));
  assert.equal(read().withdrawn, 1);
  assert.equal(read().enrolled, 0);
  assert.equal(db.prepare('SELECT record FROM playtests WHERE slot=1').get().record, null);
});

test('joint 75% and three-day half thresholds use independent first-time observations only', (t) => {
  const { call, session, read } = setup(t);
  for (let i = 0; i < 8; i++) {
    session(i, {}, i === 6 ? { help: 'assisted' } : i === 7 ? { profit: 'unsure' } : {});
    if (i < 4)
      for (const d of [1, 2, 3]) {
        call(i, 'visit', { day: date(d) }, d);
        call(i, 'visit', { day: date(d) }, d);
      }
    if (i === 4) for (const d of [1, 3]) call(i, 'visit', { day: date(d) }, d);
  }
  const r = read();
  assert.deepEqual(r.comprehension, { n: 8, yes: 6, need: 6, unknown: 0, result: 'met' });
  assert.deepEqual(r.retention, { n: 8, yes: 4, need: 4, unknown: 0, result: 'met' });
  assert.deepEqual(r.sessions[4].days, [true, false, true]);
  assert.deepEqual(r.reasons, []);
  assert.throws(() => call(0, 'visit', { day: date(0) }, 0));
  assert.throws(() => call(0, 'visit', { day: date(3) }, 1));
  assert.throws(() => call(0, 'visit', { day: date(4) }, 4));
  assert.ok(read(3).reasons.some((s) => s.includes('still open')));
});

test('missing follow-up, skipped feedback, assisted answers and early exits stay separate', (t) => {
  const { session, call, read } = setup(t);
  for (let i = 0; i < 6; i++) session(i, { follow: i < 5 }, i >= 3 ? { help: 'assisted' } : {});
  call(6, 'join', basics);
  session(7, { experience: 'returning' });
  assert.equal(read().firstTime, 7);
  assert.equal(read().completed, 6);
  assert.equal(read().optedIn, 6);
  assert.equal(read().comprehension.unknown, 1);
  assert.equal(read().comprehension.result, 'missed');
  assert.equal(read(0).retention.result, 'inconclusive');
  assert.equal(read().retention.result, 'missed');
  for (let i = 0; i < 3; i++) for (const d of [1, 2, 3]) call(i, 'visit', { day: date(d) }, d);
  assert.equal(read().retention.result, 'inconclusive');
  assert.throws(() => call(0, 'feedback', { answers: 'YZS' }));
  call(0, 'feedback', { answers: 'SSS' });
  call(0, 'feedback', { answers: 'Y-Y', note: 'must remain private' });
  assert.equal(read().feedback[0].yes, 1);
  assert.equal(read().feedback[1].skipped, 1);
  assert.equal(read().feedback[2].unsubmitted, 6);
  assert.equal(read().retention.yes, 3);
  assert.ok(!JSON.stringify(read()).includes('must remain private'));
});

test('invitations never create account cookies or return records through the HTTP API', async (t) => {
  const { db, tokens } = setup(t);
  const server = createServer(db, {});
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (action, token = tokens[0]) =>
    fetch(url + '/api/playtest', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, token }),
    });
  assert.equal((await post('status', 'bad')).status, 400);
  assert.equal((await post('report')).status, 400);
  const response = await post('status');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.deepEqual(await response.json(), { first: 'growth', step: 'intro' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  assert.throws(() => createServer(db, { DISTRICTS_STAGE: 'invalid' }));
});
