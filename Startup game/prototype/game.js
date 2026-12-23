(function () {
  'use strict';
  const S = window.Sim;
  const app = document.getElementById('app');
  const dock = document.getElementById('dock');
  const sheet = document.getElementById('sheet');

  // ---------------------------------------------------------- utilities
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  const money = (k) => {
    const a = Math.abs(k),
      sign = k < 0 ? '−' : '';
    if (a >= 1000) return sign + '$' + (a / 1000).toFixed(a >= 10000 ? 1 : 2) + 'M';
    return sign + '$' + Math.round(a) + 'K';
  };
  const num = (n) => Math.round(n).toLocaleString('en-US');
  const pct = (x, d) => (x * 100).toFixed(d || 0) + '%';
  const sgn = (n, f) => (n > 0.5 ? '+' : n < -0.5 ? '−' : '±') + f(Math.abs(n));
  const usd = (p) => '$' + (p < 30 ? p.toFixed(2) : String(Math.round(p)));
  const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
  const store = {
    get(k) {
      try {
        const v = localStorage.getItem(k);
        return v ? JSON.parse(v) : null;
      } catch (e) {
        return null;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (e) {
        /* storage unavailable */
      }
    },
    del(k) {
      try {
        localStorage.removeItem(k);
      } catch (e) {
        /* ignore */
      }
    },
  };
  const MSG_KEYS = Object.keys(S.MESSAGES);
  const SEG_KEYS = S.SEGS;
  const segShort = (s) => (s === 'broad' ? 'Everyone' : S.SEG_INFO[s].short);

  // -------------------------------------------------------------- state
  const dateKey = S.todayKey();
  const dailyNo = S.dailyNumber(dateKey);
  const DAILY_KEY = 'marketfit:v2:daily:' + dateKey;
  const PRACTICE_KEY = 'marketfit:v2:practice';
  // UI preference and transient camera are deliberately outside the game save.
  const MAP_KEY = 'mf:practice-map'; // Reuse the original opt-in across modes.
  const DISTRICTS_INTRO_KEY = 'mf:districts-intro';
  const rollout = document.documentElement.dataset.districts || 'preview';
  let mapStyle = store.get(MAP_KEY);
  const STUDY_KEY = 'mf:playtest';
  let districtView = null;
  let game = null; // { mode, seed, state, reports: [], showReport: idx|null }
  let draft = null;
  let tab = 'decide';
  let introChoice = { positioning: 'simple', name: '' };

  function me() {
    return game.state.companies.find((c) => c.isPlayer);
  }
  const $ = (id) => document.getElementById(id);
  const C = window.Community;
  const indexKey = 'mf:yearbook:2';
  const branchKey = 'mf:branch:2';
  let room = null,
    poll,
    generation = 0;
  let condition = 'none';
  const roomCall = (data) => C.api(data, 'rooms');
  function navigate(page) {
    disposeBoard();
    clearInterval(poll);
    generation++;
    room = null;
    game = null;
    districtView = null;
    condition = 'none';
    app.inert = dock.inert = $('nav').inert = false;
    sheet.hidden = dock.hidden = true;
    sheet.innerHTML = '';
    window.scrollTo(0, 0);
    history.replaceState(null, '', location.pathname + (page === 'home' ? '' : '#' + page));
    if (page === 'home') return renderIntro();
    if (page === 'rooms') return lobby();
    if (page === 'yearbook') return legacy();
    app.innerHTML = '<div id="day"></div>';
    C.render($('day'));
  }

  function save() {
    if (!game) return;
    if (game.mode === 'room') {
      if (draft) store.set('mf:plan:' + game.room, { round: game.state.round, draft, condition });
      return;
    }
    store.set(game.mode === 'daily' ? DAILY_KEY : game.mode === 'branch' ? branchKey : PRACTICE_KEY, game);
  }

  function lastReport() {
    const report = game.reports.at(-1);
    return report?.kpis && report.round === game.state.round - 1 ? report : null;
  }

  function rivalsByTraffic(reports) {
    const volume = {};
    for (const r of reports)
      for (const [id, f] of Object.entries(r?.routes || {})) {
        if (id === 'station') continue;
        const v = (volume[id] ||= { in: 0, out: 0 });
        v.in += f.in;
        v.out += f.out;
      }
    const id = Object.keys(volume).sort((a, b) => volume[b].in + volume[b].out - volume[a].in - volume[a].out)[0];
    if (!id) return 'No exchanges recorded';
    const v = volume[id];
    return '<b>' + esc(game.state.companies[id].name) + '</b> · ' + num(v.in) + ' won, ' + num(v.out) + ' lost';
  }

  function lobby(invite = '') {
    const previous = store.get('mf:rooms') || [];
    app.innerHTML = `<div class="narrow stack-lg"><div class="intro-head"><span class="label">Private multiplayer</span><h1>Bring your rivals.</h1><p>2–6 friends. Bots take empty seats. Each turn ends when everyone submits or time runs out. Keep this browser to return.</p></div>
      <section class="card">
      ${mapPicker()}
      <label>Company<input id="rname" maxlength="24" type="text" value="${esc(introChoice.name || 'Foundry')}"></label>
      <label>Position<select id="rpos">${Object.entries(S.POSITIONS)
        .map(([v, p]) => '<option value="' + v + '">' + p.name + '</option>')
        .join('')}</select></label>
      <label>Room code<input type="text" id="code" maxlength="16" value="${esc(invite)}"></label>
      <button class="btn btn-quiet" id="join">Join by code</button>
      <h3>Host a season</h3>
      <label>Length<select id="length"><option>12</option><option>21</option><option>42</option></select></label>
      <label>Time per turn<select id="interval"><option value="2">2 minutes</option><option value="60">1 hour</option><option value="480">8 hours</option></select></label>
      <button class="btn" id="create">Create private room</button></section>
      ${previous.map((id) => '<button data-room="' + esc(id) + '" class="btn btn-quiet">Rejoin ' + esc(id) + '</button>').join('')}</div>`;
    bindMapPicker();
    const enter = (action) =>
      syncRoom({
        action,
        id: $('code').value.trim(),
        name: $('rname').value,
        positioning: $('rpos').value,
        rounds: Number($('length').value),
        minutes: Number($('interval').value),
      });
    $('create').onclick = () => enter('create');
    $('join').onclick = () => enter('join');
    app
      .querySelectorAll('[data-room]')
      .forEach((b) => (b.onclick = () => syncRoom({ action: 'resume', id: b.dataset.room })));
  }

  function statusRoom() {
    if (!$('roomStatus') || !room) return;
    $('roomStatus').textContent =
      room.roster.filter((x) => x.ready).length +
      '/' +
      room.roster.length +
      ' submitted · due ' +
      new Date(room.deadline).toLocaleString();
  }
  let syncing = false;
  async function syncRoom(data) {
    if (syncing) return;
    syncing = true;
    const stamp = generation;
    try {
      const result = await roomCall(data);
      if (stamp !== generation) return;
      room = result;
      if (location.hash !== '#room=' + room.id)
        history.replaceState(null, '', location.pathname + '#room=' + room.id);
      const old = store.get('mf:rooms') || [];
      if (!old.includes(room.id)) store.set('mf:rooms', [room.id, ...old].slice(0, 20));
      if (room.stale) C.notify('That deadline passed. Your new turn is ready.');
      if (!room.round) {
        app.innerHTML = `<div class="narrow stack-lg"><section class="card"><span class="label">Lobby · ${room.rounds} months</span><h2>Room ${room.id}</h2>
          <label>Invite link<input type="text" readonly id="invite" value="${esc(location.origin + location.pathname + '#join=' + room.id)}"></label>
          ${room.roster.map((p) => '<b>' + esc(p.name) + '</b>').join('')}
          ${!room.seat ? '<button class="btn" id="launch" ' + (room.roster.length < 2 ? 'disabled' : '') + '>Start season</button>' : 'Waiting for the host…'}</section></div>`;
        $('invite').onclick = (e) => e.target.select();
        if ($('launch')) $('launch').onclick = () => syncRoom({ action: 'start', id: room.id });
      } else if (room.game) {
        const previous = game?.room === room.id ? game.state.round : null;
        game = room.game;
        delete room.game;
        if (previous === game.state.round) game.showReport = null;
        startPlaying(previous ? districtView : null);
      } else statusRoom();
      clearInterval(poll);
      if (!game?.state.finished)
        poll = setInterval(
          () => syncRoom({ action: 'poll', id: room.id, round: room.round, count: room.roster.length }),
          4500
        );
    } catch (e) {
      if (stamp === generation) {
        if (!room && data.action === 'resume') lobby(data.id);
        C.notify(e.message);
      }
    } finally {
      syncing = false;
    }
  }

  function snapshot(month) {
    return {
      v: S.VERSION,
      seed: game.seed,
      name: me().name,
      pos: me().positioning,
      industry: game.state.industry.id,
      moves: game.moves.slice(0, month - 1),
    };
  }

  function branch(spec) {
    try {
      if (
        spec.v !== S.VERSION ||
        !Array.isArray(spec.moves) ||
        spec.moves.length >= S.ROUNDS ||
        typeof spec.pos !== 'string' ||
        !Object.hasOwn(S.POSITIONS, spec.pos) ||
        typeof spec.seed !== 'string' ||
        spec.seed.length > 60 ||
        typeof spec.name !== 'string' ||
        spec.name.length > 24 ||
        !S.INDUSTRIES.some((i) => i.id === spec.industry)
      )
        throw Error();
      const state = S.newGame({
        seed: spec.seed,
        positioning: spec.pos,
        playerName: spec.name,
        industry: spec.industry,
      });
      const fork = {
        mode: 'branch',
        seed: spec.seed,
        state,
        decisions: [],
        moves: [],
        feedback: {},
        reports: [],
        showReport: null,
      };
      for (const move of spec.moves) playOne(fork, move);
      game = fork;
      game.showReport = null;
      history.replaceState(null, '', location.pathname);
      startPlaying();
      C.notify('Alternate timeline · official result preserved.');
    } catch {
      C.notify('Cannot open this challenge with the current rules.');
    }
  }

  function saveStory(rank, awards) {
    const history = store.get(indexKey) || [];
    const c = me(),
      h = c.history.at(-1);
    const id = game.room || game.seed + '-' + game.mode + '-' + game.moves.length + '-' + h.stake.toFixed(3);
    if (history.some((x) => x.id === id)) return;
    const best = game.reports.reduce(
      (a, b) => (b?.kpis && (!a || b.kpis.dCustomers > a.kpis.dCustomers) ? b : a),
      null
    );
    const headline =
      best?.kpis.profit < 0
        ? c.name + ' loses money in its biggest growth month'
        : rank === 1
          ? c.name + (c.equity === 1 ? ' wins without selling a share' : ' leads the market at the finish')
          : c.name + ' finishes ' + ordinal(rank) + ' with ' + num(h.customers) + ' buyers';
    history.unshift({
      id,
      rank,
      name: c.name,
      industry: game.state.industry.name,
      stage: Town.stage(c),
      stake: h.stake,
      headline,
      skin: C.skin(),
      date: S.todayKey(),
      awards,
      mode: game.mode,
      replay: game.moves?.length === S.ROUNDS ? snapshot(S.ROUNDS + 1) : null,
    });
    store.set(indexKey, history.slice(0, 75));
  }

  let reel;
  function disposeBoard() {
    reel?.dispose();
    reel = null;
    Town.dispose();
  }

  let replayMode;
  function seasonPlayer(el, season, skin, autoplay = false) {
    disposeBoard();
    replayMode = season.mode;
    reel = window.SeasonMap.mount(el, season, { districts: useDistricts(replayMode), skin, money, autoplay });
  }

  let watching = 0;
  async function watchStory(s) {
    const el = $('theater');
    const request = ++watching;
    let season;
    if (s.mode === 'room') {
      // Rejoin read-only as this account. Never put private state, a room seed
      // or opponents' moves in a Yearbook entry or a rescue link.
      try {
        const result = await roomCall({ action: 'resume', id: s.id });
        if (!el.isConnected || request !== watching) return;
        if (!result.game?.state.finished) throw Error();
        season = result.game;
      } catch {
        if (el.isConnected && request === watching)
          C.notify('Reconnect with the same player account to replay this private season.');
        return;
      }
    } else {
      const spec = s.replay;
      if (spec?.v !== S.VERSION) return C.notify('This replay needs a different version of the rules.');
      const state = S.newGame({
        seed: spec.seed,
        positioning: spec.pos,
        playerName: spec.name,
        industry: spec.industry,
      });
      season = { mode: s.mode, state, moves: [], decisions: [], reports: [] };
      for (const move of spec.moves) playOne(season, move);
    }
    seasonPlayer(el, season, s.skin, true);
    el.scrollIntoView({ block: 'start' });
  }

  function legacy() {
    const stories = store.get(indexKey) || [];
    app.innerHTML = `<div class="intro-head"><div class="label">Your yearbook · saved on this browser</div><h1>Founder Street</h1></div>
      ${mapPicker()}
      <div class="street">${stories.map((s, i) => `<button data-story="${i}" style="height:${56 + s.stage * 16}px" title="${esc(s.name)}">${esc(s.name[0])}</button>`).join('')}</div>
      <div id="theater"></div>
      <div class="stories">${
        stories
          .map(
            (s, i) => `<article class="card paper" data-style="${esc(s.skin || '')}" id="story${i}">
        <span class="label">${s.date} · ${s.mode} · ${esc(s.industry)}</span><h2>${esc(s.headline)}</h2><b>${money(s.stake)} · ${Town.stages[s.stage]}</b>
        ${s.awards.map((a) => '<p>' + esc(a) + '</p>').join('')}
        ${s.mode === 'room' || s.replay?.moves?.length === S.ROUNDS ? '<button class="btn" data-watch="' + i + '">Watch season</button>' : ''}
        ${s.replay?.moves?.length === S.ROUNDS ? '<button class="btn btn-quiet" data-fork="' + i + '">Retry the final month</button>' : ''}</article>`
          )
          .join('') || 'Finish a market to add your first company.'
      }</div>`;
    bindMapPicker(() => reel?.setDistricts(useDistricts(replayMode)));
    app
      .querySelectorAll('[data-story]')
      .forEach((b) => (b.onclick = () => $('story' + b.dataset.story).scrollIntoView()));
    app.querySelectorAll('[data-fork]').forEach(
      (b) =>
        (b.onclick = () => {
          const spec = stories[b.dataset.fork].replay;
          branch({ ...spec, moves: spec.moves.slice(0, S.ROUNDS - 1) });
        })
    );
    app.querySelectorAll('[data-watch]').forEach((b) => (b.onclick = () => watchStory(stories[b.dataset.watch])));
  }
  function freshDraft() {
    const d = S.defaultDecision(me());
    d.projects = [];
    return d;
  }

  // -------------------------------------------------------------- intro
  function renderIntro() {
    dock.hidden = sheet.hidden = true;
    const daily = store.get(DAILY_KEY);
    const practice = store.get(PRACTICE_KEY);
    let preview = S.newGame({
      seed: 'daily-' + dateKey,
      positioning: introChoice.positioning,
      playerName: 'You',
    });
    const ind = preview.industry;
    const rivals = preview.companies.filter((c) => !c.isPlayer);
    const doneToday = daily?.state?.finished;
    const practiceOptions = S.INDUSTRIES.map(
      (x) => '<option value="' + x.id + '">' + esc(x.name) + '</option>'
    ).join('');
    const dateLabel = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    if (!introChoice.name) introChoice.name = suggestName(ind);

    app.innerHTML = `
      <div id="placements"></div>
      <div class="columns"><div class="hero stack">
      <div class="intro-head">
        <span class="label">Daily #${dailyNo} · ${esc(dateLabel)}${currentStreak() ? ` · ${currentStreak()}-day streak` : ''}</span>
        <h1>Start small. Own the market.</h1>
        <p class="muted">12 months. Five rivals. Win with the most valuable founder stake, your company’s value times the share you keep.</p>
      </div>
      <div id="board" class="board"></div></div>
      <div class="stack" id="startOptions">
        ${mapPicker()}
        ${playtestLink()}
        <section class="card market-card" aria-labelledby="todayMarket">
          <span class="label">Today's market</span>
          <h2 id="todayMarket">${esc(ind.name)}</h2>
          <div class="figs">
            <div class="fig"><span class="label">Buyers</span><b>${num(ind.market)}</b></div>
            <div class="fig"><span class="label">Typical price</span><b>${usd(ind.basePrice)}/mo</b></div>
            <div class="fig"><span class="label">Rivals</span><b>5</b></div>
          </div>
          <div class="row small muted">${rivals.map((c) => `<span class="row" style="gap:5px"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</span>`).join('')}</div>
        </section>
        ${doneToday ? renderDoneToday(daily) : renderSetup()}
        ${daily && !doneToday ? '<button class="btn" id="resumeDaily">Resume daily · Month ' + daily.state.round + '</button>' : ''}
        <section class="card">
        ${doneToday ? `<label>Company name<input id="coName" type="text" maxlength="24" value="${esc(introChoice.name)}"></label>` : ''}
        <label>Practice market<select id="practiceMarket"><option value="">Surprise me</option>${practiceOptions}</select></label>
        ${practice && !practice.state.finished ? '<button class="btn" id="resumePractice">Resume practice · ' + esc(practice.state.companies[0].name) + '</button>' : ''}
        <button class="btn btn-quiet" id="practiceBtn">Start practice</button>
        ${store.get(branchKey) && !store.get(branchKey).state.finished ? '<button class="btn-link" id="resumeBranch">Resume alternate timeline</button>' : ''}</section>
        <section class="card">
          <h3>How a month works</h3>
          <ol class="how small">
            <li>Set your <b>price</b> and <b>marketing</b>. They keep running until you change them.</li>
            <li>Spend up to <b>3 management points</b> on projects: upgrades, customer research, investor pitches.</li>
            <li>Everyone's moves resolve at once. Buyers compare awareness, product fit, price and reputation.</li>
            <li>You see what happened, why, and what a different price or budget would have done.</li>
          </ol>
          <p class="small muted">What buyers want is hidden and shifts over time. Research reveals it, but small surveys can mislead.</p>
        </section>
      </div></div>`;
    const board = $('board');
    const previewView = { preview: true };
    function drawPreview() {
      preview.companies[0].name = introChoice.name || 'You';
      Town.render(board, preview, null, C.skin(), false, 1, useDistricts() ? previewView : null);
      const jump = board.querySelector('[data-action="jump"]');
      if (jump) jump.onclick = () => $('startOptions').scrollIntoView();
    }
    C.home($('placements')).then(() => {
      if (!board.isConnected || !C.skin()) return;
      if (board.classList.contains('districts')) Town.setSkin(C.skin());
      else if (!board.classList.contains('fullmap')) drawPreview();
    });
    drawPreview();
    bindMapPicker(drawPreview);
    $('coName').oninput = (e) => {
      introChoice.name = e.target.value;
    };
    $('coName').onchange = drawPreview;
    if (!doneToday) bindSetup(() => {
      preview = S.newGame({ seed: 'daily-' + dateKey, positioning: introChoice.positioning, playerName: introChoice.name });
      drawPreview();
    });
    if ($('resumeDaily')) {
      $('startDaily').hidden = true;
      $('resumeDaily').onclick = () => {
        game = daily;
        startPlaying();
        dailyVisit();
      };
    }
    if ($('resumeBranch'))
      $('resumeBranch').onclick = () => {
        game = store.get(branchKey);
        startPlaying();
      };
    const rp = document.getElementById('resumePractice');
    if (rp)
      rp.onclick = () => {
        game = store.get(PRACTICE_KEY);
        startPlaying();
      };
    const vr = document.getElementById('viewResults');
    if (vr)
      vr.onclick = () => {
        game = daily;
        game.reports ||= [];
        game.moves ||= [];
        render();
      };
    const pr = document.getElementById('practiceBtn');
    if (pr) pr.onclick = () => startGame('practice');
  }

  function suggestName(ind) {
    const a = ['Lumen', 'Kettle', 'Orbit', 'Tandem', 'Maple', 'Pocket', 'Juniper', 'Harbor'];
    const b =
      {
        devtools: 'Stack',
        ai: 'Draft',
        workspace: 'Desk',
        invoicing: 'Ledger',
        habits: 'Habits',
        petfood: 'Paws',
        language: 'Lingo',
        mealkits: 'Kitchen',
      }[ind.id] || 'Labs';
    return a[S.hashStr(dateKey) % a.length] + ' ' + b;
  }

  function renderSetup() {
    const P = S.POSITIONS;
    return `
      <section class="card" aria-labelledby="setupTitle">
        <h2 id="setupTitle">Found your company</h2>
        <label class="stack" style="gap:6px"><span class="label">Company name</span>
          <input type="text" id="coName" maxlength="24" value="${esc(introChoice.name)}" autocomplete="off"></label>
        <div class="stack" style="gap:8px">
          <span class="label">Starting position</span>
          <div class="positions" role="group" aria-label="Starting position">
            ${Object.keys(P)
              .map(
                (k) => `
              <button class="pos" data-pos="${k}" aria-pressed="${introChoice.positioning === k}">
                <b>${P[k].name}</b><span class="small">${P[k].blurb}</span><span class="small muted">${P[k].weakness}</span>
              </button>`
              )
              .join('')}
          </div>
          <p class="small muted">A starting direction, not a lock-in. You can reprice and rebuild later.</p>
        </div>
        <button class="btn" id="startDaily">Start Daily #${dailyNo}</button>
      </section>`;
  }

  function renderDoneToday(daily) {
    const st = daily.state;
    const table = S.standings(st);
    const rank = table.findIndex((r) => r.isPlayer) + 1;
    const mine = table[rank - 1];
    return `
      <section class="card">
        <span class="label">You played today</span>
        <h2>${esc(mine.name)} finished ${ordinal(rank)} of 6 with ${money(mine.stake)}</h2>
        <p class="small muted">A new market opens at midnight. Practice markets are unlimited.</p>
        <div class="row"><button class="btn" id="viewResults">See results</button></div>
      </section>`;
  }

  function bindSetup(drawPreview) {
    document.querySelectorAll('.pos').forEach((b) => {
      b.onclick = () => {
        introChoice.positioning = b.dataset.pos;
        drawPreview();
        document.querySelectorAll('.pos').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      };
    });
    document.getElementById('startDaily').onclick = () => startGame('daily');
  }

  function useDistricts(mode = game?.mode || 'daily') {
    if (rollout === 'classic' || !window.Districts) return false;
    if (mapStyle === 'classic' || mapStyle === 'districts') return mapStyle === 'districts';
    if (mode === 'room') return rollout === 'rooms';
    if (mode === 'practice') return ['practice','daily','rooms'].includes(rollout);
    return ['daily','rooms'].includes(rollout);
  }

  function mapPicker() {
    if (!window.Districts || rollout === 'classic') return '';
    return `<label class="map-picker">Game map<select id="practiceMap">
      ${rollout !== 'preview' ? '<option value="auto">Default by mode</option>' : ''}
      <option value="classic" ${mapStyle === 'classic' ? 'selected' : ''}>Classic</option>
      <option value="districts" ${mapStyle === 'districts' ? 'selected' : ''}>Districts · Preview</option>
    </select></label>`;
  }

  function bindMapPicker(onChange) {
    const picker = $('practiceMap');
    if (!picker) return;
    picker.onchange = () => {
      mapStyle = picker.value;
      if (mapStyle === 'auto') store.del(MAP_KEY);
      else store.set(MAP_KEY, mapStyle);
      onChange?.();
    };
  }

  function plannerView() {
    if (!useDistricts()) return null;
    const key = game.room || game.seed;
    return {
      intro: game.state.round === 1 && store.get(DISTRICTS_INTRO_KEY) !== key,
      reports: game.reports,
    };
  }

  // Study data stays out of saves, room requests, rescue URLs and shared results.
  function playtest() {
    const entry = store.get(STUDY_KEY);
    return /^[a-f0-9]{36}$/.test(entry?.token) ? entry : null;
  }
  function playtestLink() {
    const entry = playtest();
    return entry ? '<a class="small" href="playtest.html#' + entry.token + '">Manage playtest participation</a>' : '';
  }
  let loggingVisit = false;
  async function dailyVisit() {
    const entry = playtest();
    if (!entry?.follow || loggingVisit || entry.last === dateKey || game.mode !== 'daily' ||
        game.dateKey !== dateKey || dateKey !== S.todayKey() || dateKey <= entry.day ||
        dateKey > dayShift(entry.day, 3)) return;
    loggingVisit = true;
    try {
      await C.api({action:'visit', token:entry.token, day:dateKey}, 'playtest');
      if (playtest()?.token === entry.token) store.set(STUDY_KEY, {...entry,last:dateKey});
    } catch {
      // A later turn on this date can retry. Study availability never blocks play.
    } finally {
      loggingVisit = false;
    }
  }

  function startGame(mode) {
    const name = (introChoice.name || '').trim().slice(0, 24) || 'Your Company';
    const seed = mode === 'daily' ? 'daily-' + dateKey : 'practice-' + Date.now().toString(36);
    const state = S.newGame({
      seed,
      playerName: name,
      positioning: introChoice.positioning,
      industry: mode === 'practice' ? $('practiceMarket')?.value : undefined,
    });
    game = {
      mode,
      seed,
      state,
      reports: [],
      showReport: null,
      dailyNo,
      dateKey,
      moves: [],
      decisions: [],
      feedback: {},
    };
    startPlaying();
    if (mode === 'daily') dailyVisit();
  }
  function startPlaying(previousView = null) {
    // Some early v2 saves have gaps in reports. Only offer a turn's report
    // when it matches the latest completed month and includes the results.
    game.reports ||= [];
    game.decisions ||= [];
    if (game.mode !== 'room') game.moves ||= [];
    if (game.showReport != null && (!lastReport() || game.reports[game.showReport] !== lastReport()))
      game.showReport = null;
    // A room update replaces the public state, but the camera belongs to this player.
    districtView = previousView ? { ...previousView, reports: game.reports } : plannerView();
    if (game.mode === 'practice') history.replaceState(null, '', location.pathname + '#practice');
    if (game.mode === 'branch') history.replaceState(null, '', location.pathname + '#alternate');
    if (game.mode === 'room') {
      const restored = store.get('mf:plan:' + game.room);
      if (restored?.round === game.state.round) {
        game.draft = restored.draft;
        condition = restored.condition;
      }
    }
    if (C.needsSkin()) {
      const session = game;
      C.refresh().then(() => {
        if (game !== session || !C.skin()) return;
        document.documentElement.dataset.theme = C.skin();
        if (districtView) Town.setSkin(C.skin());
        else if (!game.state.finished && game.showReport == null && !$('board')?.classList.contains('fullmap'))
          renderGame();
      }).catch(() => {});
    }
    draft = game.draft || freshDraft();
    tab = 'decide';
    save();
    render();
    window.scrollTo(0, 0);
  }

  // --------------------------------------------------------------- game
  function render() {
    disposeBoard();
    document.documentElement.dataset.theme = C.skin();
    const modal = game?.showReport != null;
    app.inert = dock.inert = $('nav').inert = modal;
    sheet.hidden = !modal;
    sheet.innerHTML = '';
    if (!game) return renderIntro();
    if (modal) {
      dock.hidden = true;
      app.innerHTML = '';
      return renderReport(game.reports[game.showReport]);
    }
    if (game.state.finished) return renderEnd();
    renderGame();
  }

  function rankOf(st) {
    return S.standings(st).findIndex((r) => r.isPlayer) + 1;
  }

  function renderGame() {
    const st = game.state;
    const c = me();
    const last = c.history[c.history.length - 1];
    const newReports = c.reports.filter((r) => r.round === st.round - 1).length;
    const total = S.marketTotal(st);
    const strip = st.companies
      .map((x) => {
        const share = S.totalCust(x) / total;
        return `<span style="width:${(share * 100).toFixed(2)}%;background:${x.isPlayer ? 'var(--accent)' : x.color}" title="${esc(x.name)} ${pct(share, 1)}"></span>`;
      })
      .join('');
    const unclaimed = 1 - st.companies.reduce((a, x) => a + S.totalCust(x), 0) / total;
    const tabs = [
      ['decide', 'Decide'],
      ['market', 'Market'],
      ['rivals', 'Rivals'],
      ['research', 'Research'],
      ['company', 'You'],
    ];
    app.innerHTML = `
      <div class="columns live"><div class="playfield"><div id="board" class="board"></div>
        ${game.mode === 'branch' ? '<div class="tag">Alternate timeline · unranked</div>' : ''}
        ${game.reports.length ? '<div class="duel">Biggest rival · last 3 months<br>' + rivalsByTraffic(game.reports.slice(-3)) + '</div>' : ''}
      </div><div><header class="top">
        <div class="kpis">
          <div class="kpi"><span class="label">Month</span><b>${st.round}<span class="muted">/${st.rounds}</span></b></div>
          <div class="kpi"><span class="label">Cash</span><b class="${c.cash < 0 ? 'bad' : ''}">${money(c.cash)}</b></div>
          <div class="kpi"><span class="label">Your stake <span class="rank">#${rankOf(st)} of 6</span></span><b>${money(last.stake)}</b></div>
        </div>
        <div class="stack" style="gap:5px">
          <div class="strip" role="img" aria-label="Market share by company">${strip}</div>
          <div class="strip-legend"><span class="row" style="gap:4px"><span class="dot" style="background:var(--accent)"></span>You ${pct(S.shareOf(st, c), 1)}</span><span>Unclaimed ${pct(unclaimed)}</span><span>${esc(st.industry.name)}</span></div>
        </div>
        <nav class="tabs" role="tablist">
          ${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${l}${k === 'research' && newReports ? `<span class="badge">${newReports}</span>` : ''}</button>`).join('')}
        </nav>
      </header>
      <main class="main stack-lg" id="main"></main></div></div>`;
    Town.render($('board'), st, lastReport(), C.skin(), false, 1, districtView);
    if (districtView?.intro && $('board').classList.contains('districts')) {
      store.set(DISTRICTS_INTRO_KEY, game.room || game.seed);
      districtView.intro = false;
    }
    const jump = $('board').querySelector('[data-action="jump"]');
    if (jump) jump.onclick = () => app.querySelector('.top').scrollIntoView();
    app.querySelectorAll('[data-tab]').forEach((b) => {
      b.onclick = () => {
        tab = b.dataset.tab;
        renderGame();
        if (districtView && matchMedia('(max-width: 875px)').matches) app.querySelector('.top').scrollIntoView();
        else window.scrollTo(0, 0);
      };
    });
    const main = document.getElementById('main');
    const online = room
      ? `<div class="card"><b>Room ${room.id}</b><div id="roomStatus" class="small"></div>
      ${
        room.ready
          ? '<b>Submitted · waiting for the others</b>'
          : `<label class="small">If I miss a turn, repeat this plan when<select id="condition">
      <option value="none">Never · carry price and ads only</option><option value="cash">Cash falls below $30K</option><option value="share">My share falls</option>
      </select></label><div class="note">Otherwise keep current price and ads. Orders are checked again at the deadline.</div>`
      }</div>`
      : '';
    main.innerHTML =
      online +
      eventsHtml(st) +
      { decide: decideHtml, market: marketHtml, rivals: rivalsHtml, research: researchHtml, company: companyHtml }[
        tab
      ]();
    if (room) {
      statusRoom();
      if ($('condition')) {
        $('condition').value = condition;
        $('condition').onchange = (e) => {
          condition = e.target.value;
          save();
        };
      }
      if (room.ready && tab === 'decide')
        main.querySelectorAll('button:not(#lastReport),input').forEach((b) => (b.disabled = true));
    }
    if (tab === 'decide') bindDecide();
    if (tab === 'company') bindCompany();
    const lr = document.getElementById('lastReport');
    if (lr)
      lr.onclick = () => {
        game.showReport = game.reports.length - 1;
        render();
      };
    renderDock();
  }

  function eventsHtml(st) {
    let h = '';
    st.events.active.forEach((a) => {
      const E = S.EVENTS[a.id];
      const left = a.end - st.round + 1;
      h += `<div class="event" role="status"><span class="label">Market event · ${left} month${left === 1 ? '' : 's'} left</span><h3>${esc(S.eventName(st, a.id))}</h3><p class="small">${esc(E.text)}</p>${E.opp ? `<p class="opp">Opportunity: ${esc(E.opp)}</p>` : ''}</div>`;
    });
    if (st.events.warned) {
      const E = S.EVENTS[st.events.warned.id];
      h += `<div class="event warning" role="status"><span class="label">Warning · starts next month</span><h3>${esc(S.eventName(st, st.events.warned.id))}</h3><p class="small">${esc(E.text)}</p></div>`;
    }
    return h ? `<div class="stack">${h}</div>` : '';
  }

  // ------------------------------------------------------------- decide
  function mpUsed() {
    return draft.projects.reduce((a, p) => a + S.PROJECTS[p.type].mp, 0);
  }
  function costOf(type) {
    return S.projectCost(game.state, me(), type);
  }
  function committed() {
    return draft.projects.reduce((a, p) => a + costOf(p.type), 0);
  }
  function offerCash() {
    const o = draft.acceptOffer && me().offers.find((x) => x.id === draft.acceptOffer);
    return o ? o.amount : 0;
  }
  function cashAvailable() {
    return me().cash + offerCash() - committed();
  }

  function validateDraft() {
    // Drop projects that no longer fit (e.g. an offer was declined).
    while (draft.projects.length && (cashAvailable() < 0 || mpUsed() > S.MP)) draft.projects.pop();
  }

  function decideHtml() {
    const st = game.state,
      c = me();
    const base = st.industry.basePrice;
    const rivals = st.companies.filter((x) => !x.isPlayer);
    const rp = rivals.map((x) => x.price);
    const lastRep = lastReport();
    const h = c.history[c.history.length - 1];
    let html = '';
    if (lastRep) {
      html += `<section class="card">
        <div class="row between"><span class="label">Last month</span><button class="btn-link small" id="lastReport">Full report</button></div>
        <div class="facts">
          <div><span class="label">Customers</span><b>${num(h.customers)}</b></div>
          <div><span class="label">Revenue</span><b>${money(h.revenue)}</b></div>
          <div><span class="label">Profit</span><b class="${h.profit < 0 ? 'bad' : ''}">${money(h.profit)}</b></div>
        </div></section>`;
    }
    for (const cond of c.conditions)
      html +=
        '<div class="event warning">Investor deadline · reach ' +
        money(cond.target) +
        ' monthly revenue by month ' +
        cond.deadline +
        ' or lose 15% of your remaining ownership.</div>';
    html += advisorHtml();
    const insight = c.reports.filter((r) => r.type === 'pulse' || r.type === 'study').at(-1);
    if (insight) {
      const group = draft.mktTarget === 'broad' ? 'mainstream' : draft.mktTarget;
      const a = insight.type === 'study' ? insight.segs[group].barrier : insight.finding;
      const seg = insight.seg || group;
      html +=
        '<p class="note">Research · month ' +
        insight.round +
        ' · ' +
        segShort(seg) +
        ' · ' +
        (S.ATTR_NAME[a] ? 'Possible barrier — ' + S.ATTR_NAME[a] : a === 'empty' ? 'No sample' : 'No clear gap') +
        '</p>';
    }
    if (c.distress) {
      html += `<div class="event warning"><span class="label">Out of cash</span><p class="small">Projects over $10K and marketing over $5K are blocked until cash is back above zero. Emergency funding is offered below.</p></div>`;
    }
    c.offers.forEach((o) => {
      const on = draft.acceptOffer === o.id;
      const after = c.equity * (1 - o.stakeSold);
      html += `<section class="card offer" aria-label="Investor offer">
        <span class="label">${o.kind === 'emergency' ? 'Emergency funding' : 'Investor offer'} · expires this month</span>
        <h3>${esc(o.investor)}: ${money(o.amount)} for ${pct(o.stakeSold, 1)} of the company</h3>
        <p class="small">Your share goes from <b>${pct(c.equity)}</b> to <b>${pct(after)}</b>.${o.pre ? ` They value the company at ${money(o.pre)} before the money.` : ''}</p>
        ${o.condition ? `<p class="small warn">Condition: reach ${money(o.condition.target)} monthly revenue by month ${o.condition.deadline}, or they take 15% more of your stake.</p>` : ''}
        <div class="row"><button class="chip" data-offer="${o.id}" aria-pressed="${on}">${on ? 'Accepted' : 'Accept offer'}</button><span class="small muted">${on ? 'Cash arrives at the start of this month.' : 'Ignore it to decline.'}</span></div>
      </section>`;
    });

    const priceMin = Math.round(base * 0.3 * 100) / 100,
      priceMax = Math.round(base * 3 * 100) / 100;
    const step = Math.max(0.05, Math.round((base / 40) * 100) / 100);
    html += `<section class="card" aria-labelledby="pricingTitle">
      <h2 id="pricingTitle">Price and marketing</h2>
      <div class="control">
        <div class="control-head"><label for="price" class="label">Price per month</label><output id="priceOut">${usd(draft.price)}</output></div>
        <input type="range" id="price" min="${priceMin}" max="${priceMax}" step="${step}" value="${draft.price}">
        <p class="note" id="priceNote">${priceNote()}</p>
        <p class="small muted">Rivals charge ${usd(Math.min(...rp))}–${usd(Math.max(...rp))}. Delivery costs you about ${usd(S.unitCost(st, c, S.getMods(st)))} per customer.</p>
      </div>
      <div class="control">
        <div class="control-head"><label for="mkt" class="label">Marketing per month</label><output id="mktOut">${money(draft.mktSpend)}</output></div>
        <input type="range" id="mkt" min="0" max="${c.distress ? 5 : 80}" step="1" value="${Math.min(draft.mktSpend, c.distress ? 5 : 80)}">
      </div>
      <div class="control">
        <span class="label">Audience</span>
        <div class="chips" role="group" aria-label="Marketing audience">
          ${['broad']
            .concat(SEG_KEYS)
            .map(
              (s) =>
                `<button class="chip" data-target="${s}" aria-pressed="${draft.mktTarget === s}">${segShort(s)}</button>`
            )
            .join('')}
        </div>
        <p class="note">${draft.mktTarget === 'broad' ? 'Reaches every segment, thinly.' : `Focused on ${esc(S.SEG_INFO[draft.mktTarget].name)}: stronger reach there, none elsewhere.`}</p>
      </div>
      <div class="control">
        <span class="label">Message</span>
        <div class="chips" role="group" aria-label="Campaign message">
          ${MSG_KEYS.map((m) => `<button class="chip" data-msg="${m}" aria-pressed="${draft.message === m}">${S.MESSAGES[m].name}</button>`).join('')}
        </div>
        <p class="note" id="promise">${promiseNote()}</p>
        <p class="note" id="forecast">${forecast()}</p>
      </div>
    </section>`;

    html += `<section class="card" aria-labelledby="projTitle">
      <div class="row between"><h2 id="projTitle">Projects</h2><span class="small muted">${S.MP - mpUsed()} of ${S.MP} points left</span></div>
      ${c.projects.length ? `<p class="small muted">In progress: ${c.projects.map((p) => `${S.PROJECTS[p.type].name} (ready month ${p.done})`).join(', ')}</p>` : ''}
      <div class="projects">${Object.keys(S.PROJECTS).map(projHtml).join('')}</div>
    </section>`;
    return html;
  }

  function promiseNote() {
    if (!draft.mktSpend) return 'Advertising paused.';
    if (draft.message === 'demo' || draft.mktSpend < 3) return 'A modest introduction with limited reach.';
    const st = game.state,
      c = me();
    const proposed = { ...c, price: draft.price };
    const intel = latestIntel();
    if (draft.message !== 'price' && !intel) {
      const attr = S.MESSAGES[draft.message].attr;
      const risky = c.ratings[attr] < 5 || (draft.message === 'trust' && c.rep < 50);
      return risky
        ? 'Overpromise risk. Try a demo or a different claim.'
        : 'Meets the minimum. Research rivals to compare your claim.';
    }
    const rivals = st.companies.map((x) => (x === c ? proposed : { ...x, ratings: intel?.rivals[x.id]?.ratings }));
    const plausible = S.messageMatches({ ...st, companies: rivals }, proposed, draft.message);
    return (
      (plausible
        ? 'Last known capabilities support this claim.'
        : 'Overpromise risk. Try a demo or a different claim.') + ' Rival launches can change the outcome.'
    );
  }

  function forecast() {
    const c = me(),
      st = game.state,
      contribution = draft.price - S.unitCost(st, c, S.getMods(st));
    const fixed = S.overhead(c) + draft.mktSpend;
    return (
      (contribution <= 0
        ? 'Price below delivery cost.'
        : usd(contribution) +
          ' per buyer after delivery · break even at ' +
          num(Math.ceil((fixed * 1000) / contribution)) +
          ' buyers.') +
      ' Cash after projects and funding ' +
      money(cashAvailable()) +
      ' before operations. Estimate at current costs, before discounts.'
    );
  }

  function priceNote() {
    const c = me();
    const ch = draft.price / c.price - 1;
    if (ch > 0.15)
      return `<span class="warn">A ${pct(ch)} rise. Customers will reconsider and your reputation takes a hit.</span>`;
    if (ch > 0.01) return `A ${pct(ch)} rise. Some customers will reconsider.`;
    if (ch < -0.01) return `A ${pct(-ch)} cut. More buyers, less money from each.`;
    return 'Unchanged from last month.';
  }

  function projHtml(type) {
    const P = S.PROJECTS[type];
    const c = me();
    const sel = draft.projects.find((p) => p.type === type);
    const cost = costOf(type);
    const busy = P.rating && c.projects.find((p) => p.type === type);
    let why = '';
    if (!S.inTime(game.state, type)) why = 'Too late for this season';
    else if (busy) why = `In progress, ready month ${busy.done}`;
    else if (P.rating && c.ratings[P.rating] >= 10) why = 'Already at the maximum';
    else if (!sel && P.mp > S.MP - mpUsed()) why = 'Not enough points left';
    else if (!sel && cost > cashAvailable()) why = 'Not enough cash';
    else if (!sel && c.distress && cost > 10) why = 'Blocked while out of cash';
    const timing =
      type === 'winback'
        ? 'This month only'
        : P.rating
          ? P.delay === 0
            ? 'Takes effect now'
            : P.delay === 1
              ? 'Ready next month'
              : `Ready in ${P.delay} months`
          : type === 'pitch'
            ? 'Answer arrives with results'
            : type === 'restructure'
              ? 'Takes effect now'
              : 'Report arrives with results';
    const level = P.rating ? ` · now ${c.ratings[P.rating]}/10` : '';
    let sub = '';
    if (sel && P.needsSeg) {
      sub = `<div class="subpick" data-segment-for="${type}" role="group" aria-label="Choose segment">${SEG_KEYS.map((s) => `<button class="chip" data-pulse="${s}" aria-pressed="${sel.seg === s}">${segShort(s)}</button>`).join('')}</div>`;
    }
    if (sel && type === 'pulse') {
      sub +=
        '<label class="small">Who should we ask?<select id="cohort">' +
        [
          ['current', 'Current customers'],
          ['lost', 'Last month’s leavers'],
          ['prospects', 'Non-buyers'],
        ]
          .map(
            ([k, v]) =>
              '<option value="' +
              k +
              '" ' +
              ((sel.group || 'current') === k ? 'selected' : '') +
              ' ' +
              (k === 'lost' && !(c.departures[sel.seg] >= 1) ? 'disabled' : '') +
              '>' +
              v +
              '</option>'
          )
          .join('') +
        '</select></label>';
    }
    if (sel && P.needsRating) {
      sub = `<div class="subpick" role="group" aria-label="Capability to cut">${['q', 'd', 's', 'e'].map((a) => `<button class="chip" data-cut="${a}" aria-pressed="${sel.rating === a}">${S.ATTR_NAME[a]} (${c.ratings[a]})</button>`).join('')}</div>`;
    }
    let extra = '';
    if (type === 'pitch') {
      extra = ' · ' + pct(S.pitchChance(game.state, c)) + ' chance';
    }
    return `<div class="stack" style="gap:4px">
      <button class="proj" data-proj="${type}" aria-pressed="${!!sel}" ${why && !sel ? 'disabled' : ''}>
        <span class="pname">${P.name}</span><span class="pcost">${money(cost)}</span>
        <span class="pdesc">${P.desc}</span>
        <span class="pmeta"><span class="pips" aria-label="${P.mp} points">${'<i></i>'.repeat(P.mp)}</span><span>${why || timing}${level}${extra}</span></span>
      </button>${sub}</div>`;
  }

  // ------------------------------------------------------------ advisor
  const TIPS_KEY = 'marketfit:tips';
  const PLAN = {
    affordable: {
      seg: 'bargain',
      msg: 'price',
      proj: 'efficiency',
      why: 'cheaper delivery keeps your low price profitable',
    },
    premium: {
      seg: 'power',
      msg: 'quality',
      proj: 'quality',
      why: 'Power users pay more for a better product; it lands in month 3',
    },
    simple: {
      seg: 'mainstream',
      msg: 'ease',
      proj: 'design',
      why: 'Mainstream buyers care most about ease of use; it lands next month',
    },
    trusted: {
      seg: 'cautious',
      msg: 'trust',
      proj: 'service',
      why: 'better support wins Cautious buyers and keeps customers longer',
    },
  };
  function advisorHtml() {
    const st = game.state,
      c = me(),
      R = st.round;
    if (store.get(TIPS_KEY) === 'off' || R > 3) return '';
    let body = '';
    if (R === 1) {
      const p = PLAN[c.positioning];
      const segName = esc(S.SEG_INFO[p.seg].name);
      body = `<ol class="how small">
          <li>Aim marketing at <b>${segName}</b>. They noticed you first.</li>
          <li>Promise <b>"${S.MESSAGES[p.msg].name}"</b>, and check your claim against rivals. Overpromising costs reputation.</li>
          <li>Start a <b>${S.PROJECTS[p.proj].name.toLowerCase()}</b> (${p.why}), and run a <b>customer pulse</b> on ${segName} to learn what they expect.</li>
          <li>Leave the price alone for now, then press <b>End month 1</b>.</li>
        </ol>
        <div class="row"><button class="btn" id="applyPlan">Upgrade + survey</button><button class="btn btn-quiet" id="learn">Study all buyers first</button></div>`;
    } else if (R === 2) {
      body = `<p class="small">Your results report has a <b>What if</b> table: it shows whether a cheaper or pricier month would have earned more. Your survey is in <b>Research</b>, but a small sample can point the wrong way.</p>`;
    } else {
      body = `<p class="small">Buyers expect more every month. A <b>full VOC study</b> (all 3 points) shows every segment at once. Rivals' launches and prices are public in the <b>Rivals</b> tab.</p>`;
    }
    return `<section class="card advisor" aria-label="Advisor">
      <div class="row between"><span class="label">Advisor · month ${R}</span><button class="btn-link small" id="hideTips">Hide tips</button></div>
      ${body}</section>`;
  }
  function bindAdvisor() {
    if ($('learn'))
      $('learn').onclick = () => {
        draft.projects = [{ type: 'study' }];
        validateDraft();
        rerenderKeepScroll();
      };
    const ap = document.getElementById('applyPlan');
    if (ap)
      ap.onclick = () => {
        const p = PLAN[me().positioning];
        draft.mktTarget = p.seg;
        draft.message = p.msg;
        draft.projects = [{ type: p.proj }, { type: 'pulse', seg: p.seg }];
        validateDraft();
        rerenderKeepScroll();
      };
    const ht = document.getElementById('hideTips');
    if (ht)
      ht.onclick = () => {
        store.set(TIPS_KEY, 'off');
        rerenderKeepScroll();
      };
  }

  function bindDecide() {
    bindAdvisor();
    if ($('cohort'))
      $('cohort').onchange = (e) => {
        draft.projects.find((p) => p.type === 'pulse').group = e.target.value;
        persistDraft();
      };
    const price = document.getElementById('price');
    price.oninput = () => {
      draft.price = Number(price.value);
      document.getElementById('priceOut').textContent = usd(draft.price);
      document.getElementById('priceNote').innerHTML = priceNote();
      $('forecast').textContent = forecast();
      $('promise').textContent = promiseNote();
      persistDraft();
    };
    const mkt = document.getElementById('mkt');
    mkt.oninput = () => {
      draft.mktSpend = Number(mkt.value);
      $('forecast').textContent = forecast();
      $('promise').textContent = promiseNote();
      document.getElementById('mktOut').textContent = money(draft.mktSpend);
      renderDock();
      persistDraft();
    };
    document.querySelectorAll('[data-target]').forEach((b) => {
      b.onclick = () => {
        draft.mktTarget = b.dataset.target;
        rerenderKeepScroll();
      };
    });
    document.querySelectorAll('[data-msg]').forEach((b) => {
      b.onclick = () => {
        draft.message = b.dataset.msg;
        rerenderKeepScroll();
      };
    });
    document.querySelectorAll('[data-offer]').forEach((b) => {
      b.onclick = () => {
        draft.acceptOffer = draft.acceptOffer === b.dataset.offer ? null : b.dataset.offer;
        validateDraft();
        rerenderKeepScroll();
      };
    });
    document.querySelectorAll('[data-proj]').forEach((b) => {
      b.onclick = () => {
        const t = b.dataset.proj;
        const i = draft.projects.findIndex((p) => p.type === t);
        if (i >= 0) draft.projects.splice(i, 1);
        else {
          const p = { type: t };
          if (S.PROJECTS[t].needsSeg) p.seg = draft.mktTarget !== 'broad' ? draft.mktTarget : 'mainstream';
          if (S.PROJECTS[t].needsRating) p.rating = 'e';
          draft.projects.push(p);
        }
        rerenderKeepScroll();
      };
    });
    document.querySelectorAll('[data-pulse]').forEach(
      (b) =>
        (b.onclick = () => {
          const item = draft.projects.find((p) => p.type === b.closest('[data-segment-for]').dataset.segmentFor);
          item.seg = b.dataset.pulse;
          if (item.group === 'lost' && !(me().departures[item.seg] >= 1)) item.group = 'current';
          rerenderKeepScroll();
        })
    );
    document.querySelectorAll('[data-cut]').forEach((b) => {
      b.onclick = () => {
        draft.projects.find((p) => p.type === 'restructure').rating = b.dataset.cut;
        rerenderKeepScroll();
      };
    });
  }
  function persistDraft() {
    game.draft = draft;
    save();
  }
  function rerenderKeepScroll() {
    const y = window.scrollY;
    const focusKey =
      document.activeElement &&
      (document.activeElement.dataset.proj ||
        document.activeElement.dataset.target ||
        document.activeElement.dataset.msg ||
        document.activeElement.dataset.pulse);
    persistDraft();
    renderGame();
    window.scrollTo(0, y);
    if (focusKey) {
      const el = document.querySelector(
        `[data-proj="${focusKey}"],[data-target="${focusKey}"],[data-msg="${focusKey}"],[data-pulse="${focusKey}"]`
      );
      if (el) el.focus({ preventScroll: true });
    }
  }

  function renderDock() {
    if (!game || game.state.finished) {
      dock.hidden = true;
      return;
    }
    dock.hidden = false;
    const left = S.MP - mpUsed();
    const pips = Array.from({ length: S.MP }, (_, i) => `<i class="${i < mpUsed() ? '' : 'off'}"></i>`).join('');
    dock.innerHTML = `<div class="dock-inner">
      <div class="sum"><span class="row" style="gap:6px"><span class="pips">${pips}</span>${left} point${left === 1 ? '' : 's'} left</span>
      <span>Projects <b>${money(committed())}</b> · Marketing <b>${money(draft.mktSpend)}</b>/mo</span></div>
      <button class="btn" id="endMonth">End month ${game.state.round}</button></div>`;
    if (room) {
      $('endMonth').textContent = room.ready ? 'Submitted' : 'Submit month ' + game.state.round;
      $('endMonth').disabled = room.ready;
    }
    $('endMonth').onclick = endMonth;
  }

  // -------------------------------------------------------------- turns
  function playOne(g, move) {
    const st = g.state,
      c = st.companies[0],
      before = S.standings(st);
    const d = S.sanitize(st, c, move, S.getMods(st));
    g.moves.push(d);
    g.decisions.push({
      r: st.round,
      p: d.price,
      m: d.mktSpend,
      t: d.mktTarget,
      g: d.message,
      j: d.projects.map((p) => p.type),
      o: !!d.acceptOffer,
    });
    const res = S.advance(st, d, { whatIf: true });
    const report = {
      ...S.reportData(st, res.rec, c.id, before),
      round: res.round,
      explain: res.explain,
      whatIfs: res.whatIfs,
      news: st.finished ? [] : st.news.slice(),
      offers: c.offers.map((o) => o.investor),
    };
    g.reports.push(report);
  }

  function endMonth() {
    if (room)
      return syncRoom({ action: 'move', id: room.id, round: game.state.round, decision: draft, condition });
    playOne(game, draft);
    if (game.mode === 'daily') dailyVisit();
    if (game.state.finished && game.mode === 'daily') updateStreak(game.dateKey);
    game.showReport = game.reports.length - 1;
    game.draft = draft = game.state.finished ? draft : freshDraft();
    tab = 'decide';
    save();
    render();
  }

  // Use the resolved month, including its cash and equity. Starting the next
  // month or opening a project must never rewrite a previous valuation.
  function districtResult(r, rankLine) {
    const k = r.kpis;
    const history = me().history.slice(0, r.round + 1);
    const now = history.at(-1);
    const prev = history.at(-2);
    const financials = (rows) => S.valuationParts({ history: rows, cash: rows.at(-1).cash });
    const vp = financials(history);
    const prior = financials(history.slice(0, -1));
    const change = k.profit - prev.profit;
    const metric = (label, value, delta, format) => {
      const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
      const tone = delta > 0 ? 'good' : delta < 0 ? 'bad' : '';
      return `<div>${label}<b>${format(value)}</b><span class="${tone}">${sign}${format(Math.abs(delta))}</span></div>`;
    };
    const score = `<div class="district-score" role="group" aria-label="Final totals and changes since ${prev.round ? 'last month' : 'the start'}">
      ${metric('Customers', k.customers, Math.round(k.dCustomers), num)}
      ${metric('Profit', k.profit, change, preciseMoney)}
      ${metric('Your stake', k.stake, k.dStake, preciseMoney)}
    </div>`;
    const direction = (delta) =>
      delta > 0 ? 'rose by ' + preciseMoney(delta) : delta < 0 ? 'fell by ' + preciseMoney(-delta) : 'held steady';
    const costs = (row) => row.delivery + row.overhead + row.marketing;
    const buyers = Math.round(k.dCustomers);
    const perBuyer = (row) => '$' + ((1000 * row.revenue) / row.customers).toFixed(2);
    const yieldLine = now.customers && prev.customers && perBuyer(now) !== perBuyer(prev)
      ? 'Revenue per customer went from ' + perBuyer(prev) + ' to ' + perBuyer(now) + '. '
      : '';
    const headline = (buyers > 0 ? 'More customers' : buyers < 0 ? 'Fewer customers' : 'Steady customer count')
      + (change > 0 ? ', higher profit' : change < 0 ? ', lower profit' : ', steady profit');
    // Pick a recorded price test that trades profit for customers (or vice versa).
    // No counterfactual valuation or forecast is inferred from these comparisons.
    const variant = r.whatIfs?.find((w) => w.label.startsWith('Price ') &&
      Math.abs(w.dCust) >= 0.5 && w.dCust * buyers < 0 && w.dCust * w.dProfit < 0);
    const trade = variant ? `<p class="district-test"><b>What if you’d ${variant.label.endsWith('lower') ? 'lowered' : 'raised'} the price?</b>
      With rivals making the same moves, you would have had ${num(Math.abs(variant.dCust))}
      ${variant.dCust > 0 ? 'more' : 'fewer'} customers and ${preciseMoney(Math.abs(variant.dProfit))}
      ${variant.dProfit > 0 ? 'more' : 'less'} profit this month.</p>` : '';
    const facts = `<section class="card district-facts">
      <h2>${headline}</h2>
      <p>${yieldLine}Total revenue ${direction(k.revenue - prev.revenue)}. Operating costs ${direction(costs(now) - costs(prev))}.
        Profit went from <b>${preciseMoney(prev.profit)}</b> to <b>${preciseMoney(k.profit)}</b>.</p>
      <div class="district-funds">
        <div>Revenue<b>${preciseMoney(k.revenue)}</b></div>
        <div>Cash<b class="${k.cash < 0 ? 'bad' : ''}">${preciseMoney(k.cash)}</b></div>
        <div>Rank<b>${rankLine}</b></div>
      </div>
      <h3>Your stake determines your rank</h3>
      <p>You own <b>${pct(now.equity, 1)}</b> of a company worth <b>${preciseMoney(now.valuation)}</b>.
        Your stake ${direction(k.dStake)} ${k.dStake ? 'to' : 'at'} <b>${preciseMoney(k.stake)}</b>.</p>
      <p>Average monthly revenue went from ${preciseMoney(prior.avgRev)} to ${preciseMoney(vp.avgRev)}.
        Valuation uses this rolling average, a multiple based on growth and profit margin, and cash.</p>
      <details><summary>How your stake is calculated</summary>
        <div class="pl">
          <span>Average revenue (up to 3 months) × 12</span><span class="n">${preciseMoney(12 * vp.avgRev)}</span>
          <span>Growth ${pct(vp.growth, 1)} · Margin ${pct(vp.margin, 1)}</span><span class="n">× ${vp.multiple.toFixed(2)}</span>
          <span>Cash</span><span class="n">${preciseMoney(k.cash)}</span>
          <span>Company value</span><span class="n">${preciseMoney(now.valuation)}</span>
          <span>Ownership</span><span class="n">× ${pct(now.equity, 1)}</span>
          <span class="total">Your stake</span><span class="n total">${preciseMoney(k.stake)}</span>
        </div>
      </details>
      ${trade}
    </section>`;
    return { score, facts };
  }

  function preciseMoney(k) {
    const a = Math.abs(k);
    if (a >= 1000) return money(k);
    const prefix = k < 0 ? '−$' : '$';
    if (a < 1) return prefix + (a && a < 0.0005 ? '&lt;1' : Math.round(a * 1000));
    return prefix + a.toFixed(1) + 'K';
  }

  function renderReport(r) {
    r = { news: [], offers: [], rivalMoves: [], explain: [], ...r };
    const k = r.kpis;
    const profitDelta = (n) => districtView
      ? (n > 0 ? '+' : n < 0 ? '−' : '') + preciseMoney(Math.abs(n))
      : sgn(n, money);
    const ad = (r.whatIfs || []).filter((w) => w.label.startsWith('Ad ·')).sort((a, b) => b.dProfit - a.dProfit)[0];
    const alternate =
      ad && ad.dProfit > 0.5
        ? '<p class="note">' +
          esc(ad.label.slice(5)) +
          ' would have earned ' +
          (districtView ? preciseMoney(ad.dProfit) : money(ad.dProfit)) +
          ' more at the same price and budget, with ' +
          sgn(ad.dCust, num) +
          ' customers versus your plan.</p>'
        : '';
    const st = game.state;
    const finished = st.finished && r.round === st.rounds;
    const news = r.news
      .map((n) => {
        const E = S.EVENTS[n.id];
        return n.type === 'warning'
          ? `<li class="bad"><b>Next month: ${esc(S.eventName(st, n.id))}.</b> ${esc(E.text)}</li>`
          : `<li><b>${esc(S.eventName(st, n.id))} starts.</b> ${esc(E.text)}</li>`;
      })
      .join('');
    const rankLine =
      k.rank < k.prevRank
        ? `<span class="good">up to #${k.rank}</span>`
        : k.rank > k.prevRank
          ? `<span class="bad">down to #${k.rank}</span>`
          : `#${k.rank}`;
    sheet.innerHTML = `<div class="wrap columns">
      <div class="playfield"><div id="reveal" class="board"></div>
      <div class="duel">Biggest rival this month · ${rivalsByTraffic([r])}</div>
      <button class="btn" id="closeReport">${finished ? 'See final results' : `Plan month ${r.round + 1}`}</button></div>
      <div class="stack-lg">
      <div class="stack" style="gap:4px"><span class="label">${esc(st.industry.name)}</span><h1 id="sheetTitle">Month ${r.round} results</h1></div>
      <div class="krow">
        <div class="k"><span class="label">Customers</span><b>${num(k.customers)}</b><span class="d ${k.dCustomers >= 0 ? 'good' : 'bad'}">${sgn(k.dCustomers, num)}</span></div>
        <div class="k"><span class="label">Revenue</span><b>${money(k.revenue)}</b></div>
        <div class="k"><span class="label">Profit</span><b class="${k.profit < 0 ? 'bad' : ''}">${money(k.profit)}</b></div>
        <div class="k"><span class="label">Cash</span><b class="${k.cash < 0 ? 'bad' : ''}">${money(k.cash)}</b></div>
        <div class="k k-wide"><span class="label">Your stake</span><b>${money(k.stake)}</b><span class="d ${k.dStake >= 0 ? 'good' : 'bad'}">${sgn(k.dStake, money)} · ${rankLine}</span></div>
      </div>
      <section class="card"><h2>${k.dCustomers > 0 && k.profit < 0 ? 'More buyers, still losing money' : k.dCustomers < 0 && k.profit > 0 ? 'Fewer buyers, still profitable' : 'What happened'}</h2>
        <ul class="why">${r.explain.length ? r.explain.map((e) => `<li class="${e.tone}">${esc(e.text)}</li>`).join('') : '<li>A quiet month. Nothing moved much.</li>'}</ul>
      </section>
      ${
        r.whatIfs && r.whatIfs.length
          ? `<section class="card"><h2>What if</h2>
        <p class="small muted">This month replayed with one change. Rivals' moves stay the same.</p>${alternate}
        <div class="table-wrap"><table><thead><tr><th>Change</th><th class="n">Customers</th><th class="n">Profit</th></tr></thead>
        <tbody>${r.whatIfs.map((w) => `<tr><td>${esc(w.label)}</td><td class="n ${w.dCust >= 0 ? 'good' : 'bad'}">${sgn(w.dCust, num)}</td><td class="n ${w.dProfit >= 0 ? 'good' : 'bad'}">${profitDelta(w.dProfit)}</td></tr>`).join('')}</tbody></table></div>
      </section>`
          : ''
      }
      ${r.rivalMoves.length ? `<section class="card"><h2>Rival moves</h2><ul class="why">${r.rivalMoves.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></section>` : ''}
      ${
        news || r.newReports || r.offers.length
          ? `<section class="card"><h2>Coming up</h2><ul class="why">
        ${news}
        ${r.newReports ? `<li class="good">${r.newReports} new research report${r.newReports > 1 ? 's' : ''} in the Research tab.</li>` : ''}
        ${r.offers.map((o) => `<li class="good">${esc(o)} sent you an offer. It's at the top of the Decide tab.</li>`).join('')}
      </ul></section>`
          : ''
      }
      </div>
    </div>`;
    sheet.hidden = false;
    // Results open on the whole market. The planner keeps its own camera.
    const reveal = $('reveal');
    const next = $('closeReport');
    Town.render(reveal, st, r, C.skin(), true, 1, districtView && { reports: game.reports, next });
    if (reveal.classList.contains('districts')) {
      const { score, facts } = districtResult(r, rankLine);
      reveal.querySelector('canvas').insertAdjacentHTML('beforebegin', score);
      sheet.querySelector('.krow').outerHTML = facts;
      const events = sheet.querySelector('.why');
      events.previousElementSibling.textContent = 'What happened';
      events.before(sheet.querySelector('.duel'));
    }
    const jump = reveal.querySelector('[data-action="jump"]');
    if (jump) jump.onclick = () => $('sheetTitle').parentElement.scrollIntoView();
    sheet.scrollTop = 0;
    next.onclick = () => {
      game.showReport = null;
      save();
      sheet.hidden = true;
      if (r.newReports && !finished) tab = 'research';
      render();
      window.scrollTo(0, 0);
    };
    next.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------- market
  function marketHtml() {
    const st = game.state,
      c = me();
    const total = S.marketTotal(st);
    const rows = SEG_KEYS.map((s) => {
      const size = st.market.size[s];
      const claimed = st.market.claimed?.[s] ?? st.companies.reduce((a, x) => a + x.cust[s], 0);
      return `<tr><td>${esc(S.SEG_INFO[s].name)}</td><td class="n">${num(size)}</td><td class="n">${pct(Math.max(0, 1 - claimed / size))}</td><td class="n">${num(c.cust[s])}</td><td class="n">${pct(c.aware[s])}</td><td class="n">${pct(c.loyalty[s] || 0)}</td></tr>`;
    }).join('');
    const table = S.standings(st);
    return `
      <section class="card"><h2>Segments</h2>
        <p class="small muted">${num(total)} potential buyers. Each segment wants a different mix of price, quality, design and service. What they expect is hidden; research reveals it.</p>
        <p class="note">${S.RULES[st.industry.id]} Keeping customers and delivering on promises builds loyalty and reduces switching.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Segment</th><th class="n">Buyers</th><th class="n">Unclaimed</th><th class="n">Yours</th><th class="n">Know you</th><th class="n">Loyalty</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
      </section>
      <section class="card"><h2>Standings</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Company</th><th class="n">Price</th><th class="n">Share</th><th class="n">Stake</th></tr></thead>
          <tbody>${table
            .map((r) => {
              const co = st.companies.find((x) => x.id === r.id);
              return `<tr class="${r.isPlayer ? 'me' : ''}"><td><span class="row" style="gap:6px;flex-wrap:nowrap"><span class="dot" style="background:${r.isPlayer ? 'var(--accent)' : r.color}"></span>${esc(r.name)}</span></td><td class="n">${usd(co.price)}</td><td class="n">${pct(r.share, 1)}</td><td class="n">${money(r.stake)}</td></tr>`;
            })
            .join('')}</tbody></table></div>
        <p class="small muted">Stake = company valuation × share you own. Valuation = yearly revenue × a multiple that rises with growth and margins, plus cash.</p>
      </section>`;
  }

  // ------------------------------------------------------------- rivals
  function latestIntel() {
    return me()
      .reports.filter((r) => r.type === 'intel')
      .slice(-1)[0];
  }
  function sparkline(values, color) {
    const w = 80,
      hgt = 24,
      max = Math.max(...values, 0.0001),
      min = Math.min(...values, 0);
    const pts = values
      .map(
        (v, i) =>
          `${(i / Math.max(1, values.length - 1)) * w},${hgt - 2 - ((v - min) / (max - min || 1)) * (hgt - 4)}`
      )
      .join(' ');
    return `<svg width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/></svg>`;
  }
  function rivalsHtml() {
    const st = game.state;
    const intel = latestIntel();
    const cards = st.companies
      .filter((x) => !x.isPlayer)
      .map((c) => {
        const h = c.history;
        const iv = intel && intel.rivals[c.id];
        const traffic = game.reports.slice(-3).map((r) => {
          const route = r?.routes?.[c.id];
          if (!route) return '';
          return 'M' + r.round + ' · ' + num(route.in) + ' won, ' + num(route.out) + ' lost';
        });
        return `<section class="card rival">
        <div class="rival-head"><h3><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</h3>${sparkline(
          h.map((x) => x.share),
          c.color
        )}</div>
        <div class="facts">
          <div><span class="label">Price</span><b>${usd(c.price)}</b></div>
          <div><span class="label">Customers</span><b>${num(S.totalCust(c))}</b></div>
          <div><span class="label">Share</span><b>${pct(S.shareOf(st, c), 1)}</b></div>
        </div>
        ${traffic.length ? '<p class="note"><b>Customers exchanged</b><br>' + traffic.join('<br>') + '</p>' : ''}
        <p class="small">Advertising <b>"${esc(S.MESSAGES[c.mkt.message].name)}"</b> to ${c.mkt.target === 'broad' ? 'everyone' : esc(S.SEG_INFO[c.mkt.target].name)} · ${money(c.mkt.spend)}/mo</p>
        ${c.projects.length ? `<p class="small">Working on: ${c.projects.map((p) => `${S.PROJECTS[p.type].name} (ready month ${p.done})`).join(', ')}</p>` : ''}
        ${c.raised ? `<p class="small muted">Has raised ${money(c.raised)} from investors.</p>` : ''}
        ${iv ? `<p class="small"><span class="tag strong">Intel · month ${intel.round}</span> Quality ${iv.ratings.q} · Design ${iv.ratings.d} · Service ${iv.ratings.s} · Efficiency ${iv.ratings.e} · Reputation ${iv.rep}</p>` : `<p class="small muted">Capabilities unknown. Buy competitor intel to see them.</p>`}
      </section>`;
      })
      .join('');
    return `<p class="small muted">Prices, ads, launches and funding are public. Capabilities and plans are not.</p>${cards}`;
  }

  // ----------------------------------------------------------- research
  function researchHtml() {
    const st = game.state,
      c = me();
    if (!c.reports.length) {
      return `<section class="card"><h2>No research yet</h2>
        <p class="small">You can see sales and money, but not why buyers behave the way they do. A <b>customer pulse</b> surveys one segment cheaply. A <b>full VOC study</b> covers every segment, including people who don't buy from you.</p>
        <p class="small muted">Expectations rise over time, so research goes stale.</p></section>`;
    }
    return c.reports
      .slice()
      .reverse()
      .map((r) => {
        const age = st.round - r.round;
        const stale = age >= 4 ? `<span class="tag weak">${age} months old</span>` : '';
        if (r.type === 'pulse') {
          const conf = r.confidence === 'Weak signal' ? 'weak' : 'strong';
          const finding =
            r.finding === 'empty'
              ? 'No respondents in this group.'
              : r.finding === 'satisfied'
                ? `${esc(S.SEG_INFO[r.seg].name)} say they're broadly satisfied.`
                : r.finding === 'price'
                  ? `Top complaint: <b>price</b>.`
                  : `Top complaint: <b>${S.ATTR_NAME[r.finding]}</b>. They expect about <b>${r.estimate}</b> out of 10 (you're at ${c.ratings[r.finding]}).`;
          return `<section class="card"><div class="row between"><span class="label">Customer pulse · ${esc(S.SEG_INFO[r.seg].name)} · month ${r.round}</span><span class="row"><span class="tag ${conf}">${r.confidence}</span>${stale}</span></div>
          <p>${finding}</p><p class="small">Your price feels <b>${r.priceFeel}</b> to them.</p>
          <p class="small muted">Sample: ${r.sample} people. ${esc(r.limitation)}</p></section>`;
        }
        if (r.type === 'study') {
          const word = { price: 'price', q: 'quality', d: 'design', s: 'service' };
          const blocks = SEG_KEYS.map((s) => {
            const g = r.segs[s];
            const exp = ['q', 'd', 's']
              .map((a) => {
                const [lo, hi] = g.expects[a];
                const mine = c.ratings[a];
                const cls = mine < lo ? 'bad' : mine > hi ? 'good' : '';
                return `<div><span class="label">${word[a]}</span><b class="${cls}">${lo}–${hi}</b><span class="small muted">you ${mine}</span></div>`;
              })
              .join('');
            return `<div class="seg-block">
            <div class="row between"><h3>${esc(S.SEG_INFO[s].name)}</h3><span class="small">price feels <b>${g.priceFeel}</b></span></div>
            <p class="small">Possible barrier · ${g.barrier ? word[g.barrier] : 'no clear gap'}</p>
            <p class="small muted">Cares most about ${g.priorities.map((p) => word[p]).join(' › ')}</p>
            <div class="facts">${exp}</div></div>`;
          }).join('');
          return `<section class="card"><div class="row between"><span class="label">Full VOC study · month ${r.round}</span><span class="row"><span class="tag strong">${r.confidence}</span>${stale}</span></div>
          <p class="small">What each segment expects on a 1–10 scale. <span class="bad">Red</span>: you're below it. <span class="good">Green</span>: you're above it, which may be money they won't pay for.</p>
          ${blocks}
          <p class="small muted">Sample: ${r.sample} people. ${esc(r.limitation)}</p></section>`;
        }
        const rows = Object.keys(r.rivals)
          .map((id) => {
            const rv = st.companies.find((x) => x.id === Number(id));
            const v = r.rivals[id];
            return `<tr><td><span class="row" style="gap:6px;flex-wrap:nowrap"><span class="dot" style="background:${rv.color}"></span>${esc(rv.name)}</span></td><td class="n">${v.ratings.q}</td><td class="n">${v.ratings.d}</td><td class="n">${v.ratings.s}</td><td class="n">${v.ratings.e}</td><td class="n">${v.rep}</td></tr>`;
          })
          .join('');
        return `<section class="card"><div class="row between"><span class="label">Competitor intel · month ${r.round}</span>${stale}</div>
        <div class="table-wrap"><table><thead><tr><th>Rival</th><th class="n">Qual.</th><th class="n">Design</th><th class="n">Serv.</th><th class="n">Eff.</th><th class="n">Rep.</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="small muted">You: quality ${c.ratings.q}, design ${c.ratings.d}, service ${c.ratings.s}, efficiency ${c.ratings.e}, reputation ${Math.round(c.rep)}.</p></section>`;
      })
      .join('');
  }

  // ------------------------------------------------------------ company
  function meter(label, v, max) {
    return `<div class="meter"><span>${label}</span><span class="track"><span class="fill" style="display:block;width:${(v / max) * 100}%"></span></span><span class="v">${Math.round(v)}</span></div>`;
  }
  function companyHtml() {
    const st = game.state,
      c = me();
    const h = c.history[c.history.length - 1];
    const vp = S.valuationParts(c);
    return `
      <section class="card"><h2>${esc(c.name)}</h2>
        <div class="stack" style="gap:8px">
          ${meter('Quality', c.ratings.q, 10)}${meter('Design', c.ratings.d, 10)}${meter('Service', c.ratings.s, 10)}${meter('Efficiency', c.ratings.e, 10)}${meter('Reputation', c.rep, 100)}
        </div>
        <p class="small muted">Every point above 3 adds ${money(S.TUNE.upkeep)} a month in upkeep. Quality and service also raise the cost of serving each customer.</p>
      </section>
      <section class="card"><h2>Last month</h2>
        <div class="pl">
          <span>Revenue</span><span class="n">${money(h.revenue)}</span>
          <span>Delivery costs</span><span class="n">−${money(h.delivery)}</span>
          <span>Overhead and upkeep</span><span class="n">−${money(h.overhead)}</span>
          <span>Marketing</span><span class="n">−${money(h.marketing)}</span>
          <span class="total">Operating profit</span><span class="n total ${h.profit < 0 ? 'bad' : ''}">${money(h.profit)}</span>
          <span>Projects (paid from cash)</span><span class="n">−${money(h.capex)}</span>
        </div>
      </section>
      <section class="card"><h2>Valuation</h2>
        <p class="small">Growth compares average revenue across two quarters and converts the change to a monthly rate. The first few months use starting revenue as the baseline.</p>
        <div class="pl">
          <span>Yearly revenue (last 3 months × 4)</span><span class="n">${money(vp.avgRev * 12)}</span>
          <span>Multiple (growth ${pct(vp.growth, 1)}/mo, margin ${pct(vp.margin)})</span><span class="n">× ${vp.multiple.toFixed(2)}</span>
          <span>Cash</span><span class="n">+ ${money(c.cash)}</span>
          <span class="total">Company valuation</span><span class="n total">${money(vp.value)}</span>
          <span>You own</span><span class="n">${pct(c.equity, 1)}</span>
          <span class="total">Your stake</span><span class="n total">${money(vp.value * c.equity)}</span>
        </div>
      </section>
      <section class="card chart"><h2>Stake over time</h2>${stakeChart(st)}</section>
      ${mapPicker()}
      ${game.mode === 'practice' ? `<button class="btn btn-quiet" id="quitPractice">Quit this practice game</button>` : ''}`;
  }
  function bindCompany() {
    bindMapPicker(() => {
      districtView = plannerView();
      renderGame();
      window.scrollTo(0, 0);
    });
    const q = document.getElementById('quitPractice');
    if (q)
      q.onclick = () => {
        store.del(PRACTICE_KEY);
        navigate('home');
      };
  }

  function stakeChart(st) {
    const W = 360,
      H = 200,
      L = 44,
      R = 10,
      T = 10,
      B = 24;
    const months = st.rounds;
    const all = st.companies.flatMap((c) => c.history.map((x) => x.stake));
    const maxV = Math.max(...all, 1);
    const stepRaw = maxV / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(stepRaw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= stepRaw);
    const top = step * Math.ceil(maxV / step);
    const x = (m) => L + (m / months) * (W - L - R);
    const y = (v) => T + (1 - v / top) * (H - T - B);
    let grid = '';
    for (let v = 0; v <= top + 1e-9; v += step) {
      grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${money(v)}</text>`;
    }
    for (let m = 0; m <= months; m += 3)
      grid += `<text x="${x(m)}" y="${H - 8}" text-anchor="middle">M${m}</text>`;
    const lines = st.companies
      .slice()
      .sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0))
      .map((c) => {
        const pts = c.history.map((p) => `${x(p.round).toFixed(1)},${y(p.stake).toFixed(1)}`).join(' ');
        const last = c.history[c.history.length - 1];
        const col = c.isPlayer ? 'var(--accent)' : c.color;
        return (
          `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${c.isPlayer ? 3 : 1.5}" stroke-opacity="${c.isPlayer ? 1 : 0.6}" stroke-linejoin="round"/>` +
          (c.isPlayer ? `<circle cx="${x(last.round)}" cy="${y(last.stake)}" r="4" fill="var(--accent)"/>` : '')
        );
      })
      .join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Founder stake by month for all six companies">${grid}${lines}</svg>
      <div class="strip-legend">${st.companies.map((c) => `<span class="row" style="gap:4px"><span class="dot" style="background:${c.isPlayer ? 'var(--accent)' : c.color}"></span>${esc(c.name)}</span>`).join('')}</div>`;
  }

  // ---------------------------------------------------------------- end
  function renderEnd() {
    dock.hidden = true;
    const st = game.state;
    const table = S.standings(st);
    const rank = table.findIndex((r) => r.isPlayer) + 1;
    const mine = table[rank - 1];
    const c = me();
    const awards = achievements(st, c);
    const value = S.valuationParts(c);
    saveStory(rank, awards);
    const entry = (store.get(indexKey) || []).find((s) => s.mode === game.mode && s.name === c.name && s.stake === mine.stake);
    let share = shareText(st, c, rank, mine);
    const streak = game.mode === 'daily' ? currentStreak() : 0;
    const participant = ['daily','practice'].includes(game.mode) && playtest();
    app.innerHTML = `
      <div class="end-hero paper ${rank === 1 ? 'winner' : ''}">
        <span class="label">Marketfit · The closing bell</span><h2>${esc(entry?.headline || 'Season complete')}</h2>
        <div id="finalBoard" style="width:100%"></div>
        <div class="row"><span class="small">Preview your headquarters</span>
        <button class="chip" data-preview="">Coral</button><button class="chip" data-preview="ocean">Ocean</button><button class="chip" data-preview="plum">Plum</button></div>
        <span class="label">${game.mode === 'daily' ? `Daily #${game.dailyNo}` : game.mode === 'room' ? 'Private season' : game.mode === 'branch' ? 'Alternate timeline' : 'Practice market'} · ${esc(st.industry.name)}</span>
        <h1>${esc(c.name)} finished ${ordinal(rank)} of 6</h1>
        <span class="big">${money(mine.stake)}</span>
        <span class="muted">${money(value.avgRev * 12)} annualized revenue × ${value.multiple.toFixed(2)} multiple + ${money(c.cash)} cash</span>
        <span class="muted">${money(mine.valuation)} valuation × ${pct(c.equity, 1)} owned</span>
      </div>
      <div class="stack-lg" style="margin-top:20px">
        <section class="card"><h2>Closest rivalry</h2><p>${rivalsByTraffic(game.reports)}</p><button id="copyHeadline" class="btn-link">Copy newspaper headline</button></section>
        ${
          game.moves?.length === st.rounds
            ? `<section class="card"><h2>What would you change?</h2><p>Rewind to a month. Rivals will react to your new decisions. Your original result stands.</p>
          <label>Take over at<select id="retryMonth">${game.moves.map((m, i) => '<option value="' + (i + 1) + '" ' + (i === 7 ? 'selected' : '') + '>Month ' + (i + 1) + '</option>').join('')}</select></label>
          <button class="btn" id="fork">Play this timeline</button>
          <button class="btn btn-quiet" id="rescue">Create rescue link</button>
          <input type="text" aria-label="Rescue link" readonly id="challenge" hidden>
          <p class="note">The link includes the fictional name and earlier game decisions. No survey answers or profile information.</p></section>`
            : ''
        }
        <section class="card"><h2>Final standings</h2>
          <div class="table-wrap"><table>
            <thead><tr><th>#</th><th>Company</th><th class="n">Valuation</th><th class="n">Owned</th><th class="n">Stake</th></tr></thead>
            <tbody>${table.map((r, i) => `<tr class="${r.isPlayer ? 'me' : ''}"><td>${i + 1}</td><td><span class="row" style="gap:6px;flex-wrap:nowrap"><span class="dot" style="background:${r.isPlayer ? 'var(--accent)' : r.color}"></span>${esc(r.name)}</span><span class="small muted">${r.isPlayer ? 'You' : esc(S.PERSONALITIES[r.personality]?.style || 'Founder')}</span></td><td class="n">${money(r.valuation)}</td><td class="n">${pct(r.equity)}</td><td class="n">${money(r.stake)}</td></tr>`).join('')}</tbody>
          </table></div>
        </section>
        ${awards.length ? `<section class="card"><h2>Your company story</h2><ul class="why">${awards.map((a) => `<li class="good">${esc(a)}</li>`).join('')}</ul></section>` : ''}
        <section class="card chart"><h2>Stake over time</h2>${stakeChart(st)}</section>
        <section class="card" aria-labelledby="fbTitle"><h2 id="fbTitle">Three quick questions</h2>
          <p class="small muted">Your answers go into the result below, so whoever you send it to sees them.</p>
          ${QUESTIONS.map(
            ([k, q]) => `<div class="stack" style="gap:6px"><span class="small"><b>${q}</b></span>
            <div class="chips" role="group" aria-label="${esc(q)}">${ANSWERS.map(([code, label]) => `<button class="chip" data-fb="${k}" data-ans="${code}" aria-pressed="${(game.feedback || {})[k] === code}">${label}</button>`).join('')}</div></div>`
          ).join('')}
          <label class="stack" style="gap:6px"><span class="small"><b>Anything confusing or annoying?</b> (optional)</span>
            <input type="text" id="fbNote" maxlength="160" value="${esc((game.feedback || {}).note || '')}" autocomplete="off"></label>
          ${participant?.done ? `<button class="btn btn-quiet" id="studyFeedback">Share three answers with playtest</button>
            <span class="small muted" role="status" id="feedbackStatus">Your note and game details stay private. Sending again replaces your answers.</span>
            ${playtestLink()}` : ''}
        </section>
        <section class="card"><h2>Bring your real idea to Demo Day</h2>
          <p>Get feedback from five builders, earn a homepage feature by reviewing a project or keep your favorite headquarters design with the Founding Collection.</p>
          <button class="btn btn-quiet" id="visitFounders">Explore Demo Day</button>
        </section>
        <section class="card"><h2>Share your result</h2>
          <textarea class="sharebox" id="shareText" rows="8" readonly aria-label="Result to share">${esc(share)}</textarea>
          <div class="row"><button class="btn" id="copyShare">Copy result</button><span class="small muted" id="copyMsg" role="status"></span></div>
        </section>
        ${
          game.mode === 'daily'
            ? `<section class="card"><div class="row between"><span class="label">Tomorrow's market</span>${streak ? `<span class="tag strong">${streak}-day streak</span>` : ''}</div>
          <h2>${esc(tomorrowIndustry())}</h2><p class="small muted">Opens at midnight. Same market for everyone.</p></section>`
            : ''
        }
        <div class="row"><button class="btn btn-quiet" id="newPractice">Play a practice market</button><button class="btn-link" id="home">Back to start</button></div>
      </div>`;
    seasonPlayer($('finalBoard'), game, C.skin());
    $('visitFounders').onclick = () => navigate('founders');
    app.querySelectorAll('[data-preview]').forEach(
      (b) =>
        (b.onclick = () => {
          const skin = b.dataset.preview;
          seasonPlayer($('finalBoard'), game, skin);
          app.querySelector('.end-hero').dataset.style = skin;
        })
    );
    $('copyHeadline').onclick = async () => {
      try {
        await navigator.clipboard.writeText(
          'Marketfit · ' +
            (entry?.headline || c.name) +
            '\n' +
            money(mine.stake) +
            ' founder stake · ' +
            st.industry.name
        );
        C.notify('Headline copied.');
      } catch {
        C.notify('Select the headline above to copy.');
      }
    };
    if (game.moves?.length === st.rounds) {
      $('fork').onclick = () => branch(snapshot(Number($('retryMonth').value)));
      $('rescue').onclick = () => {
        const payload = encodeURIComponent(JSON.stringify(snapshot(Number($('retryMonth').value))));
        const input = $('challenge');
        input.value = location.origin + location.pathname + '#rescue=' + payload;
        input.hidden = false;
        input.select();
      };
    }
    const refreshShare = () => {
      share = shareText(st, c, rank, mine);
      document.getElementById('shareText').value = share;
      save();
    };
    document.querySelectorAll('[data-fb]').forEach((b) => {
      b.onclick = () => {
        game.feedback = game.feedback || {};
        game.feedback[b.dataset.fb] = b.dataset.ans;
        document
          .querySelectorAll(`[data-fb="${b.dataset.fb}"]`)
          .forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        refreshShare();
      };
    });
    if ($('studyFeedback')) $('studyFeedback').onclick = async (e) => {
      const button = e.currentTarget;
      const status = $('feedbackStatus');
      button.disabled = true;
      try {
        const answers = QUESTIONS.map(([k]) => game.feedback?.[k] || '-').join('');
        await C.api({ action: 'feedback', token: participant.token, answers }, 'playtest');
        status.textContent = 'Answers saved to the playtest.';
      } catch (err) {
        status.textContent = err.message;
      } finally {
        button.disabled = false;
      }
    };
    const note = document.getElementById('fbNote');
    note.oninput = () => {
      game.feedback = game.feedback || {};
      game.feedback.note = note.value;
      refreshShare();
    };
    document.getElementById('copyShare').onclick = () => {
      const ta = document.getElementById('shareText');
      const msg = document.getElementById('copyMsg');
      const fallback = () => {
        ta.focus();
        ta.select();
        msg.textContent = 'Selected. Press Ctrl+C or long-press to copy.';
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(share).then(() => {
          msg.textContent = 'Copied.';
        }, fallback);
      } else fallback();
    };
    $('newPractice').onclick = () => {
      navigate('home');
      startGame('practice');
    };
    $('home').onclick = () => navigate('home');
  }

  function achievements(st, c) {
    const out = [];
    const by = (f) => st.companies.slice().sort((a, b) => f(b) - f(a))[0];
    if (by((x) => S.shareOf(st, x)) === c) out.push('Market leader: the most customers of anyone.');
    if (by((x) => x.history.reduce((a, h) => a + h.profit, 0)) === c)
      out.push('Most profitable: the highest total operating profit.');
    if (by((x) => x.rep) === c) out.push('Most trusted: the best reputation in the market.');
    if (SEG_KEYS.some((s) => c.loyalty[s] >= 0.6))
      out.push(
        'Loyal following in ' +
          SEG_KEYS.filter((s) => c.loyalty[s] >= 0.6)
            .map(segShort)
            .join(', ') +
          '.'
      );
    if (c.equity >= 0.999) out.push('Bootstrapped: you still own 100% of your company.');
    const mid = game.reports.find((r) => r?.round === 6 && r.kpis);
    const finalRank = S.standings(st).findIndex((r) => r.isPlayer) + 1;
    if (mid && mid.kpis.rank >= 4 && finalRank <= 2)
      out.push(`Comeback: from #${mid.kpis.rank} at month 6 to #${finalRank}.`);
    const research = c.reports.length;
    if (research >= 3) out.push(`Evidence-driven: ${research} research reports commissioned.`);
    if (c.history.some((h) => h.cash < 0) && finalRank <= 3)
      out.push('Survivor: ran out of cash and still finished in the top three.');
    return out;
  }

  function shareText(st, c, rank, mine) {
    // One square per month: stake up (green), roughly flat (yellow), down (red).
    const sq = c.history
      .slice(1)
      .map((h, i) => {
        const ch = h.stake / Math.max(1, c.history[i].stake) - 1;
        return ch > 0.02 ? '🟩' : ch < -0.02 ? '🟥' : '🟨';
      })
      .join('');
    const streak = game.mode === 'daily' ? currentStreak() : 0;
    const fb = game.feedback || {};
    let out =
      `Marketfit ${game.mode === 'daily' ? 'Daily #' + game.dailyNo : game.mode} · ${st.industry.name}\n` +
      `${c.name}: ${ordinal(rank)} of 6${streak > 1 ? ` · ${streak}-day streak` : ''}\n` +
      `Founder stake ${money(mine.stake)} · ${pct(S.shareOf(st, c))} share · ${pct(c.equity)} owned\n${sq}\n` +
      `Playtest code: ${playtestCode(c, rank)}`;
    if (fb.note && fb.note.trim()) out += `\nNote: ${fb.note.trim()}`;
    return out;
  }

  // Compact summary of how someone played, for collecting playtest results.
  // Format: <position><rank>·R<research>·U<upgrades>·P<pitches>·O<offers taken>·E<equity %>·M<avg marketing $K>·<answers>
  function playtestCode(c, rank) {
    const ds = game.decisions || [];
    const count = (types) => ds.reduce((a, d) => a + d.j.filter((t) => types.includes(t)).length, 0);
    const avgM = ds.length ? Math.round(ds.reduce((a, d) => a + d.m, 0) / ds.length) : 0;
    const fb = game.feedback || {};
    const ans = QUESTIONS.map(([k]) => fb[k] || '-').join('');
    return (
      `${c.positioning[0].toUpperCase()}${rank}·R${count(['pulse', 'study', 'intel'])}·U${count(['quality', 'design', 'service', 'efficiency'])}` +
      `·P${count(['pitch'])}·O${ds.filter((d) => d.o).length}·E${Math.round(c.equity * 100)}·M${avgM}·${ans}`
    );
  }

  // ---------------------------------------------------- feedback + streak
  const QUESTIONS = [
    ['matter', 'Did your choices feel like they mattered?'],
    ['why', 'Did you understand why you won or lost?'],
    ['again', 'Would you play again tomorrow?'],
  ];
  const ANSWERS = [
    ['Y', 'Yes'],
    ['S', 'Somewhat'],
    ['N', 'No'],
  ];
  const STREAK_KEY = 'marketfit:streak';
  function dayShift(key, n) {
    const [y, m, d] = key.split('-').map(Number);
    return S.todayKey(new Date(y, m - 1, d + n));
  }
  function updateStreak(key) {
    const s = store.get(STREAK_KEY) || { last: null, count: 0 };
    if (s.last === key) return;
    s.count = s.last === dayShift(key, -1) ? s.count + 1 : 1;
    s.last = key;
    store.set(STREAK_KEY, s);
  }
  function currentStreak() {
    const s = store.get(STREAK_KEY);
    if (!s) return 0;
    return s.last === dateKey || s.last === dayShift(dateKey, -1) ? s.count : 0;
  }
  function tomorrowIndustry() {
    return S.newGame({ seed: 'daily-' + dayShift(dateKey, 1), positioning: 'simple', playerName: 'You' }).industry
      .name;
  }

  // --------------------------------------------------------------- boot
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#rescue=') || location.hash.startsWith('#join=')) location.reload();
  });
  $('nav').innerHTML =
    '<button class="wordmark" data-go="home"><i></i>Marketfit</button><div><button data-go="rooms">Play together</button><button data-go="yearbook">Yearbook</button><button data-go="founders">Demo Day</button></div>';
  $('nav')
    .querySelectorAll('[data-go]')
    .forEach((b) => (b.onclick = () => navigate(b.dataset.go)));
  const hash = location.hash;
  const paid = new URLSearchParams(location.search).get('paid');
  if (paid) {
    history.replaceState(null, '', location.pathname + '#founders');
    app.innerHTML = '<div id="day"></div>';
    C.render($('day'), paid);
  } else if (hash === '#practice') {
    game = store.get(PRACTICE_KEY);
    if (game?.mode === 'practice') startPlaying();
    else navigate('home');
  } else if (hash === '#alternate') {
    game = store.get(branchKey);
    if (game?.mode === 'branch') startPlaying();
    else navigate('home');
  } else if (hash.startsWith('#room=')) {
    app.textContent = 'Rejoining room…';
    syncRoom({ action: 'resume', id: hash.slice(6) });
  } else if (hash.startsWith('#join=')) lobby(hash.slice(6));
  else if (['#rooms', '#founders', '#yearbook'].includes(hash)) navigate(hash.slice(1));
  else if (hash.startsWith('#rescue=')) {
    renderIntro();
    try {
      if (hash.length > 12000) throw Error();
      branch(JSON.parse(decodeURIComponent(hash.slice(8))));
    } catch {
      C.notify('Invalid challenge link.');
    }
  } else {
    const daily = store.get(DAILY_KEY);
    if (daily && !daily.state.finished) {
      game = daily;
      startPlaying();
    } else renderIntro();
  }
})();
