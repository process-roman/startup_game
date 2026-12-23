// Demo Day and the sponsor calendar. Nothing in this module changes the simulation.
'use strict';
const { DatabaseSync } = require('node:sqlite');
const { mkdirSync } = require('node:fs');
const path = require('node:path');

const DAY = 86400000;
const prices = { daily: 2900, weekly: 14900, research: 9900, studio: 799 };
const topics = ['Clarity', 'Onboarding', 'Usefulness', 'Pricing', 'Trust', 'Ease of use', 'Integrations', 'Other'];
const products = {
  daily: 'One sponsored day',
  weekly: 'Seven sponsored days',
  research: 'Five founder reviews',
  studio: 'Founding Collection',
};

function open(file = process.env.MARKETFIT_DB || path.join(__dirname, '.data/marketfit.sqlite')) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, owner TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS recovery (digest TEXT PRIMARY KEY, owner TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS cards (id INTEGER PRIMARY KEY, owner TEXT, name TEXT, url TEXT, description TEXT, status TEXT);
    CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, owner TEXT, kind TEXT, price INTEGER, card INTEGER,
      text TEXT, audience TEXT, starts INTEGER, ends INTEGER, status TEXT, checkout TEXT, created INTEGER);
    CREATE TABLE IF NOT EXISTS replies (id INTEGER PRIMARY KEY, owner TEXT, card INTEGER, brief INTEGER, text TEXT, status TEXT,
      starts INTEGER, ends INTEGER, UNIQUE(owner, brief));
    CREATE TABLE IF NOT EXISTS topics (reply INTEGER PRIMARY KEY, topic TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS followups (id INTEGER PRIMARY KEY, brief INTEGER UNIQUE, reply INTEGER,
      question TEXT NOT NULL, status TEXT NOT NULL, answer TEXT);
    CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, updated INTEGER, data TEXT);
    CREATE TABLE IF NOT EXISTS playtests (cohort TEXT, slot INTEGER, token TEXT UNIQUE, record TEXT,
      PRIMARY KEY(cohort, slot));
    CREATE INDEX IF NOT EXISTS owner_orders ON orders(owner);
    CREATE INDEX IF NOT EXISTS owner_replies ON replies(owner);
  `);
  return db;
}

function check(ok, msg) {
  if (!ok) throw Object.assign(new Error(msg), { public: true });
}
function clean(value, min, max) {
  const t = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  check(t.length >= min && t.length <= max, 'Use ' + min + '–' + max + ' characters per field.');
  return t;
}
function webUrl(value) {
  const u = URL.parse(clean(value, 10, 300));
  check(
    u && u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.'),
    'Use an HTTPS project link.'
  );
  return u.href;
}
function transact(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function founders(db, config = process.env, request = fetch) {
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const myCard = (owner) =>
    get('SELECT id,name,description,url,status FROM cards WHERE owner=? ORDER BY id DESC LIMIT 1', owner);
  const stripe = !!(config.STRIPE_SECRET_KEY && config.PUBLIC_URL);
  const live = (id) => get("SELECT * FROM orders WHERE id=? AND status='active'", id);
  const reserved = (from, to) =>
    get(
      `SELECT id FROM orders WHERE status IN ('active','approved')
    AND starts < ? AND ends > ?`,
      to,
      from
    );
  const hasPack = (owner) =>
    !!get("SELECT id FROM orders WHERE kind='studio' AND owner=? AND status='active'", owner);

  function home(owner, now) {
    const featured = (table, status) =>
      get(
        `SELECT c.name,c.url,c.description,t.ends,t.text FROM ${table} t
      JOIN cards c ON t.card=c.id WHERE t.status=? AND t.starts<=? AND t.ends>? AND c.status='approved'`,
        status,
        now,
        now
      );
    const spotlight = featured('replies', 'approved');
    if (spotlight) delete spotlight.text; // Never publish feedback.
    const orders = all(
      `SELECT id,kind,price,text,audience,starts,ends,status FROM orders WHERE owner=? ORDER BY id DESC`,
      owner
    );
    for (const o of orders) {
      if (o.kind === 'research') {
        o.replies = all(
          `SELECT r.id,r.text,coalesce(t.topic,'Other') AS topic FROM replies r
          LEFT JOIN topics t ON r.id=t.reply WHERE r.brief=? AND r.status='approved' ORDER BY r.id`,
          o.id
        );
        if (o.replies.length >= 5) {
          o.status = 'complete';
          o.summary = topics
            .map((topic) => ({ topic, count: o.replies.filter((r) => r.topic === topic).length }))
            .filter((item) => item.count)
            .sort((a, b) => b.count - a.count);
          o.followup = get('SELECT question,reply,status,answer FROM followups WHERE brief=?', o.id);
        }
      }
      if (o.ends && o.ends <= now && o.status === 'active') o.status = 'complete';
      if (o.starts && o.starts <= now && o.status !== 'active' && o.status !== 'complete') o.status = 'closed';
    }
    return {
      card: myCard(owner),
      pack: hasPack(owner),
      prices,
      products,
      topics,
      stripe,
      contact: config.BOOKING_CONTACT || '',
      spotlight,
      banner: featured('orders', 'active'),
      orders,
      calendar: all(
        "SELECT starts,ends FROM orders WHERE ends>? AND status IN ('active','approved') ORDER BY starts",
        now
      ),
      directory: all("SELECT name,url,description FROM cards WHERE status='approved' ORDER BY id DESC LIMIT 40"),
      earned: all(
        `SELECT r.id,r.status,r.starts,r.ends,f.question,f.answer,c.name
        FROM replies r JOIN orders o ON r.brief=o.id JOIN cards c ON c.id=o.card
        LEFT JOIN followups f ON f.reply=r.id AND f.status='approved' AND o.status='active'
        WHERE r.owner=? ORDER BY r.id DESC`,
        owner
      ),
      briefs: all(
        `SELECT o.id,o.text,o.audience,c.name,c.url FROM orders o JOIN cards c ON o.card=c.id
        WHERE o.status='active' AND o.kind='research' AND o.owner!=? AND c.status='approved'
        AND NOT EXISTS (SELECT 1 FROM replies WHERE owner=? AND brief=o.id)
        AND (SELECT count(*) FROM replies WHERE brief=o.id AND status!='rejected')<5 ORDER BY o.id`,
        owner,
        owner
      ),
    };
  }

  function submit(owner, data, now) {
    const c = myCard(owner);
    if (data.action === 'card') {
      check(!c || c.status === 'rejected', 'One project per founder. Your project is already on file.');
      run(
        "INSERT INTO cards(owner,name,url,description,status) VALUES(?,?,?,?,'pending')",
        owner,
        clean(data.name, 2, 42),
        webUrl(data.url),
        clean(data.description, 10, 140)
      );
      return;
    }
    if (data.kind !== 'studio' || data.action !== 'order')
      check(c?.status === 'approved', 'First get your free project card approved.');
    if (data.action === 'reply') {
      const o = live(Number(data.brief));
      check(
        o?.kind === 'research' && o.owner !== owner && o.card !== c.id && data.consent === true,
        'A distinct live brief and your consent are required.'
      );
      check(!get('SELECT 1 FROM replies WHERE owner=? AND brief=?', owner, o.id), 'Already submitted.');
      check(
        get("SELECT count(*) AS n FROM replies WHERE brief=? AND status!='rejected'", o.id).n < 5,
        'The panel is full.'
      );
      const topic = data.topic ?? 'Other';
      check(topics.includes(topic), 'Pick the main point of friction.');
      const created = run(
        "INSERT INTO replies(owner,card,brief,text,status) VALUES(?,?,?,?,'pending')",
        owner,
        c.id,
        o.id,
        clean(data.text, 60, 1500)
      );
      run('INSERT INTO topics VALUES(?,?)', created.lastInsertRowid, topic);
      return;
    }
    if (data.action === 'followup') {
      const order = live(Number(data.brief));
      check(order?.kind === 'research' && order.owner === owner, 'Select your own research order.');
      const reply = Number(data.reply);
      const panel = all("SELECT id FROM replies WHERE brief=? AND status='approved'", order.id);
      check(
        panel.length === 5 && panel.some((r) => r.id === reply),
        'Select one reviewer from your completed panel.'
      );
      const previous = get('SELECT status FROM followups WHERE brief=?', order.id);
      check(!previous || previous.status === 'rejected', 'One follow-up per panel.');
      run(
        "INSERT OR REPLACE INTO followups(brief,reply,question,status) VALUES(?,?,?,'pending')",
        order.id,
        reply,
        clean(data.question, 10, 400)
      );
      return;
    }
    if (data.action === 'answer') {
      const reply = get(
        "SELECT id,brief FROM replies WHERE owner=? AND id=? AND status='approved'",
        owner,
        Number(data.reply)
      );
      check(reply && live(reply.brief), 'Only the invited reviewer can reply.');
      check(
        run(
          "UPDATE followups SET answer=? WHERE reply=? AND status='approved' AND answer IS NULL",
          clean(data.answer, 10, 1500),
          reply.id
        ).changes,
        'Question already answered or unavailable.'
      );
      return;
    }
    const kind = data.kind;
    check(data.action === 'order' && typeof kind === 'string' && Object.hasOwn(prices, kind), 'Unknown product.');
    check(
      get("SELECT count(*) AS n FROM orders WHERE owner=? AND status IN ('pending','approved')", owner).n < 5,
      'Finish an existing request first.'
    );
    let text = '',
      audience = '',
      starts = null,
      ends = null;
    if (kind === 'research') {
      audience = clean(data.audience, 3, 90);
      text = clean(data.text, 20, 400);
    } else if (kind === 'studio') {
      check(
        !get("SELECT id FROM orders WHERE owner=? AND kind='studio' AND status!='rejected'", owner),
        'Collection already ordered.'
      );
    } else {
      starts = Date.parse(data.day + 'T00:00:00Z');
      check(
        starts > now + DAY &&
          starts <= now + 180 * DAY &&
          new Date(starts).toISOString().slice(0, 10) === data.day,
        'Choose a UTC start at least 24 hours ahead and within 180 days.'
      );
      ends = starts + (kind === 'daily' ? DAY : 7 * DAY);
      text = clean(data.text, 6, 85);
      check(!reserved(starts, ends), 'Those dates are booked. Please choose different dates.');
    }
    run(
      'INSERT INTO orders(owner,kind,price,card,text,audience,starts,ends,status,created) VALUES(?,?,?,?,?,?,?,?,?,?)',
      owner,
      kind,
      prices[kind],
      kind === 'studio' ? null : c.id,
      text,
      audience,
      starts,
      ends,
      kind === 'studio' ? 'approved' : 'pending',
      now
    );
  }

  // Operator-only actions. There is intentionally no HTTP approval endpoint.
  function review(table, id, action, now = Date.now()) {
    return transact(db, () => {
      check(
        ['cards', 'replies', 'orders', 'followups'].includes(table),
        'Choose cards, replies, orders or followups.'
      );
      const row = get('SELECT * FROM ' + table + ' WHERE id=?', id);
      check(row, 'Unknown record.');
      if (action === 'paid') {
        check(
          table === 'orders' && row.status === 'approved' && !row.checkout,
          'Confirm a reviewed manual order without a Checkout session.'
        );
        check(!row.starts || now < row.starts, 'Banner start has passed. Arrange a refund.');
        run("UPDATE orders SET status='active' WHERE id=?", id);
        return;
      }
      if (action === 'remove') {
        check(
          table === 'cards' || (table === 'orders' && row.kind !== 'studio'),
          'Only public listings can be removed.'
        );
        check(!row.checkout || row.status === 'active', 'Resolve the open payment first.');
        run('UPDATE ' + table + " SET status='removed' WHERE id=?", id);
        if (table === 'cards') run("UPDATE orders SET status='removed' WHERE card=? AND status='active'", id);
        return;
      }
      check(
        row.status === 'pending' ||
          (table === 'orders' && row.status === 'approved' && !row.checkout && action === 'reject'),
        'Already reviewed.'
      );
      check(action === 'approve' || action === 'reject', 'Use approve or reject.');
      if (action === 'approve') {
        if (table === 'followups') check(live(row.brief), 'This panel is closed.');
        else if (table !== 'cards')
          check(get("SELECT id FROM cards WHERE id=? AND status='approved'", row.card), 'Inactive card.');
        if (table === 'orders' && row.starts) {
          check(now < row.starts && !reserved(row.starts, row.ends), 'Banner dates have passed or overlap.');
        }
        if (table === 'replies') {
          check(live(row.brief), 'This brief is closed.');
          const start = Math.max(
            now,
            get("SELECT max(ends) AS end FROM replies WHERE status='approved'").end || 0
          );
          run('UPDATE replies SET starts=?, ends=? WHERE id=?', start, start + DAY, id);
        }
      }
      run('UPDATE ' + table + ' SET status=? WHERE id=?', action === 'approve' ? 'approved' : 'rejected', id);
    });
  }

  async function checkout(owner, data, now) {
    check(stripe, 'Online checkout is not configured.');
    const o = get('SELECT * FROM orders WHERE id=? AND owner=?', Number(data.id), owner);
    if (o?.status === 'active') return { message: 'Already paid.' };
    check(o?.status === 'approved', 'Only approved orders are payable.');
    if (o.kind !== 'studio')
      check(get("SELECT 1 FROM cards WHERE id=? AND status='approved'", o.card), 'Inactive project.');
    const headers = { Authorization: 'Bearer ' + config.STRIPE_SECRET_KEY };
    const url = 'https://api.stripe.com/v1/checkout/sessions';
    const origin = new URL(config.PUBLIC_URL).origin;
    if (data.action === 'verify' || o.checkout) {
      check(o.checkout, 'Checkout has not started.');
      const res = await request(url + '/' + encodeURIComponent(o.checkout), {
        headers,
        signal: AbortSignal.timeout(10000),
      });
      check(res.ok, 'Could not verify checkout. Try again.');
      const session = await res.json();
      if (session.status === 'expired') {
        run("UPDATE orders SET checkout=NULL WHERE id=? AND status='approved' AND checkout=?", o.id, o.checkout);
        return { message: 'Checkout expired. Start again.' };
      }
      if (session.status === 'open' && session.url) return { url: session.url };
      check(
        session.id === o.checkout &&
          session.client_reference_id === String(o.id) &&
          session.payment_status === 'paid' &&
          session.amount_total === o.price &&
          session.currency === 'usd',
        'Payment is not confirmed yet. Check again shortly.'
      );
      run("UPDATE orders SET status='active' WHERE id=? AND checkout=? AND status='approved'", o.id, o.checkout);
      return { message: 'Payment verified.' };
    }
    check(!o.starts || o.starts > now + 3600000, 'Too close to the start. Request a later date.');
    const body = new URLSearchParams({
      mode: 'payment',
      'payment_method_types[0]': 'card',
      client_reference_id: String(o.id),
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': String(o.price),
      'line_items[0][price_data][product_data][name]': products[o.kind],
      'line_items[0][quantity]': '1',
      success_url: origin + '/?paid=' + o.id,
      cancel_url: origin + '/#founders',
      expires_at: String(Math.floor(now / 1000) + 2400),
    });
    const result = await request(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000) });
    check(result.ok, 'Checkout unavailable. No order was activated.');
    const session = await result.json();
    check(session.url && session.id, 'Could not open checkout.');
    check(
      run("UPDATE orders SET checkout=? WHERE id=? AND checkout IS NULL AND status='approved'", session.id, o.id)
        .changes,
      'Checkout already started. Refresh.'
    );
    return { url: session.url };
  }
  // A paid tab can close before returning from Checkout. Reconcile by session
  // ID with Stripe, independently of the return URL or browser claims.
  async function reconcile() {
    if (!stripe) return;
    const pending = all(
      "SELECT id,owner FROM orders WHERE status='approved' AND checkout IS NOT NULL ORDER BY id"
    );
    for (const row of pending) {
      try {
        await checkout(row.owner, { action: 'verify', id: row.id }, Date.now());
      } catch {
        console.warn('Verify checkout for order', row.id);
      }
    }
  }
  return { home, submit, review, checkout, hasPack, reconcile };
}
module.exports = { open, founders, transact, check, clean, DAY };
