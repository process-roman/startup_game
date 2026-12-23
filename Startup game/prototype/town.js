// Board entry point shared by the classic map and the optional Districts renderer.
window.Town = (() => {
  'use strict';
  let frame, streetTracks;
  const stages = ['Garage', 'Office', 'HQ', 'Campus', 'Tower'];
  const thresholds = [0.034, 0.057, 0.087, 0.12];
  function stage(c) {
    const h = c.history.slice(-3);
    if (h.length < 3) return 0;
    const sustained = Math.min(...h.map((x) => x.share));
    return thresholds.filter((n) => sustained >= n).length;
  }
  function progression(c) {
    const level = stage(c);
    const previous = stage({ history: c.history.slice(0, -1) });
    const target = thresholds[level];
    let months = 0;
    if (target != null) {
      for (const row of c.history.slice(-3).reverse()) {
        if (row.share < target) break;
        months++;
      }
    }
    return { level, previous, target, months, required: thresholds[level - 1], prior: thresholds[previous - 1] };
  }
  const safe = (text) => String(text).replace(/[<>&"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  let districtBoard;
  function dispose() {
    cancelAnimationFrame(frame);
    districtBoard?.dispose();
    districtBoard = null;
  }
  function render(el, state, report, skin, animate = false, speed = 1, districtView = null) {
    dispose();
    if (districtView && window.Districts) {
      try {
        districtBoard = window.Districts.render(el, state, report, {
          animate, speed, view: districtView, progression, stages, skin,
        });
        return;
      } catch (error) {
        console.warn('Districts is unavailable. Using the classic map.', error);
      }
    }
    const me = state.companies.find((c) => c.isPlayer);
    const co = [me, ...state.companies.filter((c) => c !== me)];
    const events = animate || state.playback ? report?.events || [] : state.events.active.map((a) => a.id);
    const routes = report?.routes && co.map((c, i) => report.routes[i ? c.id : 'station']);
    const flows = routes?.every(Boolean) ? routes : null;
    const group = flows ? Math.max(1, Math.ceil(flows.reduce((n, x) => n + x.in + x.out, 0) / 39)) : 1;
    const level = stage(me);
    const area = state.industry.tag === 'physical' ? 'Market Square' : 'Software Park';
    el.innerHTML = `<div class="mapTitle"><b>${area}</b><span>${safe(me.name)} · ${stages[level]}</span><button type="button" id="expand">Full map</button></div>
  <svg id="town" role="group" viewBox="0 0 820 640" aria-label="Marketfit. Customers move between your company, five rivals and the station. The station represents the open market.">
<defs>
<linearGradient id="grass" x2="0" y2="1"><stop stop-color="#b5d47f"/><stop offset="1" stop-color="#91c587"/></linearGradient>
<linearGradient id="pool" x2=".3" y2="1"><stop stop-color="#4eb1ad"/><stop offset="1" stop-color="#93e3d1"/></linearGradient>
<linearGradient id="glass" x2=".45" y2="1"><stop stop-color="#234655"/><stop offset="1" stop-color="#46717a"/></linearGradient>
<pattern id="tiles" x="0" y="0" width="34" height="24" patternUnits="userSpaceOnUse"><path d="M0 0h34M0 12h34M0 0v12m17 0v12" stroke="#c5a678" opacity=".38" fill="none" stroke-width="1.4"/></pattern>
<pattern id="water" width="67" height="56" patternUnits="userSpaceOnUse"><path d="M8 8h21m11 22h15" stroke="white" stroke-width="4" opacity=".5" stroke-linecap="round"/></pattern>
<clipPath id="district"><rect width="820" height="640"/></clipPath>
</defs><g clip-path="url(#district)">
<g id="bg"></g><g id="roads"></g><g id="lots"></g><g id="lanes"></g><g id="crowd"></g><g id="signs"></g></g>
</svg>
  <div class="key">${flows ? `<span><i style="color:#77efd8">●</i> In &nbsp; <i style="color:#ff977f">◆</i> Out · ~${group} per walker</span><div><button id="stop">Pause</button> <button id="play">↻ Replay</button></div>` : '<span>Choose a company to inspect it</span><b>6 companies</b>'}</div>
  <div class="inspect" id="inspection" aria-live="polite"></div>`;
    const $ = (id) => el.querySelector('#' + id);
    const names = co.map((c) => safe(c.name.length > 11 ? c.name.slice(0, 10) + '…' : c.name));
    const software = state.industry.tag === 'software';
    $('expand').onclick = () => {
      const expanded = el.classList.toggle('fullmap');
      $('expand').textContent = expanded ? 'Close map' : 'Full map';
      if (expanded) $('expand').focus();
    };
    el.onkeydown = (e) => {
      if (e.key === 'Escape' && el.classList.contains('fullmap')) $('expand').click();
    };
    const N = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
    const G = (x, y, body, k = 1) =>
      '<g transform="translate(' + x + ' ' + y + ') scale(' + k + ')">' + body + '</g>';
    const R = (x, y, w, h, r, fill, more = '') =>
      '<rect x="' +
      x +
      '" y="' +
      y +
      '" width="' +
      w +
      '" height="' +
      h +
      '" rx="' +
      r +
      '" fill="' +
      fill +
      '" ' +
      more +
      '/>';
    const E = (x, y, w, h, fill) =>
      '<ellipse cx="' + x + '" cy="' + y + '" rx="' + w + '" ry="' + h + '" fill="' + fill + '"/>';
    const P = (d, c, s = 'none', w = 1) =>
      '<path d="' +
      d +
      '" fill="' +
      c +
      '" stroke="' +
      s +
      '" stroke-width="' +
      w +
      '" stroke-linejoin="round" stroke-linecap="round"/>';
    const T = (x, y, t, c, z) =>
      '<text x="' +
      x +
      '" y="' +
      y +
      '" font-weight="850" font-size="' +
      z +
      '" text-anchor="middle" fill="' +
      c +
      '">' +
      t +
      '</text>';
    const ink = '#163933',
      white = '#fff9dd',
      shade = '#22523933';
    let seed = 27;
    function rand() {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const tree = (x, y, k = 1, t = 0) => {
      const [a, b, c] = [
        ['#368e61', '#57b477', '#95ce78'],
        ['#427e5c', '#719e52', '#a4c551'],
        ['#c76547', '#ed9052', '#ffc167'],
        ['#1d7661', '#30a37e', '#70ce8d'],
      ][t];
      return G(
        x,
        y,
        E(7, 0, 21, 8, shade) +
          R(-4, -30, 8, 31, 2, '#775333') +
          E(0, -30, 20, 24, a) +
          E(-3, -37, 18, 21, b) +
          E(-8, -43, 11, 12, c) +
          E(2, -46, 8, 7, b) +
          E(-13, -42, 3, 3, '#fff9ba66'),
        k
      );
    };
    const bush = (x, y, k = 1) =>
      G(
        x,
        y,
        E(3, 2, 21, 7, shade) +
          R(-19, -13, 38, 17, 8, '#327d57') +
          R(-20, -18, 36, 15, 7, '#62ac5c') +
          E(-12, -15, 6, 3, '#9cc969') +
          E(3, -10, 3, 3, '#ffdb7c') +
          E(12, -12, 3, 3, '#fff7c0'),
        k
      );
    const lamp = (x, y) =>
      G(
        x,
        y,
        E(4, 0, 9, 4, shade) +
          R(-3, -36, 6, 37, 2, '#335a4b') +
          R(-7, -42, 14, 16, 4, ink) +
          R(-5, -40, 10, 11, 3, '#fff9bd') +
          P('M-8 -42H8L0 -49Z', ink)
      );
    const bench = (x, y) =>
      G(
        x,
        y,
        R(-20, -3, 49, 10, 5, shade) +
          R(-17, -11, 5, 15, 1, ink) +
          R(17, -11, 5, 15, 1, ink) +
          R(-23, -21, 45, 13, 2, '#a55333') +
          R(-23, -21, 45, 9, 2, '#e3934f') +
          R(-23, -11, 49, 10, 2, '#ae5c36') +
          R(-23, -12, 49, 7, 2, '#ffc067')
      );
    const sea = 'M-20 32Q80 63 217 41T529 26T850 65V-12H-20Z M517 675Q539 589 640 571T832 480V690Z';
    $('bg').innerHTML =
      R(0, 0, 820, 640, 0, 'url(#grass)') +
      N(460, (i) => E(rand() * 820, rand() * 640, 2 + rand() * 4, 1.8, i % 2 ? '#6ba26666' : '#edee9988')) +
      P(sea, 'url(#pool)', '#ffe6a6', 18) +
      P(sea, 'url(#water)', '#e2fff1', 5) +
      N(15, (i) =>
        tree(i * 60 - 5, 68 + Math.sin(i * 0.55) * 15, 1.2 + rand() * 0.45, [3, 0, 1, 3, 0, 0, 2][i % 7])
      ) +
      N(8, (i) => tree(i * 40 - 10, 106 + Math.cos(i) * 8, 0.7 + rand() * 0.64, i % 4)) +
      N(8, (i) => tree(557 + i * 40, 120 + Math.cos(i) * 8, 0.7 + rand() * 0.64, i % 4));
    const points = [
      [410, 538],
      [115, 236],
      [128, 440],
      [684, 235],
      [693, 445],
      [213, 584],
    ];
    const streets = [
      'M410 553V455 Q280 354 410 233V180',
      'M115 233 Q241 305 410 270 Q540 303 685 235',
      'M128 439 Q336 459 410 402 Q535 460 695 445',
      'M213 580 Q259 447 355 408',
      'M410 455 Q540 354 410 233',
      'M410 565V668',
      'M-15 257 Q70 262 115 233 M685 235 Q795 280 850 207 M-30 421 Q27 458 128 439 M695 445Q778 445 850 403',
    ];
    const ways = streets.join(' ');
    $('roads').innerHTML =
      P(ways, 'none', '#75ac75', 104) +
      P(ways, 'none', '#fff2c7', 96) +
      P(ways, 'none', '#efd3a4', 83) +
      P(ways, 'none', 'url(#tiles)', 83) +
      E(410, 342, 143, 104, '#edd1a2') +
      E(410, 342, 143, 104, 'url(#tiles)') +
      E(410, 350, 53, 34, '#9d745952') +
      E(410, 342, 54, 35, '#af8b66') +
      E(410, 336, 55, 34, '#fff4cb') +
      E(410, 336, 47, 28, '#318f9e') +
      E(410, 340, 44, 23, 'url(#pool)') +
      E(410, 341, 28, 12, '#c5faed') +
      E(410, 340, 25, 10, '#6ac9c2') +
      R(403, 302, 14, 42, 5, '#f5d59c') +
      E(410, 316, 24, 12, '#dfb477') +
      E(410, 311, 24, 11, '#fff7d2') +
      E(410, 310, 18, 7, '#5ac8c8') +
      P('M407 310Q404 284 395 296M413 309Q417 281 426 298M410 310V285', 'none', '#ebffff', 4) +
      E(412, 278, 3, 4, '#ebffff');
    const off = 'url(#glass)';
    function shop(x, y, id, k) {
      let [a, b, c] = [
        ['#ce4125', '#fa623f', '#ff9162', 'Player'],
        ['#b8512c', '#f58240', '#ffb259', 'Hypeloop'],
        ['#5a4f98', '#897ad6', '#b7a5f2', 'Craftline'],
        ['#367c4b', '#71af50', '#b2d565', 'Cheapr'],
        ['#19615f', '#258884', '#50b8ae', 'Steadfast'],
        ['#af7126', '#efaf33', '#ffce5c', 'Middleway'],
      ][id];
      const level = stage(co[id]);
      if (id && co[id].color) b = co[id].color;
      if (!id && skin === 'ocean') [a, b, c] = ['#22558d', '#488fdf', '#84d6e1'];
      if (!id && skin === 'plum') [a, b, c] = ['#673880', '#b461b9', '#ec9ccd'];
      const h = id ? [0, 74, 94, 69, 94, 69][id] : 74 + 7 * level;
      let box =
        E(6, 1, 89, 20, shade) +
        R(-82, -30, 166, 42, 11, '#d2ac78') +
        R(-84, -37, 168, 44, 11, '#fff0c3') +
        P('M59 0L78 -16V-' + (h + 10) + 'L59 -' + h + 'Z', '#bd8d65') +
        R(-65, -h, 126, h, 3, '#ffedcc') +
        R(-65, -11, 126, 11, 2, a) +
        R(-56, -49, 33, 33, 2, off) +
        R(19, -49, 33, 33, 2, off) +
        R(-17, -49, 30, 49, 2, ink) +
        R(-14, -47, 24, 43, 1, off) +
        N(2, (i) =>
          G(
            -55 + i * 74,
            -47,
            P('M0 23L24 0H29L0 29Z', '#97dadc66') +
              R(14, 0, 3, 31, 0, white) +
              R(-4, 31, 38, 5, 1, '#fffaf0') +
              R(0, 32, 30, 6, 2, '#b56932') +
              N(4, (j) => E(3 + 7 * j, 31 - (j % 2) * 3, 6, 4, j % 2 ? '#6baa55' : '#4e9156'))
          )
        ) +
        R(3, -23, 3, 9, 1, '#ffdd75') +
        R(-18, -3, 32, 5, 2, '#c19a77') +
        R(-66, -59, 129, 18, 1, '#65270e33') +
        (software
          ? R(-68, -62, 134, 13, 4, b) + R(-63, -58, 121, 4, 2, c)
          : N(11, (i) =>
              G(
                -68 + i * 12,
                -62,
                P('M0 0h12l-3 13H-3Z', i % 2 ? white : b) + R(-3, 10, 12.2, 10, 4, i % 2 ? '#f5dbac' : a)
              )
            )) +
        R(-65, -h, 126, 6, 1, a);
      if (h > 79)
        box += N(5, (i) =>
          G(
            -57 + 24 * i,
            -h + 10,
            R(0, 0, 18, 18, 2, off) + P('M1 12L12 1H17L1 17Z', '#a4f0e988') + R(-1, 17, 20, 3, 0, b)
          )
        );
      box +=
        P('M-69 -' + h + 'h134l17 -16H-51Z', c) +
        R(-69, -h, 134, 8, 2, b) +
        P('M65 -' + h + 'l17 -16v8L65 -' + (h - 8) + 'Z', a);
      if (id === 0) {
        box +=
          G(
            0,
            102 - h,
            R(-50, -130, 99, 36, 9, a) +
              R(-50, -134, 99, 36, 9, white) +
              T(0, -108, stages[level].toUpperCase(), a, 19)
          ) + G(0, 102 - h, R(53, -141, 7, 33, 1, ink) + P('M60 -141l25 8 -25 9Z', '#ffe159'));
      } else if (id === 1 || id === 4) {
        box +=
          R(-41, -h - 29, 84, 24, 4, a) +
          R(-41, -h - 32, 84, 23, 5, c) +
          N(4, (i) => R(-35 + i * 19, -h - 28, 14, 15, 2, off)) +
          R(51, -h - 45, 4, 36, 1, ink) +
          P('M55 -' + (h + 45) + 'l23 7 -23 8Z', b);
      } else if (id === 3 || id === 5) {
        box +=
          P('M-68 -' + h + 'l24 -29h91l19 29Z', b) +
          P('M-44 -' + (h + 29) + 'l17 -10h90l-16 10Z', c) +
          P('M47 -' + (h + 29) + 'l16 -10 19 23 -16 16Z', a) +
          N(6, (i) => P('M' + (-32 + i * 14) + ' -' + (h + 26) + 'l' + (-8 + 3 * i) + ' 21', 'none', a, 2));
      } else
        box +=
          R(-39, -h - 34, 80, 26, 3, a) +
          R(-39, -h - 37, 80, 24, 3, c) +
          N(3, (i) => R(-33 + 24 * i, -h - 32, 19, 13, 2, b));
      if (!id) {
        const wing = (x, high) =>
          G(
            x,
            0,
            R(-19, -high, 38, high, 3, a) +
              R(-21, -high, 42, 6, 2, c) +
              N(Math.floor(high / 18) - 1, (i) => R(-14, -high + i * 17 + 10, 28, 10, 1, off))
          );
        if (level >= 2) box = wing(-80, level >= 4 ? 130 : 68) + (level >= 3 ? wing(89, 90) : '') + box;
        if (skin === 'ocean') {
          box +=
            P('M-64 -36 Q-49 -67 -27 -36 M17 -36 Q34 -67 59 -36', 'none', c, 5) +
            N(3, (i) => E(-46 + i * 44, -67, 4, 4, white));
        } else if (skin === 'plum') {
          box +=
            P('M-69 -50L-46 -67L-24 -50M12 -50L35 -67L59 -50', 'none', c, 6) +
            P('M-14 -41L-2 -52L10 -41L-2 -31Z', b);
        }
        if (me.ratings.q >= 5) box += G(-58, -107, E(0, 0, 17, 16, '#38566b') + T(0, 6, '</>', white, 14));
        if (me.ratings.s >= 5) box += G(-82, -17, R(-19, -21, 38, 30, 6, '#0a8567') + T(0, 1, '+', white, 23));
        if (me.ratings.d >= 6) box += P('M-26 -5H25L36 8H-37Z', c);
        if (me.ratings.e >= 5)
          box += G(86, -20, R(-15, -20, 30, 32, 5, ink) + N(3, (i) => R(-10, -15 + i * 8, 19, 4, 2, '#83f2c9')));
        if (me.projects.length)
          box += G(
            102,
            0,
            P('M0 0V-124M-35 -118H28M-34 -118V-88', 'none', '#ffc13c', 7) + R(-42, -88, 18, 16, 2, ink)
          );
        if (me.distress) box += R(-68, -78, 134, 78, 5, '#18293877');
      } else if (level > 1) box += N(level - 1, (i) => E(-44 + 14 * i, -8, 5, 5, '#ffdc64'));
      return G(x, y, box, k);
    }
    const station = G(
      410,
      538,
      E(4, 36, 108, 20, shade) +
        R(-100, 0, 200, 48, 10, '#f8e5b5') +
        N(2, (i) => R(-84 + 146 * i, -9, 22, 54, 4, '#2b6457') + R(-82 + 146 * i, -10, 11, 49, 3, '#549072')) +
        R(-92, -9, 184, 42, 12, '#204e47') +
        R(-92, -14, 184, 42, 12, '#35776a') +
        T(0, 14, 'STATION', white, 23) +
        P('M-63 0v15m-6 -6 6 6 6 -6M64 15V0m-6 6 6 -6 6 6', 'none', white, 3)
    );
    const lots = [
      [410, 187],
      [115, 236],
      [128, 440],
      [684, 235],
      [693, 445],
      [213, 584],
    ];
    const garden = [
      [15, 195],
      [208, 197],
      [259, 154],
      [551, 173],
      [574, 196],
      [790, 201],
      [76, 377],
      [10, 366],
      [235, 389],
      [191, 361],
      [604, 389],
      [540, 392],
      [791, 361],
      [41, 566],
      [126, 555],
      [74, 612],
      [315, 572],
      [292, 620],
      [333, 542],
      [540, 562],
      [573, 531],
      [773, 527],
      [5, 615],
      [104, 533],
    ];
    const plants = [
      [29, 219],
      [65, 241],
      [180, 238],
      [233, 205],
      [275, 217],
      [307, 177],
      [492, 186],
      [554, 226],
      [615, 233],
      [766, 233],
      [805, 203],
      [55, 397],
      [219, 404],
      [271, 378],
      [579, 341],
      [626, 371],
      [787, 400],
      [55, 522],
      [137, 594],
      [308, 602],
      [318, 524],
      [519, 533],
      [575, 563],
      [730, 531],
      [685, 507],
    ];
    const fleetColor = skin === 'plum' ? '#be71cc' : skin === 'ocean' ? '#438ddd' : '#ffce5b';
    const pier =
      R(0, 589, 538, 51, 0, '#778e83') +
      N(19, (i) => R(30 * i, 612, 14, 5, 2, '#fff9de')) +
      '<g class="fleet">' +
      G(
        382,
        594,
        R(0, 0, 62, 38, 7, '#f5aa3f') +
          R(1, -4, 60, 33, 6, fleetColor) +
          R(6, 0, 49, 23, 4, off) +
          R(15, -2, 32, 27, 3, fleetColor) +
          R(23, 6, 17, 10, 3, white)
      ) +
      '</g>';
    const umbrella = (x, y, k = 1) =>
      G(
        x,
        y,
        E(9, 0, 32, 10, shade) +
          E(0, -5, 20, 10, '#bc7444') +
          E(0, -8, 20, 10, white) +
          R(-3, -40, 6, 36, 2, '#ae7042') +
          E(0, -28, 33, 16, '#e75f39') +
          N(4, (i) => {
            let v = i * 1.57;
            return P(
              'M0 -42L' +
                33 * Math.sin(v) +
                ' ' +
                (-28 + 16 * Math.cos(v)) +
                ' Q' +
                35 * Math.sin(v + 0.37) +
                ' ' +
                (-28 + 17 * Math.cos(v + 0.37)) +
                ' ' +
                33 * Math.sin(v + 0.78) +
                ' ' +
                (-28 + 16 * Math.cos(v + 0.78)) +
                'Z',
              white
            );
          }) +
          E(0, -41, 4, 3, '#ffa746'),
        k
      );
    $('lots').innerHTML =
      pier +
      garden.map(([x, y], i) => tree(x, y, 0.88 + rand() * 0.7, [0, 3, 1, 0, 2, 1][i % 6])).join('') +
      lots.map(([x, y], i) => shop(x, y, i, i ? 0.9 : 1.08)).join('') +
      plants.map(([x, y]) => bush(x, y, 0.65 + rand() * 0.6)).join('') +
      bench(257, 365) +
      bench(574, 374) +
      bench(636, 533) +
      umbrella(601, 541) +
      umbrella(663, 528, 0.8) +
      umbrella(47, 331, 0.8) +
      umbrella(749, 330) +
      station +
      [
        [243, 246],
        [572, 248],
        [261, 409],
        [564, 413],
        [327, 208],
        [500, 208],
        [319, 557],
        [503, 558],
        [53, 455],
        [762, 235],
        [50, 244],
        [758, 449],
      ]
        .map((p) => lamp(...p))
        .join('') +
      N(8, (i) =>
        G(
          561 + ((i * 119) % 232),
          592 + ((i * 17) % 53),
          E(0, 0, 12, 6, '#4eaaa3') +
            E(0, -5, 10, 6, white) +
            E(6, -11, 5, 6, white) +
            E(12, -10, 4, 2, '#ee8b3e') +
            E(8, -12, 1, 1, ink),
          i % 3 ? 0.72 : 1
        )
      );
    const label = (x, y, str, bg = ink, fg = white, w = Math.min(183, str.length * 12 + 24)) =>
      G(x, y, R(-w / 2, -15, w, 33, 12, '#123a3940') + R(-w / 2, -19, w, 33, 12, bg) + T(0, 5, str, fg, 20));
    $('signs').innerHTML =
      lots.map(([x, y], i) => (i ? label(x, y - [0, 115, 135, 115, 135, 115][i], names[i]) : '')).join('') +
      label(410, 24, me.price == null ? 'YOU' : 'YOU · $' + Number(me.price.toFixed(2)), ink, white, 163) +
      (me.mkt.spend && Sim.MESSAGES[me.mkt.message] ? label(232, 62, Sim.MESSAGES[me.mkt.message].name, '#ffe38d', ink) : '') +
      (report
        ? label(
            568,
            62,
            (report.kpis.dCustomers > 0 ? '+' : '') + Math.round(report.kpis.dCustomers).toLocaleString('en-US'),
            report.kpis.dCustomers > 0 ? '#096f5d' : '#b3422c',
            white,
            120
          )
        : '') +
      (me.distress ? label(411, 239, 'Low cash', '#f8c155', ink) : '') +
      lots
        .map(
          ([x, y], i) =>
            '<g role="button" tabindex="0" aria-label="Inspect ' +
            safe(co[i].name) +
            '" data-lot="' +
            i +
            '">' +
            R(x - 81, y - 118, 162, 130, 5, 'transparent') +
            '</g>'
        )
        .join('');
    $('town').classList.toggle('recession', events.includes('recession'));
    if (events.includes('privacy'))
      $('lots').innerHTML += N(4, (i) =>
        G(
          260 + i * 82,
          422,
          E(0, 0, 9, 9, ink) + R(-13, -36, 27, 22, 3, white) + T(0, -20, '!', ink, 18) + R(-1, -14, 3, 10, 0, ink)
        )
      );
    if (events.includes('costshock')) $('lots').innerHTML += label(634, 567, 'Costs +30%', '#ffd580', ink);
    const picks = el.querySelectorAll('[data-lot]');
    function select(i, details = false) {
      const c = co[i],
        f = flows?.[i],
        delta = f ? Math.round(f.in - f.out) : 0;
      const counts = f
        ? (i ? 'Won ' : 'New ') +
          Math.round(f.in) +
          (i ? ' · Lost ' : ' · Exited ') +
          Math.round(f.out) +
          ' · Net ' +
          (delta > 0 ? '+' : '') +
          delta
        : '';
      $('inspection').innerHTML =
        '<strong>' +
        safe(c.name) +
        '</strong> · ' +
        (c.price == null ? 'Price unavailable' : '$' + c.price.toFixed(2)) +
        ' · ' +
        ((state.playback ? c.history.at(-1).share : Sim.shareOf(state, c)) * 100).toFixed(1) +
        '% share' +
        (counts ? '<br>' + counts : '');
      if (details && f?.bySegment) {
        const lines = Object.entries(f.bySegment).map(
          ([s, v]) =>
            '<span>' + Sim.SEG_INFO[s].short + ' +' + Math.round(v.in) + ' / −' + Math.round(v.out) + '</span>'
        );
        $('inspection').innerHTML += '<small class="routeDetails">' + lines.join('') + '</small>';
      }
    }
    picks.forEach((b, i) => {
      b.onclick = () => select(i, true);
      b.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          select(i, true);
        }
      };
    });
    if (flows)
      select(flows.reduce((a, f, i) => (i && (!a || f.in + f.out > flows[a].in + flows[a].out) ? i : a), 0));
    else $('inspection').textContent = Sim.RULES[state.industry.id];
    // Two streets around the fountain. Route 0 links to the available market.
    const paths = [
      'M410 529 C425 481 494 431 494 353 S462 239 411 201',
      'M115 245 C164 287 340 309 411 201',
      'M128 448 C210 471 339 441 335 352 S359 238 411 201',
      'M684 245 C635 287 498 309 411 201',
      'M693 453 C582 462 489 447 495 352 S459 237 411 201',
      'M213 594 C233 513 333 449 331 352 S357 244 411 201',
    ];
    $('lanes').innerHTML = paths
      .map(
        (p, i) =>
          '<path d="' +
          p +
          '" id="lane' +
          i +
          '" fill="none" stroke="#936330" stroke-width="3" stroke-opacity=".32" stroke-linecap="round" stroke-dasharray="2 10"/>'
      )
      .join('');
    const tracks = (streetTracks ||= paths.map((_, i) => {
      const p = $('lane' + i),
        len = p.getTotalLength();
      return Array.from({ length: 321 }, (_, i) => p.getPointAtLength((i / 320) * len));
    }));
    const skins = ['#f6bc83', '#a76040', '#ffcda2', '#cf8655', '#885331'];
    const hats = ['#302e35', '#5c3828', '#452a29', '#cf763a', '#1b3541'];
    function person(id, inbound) {
      const skin = skins[id % 5],
        hair = hats[Math.floor(id / 2) % 5],
        jacket = inbound ? '#008573' : '#de5231',
        trim = inbound ? '#5ceaca' : '#ff9163';
      return (
        E(2, 1, 11, 4, '#603d263e') +
        '<g><path d="M-3 -6V0M3 -6V0" stroke="#263b41" stroke-linecap="round" stroke-width="4.7"/>' +
        R(-8, -16, 16, 11, 5, jacket, 'stroke="#263b41" stroke-width="1.4"') +
        R(-6, -15, 12, 5, 2, trim) +
        E(-8, -8, 2.7, 3, skin) +
        E(8, -8, 2.7, 3, skin) +
        (inbound ? E(0, -10, 3.7, 3.7, white) : P('M0 -14l4 4 -4 4 -4 -4Z', white)) +
        E(0, -21, 8.6, 8.6, hair) +
        E(1, -20, 7.4, 6.8, skin) +
        E(-1, -20, 1.15, 1.5, ink) +
        E(5, -20, 1.15, 1.5, ink) +
        E(0, -26, 8, 4, hair) +
        E(-6, -23, 3, 4, hair) +
        (id % 3 === 0 ? R(-9, -31, 16, 6, 3, id % 2 ? '#ffcb48' : trim) + R(-9, -27, 21, 3, 2, jacket) : '') +
        '</g>'
      );
    }
    if (!flows) {
      $('crowd').innerHTML = N(17, (i) => {
        const p = tracks[i % 6][Math.round(rand() * 290)];
        return G(p.x + rand() * 22, p.y, person(i, i % 3), 0.9);
      });
      return;
    }
    let actors = [],
      start = 0,
      paused = 0,
      elapsed = 0;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    function replay(play = true) {
      cancelAnimationFrame(frame);
      paused = 0;
      elapsed = 0;
      actors = [];
      seed = 279;
      let spots = 0;
      flows.forEach((f, j) => {
        for (let dir of ['in', 'out']) {
          const count = Math.round(f[dir] / group);
          for (let i = 0; i < count; i++) {
            const v = i / Math.max(1, count),
              enter = dir === 'in';
            actors.push({
              lane: j,
              enter,
              slot: enter ? spots++ : i,
              id: actors.length,
              delay: rand() * 0.36 + v * 1.65,
              span: 2.3 + rand() * 0.75 + (j === 0 || j === 5 ? 0.62 : 0),
              offset: (enter ? -1 : 1) * (8 + rand() * 17),
              bob: rand() * 6,
              dx: rand() * 8 - 4,
              dy: rand() * 8 - 4,
            });
          }
        }
      });
      $('crowd').innerHTML = actors.map((o) => '<g>' + person(o.id, o.enter) + '</g>').join('');
      actors.forEach((o, i) => {
        o.node = $('crowd').children[i];
        o.body = o.node.children[1];
        o.legs = o.body.firstElementChild;
      });
      start = performance.now();
      $('stop').textContent = 'Pause';
      $('stop').disabled = reduce.matches;
      if (reduce.matches || !play) {
        paint(3, true);
        $('stop').disabled = true;
      } else tick(start);
    }
    function paint(secs, still = false) {
      for (let a of actors) {
        const q = (secs - a.delay) / a.span;
        // Hold the last moment on the street, separated by direction.
        const t = Math.min(1, Math.max(0, q));
        const v = Math.min(1, t * 1.02);
        const p = Math.round(320 * (a.enter ? v : 1 - v)),
          track = tracks[a.lane],
          pt = track[p],
          p1 = track[Math.max(0, p - 3)],
          p2 = track[Math.min(320, p + 3)];
        const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
        let x = pt.x + Math.sin(angle) * a.offset + a.dx,
          y = pt.y - Math.cos(angle) * a.offset + a.dy;
        const slot = a.slot,
          cols = a.enter ? 9 : 5,
          row = Math.floor(slot / cols);
        const home = a.enter ? [410, 187] : points[a.lane];
        let tx = home[0] + ((slot % cols) % 2 ? -1 : 1) * Math.ceil((slot % cols) / 2) * 21 + (row % 2) * 9,
          ty = home[1] + 19 + row * 24;
        if (!a.enter && a.lane === 0) ty = 519 - row * 25;
        if (!a.enter && a.lane === 5) ty = 591 - row * 21;
        const settle = still ? 1 : Math.min(1, Math.max(0, (q - 0.76) / 0.24));
        x += (tx - x) * settle;
        y += (ty - y) * settle;
        const stride = still || q > 1 ? 0 : Math.sin(secs * 18 + a.bob);
        a.node.setAttribute(
          'transform',
          'translate(' + x + ' ' + y + ') scale(' + ((p2.x - p1.x) * (a.enter ? 1 : -1) < 0 ? -1 : 1) + ' 1)'
        );
        a.node.style.opacity = still ? 1 : Math.max(0, Math.min(q * 10, 1));
        a.body.setAttribute('transform', 'translate(0 ' + -2 * Math.abs(stride) + ') rotate(' + stride * 4 + ')');
        a.legs.setAttribute('d', 'M-3 -6L' + (-3 - stride * 2.7) + ' 0M3 -6L' + (3 + stride * 2.7) + ' 0');
      }
    }
    function tick(now) {
      if (!el.isConnected || !$('crowd')) return;
      elapsed = (now - start) / 1000;
      paint(elapsed * speed);
      if (elapsed * speed < 5.72) frame = requestAnimationFrame(tick);
      else $('stop').disabled = true;
    }
    $('stop').onclick = () => {
      if (paused) {
        start = performance.now() - elapsed * 1000;
        paused = 0;
        $('stop').textContent = 'Pause';
        tick(performance.now());
      } else {
        cancelAnimationFrame(frame);
        paused = 1;
        $('stop').textContent = 'Resume';
      }
    };
    $('play').onclick = replay;
    if (speed !== 1) $('play').parentElement.hidden = true;
    replay(animate);
  }
  return { render, dispose, stage, stages, progression, setSkin: (skin) => districtBoard?.setSkin(skin) };
})();
