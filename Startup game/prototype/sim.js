/* Marketfit simulation engine.
 * Pure, deterministic (seeded) and JSON-serialisable state, shared by the
 * browser game (index.html) and the Node balance runner (balance.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- RNG
  function hashStr(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rng(state, ...keys) { return mulberry32(hashStr(state.seed + '|' + keys.join('|'))); }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const sum = (arr) => arr.reduce((a, b) => a + b, 0);

  // ---------------------------------------------------------- constants
  const VERSION = 2;
  const ROUNDS = 12;
  const TUNE = { fitPow: 1.3, offerPow: 1.6, broad: 0.33, focus: 1.4, upkeep: 2.0, adopt: 0.1, gW: 10, mW: 0.8, cheapW: 0.75 };
  const MP = 3;
  const SEGS = ['bargain', 'mainstream', 'power', 'cautious'];
  const ATTRS = ['q', 'd', 's'];
  const ATTR_NAME = { q: 'product quality', d: 'design & ease of use', s: 'customer service', e: 'efficiency', price: 'price' };

  const SEG_INFO = {
    bargain: {
      name: 'Bargain hunters', short: 'Bargain', size: 0.34, refMult: 0.6, sens: 3.0,
      needs: { q: 4, d: 3, s: 3 }, care: { price: 0.5, q: 0.25, d: 0.15, s: 0.1 },
      reconsider: 0.22, drift: { q: 0.05, d: 0.03, s: 0 }, trustW: 0.5,
    },
    mainstream: {
      name: 'Busy mainstream', short: 'Mainstream', size: 0.3, refMult: 1.0, sens: 2.2,
      needs: { q: 5, d: 6, s: 4 }, care: { price: 0.25, q: 0.2, d: 0.4, s: 0.15 },
      reconsider: 0.18, drift: { q: 0.04, d: 0.1, s: 0.02 }, trustW: 1,
    },
    power: {
      name: 'Power users', short: 'Power', size: 0.2, refMult: 1.5, sens: 1.5,
      needs: { q: 7, d: 5, s: 4 }, care: { price: 0.1, q: 0.55, d: 0.2, s: 0.15 },
      reconsider: 0.14, drift: { q: 0.12, d: 0.03, s: 0.02 }, trustW: 0.8,
    },
    cautious: {
      name: 'Cautious buyers', short: 'Cautious', size: 0.16, refMult: 1.25, sens: 1.7,
      needs: { q: 5, d: 4, s: 7 }, care: { price: 0.2, q: 0.2, d: 0.1, s: 0.5 },
      reconsider: 0.12, drift: { q: 0.03, d: 0.02, s: 0.06 }, trustW: 2.4,
    },
  };

  const INDUSTRIES = [
    { id: 'devtools', name: 'Developer tools', product: 'developer tool', basePrice: 25, unitCost: 7.5, market: 80000, churn: 1, tag: 'software' },
    { id: 'workspace', name: 'Team workspaces', product: 'team workspace', basePrice: 16, unitCost: 5, market: 125000, churn: 0.95, tag: 'software' },
    { id: 'ai', name: 'AI writing assistants', product: 'writing assistant', basePrice: 10, unitCost: 4.1, market: 200000, churn: 1.25, tag: 'software' },
    { id: 'invoicing', name: 'Invoicing software for freelancers', product: 'invoicing app', basePrice: 20, unitCost: 6.5, market: 100000, churn: 0.9, tag: 'software' },
    { id: 'habits', name: 'Habit-tracker apps', product: 'habit app', basePrice: 8, unitCost: 2.6, market: 250000, churn: 1.25, tag: 'software' },
    { id: 'petfood', name: 'Pet-food subscriptions', product: 'pet-food box', basePrice: 40, unitCost: 17, market: 50000, churn: 1.0, tag: 'physical' },
    { id: 'language', name: 'Language-learning apps', product: 'language app', basePrice: 12, unitCost: 3.9, market: 170000, churn: 1.15, tag: 'software' },
    { id: 'mealkits', name: 'Meal-kit delivery', product: 'meal kit', basePrice: 50, unitCost: 24, market: 40000, churn: 1.3, tag: 'physical' },
  ];

  const RULES = {
    invoicing: 'Migration is costly. Customers of trusted providers (60+ reputation) reconsider 20% less.',
    habits: 'New signups reconsider more next month. Design 6+ fixes onboarding.',
    language: 'Easy onboarding (design 6+) doubles referrals.',
    devtools: 'Power users test integrations. Quality 6+ increases their buying preference by 20%.',
    workspace: 'Teams rely on support. Service below 5 increases switching pressure by 20%.',
    ai: 'Inference gets expensive. Above 8% share, efficiency below 5 raises unit costs by 20%.',
    mealkits: 'Ingredients spoil. When demand shrinks, half the cost of surplus boxes is lost. Efficiency 6+ prevents waste.',
    petfood: 'Volume discount! Reach 8% share with efficiency 5+ for 15% cheaper fulfillment.',
  };

  const POSITIONS = {
    affordable: {
      name: 'Affordable', blurb: 'Low price, lean operations. Bargain hunters notice you first.', weakness: 'Thin margins per customer.',
      priceMult: 0.75, r: { q: 3, d: 3, s: 3, e: 5 }, rep: 50,
      aware: { bargain: 0.32, mainstream: 0.14, power: 0.08, cautious: 0.1 },
    },
    premium: {
      name: 'Premium', blurb: 'Stronger product at a high price. Power users notice you first.', weakness: 'Needs a great product to justify the price.',
      priceMult: 1.45, r: { q: 5, d: 4, s: 3, e: 2 }, rep: 50,
      aware: { bargain: 0.06, mainstream: 0.12, power: 0.32, cautious: 0.12 },
    },
    simple: {
      name: 'Simple', blurb: 'Easy to use at a fair price. Mainstream buyers notice you first.', weakness: 'Fewer advanced capabilities.',
      priceMult: 1.0, r: { q: 3, d: 5, s: 3, e: 3 }, rep: 50,
      aware: { bargain: 0.12, mainstream: 0.32, power: 0.08, cautious: 0.12 },
    },
    trusted: {
      name: 'Trusted', blurb: 'Great support and a solid reputation. Cautious buyers notice you first.', weakness: 'Support is expensive to run.',
      priceMult: 1.15, r: { q: 4, d: 3, s: 5, e: 2 }, rep: 58,
      aware: { bargain: 0.08, mainstream: 0.12, power: 0.1, cautious: 0.32 },
    },
  };

  const PROJECTS = {
    quality: { name: 'Product upgrade', desc: '+1 product quality', base: 24, mp: 2, delay: 2, rating: 'q' },
    design: { name: 'Design overhaul', desc: '+1 design & ease of use', base: 18, mp: 2, delay: 1, rating: 'd' },
    service: { name: 'Support hire', desc: '+1 customer service', base: 14, mp: 1, delay: 1, rating: 's' },
    efficiency: { name: 'Ops automation', desc: '+1 efficiency: lower cost per customer', base: 18, mp: 2, delay: 2, rating: 'e' },
    pulse: { name: 'Customer pulse', desc: 'Quick survey of one segment. Cheap, can mislead.', base: 8, mp: 1, needsSeg: true },
    study: { name: 'Full VOC study', desc: 'All segments: priorities, expectations, price feel.', base: 22, mp: 3 },
    intel: { name: 'Competitor intel', desc: "See every rival's capabilities and projects.", base: 8, mp: 1 },
    pitch: { name: 'Pitch investors', desc: 'Long-shot funding attempt. Takes the whole month.', base: 10, mp: 3 },
    winback: { name: 'Win-back offer', desc: 'Double your pull on rival switchers in one segment. Give those won 30% off this month.', base: 6, mp: 2, needsSeg: true },
    restructure: { name: 'Restructure', desc: 'Cut one capability by 1 to lower upkeep. Reputation −2.', base: 5, mp: 1, needsRating: true },
  };

  const MESSAGES = {
    demo: { name: 'See a demo', attr: null },
    price: { name: 'Lowest price', attr: 'price' },
    quality: { name: 'Best quality', attr: 'q' },
    ease: { name: 'Easiest to use', attr: 'd' },
    trust: { name: 'Most trusted', attr: 's' },
  };

  const PERSONALITIES = {
    marketer: { company: 'Hypeloop', style: 'Aggressive marketer', position: 'simple', color: '#d9480f' },
    perfectionist: { company: 'Craftline', style: 'Product perfectionist', position: 'premium', color: '#7048e8' },
    lowcost: { company: 'Cheapr', style: 'Low-cost operator', position: 'affordable', color: '#2b8a3e' },
    trust: { company: 'Steadfast', style: 'Trust specialist', position: 'trusted', color: '#0c8599' },
    research: { company: 'Signal & Co', style: 'Research-led strategist', position: null, color: '#c2255c' },
    balanced: { company: 'Middleway', style: 'Balanced generalist', position: 'simple', color: '#e67700' },
    random: { company: 'Coinflip', style: 'Random', position: null, color: '#868e96' },
  };
  const PLAYER_COLOR = '#ed5e38';

  // --------------------------------------------------------------- events
  function baseMods() {
    return {
      priceSens: { bargain: 1, mainstream: 1, power: 1, cautious: 1 },
      unitCost: 1, adopt: 1, mkt: 1, wom: 1, pitch: 0, offerMult: 1, projectCost: 1,
      smallBrand: 0, outside: 1, repDrainService: 0, trustBoost: 0,
    };
  }
  const EVENTS = {
    subfatigue: {
      name: () => 'Subscription Fatigue', dur: 3, conflicts: ['sockpanic'],
      text: 'Buyers are auditing their subscriptions. Every segment is more price-sensitive.',
      opp: 'Cheaper offers win more switchers.',
      apply(m) { SEGS.forEach((s) => { m.priceSens[s] *= 1.35; }); },
    },
    privacy: {
      name: () => 'Privacy Backlash', dur: 3,
      text: 'A data scandal hits the industry. Reputation matters more, and companies with service below 5 lose reputation each month.',
      opp: 'Strong support teams gain ground with cautious buyers.',
      apply(m) { m.trustBoost += 0.6; m.repDrainService = 5; },
    },
    cheapcap: {
      name: () => 'Cheap Capital Returns', dur: 4, conflicts: ['recession'],
      text: 'Investors are back. Pitches succeed more often and offers are 40% larger.',
      opp: 'A good moment to raise.',
      apply(m) { m.pitch += 0.15; m.offerMult *= 1.4; },
    },
    costshock: {
      name: (st) => (st.industry.tag === 'software' ? 'Cloud Bill Shock' : 'Supply Chain Breakdown'), dur: 3, severe: true,
      text: 'Delivery costs rise 30% for everyone.',
      opp: 'Efficient operators keep their margins.',
      apply(m) { m.unitCost *= 1.3; },
    },
    smallbrand: {
      name: () => 'Small Brand Summer', dur: 3,
      text: 'Buyers are rooting for underdogs. Companies under 12% market share get free awareness.',
      opp: 'Small companies can catch up.',
      apply(m) { m.smallBrand = 0.07; },
    },
    focuspill: {
      name: () => 'The Focus Pill', dur: 3,
      text: 'A productivity craze adds new Power users and raises product expectations for the rest of the season.',
      opp: 'Fresh Power users are shopping around.',
      once(st) {
        st.market.size.power += Math.round(st.industry.market * 0.08);
        st.market.needs.power.q += 0.7;
      },
      apply() {},
    },
    influencer: {
      name: () => 'Influencer Meltdown', dur: 3,
      text: 'Paid promotion is out of fashion. Marketing works 40% worse and word of mouth works 50% better.',
      opp: 'Happy customers bring in more customers.',
      apply(m) { m.mkt *= 0.6; m.wom *= 1.5; },
    },
    recession: {
      name: () => 'Mild Recession', dur: 4, severe: true, conflicts: ['cheapcap', 'sockpanic'],
      text: 'Half as many new buyers enter the market, and Bargain and Mainstream buyers watch prices harder.',
      opp: 'Cheap offers and loyal customer bases hold up.',
      apply(m) { m.adopt *= 0.5; m.priceSens.bargain *= 1.25; m.priceSens.mainstream *= 1.2; m.pitch -= 0.05; },
    },
    designviral: {
      name: () => 'Design Goes Viral', dur: 3,
      text: 'A design-award video blows up. Mainstream buyers now expect better design for the rest of the season.',
      opp: 'Well-designed products pull ahead with Mainstream buyers.',
      once(st) { st.market.needs.mainstream.d += 1; },
      apply() {},
    },
    talentwars: {
      name: () => 'Talent Wars', dur: 3,
      text: 'Engineers are scarce. Every project costs 30% more.',
      opp: 'Marketing and pricing are unaffected.',
      apply(m) { m.projectCost *= 1.3; },
    },
    sockpanic: {
      name: () => 'The Great Sock Panic', dur: 2, conflicts: ['subfatigue', 'recession'],
      text: 'An absurd rumour that socks will be banned sets off a national shopping frenzy. 60% more new buyers shop around, and Bargain hunters care less about price.',
      opp: 'Grab first-time buyers while they are spending.',
      apply(m) { m.adopt *= 1.6; m.priceSens.bargain *= 0.7; },
    },
  };

  function getMods(state) {
    const m = baseMods();
    state.events.active.forEach((a) => EVENTS[a.id].apply(m));
    return m;
  }
  function eventName(state, id) { return EVENTS[id].name(state); }

  // ------------------------------------------------------------- helpers
  function totalCust(c) { return c.publicCustomers ?? sum(SEGS.map((s) => c.cust[s])); }
  function marketTotal(state) { return sum(SEGS.map((s) => state.market.size[s])); }
  function shareOf(state, c) { return totalCust(c) / marketTotal(state); }
  function refPrice(state, s) { return state.industry.basePrice * SEG_INFO[s].refMult; }
  function lastHist(c) { return c.history[c.history.length - 1]; }
  function company(state, id) { return state.companies.find((c) => c.id === id); }

  function fit(r, need) { return r >= need ? 1 + 0.03 * (r - need) : Math.pow(r / need, TUNE.fitPow); }
  function offerScore(r, needs, s) {
    const care = SEG_INFO[s].care;
    const w = care.q + care.d + care.s;
    return (care.q * fit(r.q, needs.q) + care.d * fit(r.d, needs.d) + care.s * fit(r.s, needs.s)) / w;
  }

  function projectCost(state, c, type, mods) {
    const P = PROJECTS[type];
    mods = mods || getMods(state);
    const sizeMult = 1 + totalCust(c) / (0.25 * state.industry.market);
    let cost = P.base;
    if (P.rating) cost *= (1 + 0.22 * Math.max(0, c.ratings[P.rating] - 3)) * sizeMult;
    else if (type === 'pulse' || type === 'study' || type === 'intel') cost *= Math.sqrt(sizeMult);
    if (type !== 'restructure') cost *= mods.projectCost;
    return Math.round(cost);
  }

  function unitCost(state, c, mods) {
    const bulk = shareOf(state, c) >= 0.08;
    const factor = state.industry.id === 'ai' && bulk && c.ratings.e < 5 ? 1.2 :
      state.industry.id === 'petfood' && bulk && c.ratings.e >= 5 ? 0.85 : 1;
    const r = c.ratings;
    return factor * state.industry.unitCost *
      (1 + 0.07 * (r.q - 3) + 0.05 * (r.s - 3) + 0.02 * (r.d - 3)) *
      (1.25 - 0.05 * r.e) * mods.unitCost;
  }
  function overhead(c) {
    const r = c.ratings;
    const above = Math.max(0, r.q - 3) + Math.max(0, r.d - 3) + Math.max(0, r.s - 3) + Math.max(0, r.e - 3);
    return 14 + TUNE.upkeep * above;
  }

  function valuationParts(c) {
    const h = c.history;
    const last3 = h.slice(-3);
    const avgRev = sum(last3.map((x) => x.revenue)) / last3.length;
    // Compare two quarters so a low single month cannot set the growth baseline.
    const prior = h.slice(-6, -3);
    const before = prior.length ? sum(prior.map((x) => x.revenue)) / prior.length : h[0].revenue;
    const g = clamp(Math.cbrt(avgRev / Math.max(0.001, before)) - 1, -0.3, 0.25);
    const revSum = sum(last3.map((x) => x.revenue));
    const m = clamp(revSum > 0 ? sum(last3.map((x) => x.profit)) / revSum : -1, -1, 0.5);
    const multiple = clamp(1 + TUNE.gW * g + TUNE.mW * m, 0.5, 6);
    const value = Math.max(0, 12 * avgRev * multiple + c.cash);
    return { avgRev, growth: g, margin: m, multiple, value };
  }
  function valuation(c) { return valuationParts(c).value; }

  // ------------------------------------------------------------ new game
  function todayKey(d) {
    d = d || new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function dailyNumber(dateKey) {
    const start = Date.UTC(2026, 10, 23);
    const [y, mo, da] = dateKey.split('-').map(Number);
    return Math.round((Date.UTC(y, mo - 1, da) - start) / 86400000) + 1;
  }

  /** opts: { seed, playerName, positioning, slots?: personality[] (all-bot game) } */
  function newGame(opts) {
    const state = { version: VERSION, seed: String(opts.seed), round: 1, rounds: [21, 42].includes(opts.rounds) ? opts.rounds : ROUNDS, finished: false, log: [] };
    const r = rng(state, 'setup');
    const industry = clone(INDUSTRIES[Math.floor(r() * INDUSTRIES.length)]);
    state.industry = industry;
    const selection = INDUSTRIES.find((x) => x.id === opts.industry);
    if (selection) Object.assign(industry, selection);

    // Market: segment sizes and hidden needs vary per seed.
    const rawSizes = SEGS.map((s) => SEG_INFO[s].size * (0.85 + 0.3 * r()));
    const tot = sum(rawSizes);
    state.market = { size: {}, needs: {}, drift: {} };
    SEGS.forEach((s, i) => {
      state.market.size[s] = Math.round(industry.market * rawSizes[i] / tot);
      const n = SEG_INFO[s].needs;
      state.market.needs[s] = {
        q: clamp(n.q + (r() - 0.5) * 1.6, 2, 9),
        d: clamp(n.d + (r() - 0.5) * 1.6, 2, 9),
        s: clamp(n.s + (r() - 0.5) * 1.6, 2, 9),
      };
      const dm = 0.5 + r();
      const dr = SEG_INFO[s].drift;
      state.market.drift[s] = { q: dr.q * dm, d: dr.d * dm, s: dr.s * dm };
    });
    state.events = { active: [], warned: null, used: [], quiet: 0, cooldownUntil: 0, history: [] };

    // Companies
    let slots;
    if (opts.slots) slots = opts.slots.slice();
    else {
      const pool = ['marketer', 'perfectionist', 'lowcost', 'trust', 'research', 'balanced'];
      const drop = Math.floor(r() * pool.length);
      slots = ['player'].concat(pool.filter((_, i) => i !== drop));
    }
    state.companies = slots.map((p, id) => {
      const isPlayer = p === 'player';
      const P = isPlayer ? null : PERSONALITIES[p];
      const human = opts.players?.[id];
      let pos = isPlayer ? (human?.positioning || opts.positioning) : P.position;
      if (!pos) pos = Object.keys(POSITIONS)[Math.floor(r() * 4)];
      const POS = POSITIONS[pos];
      let name = isPlayer ? (human?.name || opts.playerName || 'Your Company') : P.company;
      if (!isPlayer && slots.filter((x) => x === p).length > 1) name += ' ' + (id + 1);
      return {
        id, name, isPlayer, personality: isPlayer ? 'player' : p,
        color: isPlayer ? [PLAYER_COLOR, '#3063d7', '#7536a8', '#028768', '#bd3479', '#ae7400'][id] : P.color, positioning: pos,
        cash: 100, price: Math.round(industry.basePrice * POS.priceMult * 100) / 100,
        prevPrice: null,
        ratings: clone(POS.r), rep: POS.rep, equity: 1,
        aware: clone(POS.aware), cust: {}, loyalty: {}, departures: {}, joined: {},
        mkt: { spend: 10, target: topSeg(POS.aware), message: defaultMessage(pos), streak: 0, lastKey: '' },
        projects: [], reports: [], offers: [], conditions: [],
        distress: false, pitchFails: 0, inbound: 0, lastInbound: -10, raised: 0,
        history: [],
      };
    });
    // Starting customers: 2.5% of the market each, split by awareness.
    state.companies.forEach((c) => {
      const aw = sum(SEGS.map((s) => c.aware[s]));
      SEGS.forEach((s) => { c.cust[s] = industry.market * 0.025 * c.aware[s] / aw; });
      const rev = totalCust(c) * c.price / 1000;
      const mods = baseMods();
      const del = totalCust(c) * unitCost(state, c, mods) / 1000;
      c.history.push({
        round: 0, revenue: rev, delivery: del, overhead: overhead(c), marketing: 0, capex: 0,
        profit: rev - del - overhead(c), cash: c.cash, customers: totalCust(c), share: shareOf(state, c),
        rep: c.rep, equity: 1,
      });
      const v = valuation(c);
      lastHist(c).valuation = v; lastHist(c).stake = v;
    });
    startRound(state);
    return state;
  }
  function topSeg(aw) { return SEGS.reduce((a, b) => (aw[b] > aw[a] ? b : a)); }
  function defaultMessage(pos) {
    return { affordable: 'price', premium: 'quality', simple: 'ease', trusted: 'trust' }[pos] || 'quality';
  }

  // ---------------------------------------------------------- round start
  function startRound(state) {
    const R = state.round;
    const ev = state.events;
    ev.active = ev.active.filter((a) => a.end >= R);
    const news = [];
    if (ev.warned && ev.warned.start === R) {
      activateEvent(state, ev.warned.id, R);
      news.push({ type: 'start', id: ev.warned.id });
      ev.warned = null;
    }
    if (R >= 3 && R <= state.rounds - 1 && !ev.warned && ev.active.length < 2 && R > ev.cooldownUntil) {
      ev.quiet += 1;
      const ladder = [0.2, 0.35, 0.5, 0.65, 1];
      const r = rng(state, 'event', R);
      if (r() < ladder[Math.min(ev.quiet - 1, 4)]) {
        const blocked = new Set(ev.used);
        ev.active.forEach((a) => (EVENTS[a.id].conflicts || []).forEach((x) => blocked.add(x)));
        Object.keys(EVENTS).forEach((id) => {
          if ((EVENTS[id].conflicts || []).some((x) => ev.active.some((a) => a.id === x))) blocked.add(id);
        });
        const options = Object.keys(EVENTS).filter((id) => !blocked.has(id) && !ev.active.some((a) => a.id === id));
        if (options.length) {
          const id = options[Math.floor(r() * options.length)];
          ev.used.push(id);
          ev.quiet = 0;
          ev.cooldownUntil = R + 1;
          if (EVENTS[id].severe && R + 1 <= state.rounds) {
            ev.warned = { id, start: R + 1 };
            news.push({ type: 'warning', id });
          } else {
            activateEvent(state, id, R);
            news.push({ type: 'start', id });
          }
        }
      }
    }
    // Hidden customer expectations drift upward over time.
    if (R > 1) {
      SEGS.forEach((s) => ATTRS.forEach((a) => {
        state.market.needs[s][a] = clamp(state.market.needs[s][a] + state.market.drift[s][a], 1, 10);
      }));
    }
    // Emergency funding while in distress.
    state.companies.forEach((c) => {
      if (c.distress && !c.offers.some((o) => o.kind === 'emergency')) {
        c.offers.push({ id: 'em' + R, kind: 'emergency', investor: 'Lifeline Capital', amount: 50, stakeSold: 0.25, round: R });
      }
    });
    state.news = news;
  }
  function activateEvent(state, id, R) {
    const E = EVENTS[id];
    state.events.active.push({ id, start: R, end: R + E.dur - 1 });
    state.events.history.push({ id, start: R });
    if (E.once) E.once(state);
  }

  // ------------------------------------------------------------ decisions
  function defaultDecision(c) {
    return { price: c.price, mktSpend: c.mkt.spend, mktTarget: c.mkt.target, message: c.mkt.message, projects: [], acceptOffer: null };
  }

  function inTime(state, type) {
    if (type === 'winback' || type === 'restructure') return true;
    return state.round + (PROJECTS[type].delay || 1) <= state.rounds;
  }

  function pitchChance(state, c) {
    const streak = c.history.length >= 2 && c.history.slice(-2).every((x) => x.profit > 0) ? 0.05 : 0;
    return clamp(0.06 + 0.12 * (c.rep - 50) / 50 + 0.8 * Math.max(0, valuationParts(c).growth) +
      streak + getMods(state).pitch - 0.03 * c.pitchFails, 0.03, 0.35);
  }

  function sanitize(state, c, d, mods) {
    d = Object.assign(defaultDecision(c), d || {});
    const base = state.industry.basePrice;
    d.price = Math.round(clamp(Number(d.price) || c.price, base * 0.3, base * 3) * 100) / 100;
    d.mktSpend = Math.round(clamp(Number(d.mktSpend) || 0, 0, 80));
    if (c.distress) d.mktSpend = Math.min(d.mktSpend, 5);
    if (d.mktTarget !== 'broad' && !SEGS.includes(d.mktTarget)) d.mktTarget = 'broad';
    if (typeof d.message !== 'string' || !Object.hasOwn(MESSAGES, d.message)) d.message = 'quality';
    let mp = 0;
    let cash = c.cash;
    if (d.acceptOffer) {
      const o = c.offers.find((x) => x.id === d.acceptOffer);
      if (o) cash += o.amount; else d.acceptOffer = null;
    }
    const seen = new Set();
    const ok = [];
    (Array.isArray(d.projects) ? d.projects : []).forEach((p) => {
      if (typeof p?.type !== 'string' || !Object.hasOwn(PROJECTS, p.type) || !inTime(state, p.type)) return;
      const P = PROJECTS[p.type];
      if (!P || seen.has(p.type)) return;
      if (P.rating && c.projects.some((x) => x.type === p.type)) return;
      if (P.rating && c.ratings[P.rating] >= 10) return;
      if (p.type === 'restructure' && !['q', 'd', 's', 'e'].includes(p.rating)) return;
      if (p.type === 'pulse' && p.group === 'lost' && !(c.departures[p.seg] >= 1)) return;
      if (p.type === 'restructure' && c.ratings[p.rating] <= 1) return;
      if (P.needsSeg && !SEGS.includes(p.seg)) return;
      const cost = projectCost(state, c, p.type, mods);
      if (mp + P.mp > MP) return;
      if (cost > cash) return;
      if (c.distress && cost > 10) return;
      seen.add(p.type);
      mp += P.mp;
      cash -= cost;
      const item = { type: p.type };
      if (P.needsSeg) item.seg = p.seg;
      if (P.needsRating) item.rating = p.rating;
      if (p.type === 'pulse') item.group = ['lost', 'prospects'].includes(p.group) ? p.group : 'current';
      ok.push(item);
    });
    const { price, mktSpend, mktTarget, message, acceptOffer } = d;
    return { price, mktSpend, mktTarget, message, projects: ok, acceptOffer: acceptOffer || null };
  }

  // ------------------------------------------------------------ research
  function gapsFor(state, c, s) {
    const needs = state.market.needs[s];
    const care = SEG_INFO[s].care;
    const g = {};
    ATTRS.forEach((a) => { g[a] = care[a] * Math.max(0, needs[a] - c.ratings[a]); });
    const pr = c.price / refPrice(state, s);
    g.price = care.price * Math.max(0, pr - 1) * 3;
    return g;
  }
  function priceFeel(state, c, s) {
    const pr = c.price / refPrice(state, s);
    return pr > 1.25 ? 'too expensive' : pr < 0.8 ? 'a bargain' : 'about right';
  }
  function makePulse(state, c, s, group) {
    const r = rng(state, 'pulse', state.round, c.id, s, group);
    const prospects = state.market.size[s] - sum(state.companies.map((x) => x.cust[s]));
    const pool = group === 'lost' ? c.departures[s] || 0 : group === 'prospects' ? prospects : c.cust[s];
    const sample = Math.min(Math.floor(pool), Math.round(clamp(pool * 0.02, 12, 400)));
    const g = gapsFor(state, c, s);
    const noise = 1 / Math.sqrt(Math.max(sample, 1));
    // A buyer who has already accepted the price is less sensitive to it.
    g.price *= group === 'prospects' ? 1.6 : group === 'current' ? 0.6 : 1;
    if (group === 'lost') {
      g.s *= 1.4;
      g.price += Math.max(0, c.price / c.prevPrice - 1);
    }
    for (const a of Object.keys(g)) g[a] += noise * (r() - 0.5);
    const top = Object.keys(g).sort((a, b) => g[b] - g[a])[0];
    const estimate = top === 'price' ? null : clamp(Math.round(state.market.needs[s][top] + (r() - 0.5) * 10 * noise), 1, 10);
    const limitation = {
      current: 'Current buyers already accepted the price. Leavers are missing.',
      lost: 'Last month’s leavers only. Switching and support problems stand out.',
      prospects: 'Unclaimed buyers only. Price barriers are prominent.',
    }[group];
    return {
      type: 'pulse', round: state.round, seg: s, group, sample,
      confidence: sample < 60 ? 'Weak signal' : sample < 200 ? 'Moderate evidence' : 'Strong evidence',
      finding: !sample ? 'empty' : g[top] < 0.05 ? 'satisfied' : top, estimate,
      priceFeel: priceFeel(state, c, s), limitation,
    };
  }
  function makeStudy(state, c) {
    const r = rng(state, 'study', state.round, c.id);
    const segs = {};
    SEGS.forEach((s) => {
      const care = SEG_INFO[s].care;
      const pr = ['price', 'q', 'd', 's'].sort((a, b) => care[b] - care[a]);
      if (r() < 0.2) { const t = pr[1]; pr[1] = pr[2]; pr[2] = t; }
      const needs = state.market.needs[s];
      const est = {};
      ATTRS.forEach((a) => {
        const mid = needs[a] + (r() - 0.5) * 1.2;
        est[a] = [clamp(Math.round(mid - 1), 1, 10), clamp(Math.round(mid + 1), 1, 10)];
      });
      const g = gapsFor(state, c, s);
      const top = Object.keys(g).sort((a, b) => g[b] - g[a])[0];
      segs[s] = { priorities: pr, expects: est, priceFeel: priceFeel(state, c, s), barrier: g[top] < 0.05 ? null : top };
    });
    return { type: 'study', round: state.round, sample: 600 + Math.floor(r() * 300), confidence: 'Strong evidence', segs, limitation: 'Includes non-customers. Expectations keep rising, so this goes stale after a few months.' };
  }
  function makeIntel(state, c) {
    const rivals = {};
    state.companies.forEach((o) => {
      if (o.id === c.id) return;
      rivals[o.id] = { ratings: clone(o.ratings), rep: Math.round(o.rep), projects: o.projects.map((p) => p.type), equity: o.equity };
    });
    return { type: 'intel', round: state.round, rivals };
  }

  // ---------------------------------------------------------- resolution
  function messageMatches(state, c, msg) {
    const comps = state.companies;
    const avg = (f) => sum(comps.map(f)) / comps.length;
    switch (msg) {
      case 'demo': return true;
      case 'price': return c.price <= 0.92 * avg((x) => x.price);
      case 'quality': return c.ratings.q >= avg((x) => x.ratings.q) + 0.5 && c.ratings.q >= 5;
      case 'ease': return c.ratings.d >= avg((x) => x.ratings.d) + 0.5 && c.ratings.d >= 5;
      case 'trust': return c.ratings.s >= avg((x) => x.ratings.s) + 0.5 && c.ratings.s >= 5 && c.rep >= 50;
    }
    return false;
  }
  function resonance(s, msg) {
    const attr = MESSAGES[msg].attr;
    return attr ? 0.6 + 1.6 * SEG_INFO[s].care[attr] : 0.72;
  }

  /** Resolves state.round in place. decisions: {companyId: decision}. Returns the round record. */
  function resolveRound(state, decisions) {
    const R = state.round;
    const mods = getMods(state);
    const comps = state.companies;
    const rec = { round: R, events: state.events.active.map((a) => a.id), byCo: {} };

    // Research on rivals and pitch odds must see the same pre-decision snapshot.
    const intel = comps.map((c) => makeIntel(state, c));
    const odds = comps.map((c) => pitchChance(state, c));
    // 1. Decisions: offers, prices, projects, marketing.
    comps.forEach((c) => {
      const d = sanitize(state, c, decisions[c.id], mods);
      const cr = (rec.byCo[c.id] = {
        decision: clone(d), capex: 0, launched: [], reports: [], flows: {}, mismatch: [], match: [],
        priceChange: 0, offerAccepted: null, pitch: null, conditionResult: null, newOffers: [],
      });
      if (d.acceptOffer) {
        const o = c.offers.find((x) => x.id === d.acceptOffer);
        c.cash += o.amount;
        c.equity *= 1 - o.stakeSold;
        c.raised += o.amount;
        if (o.condition) c.conditions.push(clone(o.condition));
        if (o.kind === 'emergency') c.distress = false;
        cr.offerAccepted = clone(o);
      }
      c.offers = [];
      c.prevPrice = c.price;
      c.price = d.price;
      cr.priceChange = c.prevPrice ? c.price / c.prevPrice - 1 : 0;

      d.projects.forEach((p) => {
        const P = PROJECTS[p.type];
        const cost = projectCost(state, c, p.type, mods);
        c.cash -= cost;
        cr.capex += cost;
        if (P.rating) {
          if (P.delay === 0) { c.ratings[P.rating] += 1; cr.launched.push(p.type); }
          else c.projects.push({ type: p.type, started: R, done: R + P.delay });
        } else if (p.type === 'pulse') {
          const rep = makePulse(state, c, p.seg, p.group); c.reports.push(rep); cr.reports.push(rep);
        } else if (p.type === 'study') {
          const rep = makeStudy(state, c); c.reports.push(rep); cr.reports.push(rep);
        } else if (p.type === 'intel') {
          const rep = intel[c.id]; c.reports.push(rep); cr.reports.push(rep);
        } else if (p.type === 'restructure') {
          c.ratings[p.rating] = Math.max(1, c.ratings[p.rating] - 1);
          c.rep = clamp(c.rep - 2, 0, 100);
        }
      });
      cr.winback = d.projects.find((p) => p.type === 'winback')?.seg;
      cr.pitched = d.projects.some((p) => p.type === 'pitch');

      const key = d.message + '|' + d.mktTarget;
      c.mkt.streak = d.mktSpend > 0 && key === c.mkt.lastKey ? c.mkt.streak + 1 : d.mktSpend > 0 ? 1 : 0;
      if (d.mktSpend > 0) c.mkt.lastKey = key;
      c.mkt.spend = d.mktSpend; c.mkt.target = d.mktTarget; c.mkt.message = d.message;
    });

    // 2. Projects that finish this month.
    comps.forEach((c) => {
      c.projects = c.projects.filter((p) => {
        if (p.done <= R) {
          const P = PROJECTS[p.type];
          c.ratings[P.rating] = Math.min(10, c.ratings[P.rating] + 1);
          rec.byCo[c.id].launched.push(p.type);
          return false;
        }
        return true;
      });
    });

    // 3. Market, segment by segment.
    const prevCust = comps.map((c) => clone(c.cust));
    const matchMsg = comps.map((c) => messageMatches(state, c, c.mkt.message));
    const shares = comps.map((c) => shareOf(state, c));
    comps.forEach((c) => { SEGS.forEach((s) => { rec.byCo[c.id].flows[s] = { fromUnclaimed: 0, won: {}, lost: {}, left: 0, start: c.cust[s] }; }); });

    SEGS.forEach((s) => {
      const info = SEG_INFO[s];
      const size = state.market.size[s];
      const needs = state.market.needs[s];
      const offer = [], appeal = [], reach = [];
      comps.forEach((c, i) => {
        offer[i] = offerScore(c.ratings, needs, s);
        const ratio = refPrice(state, s) / c.price;
        const priceF = clamp(Math.pow(ratio, info.sens * mods.priceSens[s] * (ratio > 1 ? TUNE.cheapW : 1)), 0.05, 2);
        const trustF = Math.max(0.3, 1 + info.trustW * (1 + mods.trustBoost) * 0.25 * (c.rep - 50) / 50);
        reach[i] = c.mkt.spend >= 3 && (c.mkt.target === 'broad' || c.mkt.target === s);
        let msgF = 1;
        if (reach[i] && c.mkt.message !== 'demo') {
          msgF = matchMsg[i] ? 1.12 : 0.95;
          if (matchMsg[i]) rec.byCo[c.id].match.push(s); else rec.byCo[c.id].mismatch.push(s);
        }
        appeal[i] = Math.pow(offer[i], TUNE.offerPow) * priceF * trustF * msgF;

        if (state.industry.id === 'devtools' && s === 'power' && c.ratings.q >= 6) appeal[i] *= 1.2;
        // Awareness: marketing, word of mouth, decay.
        let a = c.aware[s];
        const spendS = c.mkt.target === 'broad' ? c.mkt.spend * TUNE.broad : c.mkt.target === s ? c.mkt.spend * TUNE.focus : 0;
        const fatigue = Math.max(0.75, 1 - 0.05 * (c.mkt.streak - 1));
        const eff = spendS * mods.mkt * fatigue * resonance(s, c.mkt.message);
        a += (1 - a) * (1 - Math.exp(-eff / 35));
        const referral = state.industry.id === 'language' && c.ratings.d >= 6 ? 2 : 1;
        const wom = 1.5 * referral * mods.wom * (c.cust[s] / size) * Math.max(0, offer[i] - 0.75);
        a += (1 - a) * wom;
        if (mods.smallBrand && shares[i] < 0.12) a += (1 - a) * mods.smallBrand;
        a -= 0.1 * (a - 0.03);
        c.aware[s] = clamp(a, 0, 0.98);
      });

      const claimed = sum(comps.map((c) => c.cust[s]));
      const U = Math.max(0, size - claimed);
      const shoppers = U * TUNE.adopt * mods.adopt;
      const O = 0.35 * mods.outside;
      const score = comps.map((c, i) => c.aware[s] * appeal[i]);
      const tot = sum(score) + O;
      const switchScore = comps.map((c, i) => score[i] * (rec.byCo[c.id].winback === s ? 2 : 1));
      const next = comps.map((c) => c.cust[s]);
      comps.forEach((c, i) => {
        const g = shoppers * score[i] / tot;
        next[i] += g;
        rec.byCo[c.id].flows[s].fromUnclaimed += g;
      });
      comps.forEach((c, i) => {
        const cr = rec.byCo[c.id];
        let rr = info.reconsider * state.industry.churn *
          clamp(1.7 - offer[i], 0.5, 1.6) * (1.2 - 0.05 * c.ratings.s);
        rr *= 1 - 0.2 * (c.loyalty[s] || 0);
        if (state.industry.id === 'invoicing' && c.rep >= 60) rr *= 0.8;
        if (state.industry.id === 'workspace' && c.ratings.s < 5) rr *= 1.2;
        if (state.industry.id === 'habits' && c.ratings.d < 6) rr *= 1 + 0.6 * (c.joined[s] || 0) / Math.max(1, c.cust[s]);
        if (cr.priceChange > 0) rr = 1 - (1 - rr) * Math.pow(c.prevPrice / c.price, info.sens * mods.priceSens[s] * 0.6);
        if (reach[i] && !matchMsg[i]) rr *= 1.2;
        rr = clamp(rr, 0, 0.98);
        const movers = c.cust[s] * rr;
        const own = appeal[i] * 1.3;
        const tot2 = sum(switchScore) - switchScore[i] + own + O;
        comps.forEach((d, j) => {
          if (j === i) return;
          const m = movers * switchScore[j] / tot2;
          next[j] += m; next[i] -= m;
          cr.flows[s].lost[d.id] = (cr.flows[s].lost[d.id] || 0) + m;
          rec.byCo[d.id].flows[s].won[c.id] = (rec.byCo[d.id].flows[s].won[c.id] || 0) + m;
        });
        const out = movers * O / tot2;
        next[i] -= out;
        cr.flows[s].left += out;
      });
      comps.forEach((c, i) => {
        const f = rec.byCo[c.id].flows[s];
        c.departures[s] = sum(Object.values(f.lost)) + f.left;
        c.joined[s] = sum(Object.values(f.won)) + f.fromUnclaimed;
        c.cust[s] = Math.max(0, next[i]);
        const retained = (c.cust[s] - c.joined[s]) / Math.max(1, c.cust[s]);
        c.loyalty[s] = clamp(retained * ((c.loyalty[s] || 0) + (offer[i] >= 0.8 && !rec.byCo[c.id].mismatch.includes(s) ? 0.16 : -0.1)), 0, 1);
        rec.byCo[c.id].flows[s].offer = offer[i];
        rec.byCo[c.id].flows[s].appeal = appeal[i];
      });
    });

    // 4. Finances, reputation, investors.
    comps.forEach((c, i) => {
      const cr = rec.byCo[c.id];
      const customers = totalCust(c);
      const discounted = cr.winback ? sum(Object.values(cr.flows[cr.winback].won)) : 0;
      const revenue = (customers - discounted * 0.3) * c.price / 1000;
      const waste = state.industry.id === 'mealkits' && c.ratings.e < 6 ? Math.max(0, lastHist(c).customers - customers) / 2 : 0;
      const delivery = (customers + waste) * unitCost(state, c, mods) / 1000;
      const ovh = overhead(c);
      const marketing = c.mkt.spend;
      const profit = revenue - delivery - ovh - marketing;
      c.cash += profit;

      const avgOffer = customers > 0 ? sum(SEGS.map((s) => c.cust[s] * cr.flows[s].offer)) / customers : 1;
      let dRep = 3 * (avgOffer - 0.85) + 0.25 * (c.ratings.s - 4);
      if (cr.mismatch.length) dRep -= 1.5;
      if (cr.priceChange > 0.15) dRep -= 2;
      if (mods.repDrainService && c.ratings.s < mods.repDrainService) dRep -= 2;
      c.rep = clamp(c.rep + clamp(dRep, -4, 3), 0, 100);

      c.history.push({
        round: R, revenue, delivery, overhead: ovh, marketing, capex: cr.capex, profit,
        cash: c.cash, customers, share: shareOf(state, c), rep: c.rep, equity: c.equity,
      });
      const vp = valuationParts(c);

      // Pitch roll
      if (cr.pitched) {
        const p = odds[i];
        const roll = rng(state, 'pitch', R, c.id)();
        const success = roll < p;
        cr.pitch = { chance: p, success };
        if (success) {
          const amount = Math.round(clamp(0.06 * vp.value * mods.offerMult, 40, 250) / 5) * 5;
          const pre = vp.value * 0.75;
          cr.newOffers.push({ id: 'p' + R, kind: 'pitch', investor: 'Northbeam Ventures', amount, stakeSold: amount / (pre + amount), pre, round: R + 1 });
        } else c.pitchFails += 1;
      }
      // Investor conditions
      c.conditions = c.conditions.filter((cond) => {
        if (cond.deadline !== R) return true;
        if (revenue >= cond.target) cr.conditionResult = { met: true, cond };
        else {
          c.equity *= 0.85; c.rep = clamp(c.rep - 5, 0, 100);
          cr.conditionResult = { met: false, cond };
        }
        return false;
      });
      // Inbound offers
      const h = c.history;
      const last3 = h.slice(-3);
      if (R < state.rounds && last3.length === 3 && last3.every((x) => x.profit > 0) &&
          revenue >= 1.4 * h[0].revenue && c.inbound < 2 && R - c.lastInbound >= 4 && !cr.newOffers.length) {
        c.inbound += 1; c.lastInbound = R;
        const growthFund = rng(state, 'inbound', R, c.id)() < 0.5;
        if (growthFund) {
          const amount = Math.round(clamp(0.15 * vp.value * mods.offerMult, 60, 400) / 5) * 5;
          const pre = vp.value * 1.1;
          cr.newOffers.push({
            id: 'g' + R, kind: 'growth', investor: 'Rocketship Growth Fund', amount, stakeSold: amount / (pre + amount), pre,
            condition: { target: Math.round(revenue * 1.5), deadline: Math.min(state.rounds, R + 4) },
          });
        } else {
          const amount = Math.round(clamp(0.08 * vp.value * mods.offerMult, 40, 250) / 5) * 5;
          const pre = vp.value;
          cr.newOffers.push({ id: 'i' + R, kind: 'inbound', investor: 'Patient Capital Partners', amount, stakeSold: amount / (pre + amount), pre });
        }
      }
      c.offers = cr.newOffers.slice();
      // Distress
      if (c.cash < 0) {
        if (c.cash < -60) {
          c.cash += 60; c.equity *= 0.7; c.rep = clamp(c.rep - 5, 0, 100);
          cr.forcedRescue = true;
        }
        c.distress = c.cash < 0;
      } else c.distress = false;

      const last = lastHist(c);
      last.rep = c.rep; last.cash = c.cash; last.equity = c.equity;
      last.valuation = valuation(c);
      last.stake = last.valuation * c.equity;
      cr.prevCust = prevCust[i];
    });

    state.log.push({ round: R, events: rec.events });
    return rec;
  }

  // ------------------------------------------------------------- bots
  // Every bot runs the same competent policy (respect "good enough", expand
  // when the home segment saturates). Personalities only change style.
  const STYLES = {
    marketer: { seg: 'mainstream', priceMult: 1.0, mkt: 0.3, mktMax: 50, keen: 0.9, bias: { d: 1.3 }, pitchEvery: 4 },
    perfectionist: { seg: 'power', priceMult: 1.55, mkt: 0.12, mktMax: 25, keen: 0.5, bias: { q: 1.5 } },
    lowcost: { seg: 'bargain', priceMult: 0.6, mkt: 0.15, mktMax: 25, keen: 0.1, bias: {}, frugal: true },
    trust: { seg: 'cautious', priceMult: 1.2, mkt: 0.14, mktMax: 25, keen: 0.4, bias: { s: 1.3 } },
    research: { seg: null, priceMult: null, mkt: 0.18, mktMax: 35, keen: 0.5, bias: {}, studyEvery: 5 },
    balanced: { seg: 'broad', priceMult: 1.05, mkt: 0.2, mktMax: 35, keen: 0.6, bias: {}, pitchEvery: 5 },
  };

  function botBeliefs(state, c) {
    // Expectations per segment: the latest study if recent, otherwise
    // "experience" (typical values plus typical drift), never the true hidden values.
    const study = c.reports.filter((x) => x.type === 'study').slice(-1)[0];
    const fresh = study && state.round - study.round <= 6;
    const needs = {};
    SEGS.forEach((s) => {
      needs[s] = {};
      ATTRS.forEach((a) => {
        needs[s][a] = fresh
          ? (study.segs[s].expects[a][0] + study.segs[s].expects[a][1]) / 2 + SEG_INFO[s].drift[a] * (state.round - study.round)
          : SEG_INFO[s].needs[a] + SEG_INFO[s].drift[a] * (state.round - 1);
      });
    });
    for (const p of c.reports) {
      if (p.type !== 'pulse' || state.round - p.round > 3 || p.round <= (study?.round || 0) || !ATTRS.includes(p.finding)) continue;
      needs[p.seg][p.finding] = (needs[p.seg][p.finding] + p.estimate) / 2;
    }
    return { needs, study: fresh ? study : null };
  }

  function botDecide(state, c) {
    const r = rng(state, 'bot', state.round, c.id);
    const d = defaultDecision(c);
    const base = state.industry.basePrice;
    const mods = getMods(state);
    const lastRev = lastHist(c).revenue;
    const lastProfit = lastHist(c).profit;
    let mp = 0;
    let cash = c.cash;
    const busy = (t) => c.projects.some((p) => p.type === t);
    const tryAdd = (type, extra, reserve) => {
      const P = PROJECTS[type];
      if (!inTime(state, type) || mp + P.mp > MP) return false;
      if (P.rating && (busy(type) || c.ratings[P.rating] >= 10)) return false;
      const cost = projectCost(state, c, type, mods);
      if (cash - cost < (reserve == null ? 20 : reserve)) return false;
      d.projects.push(Object.assign({ type }, extra || {}));
      mp += P.mp; cash -= cost;
      return true;
    };

    if (c.personality === 'random') {
      d.price = base * (0.5 + r() * 1.3);
      d.mktSpend = Math.round(r() * 35);
      d.mktTarget = ['broad'].concat(SEGS)[Math.floor(r() * 5)];
      d.message = Object.keys(MESSAGES)[Math.floor(r() * 4)];
      const types = Object.keys(PROJECTS).filter((t) => t !== 'restructure');
      for (let k = 0; k < 3; k++) tryAdd(types[Math.floor(r() * types.length)], { seg: SEGS[Math.floor(r() * 4)] });
      if (c.offers[0] && r() < 0.5) d.acceptOffer = c.offers[0].id;
      return d;
    }

    const st = STYLES[c.personality];
    // Funding: take offers when cash is tight, or by temperament.
    const offer = c.offers[0];
    if (offer && (offer.kind === 'emergency' || c.cash < 40 + 160 * st.keen)) { d.acceptOffer = offer.id; cash += offer.amount; }
    const lean = cash < 35;

    const { needs, study } = botBeliefs(state, c);
    const size = state.market.size;
    const fitEst = (s) => offerScore(c.ratings, needs[s], s);

    // Home segment and expansion.
    let primary = st.seg;
    if (!primary) {
      const potential = (s) => size[s] * fitEst(s) *
        Math.pow(Math.max(0.1, refPrice(state, s) - unitCost(state, c, mods)), 0.2);
      primary = SEGS.reduce((a, b) => potential(b) > potential(a) ? b : a);
      // A small survey change should not make a bot abandon an audience it built.
      const established = topSeg(c.aware);
      if (state.round > 1 && potential(established) >= 0.75 * potential(primary)) primary = established;
    }
    const weights = {};
    let secondary = null;
    if (primary === 'broad') {
      const tot = sum(SEGS.map((s) => size[s]));
      SEGS.forEach((s) => { weights[s] = size[s] / tot * 2; });
    } else {
      weights[primary] = 1;
      if (c.aware[primary] > 0.6) {
        secondary = SEGS.filter((s) => s !== primary)
          .reduce((a, b) => (size[b] * fitEst(b) * (1 - c.aware[b]) > size[a] * fitEst(a) * (1 - c.aware[a]) ? b : a));
        weights[secondary] = 0.6;
      }
    }

    // Price
    if (st.priceMult) d.price = base * st.priceMult;
    else {
      // Price for the chosen segment, nudged by what the study says buyers feel.
      d.price = base * { bargain: 0.65, mainstream: 1.0, power: 1.45, cautious: 1.2 }[primary];
      if (study && Math.abs(c.price - d.price) < d.price * 0.25) {
        const feel = study.segs[primary].priceFeel;
        if (feel === 'too expensive') d.price *= 0.92;
        if (feel === 'a bargain') d.price *= 1.08;
      }
    }
    d.price = Math.max(d.price, unitCost(state, c, mods) * 1.35);

    // Marketing
    d.mktSpend = clamp(Math.round(st.mkt * lastRev), 6, st.mktMax);
    if (primary === 'broad') d.mktTarget = 'broad';
    else d.mktTarget = secondary && state.round % 2 === 0 ? secondary : primary;
    const tgt = d.mktTarget === 'broad' ? 'mainstream' : d.mktTarget;
    const surplus = ATTRS.map((a) => ({ a, v: c.ratings[a] - needs[tgt][a] })).sort((x, y) => y.v - x.v);
    d.message = st.frugal || d.price <= base * 0.8 ? 'price' : { q: 'quality', d: 'ease', s: 'trust' }[surplus[0].a];

    // Research and funding take the whole month.
    if (st.studyEvery && (!study || state.round - study.round >= st.studyEvery) && tryAdd('study', null, 10)) {
      d.mktSpend = Math.min(d.mktSpend, 15);
    } else if (st.pitchEvery && state.round % st.pitchEvery === 2 && c.cash < 120 && !lean && tryAdd('pitch')) {
      // pitching this month
    } else {
      // Upgrades: close the biggest weighted gaps, ignore what is already good enough.
      const typeOf = { q: 'quality', d: 'design', s: 'service' };
      const margin = lastRev > 0 ? lastProfit / lastRev : 0;
      const cands = ATTRS.map((a) => {
        let v = 0;
        Object.keys(weights).forEach((s) => {
          v += weights[s] * SEG_INFO[s].care[a] * clamp(needs[s][a] + 0.5 - c.ratings[a], 0, 3);
        });
        return { type: typeOf[a], v: v * (st.bias[a] || 1) };
      });
      cands.push({ type: 'efficiency', v: c.ratings.e >= 9 ? 0 : (st.frugal ? 0.35 : 0.1) + Math.max(0, 0.25 - margin) * 0.8 });
      cands.sort((x, y) => y.v / PROJECTS[y.type].mp - x.v / PROJECTS[x.type].mp);
      for (const cd of cands) {
        if (cd.v < 0.08) continue;
        if (lean && cd.type !== 'service') continue;
        tryAdd(cd.type);
      }
      if (state.round === state.rounds && lastProfit > 10) tryAdd('winback', { seg: tgt });
      if (st.studyEvery && mp <= 2 && cash > 120 && primary !== 'broad') tryAdd('pulse', { seg: primary });
    }
    if (lean) d.mktSpend = Math.min(d.mktSpend, 8);
    d.price = Math.round(d.price * 100) / 100;
    return d;
  }

  // ------------------------------------------------------- explanations
  const fmtN = (n) => Math.round(n).toLocaleString('en-US');
  function explainRound(state, rec, cid) {
    const c = company(state, cid);
    const cr = rec.byCo[cid];
    const out = [];
    const segName = (s) => SEG_INFO[s].name;

    let fromNew = 0, won = 0, lost = 0, left = 0;
    const lostTo = {}, wonFrom = {};
    let bestNewSeg = null, bestNew = 0;
    SEGS.forEach((s) => {
      const f = cr.flows[s];
      fromNew += f.fromUnclaimed; left += f.left;
      if (f.fromUnclaimed > bestNew) { bestNew = f.fromUnclaimed; bestNewSeg = s; }
      Object.keys(f.won).forEach((id) => { won += f.won[id]; wonFrom[id] = (wonFrom[id] || 0) + f.won[id]; });
      Object.keys(f.lost).forEach((id) => { lost += f.lost[id]; lostTo[id] = (lostTo[id] || 0) + f.lost[id]; });
    });

    if (fromNew >= 1) out.push({ tone: 'good', text: `${fmtN(fromNew)} first-time buyers chose you, mostly ${segName(bestNewSeg)}.` });

    const topLoss = Object.keys(lostTo).sort((a, b) => lostTo[b] - lostTo[a])[0];
    const topWin = Object.keys(wonFrom).sort((a, b) => wonFrom[b] - wonFrom[a])[0];
    if (topLoss && lostTo[topLoss] - (wonFrom[topLoss] || 0) > 30) {
      const rv = company(state, Number(topLoss));
      let why = '';
      if (rv.price < c.price * 0.85) why = ' Their price is lower.';
      else if (rec.byCo[rv.id].match.length) why = ` Their "${MESSAGES[rv.mkt.message].name}" campaign landed.`;
      else if (rec.byCo[rv.id].launched.length) why = ' They just launched an improvement.';
      out.push({ tone: 'bad', text: `${rv.name} took ${fmtN(lostTo[topLoss])} of your customers.${why}` });
    }
    if (topWin && wonFrom[topWin] - (lostTo[topWin] || 0) > 30) {
      const rv = company(state, Number(topWin));
      out.push({ tone: 'good', text: `You won ${fmtN(wonFrom[topWin])} customers from ${rv.name}.` });
    }
    if (left > 50) out.push({ tone: 'bad', text: `${fmtN(left)} customers stopped using any ${state.industry.product} after reconsidering.` });

    if (cr.winback) {
      const switched = sum(Object.values(cr.flows[cr.winback].won));
      out.push({tone:'neutral', text:fmtN(switched) + ' switchers got your one-month win-back discount.'});
    }
    if (cr.priceChange > 0.05) out.push({ tone: 'bad', text: `Your ${Math.round(cr.priceChange * 100)}% price rise made more customers reconsider.` });
    else if (cr.priceChange < -0.05) out.push({ tone: 'neutral', text: `Your ${Math.round(-cr.priceChange * 100)}% price cut makes you more attractive, but each customer earns you less.` });

    const msgName = MESSAGES[c.mkt.message].name;
    if (cr.mismatch.length) out.push({ tone: 'bad', text: `Your "${msgName}" campaign overpromised. Buyers didn't see it in the product, and your reputation slipped.` });
    else if (cr.match.length) out.push({ tone: 'good', text: `Your "${msgName}" message rang true and lifted conversions.` });
    if (c.mkt.streak >= 4 && c.mkt.streak % 2 === 0 && c.mkt.spend > 0) out.push({ tone: 'neutral', text: `Same campaign ${c.mkt.streak} months running. Buyers are tuning it out.` });

    cr.launched.forEach((t) => {
      const P = PROJECTS[t];
      out.push({ tone: 'good', text: `${P.name} finished: ${ATTR_NAME[P.rating]} is now ${c.ratings[P.rating]}.` });
    });

    if (cr.pitch) {
      out.push(cr.pitch.success
        ? { tone: 'good', text: `Your pitch landed (${Math.round(cr.pitch.chance * 100)}% chance). Northbeam Ventures sent terms.` }
        : { tone: 'bad', text: `Your pitch didn't land (${Math.round(cr.pitch.chance * 100)}% chance). Investors want to see more growth.` });
    }
    if (cr.conditionResult) {
      out.push(cr.conditionResult.met
        ? { tone: 'good', text: 'You hit the growth fund\'s revenue target.' }
        : { tone: 'bad', text: 'You missed the growth fund\'s revenue target. They took 15% more of your stake.' });
    }
    if (cr.forcedRescue) out.push({ tone: 'bad', text: 'Cash ran out badly. An emergency rescue kept you alive but cost 30% of your stake.' });

    const h = c.history;
    const now = h[h.length - 1], prev = h[h.length - 2];
    if (prev && prev.round > 0 && now.profit < prev.profit - 2) {
      const reasons = [];
      if (now.marketing > prev.marketing + 2) reasons.push('marketing spend');
      if (now.overhead > prev.overhead + 0.5) reasons.push('upkeep from upgrades');
      if (now.delivery / Math.max(1, now.customers) > prev.delivery / Math.max(1, prev.customers) * 1.05) reasons.push('cost per customer');
      if (now.revenue < prev.revenue - 1) reasons.push('lower revenue');
      if (reasons.length) out.push({ tone: 'neutral', text: `Profit fell. Main drivers: ${reasons.join(', ')}.` });
    }
    const pri = { bad: 0, good: 1, neutral: 2 };
    const priority = (item) => /emergency rescue|missed the growth fund/.test(item.text) ? -1 : pri[item.tone];
    return out.sort((a, b) => priority(a) - priority(b));
  }

  // ------------------------------------------------------------ advance
  /** Plays one month. playerDecision is applied to the player's company. */
  function advance(state, playerDecision, opts) {
    opts = opts || {};
    const decisions = {};
    state.companies.forEach((c) => { if (!c.isPlayer) decisions[c.id] = botDecide(state, c); });
    const player = state.companies.find((c) => c.isPlayer);
    if (player) decisions[player.id] = playerDecision;
    const snapshot = opts.whatIf && player ? clone(state) : null;

    const rec = resolveRound(state, decisions);
    let explain = null, whatIfs = null;
    if (player) {
      explain = explainRound(state, rec, player.id);
      if (snapshot) whatIfs = computeWhatIfs(snapshot, decisions, player.id, state, rec);
    }
    const resolvedRound = state.round;
    state.round += 1;
    if (state.round > state.rounds) state.finished = true;
    else startRound(state);
    return { rec, explain, whatIfs, round: resolvedRound };
  }

  function computeWhatIfs(snapshot, decisions, pid, after, rec) {
    const actual = lastHist(company(after, pid));
    const base = sanitize(snapshot, company(snapshot, pid), decisions[pid], getMods(snapshot));
    const variants = [
      { label: 'Price 15% lower', d: Object.assign({}, base, { price: base.price * 0.85 }) },
      { label: 'Price 15% higher', d: Object.assign({}, base, { price: base.price * 1.15 }) },
      { label: 'Marketing +$10K', d: Object.assign({}, base, { mktSpend: base.mktSpend + 10 }) },
    ];
    if (base.mktSpend >= 10) variants.push({ label: 'Marketing −$10K', d: Object.assign({}, base, { mktSpend: base.mktSpend - 10 }) });
    if (base.mktSpend >= 3) {
      for (const message of Object.keys(MESSAGES)) {
        if (message !== base.message) variants.push({ label: 'Ad · ' + MESSAGES[message].name, d: { ...base, message } });
      }
    }
    return variants.filter((v) => {
      const alt = sanitize(snapshot, company(snapshot, pid), v.d, getMods(snapshot));
      return alt.price !== base.price || alt.mktSpend !== base.mktSpend || alt.message !== base.message;
    }).map((v) => {
      const s2 = clone(snapshot);
      const d2 = Object.assign({}, decisions, { [pid]: v.d });
      resolveRound(s2, d2);
      const h = lastHist(company(s2, pid));
      return { label: v.label, dCust: h.customers - actual.customers, dProfit: h.profit - actual.profit };
    });
  }

  function routes(cr) {
    return SEGS.reduce((rows, s) => {
      const f = cr.flows[s];
      rows.station.bySegment[s] = { in: f.fromUnclaimed, out: f.left };
      rows.station.in += f.fromUnclaimed;
      rows.station.out += f.left;
      for (const id of Object.keys(f.won)) {
        const row = rows[id] ||= { in: 0, out: 0, bySegment: {} };
        row.bySegment[s] = { in: f.won[id], out: f.lost[id] };
        row.in += f.won[id];
        row.out += f.lost[id];
      }
      return rows;
    }, { station: { in: 0, out: 0, bySegment: {} } });
  }

  // Shared resolution path for a table of humans and bots.
  function multiplayerTurn(state, submitted) {
    const snapshot = clone(state);
    const decisions = state.companies.map((c) => c.isPlayer ? submitted[c.id] : botDecide(state, c));
    const rec = resolveRound(state, decisions);
    const reports = {};
    for (const c of state.companies.filter((x) => x.isPlayer)) {
      const d = rec.byCo[c.id].decision;
      reports[c.id] = {
        playtest: { j: d.projects.map((p) => p.type), m: d.mktSpend, o: !!d.acceptOffer },
        round: state.round, explain: explainRound(state, rec, c.id),
        whatIfs: computeWhatIfs(snapshot, decisions, c.id, state, rec),
        ...reportData(state, rec, c.id, standings(snapshot)),
      };
    }
    state.round += 1;
    if (state.round > state.rounds) state.finished = true;
    else startRound(state);
    for (const [id, report] of Object.entries(reports)) {
      report.news = state.finished ? [] : state.news.slice();
      report.offers = state.companies[id].offers.map((o) => o.investor);
    }
    return reports;
  }

  function reportData(state, rec, id, before) {
    const c = state.companies[id], cr = rec.byCo[id];
    const now = lastHist(c), prev = c.history.at(-2);
    const moves = [];
    for (const other of state.companies) {
      if (other.id === id) continue;
      const r = rec.byCo[other.id];
      if (Math.abs(r.priceChange) > 0.05) moves.push(other.name + ' changed price to $' + other.price.toFixed(2) + '.');
      for (const t of r.launched) moves.push(other.name + ' launched ' + PROJECTS[t].name.toLowerCase() + '.');
      if (r.offerAccepted) moves.push(other.name + ' raised $' + r.offerAccepted.amount + 'K.');
    }
    return {
      routes: routes(cr), launched: cr.launched, events: rec.events,
      scene: {
        prices: state.companies.map((x) => x.price), ratings: { ...c.ratings },
        building: c.projects.length > 0, message: c.mkt.message, spend: c.mkt.spend, distress: c.distress,
      },
      rivalMoves: moves, newReports: cr.reports.length,
      kpis: {
        customers: now.customers, dCustomers: now.customers - prev.customers,
        revenue: now.revenue, profit: now.profit, cash: now.cash, stake: now.stake, dStake: now.stake - prev.stake,
        rank: standings(state).findIndex((r) => r.id === id) + 1, prevRank: before.findIndex((r) => r.id === id) + 1,
      },
    };
  }

  function standings(state) {
    return state.companies
      .map((c) => ({ id: c.id, name: c.name, color: c.color, isPlayer: c.isPlayer, personality: c.personality, stake: lastHist(c).stake, valuation: lastHist(c).valuation, equity: c.equity, share: shareOf(state, c) }))
      .sort((a, b) => b.stake - a.stake);
  }

  return {
    VERSION, RULES, multiplayerTurn, reportData, inTime, pitchChance, messageMatches, explainRound, computeWhatIfs, startRound, TUNE, ROUNDS, MP, SEGS, ATTRS, ATTR_NAME, SEG_INFO, INDUSTRIES, POSITIONS, PROJECTS, MESSAGES, PERSONALITIES, EVENTS,
    hashStr, newGame, advance, resolveRound, botDecide, sanitize, defaultDecision, projectCost, getMods, eventName,
    valuation, valuationParts, totalCust, shareOf, marketTotal, refPrice, standings, todayKey, dailyNumber, unitCost, overhead, clone,
  };
});
