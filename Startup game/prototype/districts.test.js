'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Sim = require('./sim');
const Districts = require('./districts');

function checkBoard(scene) {
  assert.equal(scene.companies.length, 6);
  for (const wide of [false, true]) {
    const { cells, W, H } = Districts.layout(scene, wide);
    assert.equal(cells.length, 6);
    for (const cell of cells) {
      const co = scene.companies[cell.id];
      const people = Districts.residents(cell, co.bots);
      assert.equal(people.length, Math.round(co.customers / scene.unit));
      assert.ok(cell.shape.length >= 3);
      assert.ok(cell.shape.every((p) => p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H));
      // Check placement against every edge independently of the renderer's hit testing.
      const inBlock = (p) =>
        cell.shape.every((a, i) => {
          const b = cell.shape[(i + 1) % cell.shape.length];
          return (b.x - a.x) * (p.y - a.y) >= (b.y - a.y) * (p.x - a.x) - 1e-6;
        });
      assert.ok(inBlock(cell) && people.every(inBlock), co.name);
      for (const side of [-1, 1]) {
        assert.ok(
          inBlock({
            x: cell.x + side * cell.size * (cell.id ? 112 : 126),
            y: cell.y - cell.size * (cell.id ? 170 : 191),
          }),
          'Sign outside ' + co.name
        );
      }
    }
  }
}

test('Districts is read-only across all eight Practice markets, from setup through month twelve', () => {
  for (const { id } of Sim.INDUSTRIES) {
    const opts = { seed: 'practice-test', industry: id, playerName: 'Cloud & Co', positioning: 'simple' };
    const classic = Sim.newGame(opts),
      mapped = Sim.newGame(opts);
    const first = Districts.snapshot(mapped);
    checkBoard(first);
    assert.equal(first.round, 1);
    assert.equal(first.companies[0].name, opts.playerName);
    assert.equal(first.companies[0].change, 0);
    while (!mapped.finished) {
      const decision = { price: mapped.industry.basePrice, mktSpend: 10, projects: [] };
      const before = Sim.standings(mapped);
      Sim.advance(classic, Sim.clone(decision));
      const { rec, round } = Sim.advance(mapped, Sim.clone(decision));
      const report = { round, ...Sim.reportData(mapped, rec, 0, before) };
      const saved = JSON.stringify({ mapped, report });
      const scene = Districts.snapshot(mapped, report);
      assert.equal(scene.unit, first.unit);
      assert.equal(scene.result, round);
      assert.equal(scene.companies[0].customers, report.kpis.customers);
      assert.equal(scene.companies[0].change, report.kpis.dCustomers);
      checkBoard(scene);
      assert.deepEqual(scene, Districts.snapshot(mapped, report));
      assert.equal(JSON.stringify({ mapped, report }), saved);
      assert.deepEqual(mapped, classic);
      assert.deepEqual(Sim.standings(mapped), Sim.standings(classic));
    }
  }
});

test('viewer in seat 3 sees public counts and the correct rival route with zero switches elsewhere', () => {
  const state = Sim.newGame({
    seed: 'seats',
    playerName: 'Our team',
    positioning: 'trusted',
    slots: ['research', 'balanced', 'marketer', 'player', 'trust', 'lowcost'],
  });
  for (const co of state.companies.filter((c) => !c.isPlayer)) {
    co.publicCustomers = co.id === 0 ? 1 : Sim.totalCust(co);
    delete co.cust;
  }
  const routes = { station: { in: 0, out: 0 }, 0: { in: 42, out: 0 }, 1: { in: 0, out: 0 } };
  const scene = Districts.snapshot(state, { routes });
  assert.deepEqual(
    scene.companies.map((c) => c.seat),
    [3, 0, 1, 2, 4, 5]
  );
  assert.equal(scene.companies[0].name, 'Our team');
  assert.equal(scene.companies[1].customers, 1);
  assert.equal(scene.companies[1].bots, 0);
  assert.equal(scene.companies[1].traffic.in, 42);
  assert.equal(scene.companies[2].traffic.in, 0);
  assert.equal(scene.companies[3].traffic, undefined);
  checkBoard(scene);
});

test('no switches leave every rival exchange at zero even when the market grows', () => {
  const state = Sim.newGame({ seed: 'no-switches', playerName: 'Nova', positioning: 'simple' });
  const routes = { station: { in: 35, out: 10 } };
  for (const c of state.companies.filter((c) => !c.isPlayer)) routes[c.id] = { in: 0, out: 0 };
  const scene = Districts.snapshot(state, { routes, kpis: { dCustomers: 25 } });
  assert.equal(scene.companies[0].change, 25);
  assert.equal(scene.companies[0].traffic.in, 35);
  for (const c of scene.companies.slice(1)) {
    assert.equal(c.traffic.in, 0);
    assert.equal(c.traffic.out, 0);
  }
});

test('Orbit month-five growth and contraction match the reference save and remain reproducible', () => {
  const start = Sim.newGame({
    seed: 'board-1',
    playerName: 'Orbit',
    industry: 'devtools',
    positioning: 'simple',
    slots: ['player', 'marketer', 'balanced', 'perfectionist', 'research', 'trust'],
  });
  for (let i = 0; i < 4; i++)
    Sim.advance(start, {
      price: 22,
      mktSpend: 22,
      mktTarget: 'broad',
      message: 'ease',
      projects: i < 2 ? [{ type: 'design' }] : [{ type: 'quality' }, { type: 'service' }],
    });
  const baseline = Districts.snapshot(start);
  assert.equal(baseline.companies[0].bots, 25);
  const area = (scene) => {
    const poly = Districts.layout(scene, false).cells[0].shape;
    return (
      poly.reduce((sum, a, i) => {
        const b = poly[(i + 1) % poly.length];
        return sum + a.x * b.y - b.x * a.y;
      }, 0) / 2
    );
  };
  for (const [expected, bots, plan] of [
    [
      7905,
      32,
      {
        price: 18,
        mktSpend: 18,
        mktTarget: 'bargain',
        message: 'demo',
        projects: [{ type: 'winback', seg: 'bargain' }],
      },
    ],
    [
      4079,
      16,
      { price: 36, mktSpend: 12, mktTarget: 'power', message: 'quality', projects: [{ type: 'quality' }] },
    ],
  ]) {
    const state = Sim.clone(start);
    const { rec, round } = Sim.advance(state, plan);
    const report = { round, ...Sim.reportData(state, rec, 0, Sim.standings(start)) };
    const scene = Districts.snapshot(state, report);
    const co = scene.companies[0];
    assert.equal(Math.round(co.before), 6352);
    assert.equal(Math.round(co.customers), expected);
    assert.equal(co.bots, bots);
    assert.equal(Math.sign(area(scene) - area(baseline)), Math.sign(co.change));
    checkBoard(scene);
    assert.deepEqual(
      Districts.layout(scene, false),
      Districts.layout(Districts.snapshot(Sim.clone(state), Sim.clone(report)), false)
    );
  }
});
