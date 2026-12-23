// The rehearsal runs entirely in memory. Invitations have a single timed look.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const main = $('test');
  const token = location.hash.slice(1);
  const rehearsal = !token;
  const rolledBack = document.documentElement.dataset.districts === 'classic';
  const key = 'mf:playtest';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const num = (n) => Math.round(n).toLocaleString('en-US');
  const money = (k) => (k >= 1000 ? '$' + (k / 1000).toFixed(2) + 'M' : '$' + k.toFixed(1) + 'K');
  const api = (action, values = {}) => Community.api({ token, action, ...values }, 'playtest');
  let sample, frame, cancelLook;
  $('kind').textContent = rehearsal ? 'Playtest rehearsal' : 'Private playtest';

  function screen(html) {
    cancelAnimationFrame(frame);
    cancelLook?.();
    cancelLook = null;
    Town.dispose();
    main.innerHTML = html;
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function remember(result) {
    if (rehearsal) return;
    try {
      if (result.step === 'withdrawn') {
        if (JSON.parse(localStorage.getItem(key))?.token === token) localStorage.removeItem(key);
      } else {
        localStorage.setItem(
          key,
          JSON.stringify({ token, day: result.day, follow: result.follow, done: result.step === 'done' })
        );
      }
    } catch {
      Community.notify('Browser storage is unavailable. Reopen your invitation to manage participation.');
    }
  }

  function choice(id, prompt, options, unsure = true) {
    const rows = Object.entries(options).map(
      ([value, label]) => `<option value="${value}">${label}</option>`
    );
    return `<label>${prompt}<select name="${id}" required><option value="">Choose an answer</option>
      ${rows.join('')}${unsure ? '<option value="unsure">Not sure</option>' : ''}</select></label>`;
  }

  function form(action, callback) {
    const f = main.querySelector('form');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const submit = f.querySelector('button');
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        const values = Object.fromEntries(new FormData(f));
        if (action === 'join') {
          values.day = Sim.todayKey();
          values.consent = values.consent === 'on';
          values.follow = values.follow === 'on';
          values.motion = reduced.matches || values.still ? 'still' : 'animated';
          delete values.still;
        }
        if (rehearsal) return callback(values);
        const status = await api(action, values);
        if (!f.isConnected) return;
        remember(status);
        route(status, values.motion);
      } catch (err) {
        Community.notify(err.message);
      } finally {
        submit.disabled = false;
      }
    };
  }

  // Decorative city blocks. No sample companies, colors or answer key on the invitation.
  const art = `<svg class="study-art" viewBox="0 0 480 110" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x2=".85" y2=".75"><stop stop-color="#122e84"/><stop offset="1" stop-color="#3659d8"/></linearGradient>
      <pattern id="windows" width="13" height="11" patternUnits="userSpaceOnUse"><rect x="2" y="2" width="7" height="5" rx="1" fill="#fff" opacity=".66"/></pattern>
      <g id="office"><rect width="52" height="82" rx="5" fill="currentColor"/><path fill="#172865" opacity=".22" d="M39 0h13v82H39z"/><path fill="url(#windows)" d="M3 7h35v64H3z"/></g>
    </defs>
    <path fill="url(#sky)" d="M0 0h480v110H0z"/>
    <circle cx="325" cy="78" r="62" fill="#ffce73"/><circle cx="325" cy="78" r="71" stroke="#f8c577" fill="none" opacity=".3"/>
    <path fill="#8cb8ff" opacity=".38" d="M0 55h26V41h24v20h46V17h20v45h29V40h46v32h89V55h42v19h55V22h26v34h77v54H0"/>
    <path d="M24 24h40m-19 8h35m127-15h18m167 6h21" stroke="#fff" opacity=".52" stroke-linecap="round" stroke-width="4"/>
    <use href="#office" x="17" y="64" color="#79a2ff"/><use href="#office" x="64" y="41" color="#889bff"/>
    <use href="#office" x="126" y="16" color="#98d6ff"/><use href="#office" x="174" y="55" color="#638cff"/>
    <use href="#office" x="249" y="77" color="#6179e9"/><use href="#office" x="340" y="48" color="#a7a5fa"/>
    <use href="#office" x="420" y="27" color="#76b9ff"/>
    <path d="M0 92h47V74h44v18h52V69h32v33h34V82h49v17h56V84h39v13h22V67h57v35h48v8H0Z" fill="#102766"/>
    <path d="M238 41q6-6 12 0 6-6 12 0m-34-12q4-4 8 0 4-4 8 0" fill="none" stroke="white" stroke-width="2"/>
  </svg>`;

  function intro() {
    screen(`${art}<span class="label">Developer tools · Month 5</span>
      <h1>Five seconds in the city</h1>
      <p>Watch six startups compete for customers. The map disappears after five seconds. Tell us what you noticed, then compare two plans.</p>
      <form>
        ${
          rehearsal
            ? `<label>Sample order<select name="first"><option value="growth">Order 1</option><option value="premium">Order 2</option></select></label>
          <p>Try either order. This rehearsal saves and sends nothing.</p>`
            : choice(
                'experience',
                'Have you played Marketfit before?',
                { new: 'No, this is my first time', returning: 'Yes' },
                false
              ) +
              choice(
                'founder',
                'Are you building a software business?',
                { software: 'Yes', other: 'No', skip: 'Prefer not to say' },
                false
              ) +
              choice(
                'device',
                'Which device are you using?',
                { phone: 'Phone', tablet: 'Tablet', desktop: 'Laptop or desktop' },
                false
              )
        }
        <label class="check"><input type="checkbox" name="still" ${reduced.matches ? 'checked disabled' : ''}>Show two still maps instead of animation</label>
        ${
          rehearsal
            ? ''
            : `<div class="privacy">
          <p>We store your answers, map setting, session date and progress under this invitation code. Use fictional details. You can stop or delete your data at any time.</p>
          <label class="check"><input type="checkbox" name="consent" required>I agree to participate in this playtest.</label>
          <label class="check"><input type="checkbox" name="follow">Optional · Count the days I play Daily in this browser over the next three days.</label>
        </div>`
        }
        <button class="btn">Show the map</button>
      </form>`);
    form('join', (values) => route({ first: values.first, step: 'recall', look: true }, values.motion));
  }

  function observe(motion) {
    screen(`<div class="map-stage">
      <div class="row between"><b id="month">Month 5</b><span>1 bot ≈ 250 buyers</span><strong id="seconds">5 s</strong></div>
      <div class="map-time" aria-hidden="true"><i></i></div>
      <div class="board" id="look"></div></div>`);
    const board = $('look');
    const progress = main.querySelector('.map-time i');
    const { state, report, reports } = sample.pair[0];
    const still = motion === 'still';
    const before = still && Orbit.orbit(Orbit.growth).state;
    let initial = still;
    function draw() {
      $('month').textContent = initial ? 'Month 4' : 'Month 5';
      Town.render(board, initial ? before : state, initial ? null : report, '', !still, 1, {
        reports,
        paused: still,
      });
      const canvas = board.querySelector('canvas');
      if (!canvas) {
        screen('<h1>Map unavailable</h1><p>This browser could not draw the map. Let the host know.</p>');
        return false;
      }
      canvas.tabIndex = -1;
      canvas.style.pointerEvents = 'none';
      canvas.setAttribute(
        'aria-label',
        canvas.getAttribute('aria-label').replace(/Choose a company.*?market\./, '')
      );
      return true;
    }
    if (!draw()) return;
    // Count visible time only. Pause both the renderer and the study clock
    // when a participant switches tabs.
    let elapsed = 0,
      start;
    const reset = () => {
      start = undefined;
    };
    document.addEventListener('visibilitychange', reset);
    cancelLook = () => document.removeEventListener('visibilitychange', reset);
    function tick(now) {
      if (!document.hidden && start != null) elapsed += now - start;
      start = document.hidden ? undefined : now;
      if (elapsed >= 5000) {
        recall();
        return;
      }
      if (initial && elapsed >= 1800) {
        initial = false;
        if (!draw()) return;
      }
      $('seconds').textContent = Math.ceil((5000 - elapsed) / 1000) + ' s';
      progress.style.transform = 'scaleX(' + (1 - elapsed / 5000) + ')';
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }

  function recall() {
    const names = sample.pair[0].state.companies.map((c) => c.name).sort();
    const firms = Object.fromEntries(names.map((name) => [name, name]));
    screen(`<span class="label">01 / 02 · First impressions</span>
      <h1>What did you see?</h1><p>Use your first impression. “Not sure” is a useful answer.</p>
      <form>
        ${choice('company', 'Which business was yours?', firms)}
        ${choice('direction', 'What happened to your customer count?', { up: 'It grew', down: 'It fell', same: 'It stayed the same' })}
        ${choice('rival', 'Which rival exchanged the most buyers with you?', firms)}
        ${choice('gray', 'Who were the gray people in the streets?', { employees: 'Startup employees', browsing: 'People browsing the market', loyal: 'Your loyal customers' })}
        <button class="btn">Compare the plans</button>
      </form>`);
    form('recall', compare);
  }

  function compare() {
    const start = sample.pair[0].state.companies[0].history[4];
    const row = (title, format) =>
      `<div role="row"><span role="rowheader">${title}</span>${sample.pair.map((s) => '<b role="cell">' + format(s.report.kpis, s.draft) + '</b>').join('')}</div>`;
    const options = { A: 'Plan A', B: 'Plan B' };
    const plans = sample.pair.map(({ draft }) =>
      draft.mktTarget === 'bargain'
        ? 'Bargain buyers and a win-back campaign'
        : 'Power users and a quality message'
    );
    screen(`<span class="label">02 / 02 · Compare outcomes</span>
      <h1>One company, two plans</h1>
      <p>Both started month five with ${num(start.customers)} customers. You saw Plan A on the map.</p>
      <div class="study-pair" role="table" aria-label="Month 5 outcomes">
        <div role="row"><span role="columnheader">Month 5</span><b role="columnheader">Plan A</b><b role="columnheader">Plan B</b></div>
        ${row('Price', (_, d) => '$' + d.price)}
        ${row('Marketing', (_, d) => '$' + d.mktSpend + 'K')}
        ${row('Customers', (k) => num(k.customers))}
        ${row('Profit', (k) => money(k.profit))}
        ${row('Your stake', (k) => money(k.stake))}
      </div>
      <p class="study-plans"><b>A</b> · ${plans[0]}<br><b>B</b> · ${plans[1]}</p>
      <form>
        ${choice('customers', 'Which plan ended with more customers?', options)}
        ${choice('profit', 'Which plan earned more profit this month?', options)}
        ${choice('winner', 'What decides who wins the season?', { cash: 'Cash in the bank', profit: 'Profit in the final month', share: 'Market share', stake: 'Value of the equity you own' })}
        <label>After losing customers, what would you try next?<textarea name="next" maxlength="180" placeholder="Optional · Leave out names and contact details"></textarea></label>
        ${choice('help', 'Did anyone help you answer?', { alone: 'No, I answered independently', assisted: 'Yes, someone helped me' }, false)}
        <button class="btn">Finish and see what happened</button>
      </form>`);
    form('compare', done);
  }

  function done() {
    const { correct, pair } = sample;
    const result = pair[0].report.kpis;
    const profitGap = Math.abs(result.profit - pair[1].report.kpis.profit);
    screen(`<span class="label">${rehearsal ? 'Rehearsal complete' : 'Thank you · Answers saved'}</span>
      <h1>Orbit’s month in review</h1>
      <div class="study-end">
        <p>You ran <b>Orbit</b>. Plan A ${result.dCustomers > 0 ? 'gained' : 'lost'} <b>${num(Math.abs(result.dCustomers))} customers</b>. You exchanged the most buyers with <b>${correct.rival}</b>. Gray shoppers were browsing.</p>
        <p><b>Plan ${correct.customers}</b> finished with more customers. <b>Plan ${correct.profit}</b> earned <b>${money(profitGap)} more profit</b> with fewer buyers. Both the offer and the marketing changed. The founder with the most valuable stake at season end wins.</p>
        <div class="row" role="group" aria-label="Replay a plan"><button class="chip" data-plan="0">Plan A</button><button class="chip" data-plan="1">Plan B</button></div>
        <div id="review" class="board"></div>
        ${
          rehearsal
            ? '<button class="btn" id="restart">Try another run</button>'
            : '<p>You can stop here. If you play a Daily or Practice season, you can choose to share its three feedback answers separately.</p><a href="./" class="btn" id="tryGame">Play with Districts</a>'
        }
      </div>`);
    const buttons = main.querySelectorAll('[data-plan]');
    function render(i) {
      const { state, report, reports } = pair[i];
      buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
      Town.render($('review'), state, report, '', true, 1, { reports });
    }
    buttons.forEach((b, i) => (b.onclick = () => render(i)));
    render(0);
    if (rehearsal) $('restart').onclick = intro;
    else if (rolledBack) $('tryGame').textContent = 'Play Marketfit';
    else
      $('tryGame').onclick = () => {
        try {
          localStorage.setItem('mf:practice-map', '"districts"');
        } catch {}
      };
  }

  function route(status, motion) {
    if (status.step === 'intro') return intro();
    $('leave').hidden = rehearsal;
    sample = Orbit.comparison(status.first);
    if (status.look) return observe(motion);
    if (status.step === 'recall') return recall();
    if (status.step === 'compare') return compare();
    if (status.step === 'done') return done();
  }

  $('leave').onclick = () => {
    $('askLeave').returnValue = '';
    $('askLeave').showModal();
  };
  $('askLeave').onclose = async () => {
    if ($('askLeave').returnValue !== 'leave') return;
    try {
      const status = await api('withdraw');
      remember(status);
      $('leave').hidden = true;
      screen('<h1>Participation ended</h1><p>Your answers and visits have been deleted.</p>');
    } catch (err) {
      Community.notify(err.message);
    }
  };
  window.addEventListener('hashchange', () => location.reload());
  if (rehearsal) intro();
  else
    api('status')
      .then((status) => route(status))
      .catch((err) => {
        screen('<h1>Session unavailable</h1><p role="alert"></p>');
        main.querySelector('p').textContent = err.message;
      });
})();
