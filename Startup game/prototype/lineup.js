'use strict';
const Sim = require('./sim');
const base = ['marketer', 'perfectionist', 'lowcost', 'trust', 'research', 'balanced'];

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

module.exports = { base, shuffle };
