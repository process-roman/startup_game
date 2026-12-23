// Private facilitator commands and the invitation-only playtest endpoint.
// No account, room, game state or contact information is used here.
'use strict';
const { randomBytes } = require('node:crypto');
const { check, open, transact, DAY } = require('./founders');
const { comparison } = require('./orbit');

const scenarios = new Map();
function scenario(first) {
  if (!scenarios.has(first)) scenarios.set(first, comparison(first));
  return scenarios.get(first);
}

const order = (slot) => (slot % 2 ? 'growth' : 'premium');
const fields = ['company', 'direction', 'rival', 'gray', 'customers', 'profit', 'winner'];
const required = ['company', 'direction', 'profit'];

function invite(db, cohort, size) {
  check(
    typeof cohort === 'string' && /^[\w-]{1,40}$/.test(cohort) && [6, 7, 8].includes(size),
    'Provide a build label and a size from 6 to 8.'
  );
  return transact(db, () => {
    check(!db.prepare('SELECT 1 FROM playtests WHERE cohort=?').get(cohort), 'Choose a new build label.');
    const add = db.prepare('INSERT INTO playtests(cohort,slot,token) VALUES(?,?,?)');
    return Array.from({ length: size }, (_, i) => {
      const token = randomBytes(18).toString('hex');
      add.run(cohort, i + 1, token);
      return token;
    });
  });
}

// Use the local calendar of the Daily challenge. Check the date against the
// server clock, allowing the range of actual UTC offsets (-12 to +14 hours).
function localDay(day, now) {
  const t = Date.parse(day + 'T00:00Z');
  check(
    typeof day === 'string' &&
      Number.isFinite(t) &&
      new Date(t).toISOString().slice(0, 10) === day &&
      t <= now + 14 * 3600000 &&
      t + DAY > now - 12 * 3600000,
    'Check your date and refresh the game.'
  );
  return t;
}

function choice(value, allowed) {
  check(allowed.includes(value), 'Choose an answer for each question.');
  return value;
}
function answers(data, options) {
  return Object.fromEntries(
    Object.entries(options).map(([key, allowed]) => [key, choice(data[key], [...allowed, 'unsure'])])
  );
}

function studyRequest(db, data, now) {
  const { token, action } = data;
  check(typeof token === 'string' && /^[a-f0-9]{36}$/.test(token), 'Invalid invitation.');
  const row = db.prepare('SELECT slot,record FROM playtests WHERE token=?').get(token);
  check(row, 'This invitation is no longer available.');
  const first = order(row.slot);
  let r = JSON.parse(row.record);
  // An invitation issues the timed look exactly once. Refreshing or resending
  // an answer resumes the next question, without revealing previous answers.
  const status = () => ({ step: r?.step || 'intro', first, day: r?.day, follow: r?.follow });
  if (action === 'status') return status();
  if (action === 'withdraw') {
    db.prepare('UPDATE playtests SET token=NULL, record=NULL WHERE token=?').run(token);
    return { step: 'withdrawn' };
  }
  if (action === 'join') {
    if (r) return status();
    check(data.consent === true && typeof data.follow === 'boolean', 'Participation requires consent.');
    localDay(data.day, now);
    r = {
      day: data.day,
      follow: data.follow,
      step: 'recall',
      experience: choice(data.experience, ['new', 'returning']),
      founder: choice(data.founder, ['software', 'other', 'skip']),
      device: choice(data.device, ['phone', 'tablet', 'desktop']),
      motion: choice(data.motion, ['animated', 'still']),
      visits: [false, false, false],
    };
  } else {
    check(r, 'Open your invitation first.');
    if (action === 'recall') {
      if (r.step !== 'recall') return status();
      const names = scenario(first).pair[0].state.companies.map((c) => c.name);
      r.recall = answers(data, {
        company: names,
        direction: ['up', 'down', 'same'],
        rival: names,
        gray: ['browsing', 'employees', 'loyal'],
      });
      r.step = 'compare';
    } else if (action === 'compare') {
      check(r.recall, 'Record your first impressions first.');
      if (r.step === 'done') return status();
      r.compare = answers(data, {
        customers: ['A', 'B'],
        profit: ['A', 'B'],
        winner: ['stake', 'profit', 'share', 'cash'],
      });
      r.help = choice(data.help, ['alone', 'assisted']);
      check(typeof data.next === 'string' && data.next.length <= 180, 'Use up to 180 characters.');
      r.next = data.next.trim().replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
      r.step = 'done';
    } else if (action === 'visit') {
      check(r.follow, 'Follow-up is off.');
      const offset = (localDay(data.day, now) - Date.parse(r.day)) / DAY;
      check([1, 2, 3].includes(offset), 'Outside the follow-up period.');
      if (r.visits[offset - 1]) return status();
      r.visits[offset - 1] = true;
    } else if (action === 'feedback') {
      check(
        r.step === 'done' && typeof data.answers === 'string' && /^[YSN-]{3}$/.test(data.answers),
        'Check your three answers.'
      );
      // A correction replaces this participant's response, never the sample size.
      r.feedback = data.answers;
    } else check(false, 'Unknown playtest action.');
  }
  db.prepare('UPDATE playtests SET record=? WHERE token=?').run(JSON.stringify(r), token);
  return { ...status(), look: action === 'join' };
}

// Intervals preserve uncertainty when participants stop early or opt out.
// Unknown follow-up cannot turn into a confirmed return or a confirmed miss.
function gate(results, proportion) {
  const n = results.length;
  const yes = results.filter((x) => x === true).length;
  const unknown = results.filter((x) => x === null).length;
  const need = Math.ceil(n * proportion);
  const result = !n ? 'pending' : yes >= need ? 'met' : yes + unknown < need ? 'missed' : 'inconclusive';
  return { n, yes, unknown, need, result };
}

