// Node 24+. Serve only the client. SQLite, moderator tools and secrets stay private.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, createHash } = require('node:crypto');
const { founders, open, check, transact, DAY } = require('./founders');
const { roomRequest } = require('./rooms');
const { studyRequest } = require('./study');
const assets = new Set(['index.html', 'game.css', 'sim.js', 'district-traffic.js', 'districts.js', 'town.js', 'season-map.js', 'community.js', 'game.js', 'playtest.html', 'playtest.css', 'playtest.js', 'orbit.js']);
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const key = () => randomBytes(32).toString('hex');

function createServer(db = open(), config = process.env, request) {
  const api = founders(db, config, request);
  const stage = config.DISTRICTS_STAGE || 'preview';
  if (!['preview', 'practice', 'daily', 'rooms', 'classic'].includes(stage))
    throw Error('DISTRICTS_STAGE must be preview, practice, daily, rooms or classic.');
  const traffic = new Map();
  let resetAt = 0;
  function identify(req, res, now) {
    const token = /(?:^|;\s*)mf=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    const found = token && db.prepare('SELECT owner FROM sessions WHERE token=? AND expires>?').get(token, now);
    if (found) return found.owner;
    const session = key(),
      owner = key();
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(session, owner, now + 365 * DAY);
    res.setHeader(
      'Set-Cookie',
      'mf=' +
        session +
        '; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000' +
        (config.PUBLIC_URL?.startsWith('https:') ? '; Secure' : '')
    );
    return owner;
  }
  const server = http.createServer(async (req, res) => {
    const route = req.url.split('?')[0];
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"
    );
    if (!route.startsWith('/api/')) {
      const asset = route === '/' ? 'index.html' : route.slice(1);
      if (!assets.has(asset) || req.method !== 'GET') {
        res.writeHead(404);
        return res.end('Not found');
      }
      return fs.readFile(path.join(__dirname, asset), (err, body) => {
        if (err) {
          res.writeHead(404);
          return res.end('Not found');
        }
        res.setHeader('Content-Type', mime[path.extname(asset)] + '; charset=utf-8');
        if (asset === 'index.html' || asset === 'playtest.html')
          body = body.toString().replace('data-districts="preview"', 'data-districts="' + stage + '"');
        res.end(body);
      });
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    try {
      const now = Date.now();
      if (resetAt < now) {
        traffic.clear();
        resetAt = now + 60000;
        db.prepare('DELETE FROM sessions WHERE expires<?').run(now);
      }
      const addr = req.socket.remoteAddress;
      traffic.set(addr, (traffic.get(addr) || 0) + 1);
      check(traffic.get(addr) <= 600, 'Slow down and try again shortly.');
      check(
        req.method === 'POST' &&
          req.headers['content-type'] === 'application/json' &&
          (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin'),
        'Same-origin JSON required.'
      );
      const buffers = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        check(size <= 10000, 'Request too large.');
        buffers.push(chunk);
      }
      const data = JSON.parse(Buffer.concat(buffers));
      // The invitation is the only identifier. Never associate answers with a founder account.
      if (route === '/api/playtest') {
        const result = transact(db, () => studyRequest(db, data, now));
        return res.end(JSON.stringify(result));
      }
      const owner = identify(req, res, now);
      let response;
      if (route === '/api/account') {
        const digest = (code) => createHash('sha256').update(code).digest('hex');
        if (data.action === 'backup') {
          const recovery = key();
          db.prepare('INSERT OR REPLACE INTO recovery VALUES(?,?)').run(digest(recovery), owner);
          response = { recovery };
        } else {
          check(data.action === 'restore' && /^[a-f0-9]{64}$/.test(data.code), 'Check the recovery code.');
          response = transact(db, () => {
            const row = db.prepare('SELECT owner FROM recovery WHERE digest=?').get(digest(data.code));
            check(row, 'Code invalid or already used.');
            check(
              !db.prepare('SELECT 1 FROM cards WHERE owner=?').get(owner) &&
                !db.prepare('SELECT 1 FROM orders WHERE owner=?').get(owner),
              'Restore from a fresh browser profile.'
            );
            db.prepare('DELETE FROM recovery WHERE owner=?').run(row.owner);
            db.prepare('UPDATE sessions SET owner=? WHERE owner=?').run(row.owner, owner);
            return { message: 'Restored. Create a new recovery code.' };
          });
        }
      } else if (route === '/api/rooms') response = transact(db, () => roomRequest(db, owner, data, now));
      else if (route === '/api/founders') {
        if (['checkout', 'verify'].includes(data.action)) response = await api.checkout(owner, data, now);
        else {
          if (data.action !== 'home') transact(db, () => api.submit(owner, data, now));
          response = api.home(owner, now);
        }
      } else check(false, 'Unknown route.');
      res.end(JSON.stringify(response));
    } catch (e) {
      if (!e.public && !(e instanceof SyntaxError || e instanceof TypeError)) console.error(e.message);
      res.writeHead(400);
      res.end(JSON.stringify({ error: e.public ? e.message : 'Request could not be processed.' }));
    }
  });
  if (config.STRIPE_SECRET_KEY && config.PUBLIC_URL) {
    let busy = false;
    const handle = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        await api.reconcile();
      } finally {
        busy = false;
      }
    }, 60000);
    handle.unref();
    server.on('close', () => clearInterval(handle));
  }
  return server;
}
if (require.main === module) {
  const port = Number(process.env.PORT) || 5173;
  createServer().listen(port, () => console.log('Marketfit on port ' + port));
}
module.exports = { createServer };
