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

test('every sign and office stays clear of streets throughout expansion and contraction', () => {
  // Each company goes from one extreme to the other in all 64 combinations.
  for (let mask = 0; mask < 64; mask++) {
    const companies = Array.from({ length: 6 }, (_, id) => {
      const grows = mask & (1 << id);
      return { before: grows ? 1 : 25000, customers: grows ? 25000 : 1 };
    });
    for (const [wide, width] of [
      [false, 960],
      [false, 1070],
      [false, 1260],
      [true, 1500],
    ]) {
      for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
        const { cells } = Districts.layout({ companies }, wide, progress, width);
        for (const c of cells) {
          assert.ok(c.size >= 0.5 && c.half >= 96);
          for (const a of [-1, 1]) {
            // Four outer corners of the entire nameplate and building footprint.
            const x = c.x + a * c.half;
            for (const y of [c.y + c.sign - 27, c.y + 66 * c.size]) {
              for (let i = 0; i < c.shape.length; i++) {
                const p = c.shape[i],
                  q = c.shape[(i + 1) % c.shape.length];
                const dx = q.x - p.x,
                  dy = q.y - p.y;
                assert.ok(dx * (y - p.y) - dy * (x - p.x) >= 11.99 * Math.hypot(dx, dy) - 1e-6);
              }
            }
          }
        }
      }
    }
  }
});

test('pinching tracks the point under moving fingers and respects the zoom limits', () => {
  const camera = { x: 480, y: 750, z: 1 };
  const world = { W: 960, H: 1500 };
  const start = { x: 320, y: 600 },
    end = { x: 400, y: 690 };
  const result = Districts.transform(camera, world, start, end, 2);
  assert.deepEqual(result, { x: 360, y: 630, z: 2 });
  assert.deepEqual(Districts.transform(result, world, end, start, 0.5), camera);
  assert.equal(Districts.transform(camera, world, start, end, 8).z, 3);
  assert.equal(Districts.transform(camera, world, start, end, 0.1).z, 1);
});

// Reported amounts are continuous. The cast of walkers is an independent,
// deterministic sample which must finish at the six rounded populations.
test('monthly traffic reconciles in every market and retained customers keep their identities', () => {
  for (const { id } of Sim.INDUSTRIES) {
    const state = Sim.newGame({
      seed: 'crossings',
      industry: id,
      playerName: 'Orbit',
      positioning: 'simple',
    });
    const reports = [];
    let previous = Districts.planMovement(Districts.snapshot(state), false).people;
    while (!state.finished) {
      const standings = Sim.standings(state);
      const { rec, round } = Sim.advance(state, {
        price: state.industry.basePrice * (state.round % 2 ? 0.75 : 1.5),
        mktSpend: 15,
        projects: [],
      });
      const report = { round, ...Sim.reportData(state, rec, 0, standings) };
      reports.push(report);
      const before = JSON.stringify({ state, reports });
      const scene = Districts.snapshot(state, report, reports);
      const plan = Districts.planMovement(scene, false);
      const { flows, trips, people } = plan;
      assert.ok(Math.abs(flows.exact.net - report.kpis.dCustomers) < 1e-6);
      assert.deepEqual(plan.previous, previous);
      assert.deepEqual(Districts.frame(plan, 0), previous.flat());
      assert.deepEqual(Districts.frame(plan, 1), people.flat());
      assert.deepEqual(
        people.map((row) => row.length),
        scene.companies.map((c) => c.bots)
      );
      assert.equal(
        flows.before[0] + trips.filter((t) => t.to === 0).length - trips.filter((t) => t.from === 0).length,
        flows.after[0]
      );
      for (const trip of trips) {
        const { from, to, route } = trip;
        assert.ok((from === 0) !== (to === 0));
        const other = scene.companies[Math.max(0, from === 0 ? to : from)];
        assert.ok(other.traffic[to === 0 ? 'in' : 'out'] > 0);
        if (from >= 0) assert.ok(previous[from].some((p) => p.id === trip.id));
        if (to >= 0) assert.ok(people[to].some((p) => p.id === trip.id));
        assert.ok(
          route.steps.some((s) =>
            plan.start.roads.some((e) => {
              const onEdge = (p) =>
                Math.abs(
                  Math.hypot(e.a.x - p.x, e.a.y - p.y) + Math.hypot(e.b.x - p.x, e.b.y - p.y) - e.len
                ) < 1e-6;
              return onEdge(s.a) && onEdge(s.b);
            })
          ),
          'Every transfer walks on the street network'
        );
      }
      for (let i = 0; i <= 20; i++) {
        const cast = Districts.frame(plan, i / 20);
        assert.equal(new Set(cast.map((p) => p.id)).size, cast.length);
        for (const p of cast.filter((p) => p.at)) {
          const inLot = (slot) =>
            slot >= 0 &&
            plan.start.cells[slot].shape.every((a, j, poly) => {
              const b = poly[(j + 1) % poly.length];
              return (b.x - a.x) * (p.at.y - a.y) >= (b.y - a.y) * (p.at.x - a.x);
            });
          const expected = p.to < 0 ? (inLot(p.from) ? p.from : -1) : inLot(p.to) ? p.to : p.from;
          assert.equal(p.owner, expected, 'Shirt follows the crossing');
          for (const c of plan.start.cells) {
            const dx = Math.abs(c.x - p.at.x),
              dy = p.at.y - c.y;
            assert.ok(
              dx > c.half + 15 || dy < c.sign - 46 || dy > 66 * c.size + 18,
              'Path crosses a sign or office'
            );
          }
        }
      }
      previous = people;
      assert.equal(JSON.stringify({ state, reports }), before);
    }
  }
});

test('equal opposite flows, sub-bot changes and unreported rival changes stay distinct', () => {
  const scene = Districts.snapshot(
    Sim.newGame({ seed: 'net-zero', industry: 'devtools', positioning: 'simple' })
  );
  scene.result = 1;
  const [me, rival, other] = scene.companies;
  me.traffic = { in: 250, out: 250 };
  rival.traffic = { in: 500, out: 500 };
  other.customers += 3 * scene.unit;
  const plan = Districts.planMovement(scene, true);
  assert.equal(plan.flows.exact.net, 0);
  assert.equal(plan.trips.length, 6);
  assert.equal(plan.trips.filter((t) => t.from === 1).length, 2);
  assert.equal(plan.trips.filter((t) => t.to === 1).length, 2);
  assert.equal(plan.trips.filter((t) => t.to === -1).length, 1);
  assert.ok(plan.trips.every((t) => t.from !== 2 && t.to !== 2));
  assert.equal(plan.people[2].length, plan.previous[2].length + 3);
  for (const row of plan.people)
    for (const p of row) {
      assert.ok(
        plan.finish.cells[p.owner].shape.every((a, j, poly) => {
          const b = poly[(j + 1) % poly.length];
          return (b.x - a.x) * (p.spot.y - a.y) >= (b.y - a.y) * (p.spot.x - a.x);
        })
      );
    }
  me.traffic = { in: 21, out: 1 };
  me.customers += 20;
  rival.traffic = { in: 0, out: 0 };
  const tiny = Districts.planMovement(scene, false);
  assert.equal(tiny.flows.exact.net, 20);
  assert.equal(tiny.trips.length, 0);
  assert.deepEqual(
    tiny.previous[0].map((p) => p.id),
    tiny.people[0].map((p) => p.id)
  );
});
