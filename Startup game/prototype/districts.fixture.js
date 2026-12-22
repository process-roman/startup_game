// Shared month-four Practice save for the Districts reference branches.
'use strict';
const Sim = require('./sim');

const growth = {
  price: 18,
  mktSpend: 18,
  mktTarget: 'bargain',
  message: 'demo',
  projects: [{ type: 'winback', seg: 'bargain' }],
};
const premium = {
  price: 36,
  mktSpend: 12,
  mktTarget: 'power',
  message: 'quality',
  projects: [{ type: 'quality' }],
};

function orbit(plan) {
  const state = Sim.newGame({
    seed: 'board-1',
    playerName: 'Orbit',
    industry: 'devtools',
    positioning: 'simple',
    slots: ['player', 'marketer', 'balanced', 'perfectionist', 'research', 'trust'],
  });
  const validate = (move) => Sim.sanitize(state, state.companies[0], move, Sim.getMods(state));
  const moves = [],
    reports = [];
  for (let i = 0; i < 4; i++) {
    const move = validate({
      price: 22,
      mktSpend: 22,
      mktTarget: 'broad',
      message: 'ease',
      projects: i < 2 ? [{ type: 'design' }] : [{ type: 'quality' }, { type: 'service' }],
    });
    const before = Sim.standings(state);
    const { rec, round, explain, whatIfs } = Sim.advance(state, move, { whatIf: true });
    reports.push({
      ...Sim.reportData(state, rec, 0, before),
      round,
      explain,
      whatIfs,
      news: state.news.slice(),
      offers: state.companies[0].offers.map((o) => o.investor),
    });
    moves.push(move);
  }
  return {
    mode: 'practice',
    seed: state.seed,
    state,
    moves,
    reports,
    showReport: null,
    draft: validate(plan),
    feedback: {},
    decisions: [],
  };
}

module.exports = { orbit, growth, premium };
