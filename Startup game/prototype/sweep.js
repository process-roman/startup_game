// Parameter sweep: node sweep.js '{"cheapW":[0.6,0.7]}' [matches]
// Prints win rates per strategy for every combination of TUNE values.
const Sim = require('./sim.js');
const grid = JSON.parse(process.argv[2] || '{}');
const N = Number(process.argv[3]) || 300;
const base = ['marketer', 'perfectionist', 'lowcost', 'trust', 'research', 'balanced'];

function combos(g) {
  const keys = Object.keys(g);
  if (!keys.length) return [{}];
  const [k, ...rest] = keys;
  const sub = combos(Object.fromEntries(rest.map((r) => [r, g[r]])));
  return g[k].flatMap((v) => sub.map((s) => Object.assign({ [k]: v }, s)));
}

for (const combo of combos(grid)) {
  Object.assign(Sim.TUNE, combo);
  const wins = {};
  base.forEach((b) => (wins[b] = 0));
  for (let m = 0; m < N; m++) {
    const seed = 'sw-' + m;
    const slots = base.slice(m % 6).concat(base.slice(0, m % 6));
    const st = Sim.newGame({ seed, slots });
    while (!st.finished) Sim.advance(st, null);
    wins[Sim.standings(st)[0].personality]++;
  }
  const rates = base.map((b) => wins[b] / N);
  const max = Math.max(...rates);
  const ent = -rates.filter((x) => x > 0).reduce((a, x) => a + x * Math.log(x), 0) / Math.log(6);
  console.log(JSON.stringify(combo).padEnd(40), 'max', (max * 100).toFixed(0).padStart(3) + '%', 'spread', ent.toFixed(2),
    base.map((b, i) => b.slice(0, 5) + ' ' + (rates[i] * 100).toFixed(0)).join('  '));
}
