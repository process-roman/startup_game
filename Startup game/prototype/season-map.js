// The season player only reads completed turns. Both maps receive the same historical view.
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else window.SeasonMap = factory();
})(function () {
  'use strict';

  function length(state) {
    return Math.min(state.rounds ?? Infinity, ...state.companies.map((c) => (c.history?.length ?? 1) - 1));
  }

  function atMonth({ state, reports = [] }, month) {
    if (!Number.isInteger(month) || month < 1 || month > length(state)) return null;
    // Missing reports must not move later reports into an earlier month.
    const past = reports.filter((r) => r?.round <= month);
    let report = past.find((r) => r.round === month);
    if (report?.routes && !state.companies.every((c) => report.routes[c.isPlayer ? 'station' : c.id]))
      report = { ...report, routes: null };
    const shot = report?.scene;
    const companies = state.companies.map(({ id, name, color, isPlayer, history }) => {
      const company = {
        id,
        name,
        color,
        isPlayer,
        history: history.slice(0, month + 1),
        price: shot?.prices?.[id] ?? null,
      };
      if (isPlayer) {
        company.ratings = shot?.ratings || {};
        company.projects = shot?.building ? [1] : [];
        company.distress = !!shot?.distress;
        company.mkt = { message: shot?.message, spend: shot?.spend || 0 };
      }
      return company;
    });
    const row = companies.find((c) => c.isPlayer).history.at(-1);
    return {
      state: {
        round: month,
        rounds: state.rounds ?? length(state),
        industry: state.industry,
        playback: true,
        companies,
      },
      report: report?.kpis ? report : null,
      reports: past,
      row,
    };
  }

  function mount(el, season, { districts, skin, money, autoplay = false }) {
    const max = length(season.state);
    if (max < 1) {
      el.textContent = 'This season has no recorded months.';
      return null;
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let view = districts ? {} : null;
    el.innerHTML = `<div class="reelControls" role="group" aria-label="Season playback">
      <div class="reel-track">
        <button type="button" data-season></button>
        <button type="button" data-step="-1" aria-label="Previous month">‹</button>
        <b data-month></b>
        <button type="button" data-step="1" aria-label="Next month">›</button>
        <select aria-label="Playback speed"><option value="1">1×</option><option value="4" selected>4×</option></select>
      </div>
      <input type="range" min="1" max="${max}" aria-label="Review month">
      <div data-caption></div>
    </div><div class="board"></div>`;
    const find = (selector) => el.querySelector(selector);
    const board = find('.board');
    const slider = find('input');
    const play = find('[data-season]');
    const speed = find('select');
    const controls = new AbortController();
    const on = (target, event, fn) => target.addEventListener(event, fn, { signal: controls.signal });
    let position = autoplay ? 1 : max;
    let running = autoplay && !reduced.matches;
    let timer,
      visible = false;
    function updatePlay() {
      play.textContent = running ? 'Pause' : position === max ? 'Watch season' : 'Play';
      play.setAttribute(
        'aria-label',
        running ? 'Pause season' : position === max ? 'Watch season' : 'Play season'
      );
    }
    function schedule() {
      clearTimeout(timer);
      if (!running || !visible || document.hidden) return;
      // Leave a beat after the longest crossing before starting another month.
      timer = setTimeout(
        () => {
          if (!board.isConnected) return dispose();
          if (position >= max) return show(max, false);
          show(position + 1, true);
        },
        5800 / Number(speed.value) + 200
      );
    }
    function show(month, advance) {
      running = advance;
      position = month;
      slider.value = month;
      slider.setAttribute('aria-valuetext', 'Month ' + month + ' of ' + max);
      find('[data-month]').textContent = 'Month ' + month;
      find('[data-step="-1"]').disabled = month === 1;
      find('[data-step="1"]').disabled = month === max;
      const frame = atMonth(season, month);
      const { row, report } = frame;
      const caption = [Math.round(row.customers).toLocaleString('en-US') + ' buyers'];
      if (Number.isFinite(row.profit)) caption.push(money(row.profit) + ' profit');
      if (Number.isFinite(row.stake)) caption.push(money(row.stake) + ' stake');
      if (!report?.routes) caption.push('No movement record');
      find('[data-caption]').textContent = caption.join(' · ');
      updatePlay();
      if (view) {
        view.reports = frame.reports;
        if (running) view.paused = false;
      }
      clearTimeout(timer);
      observer.disconnect();
      visible = false;
      window.Town.render(
        board,
        frame.state,
        report,
        skin,
        running && !reduced.matches,
        running ? Number(speed.value) : 1,
        view
      );
      observer.observe(board.querySelector('canvas, #town') || board);
    }
    // Inspecting a company must never replace the focused element with next month's controls.
    function inspect() {
      if (!running) return;
      running = false;
      updatePlay();
      clearTimeout(timer);
    }
    function dispose() {
      clearTimeout(timer);
      observer.disconnect();
      controls.abort();
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    on(document, 'visibilitychange', schedule);
    on(reduced, 'change', inspect);
    for (const event of ['focusin', 'pointerdown', 'keydown', 'wheel', 'click', 'change'])
      on(board, event, inspect);
    on(slider, 'input', () => show(Number(slider.value), false));
    on(play, 'click', () => show(!running && position === max ? 1 : position, !running));
    on(speed, 'change', () => {
      if (running) show(position, true);
    });
    for (const step of el.querySelectorAll('[data-step]'))
      on(step, 'click', () => show(position + Number(step.dataset.step), false));
    show(position, running);
    return {
      dispose,
      setDistricts(enabled) {
        view = enabled ? {} : null;
        show(position, false);
      },
    };
  }
  return { atMonth, mount };
});