function report(db, cohort, now = Date.now()) {
  const rows = db
    .prepare('SELECT slot,record,token IS NULL AS withdrawn FROM playtests WHERE cohort=? ORDER BY slot')
    .all(cohort);
  check(rows.length, 'No such cohort.');
  const sessions = [];
  for (const row of rows) {
    if (!row.record) continue;
    const r = JSON.parse(row.record);
    const first = order(row.slot);
    const { correct } = scenario(first);
    const submitted = { ...r.recall, ...r.compare };
    const scores = Object.fromEntries(
      fields.map((k) => [k, submitted[k] == null ? null : submitted[k] === correct[k]])
    );
    const understood = r.step !== 'done' ? null : r.help === 'alone' && required.every((k) => scores[k]);
    const days = r.visits.map((yes, i) => {
      if (!r.follow || r.lost) return null;
      if (yes) return true;
      // Wait until the local day has ended even in UTC-12.
      return now >= Date.parse(r.day) + (i + 2.5) * DAY ? false : null;
    });
    const returned = days.every(Boolean) ? true : days.includes(false) ? false : null;
    sessions.push({ slot: row.slot, first, ...r, scores, understood, days, returned });
  }
  const fresh = sessions.filter((s) => s.experience === 'new');
  const eligible = fresh.filter((s) => s.follow);
  const comprehension = gate(
    fresh.map((s) => s.understood),
    0.75
  );
  const retention = gate(
    fresh.map((s) => s.returned),
    0.5
  );
  const reasons = [];
  if (fresh.length < 6) reasons.push('Fewer than six first-time players.');
  if (!fresh.some((s) => s.founder === 'software')) reasons.push('Missing first-time software founders.');
  if (!['growth', 'premium'].every((k) => fresh.some((s) => s.first === k && s.step === 'done')))
    reasons.push('Both presentation orders need completed sessions.');
  if (comprehension.result !== 'met') reasons.push('Independent comprehension below target or unresolved.');
  if (retention.result !== 'met') reasons.push('Three-day returns below target or unresolved.');
  if (eligible.some((s) => now < Date.parse(s.day) + 4.5 * DAY)) reasons.push('Follow-up window still open.');
  const feedback = ['choicesMatter', 'understoodOutcome', 'wouldPlayTomorrow'].map((question, i) => {
    const counts = { yes: 0, somewhat: 0, no: 0, skipped: 0, unsubmitted: 0 };
    for (const s of fresh)
      counts[
        s.feedback ? { Y: 'yes', S: 'somewhat', N: 'no', '-': 'skipped' }[s.feedback[i]] : 'unsubmitted'
      ]++;
    return { question, ...counts };
  });
  return {
    cohort,
    invited: rows.length,
    withdrawn: rows.filter((r) => r.withdrawn).length,
    enrolled: sessions.length,
    firstTime: fresh.length,
    optedIn: eligible.length,
    completed: fresh.filter((s) => s.step === 'done').length,
    comprehension,
    retention,
    feedback,
    reasons,
    sessions,
  };
}

function printReport(result) {
  const mark = (x) => (x == null ? '?' : x ? 'Y' : 'N');
  console.log(
    'Build %s · %d invited · %d joined · %d withdrew · %d first-time · %d completed · %d opted into follow-up',
    result.cohort,
    result.invited,
    result.enrolled,
    result.withdrawn,
    result.firstTime,
    result.completed,
    result.optedIn
  );
  console.table(
    result.sessions.map((s) => ({
      ID: s.slot,
      first: s.first,
      device: s.device,
      motion: s.motion,
      player: s.experience,
      founder: s.founder,
      stopped: s.step,
      help: s.help || '?',
      ...Object.fromEntries(fields.map((k) => [k, mark(s.scores[k])])),
      allThree: mark(s.understood),
      D123: s.days.map(mark).join(''),
    }))
  );
  console.log('Y = yes, N = no, ? = unknown. Only first-time players count toward targets.');
  for (const [label, g] of [
    ['Independent comprehension', result.comprehension],
    ['Returned all three days', result.retention],
  ])
    console.log('%s · %s · %d/%d · %d needed · %d unknown', label, g.result, g.yes, g.n, g.need, g.unknown);
  console.table(result.feedback);
  for (const s of result.sessions)
    if (s.next) console.log('Next move · %d · %s', s.slot, JSON.stringify(s.next));
  console.log(
    result.reasons.length
      ? 'Hold rollout. ' + result.reasons.join(' ')
      : 'Ready for manual review. Check device results, notes and privacy before changing any defaults.'
  );
}

if (require.main === module) {
  const [action, cohort, arg] = process.argv.slice(2);
  const db = open();
  try {
    if (action === 'invite') {
      const url = new URL(
        '/playtest.html',
        process.env.PUBLIC_URL || 'http://localhost:' + (process.env.PORT || 5173)
      );
      const tokens = invite(db, cohort, Number(arg || 8));
      tokens.forEach((t, i) => console.log('%d  %s#%s', i + 1, url.href, t));
    } else if (action === 'report') {
      const result = report(db, cohort);
      if (arg === '--json') console.log(JSON.stringify(result, null, 2));
      else printReport(result);
    } else if (action === 'missing') {
      // Use when a device, network failure or coached visit invalidated follow-up.
      const changed = db
        .prepare(
          "UPDATE playtests SET record=json_set(record,'$.lost',1) WHERE cohort=? AND slot=? AND record IS NOT NULL"
        )
        .run(cohort, Number(arg));
      check(changed.changes, 'Check the cohort and participant number.');
    } else throw Error('Use invite BUILD [6-8], report BUILD [--json] or missing BUILD SLOT.');
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}
module.exports = { invite, report, studyRequest };
