// One reproducible scenario for the playtest and the renderer's regression tests.
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim'));
  else window.Orbit = factory(window.Sim);
})(function (Sim) {
  'use strict';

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

  function outcome(plan) {
    const { state, draft, reports } = orbit(plan);
    const before = Sim.standings(state);
    const { rec, round } = Sim.advance(state, draft);
    const report = { round, ...Sim.reportData(state, rec, 0, before) };
    return { state, draft, report, reports: [...reports, report] };
  }

  function comparison(first) {
    const pair = [outcome(growth), outcome(premium)];
    if (first === 'premium') pair.reverse();
    const { state, report } = pair[0];
    const traffic = (c) => report.routes[c.id].in + report.routes[c.id].out;
    const rival = state.companies.filter((c) => !c.isPlayer).sort((a, b) => traffic(b) - traffic(a))[0];
    const higher = (field) => (report.kpis[field] > pair[1].report.kpis[field] ? 'A' : 'B');
    return {
      pair,
      correct: {
        company: state.companies.find((c) => c.isPlayer).name,
        direction: report.kpis.dCustomers > 0 ? 'up' : 'down',
        rival: rival.name,
        gray: 'browsing',
        customers: higher('customers'),
        profit: higher('profit'),
        winner: 'stake',
      },
    };
  }
  return { orbit, growth, premium, comparison };
});
