// Balance runner: node balance.js [matches] [--random]
// Plays all-bot matches and reports win rates per strategy.
const Sim = require('./sim.js');

const N = Number(process.argv[2]) || 1000;
const withRandom = process.argv.includes('--random');
const base = ['marketer', 'perfectionist', 'lowcost', 'trust', 'research', 'balanced'];

const stats = {};
const add = (k) => (stats[k] = stats[k] || { wins: 0, games: 0, stake: 0, share: 0, rank: 0, distress: 0, raised: 0 });
const byIndustry = {};
let events = 0, pitches = 0, pitchWins = 0, topShare = [], margins = [];

function shuffle(arr, seed) {
  const a = arr.slice();
  let x = Sim.hashStr(seed);
  for (let i = a.length - 1; i > 0; i--) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const j = x % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

for (let m = 0; m < N; m++) {
  const seed = 'bal-' + m;
  let slots = shuffle(base, seed);
  if (withRandom) slots[m % 6] = 'random';
  const st = Sim.newGame({ seed, slots });
  const distressed = new Set();
  while (!st.finished) {
    const res = Sim.advance(st, null);
    st.companies.forEach((c) => { if (c.distress) distressed.add(c.personality); });
    Object.values(res.rec.byCo).forEach((cr) => {
      if (cr.pitch) { pitches++; if (cr.pitch.success) pitchWins++; }
    });
  }
  events += st.events.history.length;
  const table = Sim.standings(st);
  const ind = st.industry.id;
  byIndustry[ind] = byIndustry[ind] || {};
  table.forEach((row, rank) => {
    const s = add(row.personality);
    const c = st.companies.find((x) => x.id === row.id);
    s.games++; s.stake += row.stake; s.share += row.share; s.rank += rank + 1;
    s.raised += c.raised;
    if (distressed.has(row.personality)) s.distress++;
    if (rank === 0) { s.wins++; byIndustry[ind][row.personality] = (byIndustry[ind][row.personality] || 0) + 1; }
  });
  topShare.push(table.map((r) => r.share).sort((a, b) => b - a)[0]);
  st.companies.forEach((c) => {
    const h = c.history.slice(-3);
    const rev = h.reduce((a, x) => a + x.revenue, 0);
    margins.push(h.reduce((a, x) => a + x.profit, 0) / rev);
  });
}

const pct = (x) => (100 * x).toFixed(1) + '%';
console.log(`\n${N} matches, 6 companies, ${Sim.ROUNDS} months${withRandom ? ' (one random bot per match)' : ''}\n`);
console.log('strategy        win%   avgRank  avgStake($K)  avgShare  distress%  avgRaised');
Object.entries(stats).sort((a, b) => b[1].wins - a[1].wins).forEach(([k, s]) => {
  console.log(
    k.padEnd(15),
    pct(s.wins / s.games).padStart(6),
    (s.rank / s.games).toFixed(2).padStart(8),
    Math.round(s.stake / s.games).toString().padStart(12),
    pct(s.share / s.games).padStart(9),
    pct(s.distress / s.games).padStart(10),
    Math.round(s.raised / s.games).toString().padStart(10),
  );
});
topShare.sort((a, b) => a - b);
margins.sort((a, b) => a - b);
console.log(`\nleader share median ${pct(topShare[Math.floor(N / 2)])}, p90 ${pct(topShare[Math.floor(N * 0.9)])}`);
console.log(`final margin median ${pct(margins[Math.floor(margins.length / 2)])}, p10 ${pct(margins[Math.floor(margins.length * 0.1)])}, p90 ${pct(margins[Math.floor(margins.length * 0.9)])}`);
console.log(`events per match ${(events / N).toFixed(2)}, pitch success ${pct(pitchWins / Math.max(1, pitches))} of ${pitches}`);
console.log('\nwins by industry:');
Object.entries(byIndustry).forEach(([ind, w]) => console.log(' ', ind.padEnd(10), JSON.stringify(w)));
