// Read-only Practice board. The same projection and layout run in the browser and in Node tests.
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim'));
  else window.Districts = factory(window.Sim);
})(function (Sim) {
  'use strict';

  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
  const lerp = (a, b, f) => a + (b - a) * f;
  const mix = (a, b, f) => ({ x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f) });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const num = (n) => Math.round(n).toLocaleString('en-US');
  const ink = '#1c2442';
  const anchors = [
    [259, 739],
    [183, 195],
    [680, 256],
    [752, 786],
    [196, 1239],
    [680, 1290],
  ];

  // Slot zero is always the viewer. Reports and prices are keyed by the original seat.
  function snapshot(state, report) {
    const player = state.companies.find((c) => c.isPlayer);
    const ordered = [player, ...state.companies.filter((c) => c !== player)];
    // About 320 bots if the entire market adopts. Round to 25 buyers per step.
    const unit = Math.max(25, Math.round(state.industry.market / 320 / 25) * 25);
    const companies = ordered.map((c, slot) => {
      const last = c.history.at(-1);
      const customers = state.playback ? last.customers : Sim.totalCust(c);
      const before = report ? (c.history.at(-2)?.customers ?? customers) : customers;
      const route = report?.routes?.[slot ? c.id : 'station'];
      return {
        seat: c.id,
        name: c.name,
        customers,
        before,
        price: report?.scene?.prices?.[c.id] ?? c.price,
        share: state.playback ? last.share : Sim.shareOf(state, c),
        change: slot === 0 && report?.kpis ? report.kpis.dCustomers : customers - before,
        bots: Math.round(customers / unit),
        color: slot === 0 ? '#2256ee' : c.color,
        traffic: route && { in: route.in, out: route.out, bySegment: route.bySegment },
      };
    });
    return { companies, unit, round: Math.min(state.round, state.rounds), result: report?.round };
  }

  // Weighted Voronoi cells, inset from their shared edges to form streets.
  // Clamp the weights so a struggling company still has space for its sign.
  function layout(scene, wide) {
    const W = wide ? 1500 : 960,
      H = wide ? 960 : 1500;
    const style = anchors.map(([x, y], id) => (wide ? { x: y, y: x, id } : { x, y, id }));
    const counts = scene.companies.map((c) => c.customers);
    const mean = Math.max(1, counts.reduce((sum, n) => sum + n, 0) / counts.length);
    const weights = counts.map((v) => clamp(Math.log(Math.max(1, v) / mean) * 108000, -42000, 61000));
    const box = [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: H },
      { x: 0, y: H },
    ];
    function cut(poly, a, b, c) {
      let out = [];
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i],
          q = poly[(i + 1) % poly.length],
          l = p.x * a + p.y * b - c,
          r = q.x * a + q.y * b - c;
        if (l <= 0) out.push(p);
        if ((l > 0) !== (r > 0)) out.push(mix(p, q, l / (l - r)));
      }
      return out;
    }
    function district(a, inset) {
      const r = inset ? 18 : 0;
      let poly = box.map((p) => ({ x: p.x ? p.x - r : r, y: p.y ? p.y - r : r }));
      for (const b of style)
        if (a !== b) {
          const x = b.x - a.x,
            y = b.y - a.y;
          const end =
            (b.x * b.x + b.y * b.y - a.x * a.x - a.y * a.y + weights[a.id] - weights[b.id]) / 2 -
            inset * Math.hypot(x, y);
          poly = cut(poly, x, y, end);
        }
      return poly;
    }

    // Center the entire sign and building group within the block. Shrink only
    // when its padded rectangle would cross a sloped street.
    function office(shape, id) {
      let sx = 0,
        sy = 0,
        area = 0;
      for (let i = 0; i < shape.length; i++) {
        const a = shape[i],
          b = shape[(i + 1) % shape.length];
        const cross = a.x * b.y - b.x * a.y;
        sx += (a.x + b.x) * cross;
        sy += (a.y + b.y) * cross;
        area += cross;
      }
      const x = sx / (3 * area),
        y = sy / (3 * area);
      const top = id === 0 ? 211 : 189,
        bottom = 96,
        halfWidth = id === 0 ? 144 : 126;
      for (let size = 1; size > 0.35; size -= 0.04) {
        const center = { x, y };
        // At full size prefer an office close to the center, then try a lower position.
        for (let offset = 0; offset <= 60; offset += 5) {
          center.y = y + 7 + offset;
          if (
            [-1, 1].every((side) =>
              [-top, bottom].every((dy) =>
                inside(shape, { x: x + side * halfWidth * size, y: center.y + dy * size })
              )
            )
          )
            return { ...center, size };
        }
      }
      return { x, y, size: 0.35 };
    }
    const roads = [];
    const cells = style.map(({ id }) => {
      const block = district(style[id], 0),
        shape = district(style[id], 40);
      block.forEach((a, i) => {
        const b = block[(i + 1) % block.length];
        if ((a.x === b.x && (a.x === 0 || a.x === W)) || (a.y === b.y && (a.y === 0 || a.y === H))) return;
        if (roads.some((e) => dist(e.b, a) < 0.2 && dist(e.a, b) < 0.2)) return;
        roads.push({ a, b, len: dist(a, b) });
      });
      return { id, shape, ...office(shape, id) };
    });
    return { W, H, roads, cells };
  }

  function inside(poly, p, delta = 0) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length];
      if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < dist(a, b) * delta) return false;
    }
    return true;
  }
  function polyline(poly, rad) {
    const p = new Path2D();
    for (let i = 0; i < poly.length; i++) {
      const a = poly[(i + poly.length - 1) % poly.length],
        b = poly[i],
        c = poly[(i + 1) % poly.length];
      const l = dist(a, b),
        r = dist(c, b);
      const before = mix(b, a, Math.min(0.46, rad / (l || 1))),
        after = mix(b, c, Math.min(0.46, rad / (r || 1)));
      if (!i) p.moveTo(before.x, before.y);
      else p.lineTo(before.x, before.y);
      p.quadraticCurveTo(b.x, b.y, after.x, after.y);
    }
    p.closePath();
    return p;
  }

  // Deterministic sampling keeps tab switches and redraws independent of Sim's RNG.
  function randomSequence(seed) {
    return () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function residents(cell, count) {
    if (!count) return [];
    const rand = randomSequence(18473 + cell.id);
    const { shape, x, y, size } = cell;
    const xs = shape.map((p) => p.x),
      ys = shape.map((p) => p.y);
    const right = Math.max(...xs),
      bottom = Math.max(...ys);
    // Tighten spacing for dense districts. Reserve space for the office and label.
    let spots = [];
    for (let spacing = 1; spots.length < count && spacing > 0.1; spacing *= 0.9) {
      spots = [];
      for (let py = Math.min(...ys) + 36 * spacing; py < bottom; py += 52 * spacing) {
        for (let px = Math.min(...xs) + 29 * spacing; px < right; px += 41 * spacing) {
          const p = { x: px + (rand() - 0.5) * 10 * spacing, y: py + (rand() - 0.5) * 9 * spacing };
          if (!inside(shape, p, 30 * spacing + 5)) continue;
          const width = p.y < y - 80 * size ? (cell.id === 0 ? 136 : 117) : 104;
          if (
            Math.abs(p.x - x) < width * size + 18 * spacing &&
            p.y > y - (cell.id === 0 ? 198 : 176) * size - 20 * spacing &&
            p.y < y + 65 * size + 25 * spacing
          )
            continue;
          spots.push({ x: p.x, y: p.y + 14 * spacing, spacing });
        }
      }
    }
    if (spots.length < count) throw new Error('Insufficient district space');
    for (let n = spots.length - 1; n > 0; n--) {
      const j = Math.floor(rand() * (n + 1));
      [spots[n], spots[j]] = [spots[j], spots[n]];
    }
    return spots.slice(0, count);
  }

  function palette(color) {
    // Keep each rival's existing Market and Rivals tab color.
    const mixColor = (to, t) =>
      '#' +
      color
        .slice(1)
        .match(/../g)
        .map((hex) =>
          Math.round(lerp(parseInt(hex, 16), to, t))
            .toString(16)
            .padStart(2, '0')
        )
        .join('');
    return { c: color, pale: mixColor(255, 0.74), light: mixColor(255, 0.36), deep: mixColor(0, 0.31) };
  }

  function createPainter(canvas, scene, wide) {
    const { W, H, roads, cells } = layout(scene, wide);
    const onEdge = (p) => p.x === 0 || p.x === W || p.y === 0 || p.y === H;
    const rand = randomSequence(549);
    const citizen = () => ({
      k: rand() * 14,
      skin: Math.floor(rand() * 5),
      hair: Math.floor(rand() * 5),
      cap: rand() < 0.26,
      size: 0.92 + rand() * 0.16,
    });
    for (const c of cells) {
      const company = scene.companies[c.id];
      Object.assign(c, palette(company.color));
      c.path = polyline(c.shape, 92);
      const maxCount = Math.max(company.bots, Math.round(company.before / scene.unit));
      c.people = residents(c, maxCount).map((p) => ({ ...p, ...citizen() }));
    }
    const commuters = roads
      .filter((e) => e.len >= 165)
      .flatMap((e) =>
        Array.from({ length: Math.floor(e.len / 103) }, (_, i) => ({
          ...citizen(),
          e,
          f: ((i + 0.5) * 103) / e.len,
          speed: 35 + rand() * 12,
        }))
      );
    const ctx = canvas.getContext('2d');
    if (!ctx || !ctx.roundRect) throw new Error('Canvas drawing is unavailable');
    const layer = document.createElement('canvas');
    const backdrop = layer.getContext('2d');
    let g = ctx,
      pixelRatio = 1,
      t = 0;

    function rect(x, y, w, h, r, fill) {
      g.beginPath();
      g.roundRect(x, y, w, h, r);
      g.fillStyle = fill;
      g.fill();
    }
    function oval(x, y, w, h, color) {
      g.beginPath();
      g.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
      g.fillStyle = color;
      g.fill();
    }
    function polygon(points, color) {
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = color;
      g.fill();
    }
    function line(x, y, a, b, width, color) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(a, b);
      g.stroke();
    }
    function label(t, x, y, size, color, weight = 720) {
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = color;
      g.font = weight + ' ' + size + 'px system-ui, sans-serif';
      g.fillText(t, x, y);
    }
    function blend(x, y, x2, y2, ...colors) {
      const grad = g.createLinearGradient(x, y, x2, y2);
      colors.forEach((v, i) => grad.addColorStop(i / (colors.length - 1), v));
      return grad;
    }
    function shade(color, y, blur) {
      g.shadowColor = color;
      g.shadowOffsetY = y * pixelRatio;
      g.shadowBlur = blur * pixelRatio;
    }
    function streets() {
      g.fillStyle = '#fcfdff';
      g.fillRect(0, 0, W, H);
      g.lineCap = 'round';
      for (const road of roads) {
        const { a, b, len } = road;
        if (len < 26) continue;
        g.save();
        g.translate(a.x, a.y);
        g.rotate(Math.atan2(b.y - a.y, b.x - a.x));
        rect(0, -23, len, 46, 0, '#e5ebf7');
        oval(0, 0, 23, 23, '#e5ebf7');
        oval(len, 0, 23, 23, '#e5ebf7');
        if (len > 160) {
          for (let x = !onEdge(a) ? 97 : 12; x < len - 82; x += 42) line(x, 0, x + 16, 0, 4, '#fff');
          for (const x of [61, len - 61]) {
            if (onEdge(x === 61 ? a : b)) continue;
            for (let i = -2; i <= 2; i++) rect(x + i * 6.5, -18, 3.5, 36, 1, '#fff');
          }
        }
        g.restore();
      }
      for (const c of cells) {
        g.save();
        const { x, y, path, id, c: color } = c;
        g.save();
        g.translate(0, 9);
        shade('#25386157', 9, 18);
        g.fillStyle = blend(x - 200, y - 80, x + 200, y + 140, c.pale, color + 'bb', c.deep + 'bd');
        g.fill(path);
        g.restore();
        g.lineWidth = id === 0 ? 14 : 7;
        g.strokeStyle = id === 0 ? color : color + 'aa';
        g.stroke(path);
        g.fillStyle = blend(x - 160, y - 240, x + 100, y + 240, '#ffffff', c.pale, '#ffffff');
        g.fill(path);
        g.save();
        g.clip(path);
        g.fillStyle = id === 0 ? '#76b7ff30' : '#ffffff5a';
        g.fill(path);
        g.lineWidth = 32;
        g.strokeStyle = color + '20';
        g.stroke(path);
        g.lineWidth = 10;
        g.strokeStyle = '#ffffffde';
        g.stroke(path);
        g.translate(x, y);
        g.rotate(-0.15);
        for (let j = -300; j <= 300; j += 50) {
          line(j, -340, j, 340, 1.6, '#ffffff49');
          line(-340, j, 340, j, 1.6, '#ffffff49');
        }
        g.restore();
        g.restore();
      }
    }
    function logo(i, d) {
      g.save();
      if (i === 0) {
        g.rotate(-0.53);
        g.lineWidth = 3.8;
        g.strokeStyle = 'white';
        g.beginPath();
        g.ellipse(0, 0, 22, 8, 0, 0, 2 * Math.PI);
        g.stroke();
        oval(0, 0, 12.5, 12.5, 'white');
      } else if (i === 1) {
        g.lineWidth = 5;
        g.strokeStyle = 'white';
        g.beginPath();
        g.ellipse(0, 0, 13, 13, 0, 0, Math.PI * 2);
        g.stroke();
      } else if (i === 2) {
        for (let j = -1; j <= 1; j++) rect(-15, -j * 10 - 3.5, 30, 7, 3.5, 'white');
      } else if (i === 3) {
        polygon(
          [
            [0, -20],
            [16, 0],
            [0, 20],
            [-16, 0],
          ],
          'white'
        );
        polygon(
          [
            [0, -9],
            [7, 0],
            [0, 9],
            [-7, 0],
          ],
          d.c
        );
      } else if (i === 4) {
        for (let j = -2; j <= 2; j++) {
          const h = [6, 10, 15, 8, 5][j + 2];
          rect(j * 7 - 2.3, -h, 4.6, h * 2, 2.3, 'white');
        }
      } else
        for (let j = 0; j < 2; j++)
          polygon(
            [
              [-17, 1 + j * 13],
              [0, -11 + j * 13],
              [17, 1 + j * 13],
              [17, -7 + j * 13],
              [0, -19 + j * 13],
              [-17, -7 + j * 13],
            ],
            'white'
          );
      g.restore();
    }
    function building(c) {
      const { id, x, y, light, c: color, deep, pale } = c;
      const me = id === 0;
      g.save();
      g.translate(x, y);
      g.scale(c.size, c.size);
      const tier = scene.companies[id].level;
      const h = [58, 52, 50, 57, 48, 55][id] + tier * 9;
      const w = [93, 100, 111, 78, 114, 85][id];
      // Low campus plinth and rooftop wings
      g.save();
      shade('#1a315868', 13, 19);
      const base = new Path2D();
      base.moveTo(-93, 55);
      base.lineTo(-60, 17);
      base.lineTo(95, 17);
      base.lineTo(62, 55);
      base.closePath();
      g.lineJoin = 'round';
      g.lineWidth = 16;
      g.strokeStyle = '#fff';
      g.stroke(base);
      g.fillStyle = '#fff';
      g.fill(base);
      g.restore();
      function tower(l, b, width, height, core) {
        const r = l + width,
          top = b - height,
          dx = core ? 28 : 20,
          dy = core ? 19 : 14;
        const front = blend(l, top, r, b, '#fff', core ? '#f6fbff' : pale, '#ced9e8');
        rect(l, top, width, height, 4, front);
        polygon(
          [
            [r, top],
            [r + dx, top - dy],
            [r + dx, b - dy],
            [r, b],
          ],
          blend(r, top, r + dx, b, light, deep)
        );
        const levels = core ? Math.max(2, Math.floor(height / 21)) : 2;
        const pitch = (height - (core ? 19 : 6)) / levels;
        const glass = blend(l, top, r, b, light, color, deep);
        for (let row = 0; row < levels; row++) {
          const y0 = top + 6 + row * pitch,
            gh = pitch - 5;
          rect(l + 5, y0, width - 10, gh, 2, glass);
          for (let col = 1; col < (core ? 4 : 2); col++) {
            const xx = l + (width * col) / (core ? 4 : 2);
            line(xx, y0, xx, y0 + gh, 3, '#f9fbff');
          }
          polygon(
            [
              [r + 3, y0 - 2],
              [r + dx - 3, y0 - dy + 2],
              [r + dx - 3, y0 - dy + gh + 2],
              [r + 3, y0 + gh - 2],
            ],
            deep
          );
        }
        if (core) {
          rect(l + width / 2 - 11, b - 17, 22, 17, 1, deep);
          line(l + width / 2, b - 15, l + width / 2, b, 2, light);
          rect(l + width / 2 - 18, b - 21, 36, 6, 3, color);
        }
        polygon(
          [
            [l - 2, top - 1],
            [l + dx - 2, top - dy - 1],
            [r + dx + 2, top - dy - 1],
            [r + 2, top - 1],
          ],
          '#fff'
        );
        polygon(
          [
            [l + 5, top - 4],
            [l + dx + 1, top - dy + 2],
            [r + dx - 4, top - dy + 2],
            [r - 2, top - 4],
          ],
          blend(l, top, r, top, pale, light)
        );
        line(l, top, r, top, 4, 'white');
        line(r, top, r + dx, top - dy, 4, '#e8f0ff');
      }
      if (tier >= 1) tower(-85, 45, 52, [49, 38, 32, 41, 30, 52][id], false);
      if (tier >= 2) tower(26, 39, 44, [57, 33, 48, 55, 32, 36][id], false);
      tower(-w / 2 - 11, 55, w, h, true);
      const cy = 55 - h - 14,
        rad = me ? 34 : 28;
      g.translate(0, cy);
      g.save();
      shade(deep + '74', 6, 10);
      oval(0, 0, rad + 4, rad + 4, '#fff');
      g.restore();
      const jewel = g.createRadialGradient(-10, -18, 1, 1, 3, rad + 5);
      jewel.addColorStop(0, light);
      jewel.addColorStop(0.62, color);
      jewel.addColorStop(1, deep);
      oval(0, 0, rad, rad, jewel);
      logo(id, c);
      g.restore();
    }
    function nameplate(c, progress) {
      const me = c.id === 0,
        pt = scene.companies[c.id],
        big = me ? 33 : 31;

      g.save();
      g.translate(c.x, c.y);
      g.scale(c.size, c.size);
      const y = me ? -166 : -144;
      g.font = '800 ' + big + 'px system-ui,sans-serif';
      const suffix = me ? ' · You' : '';
      const letters = Array.from(pt.name);
      const limit = me ? 217 : 185;
      let text = pt.name + suffix;
      while (letters.length && g.measureText(text).width > limit) {
        letters.pop();
        text = letters.join('').trimEnd() + '…' + suffix;
      }
      const width = g.measureText(text).width + 34;
      g.save();
      shade('#273a6640', 6, 10);
      rect(
        -width / 2,
        y - 25,
        width,
        51,
        26,
        me ? blend(0, y - 25, 0, y + 26, '#518eff', '#1545d8') : '#fffffffa'
      );
      g.restore();
      label(text, 0, y, big, me ? 'white' : ink, 800);
      label(num(lerp(pt.before, pt.customers, progress)), 0, y + 47, 28, c.deep, 760);
      g.restore();
    }

    function actor(p, loc, id, walking, angle = 0, scale = 1) {
      const c = id < 0 ? '#718098' : cells[id].c,
        dark = id < 0 ? '#3b4662' : cells[id].deep;
      const tone = ['#ffbd87', '#d68960', '#a46445', '#ffcc9c', '#e9a26e'][p.skin];
      const hair = ['#263151', '#32293a', '#54334a', '#4c2c30', '#252337'][p.hair];
      const rate = walking ? 11 : 3,
        step = Math.sin(t * rate + p.k);
      const dir = Math.cos(angle) >= 0 ? 1 : -1,
        back = walking && Math.sin(angle) < -0.4;
      const ride = walking ? 1.3 * Math.abs(step) : 0.45 * step;
      g.save();
      g.translate(loc.x, loc.y);
      g.scale(p.size * dir * scale, p.size * scale);
      oval(0, 0, 12, 4, '#281d5326');
      g.lineCap = 'round';
      for (const side of [-1, 1]) {
        const s = walking ? side * step : 0;
        line(side * 4, -9 - ride, side * 4 + s * 4, -1.4 - Math.max(0, -s) * 3, 4.7, ink);
      }
      g.translate(0, -ride);
      const arm = (n) => {
        const shift = walking ? -n * step * 3.8 : 0;
        line(n * 6, -17, n * 8 + shift, -10, 4.8, dark);
        oval(n * 8 + shift, -9, 2.38, 2.6, tone);
      };
      arm(1);
      arm(-1);
      rect(-7.4, -21, 14.8, 15, 4, dark);
      rect(-7.4, -21, 14.8, 12, 4, c);
      if (back) rect(-5, -17, 10, 9, 2.4, '#2429497a');
      else if (id >= 0) rect(-1.8, -15, 3.6, 3.6, 1, '#fff');
      oval(0, -26, 10, 9.5, hair);
      if (!back) {
        oval(walking ? 2 : 0, -23.5, 8.5, 7.5, tone);
        const look = walking ? 3 : 0;
        oval(look - 3, -23, 1.15, 1.61, ink);
        oval(look + 3, -23, 1.15, 1.61, ink);
        oval(-2, -30, 7.3, 2.8, hair);
      }
      if (p.cap) {
        oval(0, -32, 10, 5, c);
        rect(-9, -32, walking ? 22 : 18, 4, 2, dark);
      } else if (p.hair === 1) oval(-3, -34, 4.4, 4, hair);
      g.restore();
    }

    // Draw the street network and buildings only when the camera changes.
    function prepare(camera) {
      const { x, y, z } = camera;
      const resolution = clamp(window.devicePixelRatio, 2, 3);
      const width = Math.round(canvas.clientWidth * resolution),
        height = Math.round(canvas.clientHeight * resolution);
      if (canvas.width !== width || layer.width !== width) canvas.width = layer.width = width;
      if (canvas.height !== height || layer.height !== height) canvas.height = layer.height = height;
      pixelRatio = (canvas.width / W) * z;
      g = backdrop;
      g.setTransform(
        pixelRatio,
        0,
        0,
        (canvas.height / H) * z,
        canvas.width * (0.5 - (x * z) / W),
        canvas.height * (0.5 - (y * z) / H)
      );
      streets();
      for (const c of cells) building(c.id === 0 && scene.hqColor ? { ...c, ...palette(scene.hqColor) } : c);
      ctx.setTransform(g.getTransform());
      g = ctx;
    }

    function paint(time, progress) {
      t = time;
      ctx.save();
      ctx.resetTransform();
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
      for (const p of commuters) {
        const { a, b, len } = p.e;
        const f = (p.f + (t * p.speed) / len) % 2;
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const loc = mix(a, b, 0.05 + 0.9 * (f < 1 ? f : 2 - f));
        const side = 10 * Math.tanh(Math.sin(f * Math.PI) * 8);
        loc.x -= Math.sin(angle) * side;
        loc.y += Math.cos(angle) * side;
        actor(p, loc, -1, true, f < 1 ? angle : angle + Math.PI, 0.84);
      }
      for (const c of cells) {
        const co = scene.companies[c.id];
        const n = Math.round(lerp(co.before, co.customers, progress) / scene.unit);
        for (let j = 0; j < n; j++) {
          const a = c.people[j];
          const phase = t * 0.75 + a.k,
            direction = Math.cos(phase);
          const loc = {
            x: a.x + Math.sin(phase) * 6 * a.spacing,
            y: a.y + Math.sin(phase * 1.65) * 4 * a.spacing,
          };
          actor(a, loc, c.id, Math.abs(direction) > 0.65, direction > 0 ? 0.22 : 2.82, a.spacing);
        }
        nameplate(c, progress);
      }
    }
    return { W, H, cells, prepare, paint };
  }

  function render(el, state, report, { animate, view, stage, stages, skin }) {
    const scene = snapshot(state, report);
    // A cosmetic changes the HQ, while the owners' colors on the map stay stable.
    scene.hqColor = skin === 'ocean' ? '#488fdf' : skin === 'plum' ? '#b461b9' : null;
    const { companies, unit } = scene;
    for (const co of companies) co.level = stage(state.companies.find((c) => c.id === co.seat));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    el.classList.add('districts');
    el.innerHTML = `
      <div class="district-head"><b>Month ${animate && report ? scene.result : scene.round}</b>
        <button type="button" data-action="jump">${animate ? 'Results' : 'Plan'} ↓</button>
        <button type="button" data-action="focus"></button>
        <button type="button" id="expand">Full map</button>
      </div>
      <canvas tabindex="0" aria-label="Six business districts. Choose a company below to inspect it. Use plus and minus to zoom and arrow keys to pan."></canvas>
      <div class="district-controls">
        <span>1 bot ≈ ${num(unit)} buyers <span class="district-gray">Gray bots are browsing</span></span>
        <button type="button" data-action="motion"></button>
        <button type="button" data-action="replay" ${report ? '' : 'hidden'}>Replay</button>
      </div>
      <div class="district-info">
        <select aria-label="Inspect company"></select>
        <div id="inspection" aria-live="polite"></div>
      </div>`;
    const canvas = el.querySelector('canvas');
    const selector = el.querySelector('select');
    const expand = el.querySelector('#expand');
    const focus = el.querySelector('[data-action="focus"]');
    const motion = el.querySelector('[data-action="motion"]');
    const replay = el.querySelector('[data-action="replay"]');
    const details = el.querySelector('#inspection');
    companies.forEach((c, i) => selector.add(new Option(c.name + ' · ' + stages[c.level], String(i))));
    const controller = new AbortController();
    const on = (node, type, fn) => node.addEventListener(type, fn, { signal: controller.signal });
    let painter, camera, frame, drag, observer, visibility;
    let running = !reduced.matches && !view.paused,
      visible = true;
    let elapsed = 0,
      lastTime = 0,
      progress = animate && running && report ? 0 : 1;
    let selected = view.selected ?? 0;
    function inspect(i) {
      view.selected = selected = i;
      selector.value = String(i);
      const co = companies[i];
      selector.style.borderLeftColor = co.color;
      const delta = Math.round(co.change);
      const change = report ? ' (' + (delta > 0 ? '+' : '') + num(delta) + ')' : '';
      details.textContent = num(co.customers) + ' buyers' + change;
      const more = document.createElement('span');
      more.textContent = (co.share * 100).toFixed(1) + '% share · $' + co.price.toFixed(2);
      selector.title = co.name + ' · ' + stages[co.level];
      details.append(more);
      if (co.traffic) {
        const traffic = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent =
          (i ? 'Won ' : 'New ') + num(co.traffic.in) + (i ? ' · Lost ' : ' · Exited ') + num(co.traffic.out);
        traffic.append(summary);
        const caption = document.createElement('span');
        caption.textContent = i ? 'Customers exchanged with you' : 'First-time buyers and market exits';
        traffic.append(caption);
        for (const [segment, flow] of Object.entries(co.traffic.bySegment || {})) {
          const row = document.createElement('span');
          row.textContent = Sim.SEG_INFO[segment].short + ' +' + num(flow.in) + ' / −' + num(flow.out);
          traffic.append(row);
        }
        details.append(traffic);
      }
    }
    function draw() {
      painter?.paint(elapsed, progress);
    }
    function updateCamera(x, y, z) {
      const { W, H } = painter;
      const m = W / 2 / z,
        n = H / 2 / z;
      camera = { x: clamp(x, m, W - m), y: clamp(y, n, H - n), z };
      view.camera = { ...camera, wide: W > H };
      focus.textContent = z > 1 ? 'Market' : 'My HQ';
      painter.prepare(camera);
      draw();
    }
    function resize() {
      if (controller.signal.aborted || !canvas.clientWidth || !canvas.clientHeight) return;
      const wide = canvas.clientWidth > canvas.clientHeight;
      if (!painter || wide !== (painter.W > painter.H)) painter = createPainter(canvas, scene, wide);
      const prev = view.camera;
      if (prev && prev.wide === wide) updateCamera(prev.x, prev.y, prev.z);
      else updateCamera(painter.W / 2, painter.H / 2, 1);
    }
    function zoomTo(i) {
      const c = painter.cells[i];
      inspect(i);
      updateCamera(c.x, c.y, 1.68);
    }
    function market() {
      updateCamera(painter.W / 2, painter.H / 2, 1);
    }
    function toggleFull() {
      const open = el.classList.toggle('fullmap');
      expand.textContent = open ? 'Close map' : 'Full map';
      expand.focus({ preventScroll: true });
      if (open) view.camera = null;
      resize();
    }

    // Animation only reads the monthly snapshots. No decisions or timers in Sim are touched.
    function tick(now) {
      if (controller.signal.aborted) return;
      if (!el.isConnected) return dispose();
      if (now - lastTime >= 32) {
        const dt = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0;
        lastTime = now;
        elapsed += dt;
        progress = Math.min(1, progress + dt / 1.6);
        draw();
      }
      frame = requestAnimationFrame(tick);
    }
    function playback() {
      cancelAnimationFrame(frame);
      lastTime = 0;
      motion.textContent = running ? 'Pause' : 'Play';
      replay.hidden = !report || (reduced.matches && !running);
      if (!controller.signal.aborted && running && visible && !document.hidden && painter)
        frame = requestAnimationFrame(tick);
    }
    function dispose() {
      cancelAnimationFrame(frame);
      controller.abort();
      observer?.disconnect();
      visibility?.disconnect();
      el.classList.remove('districts', 'fullmap');
    }
    try {
      inspect(selected);
      resize();
      on(selector, 'change', () => {
        const i = Number(selector.value);
        if (camera.z > 1) zoomTo(i);
        else inspect(i);
      });
      on(focus, 'click', () => (camera.z > 1 ? market() : zoomTo(0)));
      on(expand, 'click', toggleFull);
      on(motion, 'click', () => {
        running = !running;
        view.paused = !running;
        playback();
      });
      on(replay, 'click', () => {
        progress = 0;
        running = true;
        view.paused = false;
        playback();
      });
      function motionPreference() {
        running = !reduced.matches && !view.paused;
        progress = 1;
        draw();
        playback();
      }
      on(reduced, 'change', motionPreference);
      on(document, 'visibilitychange', playback);
      on(el, 'keydown', (e) => {
        if (e.key === 'Escape' && el.classList.contains('fullmap')) return toggleFull();
        if (e.target !== canvas) return;
        const { x, y, z } = camera;
        switch (e.key) {
          case '+':
          case '=':
            updateCamera(x, y, Math.min(3, z * 1.4));
            break;
          case '-':
            updateCamera(x, y, Math.max(1, z / 1.4));
            break;
          case 'ArrowLeft':
            updateCamera(x - 120 / z, y, z);
            break;
          case 'ArrowRight':
            updateCamera(x + 120 / z, y, z);
            break;
          case 'ArrowUp':
            updateCamera(x, y - 120 / z, z);
            break;
          case 'ArrowDown':
            updateCamera(x, y + 120 / z, z);
            break;
          default:
            return;
        }
        e.preventDefault();
      });
      function point(e) {
        const r = canvas.getBoundingClientRect();
        return {
          x: ((e.clientX - r.left) * painter.W) / r.width,
          y: ((e.clientY - r.top) * painter.H) / r.height,
        };
      }
      on(canvas, 'pointerdown', (e) => {
        if (!e.isPrimary || e.button !== 0) return;
        canvas.setPointerCapture(e.pointerId);
        drag = { start: point(e), camera, moved: false };
      });
      on(canvas, 'pointermove', (e) => {
        if (!drag || !e.isPrimary) return;
        const p = point(e),
          {
            start,
            camera: { x, y, z },
          } = drag;
        if (dist(start, p) > 14) drag.moved = true;
        if (drag.moved && z > 1) updateCamera(x + (start.x - p.x) / z, y + (start.y - p.y) / z, z);
      });
      on(canvas, 'lostpointercapture', () => {
        drag = null;
      });
      on(canvas, 'pointerup', (e) => {
        if (!drag || !e.isPrimary || drag.moved) return;
        const p = point(e);
        const q = {
          x: camera.x + (p.x - painter.W / 2) / camera.z,
          y: camera.y + (p.y - painter.H / 2) / camera.z,
        };
        const target = painter.cells.find((c) => inside(c.shape, q));
        if (target) {
          if (selected === target.id && camera.z > 1) market();
          else zoomTo(target.id);
        }
      });
      observer = new ResizeObserver(resize);
      observer.observe(canvas);
      visibility = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        playback();
      });
      visibility.observe(canvas);
      playback();
      return dispose;
    } catch (error) {
      dispose();
      throw error;
    }
  }

  return { render, snapshot, layout, residents };
});
