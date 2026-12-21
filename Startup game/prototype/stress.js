// Reproduce two pricing tactics on the same seeded bot lineups as the playtest.
// Each company gets a separate copy. Only its price changes for one month.
'use strict';
const S = require('./sim');
const { base, shuffle } = require('./lineup');

function run(series, n) {
  const dip = series === 'dip';
  let wins = 0;
  for (let m = 0; m < n; m++) {
    const seed = series + '-' + m;
    const slots = dip ? base.slice(m % 6).concat(base.slice(0, m % 6)) : shuffle(base, seed);
    const game = S.newGame({ seed, slots });
    while (game.round < (dip ? 9 : 12)) S.advance(game, null);
    const moves = game.companies.map((c) => S.botDecide(game, c));

    for (const company of game.companies) {
      const id = company.id;
      const branch = S.clone(game);
      const choices = moves.slice();
      const price = dip ? moves[id].price * 0.35 : game.industry.basePrice * 3;
      choices[id] = { ...moves[id], price };
      if (dip) {
        // Resume the original bot policy after the one-month discount.
        branch.companies[id].isPlayer = true;
        S.advance(branch, choices[id]);
        branch.companies[id].isPlayer = false;
        while (!branch.finished) S.advance(branch, null);
      } else S.resolveRound(branch, choices);
      if (S.standings(branch)[0].id === id) wins++;
    }
  }
  const total = n * base.length;
  const tactic = dip ? 'month 9 price cut to 35%' : 'maximum final price';
  console.log(series, tactic, wins + '/' + total, ((100 * wins) / total).toFixed(2) + '% wins');
}

run('bal', 1000);
run('dip', 200);
run('holdout', 500);
