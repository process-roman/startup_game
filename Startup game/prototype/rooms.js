'use strict';
const { randomBytes } = require('node:crypto');
const S = require('./sim');
const { check, clean } = require('./founders');

// Additional founders replace bots from the end of this list. Give each one
// the departing bot's color so every rival stays distinct and blue is local.
const bots = ['marketer', 'perfectionist', 'lowcost', 'trust'];
const rivalColors = [S.PERSONALITIES.research.color, '#966019', ...bots.toReversed().map((p) => S.PERSONALITIES[p].color)];

function player(data, owner) {
  check(typeof data.positioning === 'string' && Object.hasOwn(S.POSITIONS, data.positioning), 'Pick a position.');
  return { owner, name: clean(data.name, 1, 24), positioning: data.positioning, reports: [] };
}

// Keep private choices, the seed, hidden needs and rivals' books on the server.
function publicState(state, seat) {
  const { round, rounds, finished, industry, version, events, news } = state;
  const companies = state.companies.map((c) => {
    if (c.id === seat) return c;
    const { id, name, color, personality, positioning, price, mkt, raised, projects, rep, equity } = c;
    return {
      id,
      name,
      color: c.isPlayer ? rivalColors[id] : color,
      personality,
      positioning,
      price,
      mkt: { message: mkt.message, spend: mkt.spend, target: mkt.target },
      raised,
      projects: projects.map(({ type, done }) => ({ type, done })),
      rep,
      equity,
      isPlayer: false,
      publicCustomers: S.totalCust(c),
      history: c.history.map(({ round, customers, stake, valuation, share, profit }) => ({
        round,
        customers,
        stake,
        valuation,
        share,
        ...(finished ? { profit } : {}),
      })),
    };
  });
  const claimed = Object.fromEntries(S.SEGS.map((s) => [s, state.companies.reduce((n, c) => n + c.cust[s], 0)]));
  return {
    round,
    rounds,
    finished,
    industry,
    version,
    events,
    news,
    market: { size: state.market.size, claimed },
    companies,
  };
}

function fallback(c, rule) {
  if (!rule) return S.defaultDecision(c);
  const h = c.history;
  const trigger = rule.condition === 'cash' ? c.cash < 30 : h.length >= 2 && h.at(-1).share < h.at(-2).share;
  return trigger ? rule.primary : rule.otherwise;
}

function resolveDue(room, now) {
  const s = room.state;
  while (s && !s.finished) {
    const due = now >= room.deadline;
    if (!due && !room.players.every((p) => p.move)) break;
    const decisions = room.players.map((p, id) => p.move || fallback(s.companies[id], p.rule));
    const reports = S.multiplayerTurn(s, decisions);
    room.players.forEach((p, id) => {
      const report = reports[id];
      if (!p.move)
        report.explain.unshift({
          tone: 'neutral',
          text: p.rule
            ? 'Your queued plan ran at the deadline.'
            : 'Price and marketing continued at the deadline.',
        });
      p.reports.push(report);
      delete p.move;
    });
    room.deadline = (due ? room.deadline : now) + room.interval;
  }
}

function roomRequest(db, owner, data, now) {
  const read = (id) => db.prepare('SELECT data FROM rooms WHERE id=?').get(id);
  let room,
    dirty = false;
  if (data.action === 'create') {
    check([12, 21, 42].includes(data.rounds), 'Choose a season length.');
    check([2, 60, 480].includes(data.minutes), 'Choose a turn length.');
    room = {
      id: randomBytes(8).toString('hex'),
      players: [player(data, owner)],
      rounds: data.rounds,
      interval: data.minutes * 60000,
    };
    dirty = true;
  } else {
    const row = read(clean(data.id, 16, 16));
    check(row, 'Room not found.');
    room = JSON.parse(row.data);
  }
  let seat = room.players.findIndex((p) => p.owner === owner);
  if (data.action === 'join' && seat === -1) {
    check(!room.state && room.players.length < 6, 'Room full or already started.');
    seat = room.players.push(player(data, owner)) - 1;
    dirty = true;
  }
  check(seat >= 0, 'Join this room first.');
  const self = room.players[seat];
  if (data.action === 'start') {
    check(!seat && room.players.length >= 2 && !room.state, 'The host can start with 2–6 people.');
    const slots = room.players.map(() => 'player').concat(bots.slice(0, 6 - room.players.length));
    room.state = S.newGame({
      seed: randomBytes(16).toString('hex'),
      slots,
      players: room.players,
      rounds: room.rounds,
    });
    room.deadline = now + room.interval;
    dirty = true;
  }
  const s = room.state;
  if (s && !s.finished && now >= room.deadline) {
    resolveDue(room, now);
    dirty = true;
  }
  let stale = false;
  if (data.action === 'move') {
    check(s, 'Wait for the host.');
    if (s.finished || s.round !== data.round) stale = true;
    else {
      check(!self.move, 'Already submitted.');
      const validate = (d) => S.sanitize(s, s.companies[seat], d, S.getMods(s));
      self.move = validate(data.decision);
      self.rule = ['cash', 'share'].includes(data.condition)
        ? {
            condition: data.condition,
            primary: self.move,
            otherwise: S.defaultDecision(s.companies[seat]),
          }
        : null;
      resolveDue(room, now);
      dirty = true;
    }
  }
  if (dirty) db.prepare('INSERT OR REPLACE INTO rooms VALUES(?,?,?)').run(room.id, now, JSON.stringify(room));
  const roster = room.players.map((p) => ({ name: p.name, ready: !!p.move }));
  const summary = {
    id: room.id,
    seat,
    roster,
    rounds: room.rounds,
    deadline: room.deadline,
    interval: room.interval,
    ready: !!self.move,
    round: s?.round,
    stale,
  };
  if (data.action === 'poll' && data.round === s?.round && data.count === roster.length) return summary;
  return s
    ? {
        ...summary,
        game: {
          mode: 'room',
          room: room.id,
          state: publicState(s, seat),
          reports: self.reports,
          showReport: self.reports.length ? self.reports.length - 1 : null,
          feedback: {},
          decisions: self.reports.map((r) => r.playtest).filter(Boolean),
        },
      }
    : summary;
}

module.exports = { roomRequest };
