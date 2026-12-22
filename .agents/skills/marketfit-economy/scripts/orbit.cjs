'use strict';

// Compare the two approved Districts examples against the repository's real simulator.
// No network, saves, services or accounts are used.
const assert = require('node:assert/strict');
const path = require('node:path');
const args = process.argv.slice(2);
const observe = args.includes('--observe');
const root = path.resolve(args.find(arg => !arg.startsWith('--')) || process.cwd());
const S = require(path.join(root, 'Startup game', 'prototype', 'sim.js'));
const options = {
  seed: 'board-1', playerName: 'Orbit', positioning: 'simple', industry: 'devtools',
  slots: ['player', 'marketer', 'balanced', 'perfectionist', 'research', 'trust']
};
const choices = {
  'Win switchers': {
    price: 18, mktSpend: 18, mktTarget: 'bargain', message: 'demo',
    projects: [{type: 'winback', seg: 'bargain'}]
  },
  'Sell premium': {
    price: 36, mktSpend: 12, mktTarget: 'power', message: 'quality',
    projects: [{type: 'quality'}]
  }
};

function nearlyEqual(a, b, message) {
  assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) < 1e-6,
    message + ' (' + a + ' vs ' + b + ')');
}

function step(state, plan) {
  const founder = state.companies[0];
  const old = S.totalCust(founder);
  const before = S.standings(state);
  const validated = S.sanitize(state, founder, S.clone(plan), S.getMods(state));
  const turn = S.advance(state, validated);
  const report = S.reportData(state, turn.rec, 0, before);
  const {station, ...rivals} = report.routes;
  const sum = direction => Object.values(rivals).reduce((n,r) => n + r[direction], 0);
  const net = station.in + sum('in') - sum('out') - station.out;
  nearlyEqual(net, report.kpis.dCustomers, 'Route totals disagree with the report');
  nearlyEqual(net, S.totalCust(founder)-old, 'Route totals disagree with the business');
  for (const segment of S.SEGS) {
    const total = state.companies.reduce((n, c) => {
      assert.ok(c.cust[segment] >= 0 && Number.isFinite(c.cust[segment]), 'Invalid customer count');
      return n + c.cust[segment];
    }, 0);
    assert.ok(total <= state.market.size[segment] + 1e-6, 'Too many buyers in ' + segment);
  }
  const h = founder.history.at(-1);
  return {
    month: h.round, customers: Math.round(h.customers), net: Math.round(net),
    botsAt250: Math.round(h.customers/250), profitK: Number(h.profit.toFixed(1)),
    stakeM: Number((h.stake/1000).toFixed(2)), projects: validated.projects.map(p=>p.type).join(', ') || 'none',
    firstTime: Math.round(station.in), won: Math.round(sum('in')), lost: Math.round(sum('out')),
    exited: Math.round(station.out)
  };
}

function opening() {
  const state = S.newGame(S.clone(options));
  let last;
  for(let m=1;m<=4;m++) {
    last = step(state, {price:22, mktSpend:22, mktTarget:'broad', message:'ease',
      projects:m<=2 ? [{type:'design'}] : [{type:'quality'},{type:'service'}]});
  }
  return {state,last};
}

const {state, last} = opening();
assert.deepStrictEqual(opening().state,state,'Month four did not reproduce');
const rows = {'Month four':last};
for(const [label,plan] of Object.entries(choices)) {
  const a=S.clone(state), b=S.clone(state);
  rows[label]=step(a,plan);
  assert.deepStrictEqual(step(b,plan), rows[label], label+' report did not reproduce');
  assert.deepStrictEqual(a,b,label+' state did not reproduce');
}
console.table(rows);
console.log('Replays and customer flows agree before rounding. Individual columns are rounded independently.');
const expected = {
  'Month four':[4,6352,25,37.6,5.33],
  'Win switchers':[5,7905,32,22.2,5.65],
  'Sell premium':[5,4079,16,71.1,6.04]
};
const fields=['month','customers','botsAt250','profitK','stakeM'];
const changed=[];
for (const [name,values] of Object.entries(expected)) {
  fields.forEach((key,i)=>{
    if(rows[name][key]!==values[i]) changed.push({name,key,baseline:values[i],actual:rows[name][key]});
  });
}
if (changed.length) {
  console.table(changed);
  console.log('Differences from a92c6be found. Check whether the game rules changed intentionally.');
  if (!observe) process.exitCode=1;
} else console.log('All three displayed results match a92c6be.');
