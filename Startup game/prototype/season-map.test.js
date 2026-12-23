'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Sim = require('./sim');
const Districts = require('./districts');
const Traffic = require('./district-traffic');
const SeasonMap = require('./season-map');
const { roomRequest } = require('./rooms');
const { open, transact } = require('./founders');
const { orbit, premium } = require('./districts.fixture');

function verifyFrame(season, month, seat) {
  const { state, report, reports, row } = SeasonMap.atMonth(season, month);
  const scene = Districts.snapshot(state, report, reports);
  assert.equal(scene.round, month);
  assert.equal(scene.result, month);
  assert.equal(scene.companies[0].seat, seat);
  assert.equal(row.customers, report.kpis.customers);
  assert.equal(row.stake, report.kpis.stake);
  assert.equal(row.profit, report.kpis.profit);
  assert.equal(scene.past.length, month - 1);
  assert.ok(Math.abs(Traffic.totals(scene.companies).net - report.kpis.dCustomers) < 1e-6);
  for (const c of scene.companies) {
    const record = season.state.companies[c.seat].history[month];
    const archive = state.companies[c.seat];
    assert.equal(archive.history.length, month + 1);
    assert.equal(archive.cust, undefined);
    assert.equal(archive.publicCustomers, undefined);
    assert.equal(c.price, report.scene.prices[c.seat]);
    assert.equal(c.customers, record.customers);
    assert.equal(c.share, record.share);
    assert.equal(c.bots, Math.round(record.customers / scene.unit));
    assert.deepEqual(c.traffic, report.routes[c.seat === seat ? 'station' : c.seat]);
  }
  return scene;
}

test('season scrubbing uses only the selected history and keeps all eight official simulations unchanged', () => {
  for (const { id } of Sim.INDUSTRIES) {
    const options = { seed: 'season-replay', playerName: 'Skyline', industry: id, positioning: 'simple' };
    const state = Sim.newGame(options),
      baseline = Sim.newGame(options);
    const season = { state, reports: [] };
    while (!state.finished) {
      const plan = {
        price: state.industry.basePrice * (0.6 + 0.08 * state.round),
        mktSpend: state.round,
        projects: [{ type: 'design' }],
      };
      const before = Sim.standings(state);
      Sim.advance(baseline, Sim.clone(plan));
      const { rec, round } = Sim.advance(state, plan);
      season.reports.push({ round, ...Sim.reportData(state, rec, 0, before) });
    }
    const original = JSON.stringify(season);
    for (const month of [12, 1, 6, 2, 11, 3, 8, 7, 4, 9, 5, 10, 1]) verifyFrame(season, month, 0);
    assert.equal(JSON.stringify(season), original);
    assert.deepEqual(state, baseline);
    assert.deepEqual(Sim.standings(state), Sim.standings(baseline));
  }
});

test('a missing snapshot cannot borrow a later price, building, transfer or month', () => {
  const season = orbit(premium);
  season.reports.splice(1, 1);
  delete season.reports[1].scene;
  assert.equal(SeasonMap.atMonth(season, 0), null);
  assert.equal(SeasonMap.atMonth(season, 5), null);
  for (const month of [2, 3]) {
    const frame = SeasonMap.atMonth(season, month);
    assert.ok(frame.reports.every((r) => r.round <= month));
    const board = Districts.snapshot(frame.state, frame.report, frame.reports);
    for (const co of board.companies) {
      assert.equal(co.price, null);
      assert.equal(co.customers, season.state.companies[co.seat].history[month].customers);
      if (month === 2) assert.equal(co.traffic, undefined);
    }
    assert.equal(frame.state.companies[0].projects.length, 0);
    assert.deepEqual(frame.state.companies[0].ratings, {});
  }
  const legacy = Sim.clone(season);
  delete legacy.state.rounds;
  delete legacy.reports[0].routes.station;
  assert.equal(SeasonMap.atMonth(legacy, 1).report.routes, null);
  assert.equal(SeasonMap.atMonth(legacy, 5), null);
  const scene = verifyFrame(season, 4, 0);
  assert.equal(scene.past[1][0].traffic, undefined);
  const plan = Districts.planMovement(scene, false);
  const end = Districts.frame(plan, 1);
  for (const [i, co] of scene.companies.entries())
    assert.equal(end.filter((p) => p.owner === i).length, co.bots);
});

test('the public room projection follows the viewer through waits, missed moves, reconnection and long replays', (t) => {
  const db = open(':memory:');
  t.after(() => db.close());
  for (const players of [2, 6])
    for (const rounds of [12, 21, 42]) {
      const who = (seat) => 'account-' + seat;
      let now = 9000;
      const call = (seat, data) => transact(db, () => roomRequest(db, who(seat), data, now));
      const { id } = call(0, { action: 'create', name: 'Host', positioning: 'simple', rounds, minutes: 2 });
      const request = (seat, action, fields = {}) => call(seat, { action, id, ...fields });
      assert.equal(request(0, 'resume').game, undefined);
      for (let i = 1; i < players; i++) request(i, 'join', { name: 'Founder ' + i, positioning: 'premium' });
      const waiting = request(1, 'poll', { count: players });
      assert.equal(waiting.game, undefined);
      assert.equal(waiting.roster.length, players);
      request(0, 'start');
      const submitted = request(0, 'move', {
        round: 1,
        decision: { price: 47.56, mktSpend: 64, projects: [{ type: 'quality' }] },
      });
      assert.equal(submitted.ready, true);
      const other = request(1, 'resume');
      assert.equal(other.roster[0].ready, true);
      assert.equal(other.game.state.companies[0].history.length, 1);
      assert.equal(other.game.state.companies[0].mkt.spend, 10);
      assert.equal(other.game.state.companies[0].projects.length, 0);
      assert.equal(request(1, 'poll', { round: 1, count: players }).game, undefined);
      now = other.deadline + 1;
      const late = request(1, 'move', { round: 1, decision: {} });
      assert.ok(late.stale);
      assert.match(late.game.reports[0].explain[0].text, /deadline/);
      const publicGame = late.game;
      assert.equal(publicGame.state.seed, undefined);
      assert.equal(publicGame.state.market.needs, undefined);
      assert.equal(publicGame.moves, undefined);
      for (const co of publicGame.state.companies.filter((c) => !c.isPlayer)) {
        for (const key of ['cash', 'ratings', 'aware', 'cust', 'reports', 'offers', 'loyalty', 'conditions'])
          assert.equal(co[key], undefined);
        assert.deepEqual(Object.keys(co.mkt).sort(), ['message', 'spend', 'target']);
        assert.deepEqual(Object.keys(co.history.at(-1)).sort(), [
          'customers',
          'round',
          'share',
          'stake',
          'valuation',
        ]);
      }
      verifyFrame(publicGame, 1, 1);
      assert.throws(() => request(players, 'resume'));
      now += rounds * late.interval;
      for (const seat of new Set([1, players - 1])) {
        const { game } = request(seat, 'resume');
        assert.ok(game.state.finished);
        assert.equal(game.reports.length, rounds);
        assert.equal(game.state.companies.filter((c) => c.isPlayer).length, 1);
        for (const month of [rounds, 2, 1]) {
          const scene = verifyFrame(game, month, seat);
          assert.equal(scene.companies[0].name, 'Founder ' + seat);
          const plan = Districts.planMovement(scene, month === 2);
          assert.equal(
            Districts.frame(plan, 1).length,
            scene.companies.reduce((n, c) => n + c.bots, 0)
          );
        }
      }
    }
});

test('every seat sees its own blue district and five distinct rivals in rooms of any size', (t) => {
  const db = open(':memory:');
  t.after(() => db.close());
  for (let size = 2; size <= 6; size++) {
    const call = (i, action, id) =>
      roomRequest(
        db,
        'seat' + i,
        {
          action,
          id,
          name: 'Company ' + i,
          positioning: 'simple',
          rounds: 12,
          minutes: 2,
        },
        1000
      );
    const { id } = call(0, 'create');
    for (let i = 1; i < size; i++) call(i, 'join', id);
    call(0, 'start', id);
    for (let i = 0; i < size; i++) {
      const { game } = call(i, 'resume', id);
      const { companies } = Districts.snapshot(game.state);
      assert.equal(companies[0].seat, i);
      assert.equal(companies[0].color, '#2256ee');
      assert.equal(new Set(companies.map((c) => c.color)).size, 6);
      for (const rival of companies.slice(1)) {
        assert.equal(rival.color, game.state.companies[rival.seat].color);
        assert.notEqual(rival.color, '#3063d7');
        assert.notEqual(rival.color, '#ed5e38');
      }
    }
  }
});
