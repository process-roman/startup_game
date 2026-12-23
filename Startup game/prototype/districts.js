// Read-only district board. The same projection and layout run in the browser and in Node tests.
(function (factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./sim'), require('./district-traffic'));
  else if (window.DistrictTraffic) window.Districts = factory(window.Sim, window.DistrictTraffic);
})(function (Sim, Traffic) {
  'use strict';

  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
  const lerp = (a, b, f) => a + (b - a) * f;
  const smooth = (p) => p * p * (3 - 2 * p);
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
  function snapshot(state, report, reports = []) {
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
        price: report?.scene?.prices?.[c.id] ?? (state.playback ? null : c.price),
        share: state.playback ? last.share : Sim.shareOf(state, c),
        change: slot === 0 && report?.kpis ? report.kpis.dCustomers : customers - before,
        bots: Math.round(customers / unit),
        color: slot === 0 ? '#2256ee' : c.color,
        traffic: route && { in: route.in, out: route.out, bySegment: route.bySegment },
      };
    });
    // Reconstruct the same cast on reload without adding visual state to saves.
    // An old save may have missing reports. Keep population changes in those
    // months local to each district instead of fabricating switch routes.
    const past = [];
    const through = Math.min(report?.round ?? 0, ...ordered.map((c) => c.history.length - 1));
    for (let month = 1; month < through; month++) {
      const recorded = reports.find((r) => r?.round === month);
      past.push(ordered.map((c, slot) => ({
        before: c.history[month - 1].customers,
        customers: c.history[month].customers,
        traffic: recorded?.routes?.[slot ? c.id : 'station'],
      })));
    }
    return { companies, past, unit, round: Math.min(state.round, state.rounds), result: report?.round };
  }

  // Weighted Voronoi cells, inset from their shared edges to form streets.
  // Clamp the weights so a struggling company still has space for its sign.
  function weights(companies, key) {
    const mean = Math.max(1, companies.reduce((sum, c) => sum + c[key], 0) / companies.length);
    return companies.map((c) => clamp(Math.log(Math.max(1, c[key]) / mean) * 108000, -30400, 45600));
  }

  function layout(scene, wide, progress = 1, portraitWidth = 960) {
    const W = wide ? 1500 : portraitWidth,
      H = wide ? 960 : 1500;
    // Short phones get wider lots. Keep the people, buildings and type
    // undistorted while fitting the map above the turn controls.
    const style = anchors.map(([x, y], id) => (wide ? { x: y, y: x, id } : { x: (x * W) / 960, y, id }));
    // Interpolate the weights, not polygon vertices. Streets can meet new
    // neighbors as districts change size, even halfway through a replay.
    const target = weights(scene.companies, 'customers');
    const before = progress < 1 ? weights(scene.companies, 'before') : target;
    const power = target.map((v, i) => lerp(before[i], v, progress));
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
            (b.x * b.x + b.y * b.y - a.x * a.x - a.y * a.y + power[a.id] - power[b.id]) / 2 -
            inset * Math.hypot(x, y);
          poly = cut(poly, x, y, end);
        }
      return poly;
    }

    // Reserve the sign, building and a path around them. Traffic.obstacle
    // adds shoulder/head clearance and the remaining 16 units keep people
    // off the curb even on the tightest lots.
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
      // Keep the type at a constant size, even on the smallest lot. Find the
      // vertical interval where both corners fit inside every sloping edge.
      function fit(size) {
        const extra = wide ? 0 : (W - 960) / 11;
        const half = 96 + ((id ? 38 : 52) + extra) * clamp((size - 0.65) / 0.35, 0, 1);
        const sign = -(id ? 80 : 91) * size - 76;
        let min = 0,
          max = H;
        for (let i = 0; i < shape.length; i++) {
          const a = shape[i],
            b = shape[(i + 1) % shape.length];
          const dx = b.x - a.x,
            dy = b.y - a.y;
          const bound = dy * (x - a.x) + Math.abs(dy) * (half + 17) + 16 * Math.hypot(dx, dy);
          if (dx > 0) min = Math.max(min, a.y + bound / dx - sign + 50);
          else if (dx < 0) max = Math.min(max, a.y + bound / dx - 66 * size - 22);
          else if (bound > 0) return null;
        }
        return min <= max ? { x, y: clamp(y + 12, min, max), size, half, sign } : null;
      }
      let best = fit(1);
      if (best) return best;
      let low = 0,
        high = 1;
      for (let n = 0; n < 10; n++) {
        const mid = (low + high) / 2,
          candidate = fit(mid);
        if (candidate) {
          best = candidate;
          low = mid;
        } else high = mid;
      }
      return best;
    }
    const roads = [];
    const cells = style.map(({ id }) => {
      const block = district(style[id], 0),
        shape = district(style[id], 40);
      block.forEach((a, i) => {
        const b = block[(i + 1) % block.length];
        if ((a.x === b.x && (a.x === 0 || a.x === W)) || (a.y === b.y && (a.y === 0 || a.y === H))) return;
        const shared = roads.find((e) => dist(e.b, a) < 0.01 && dist(e.a, b) < 0.01);
        if (shared) shared.lots.push(id);
        else roads.push({ a, b, len: dist(a, b), lots: [id] });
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

  function residents(cell, count, preferred = []) {
    if (!count) return [];
    const { shape } = cell,
      box = Traffic.obstacle(cell);
    const xs = shape.map((p) => p.x),
      ys = shape.map((p) => p.y);
    const left = Math.min(...xs),
      right = Math.max(...xs),
      top = Math.min(...ys),
      bottom = Math.max(...ys);
    // First reserve each returning customer's spot. Only displaced residents
    // and newcomers need new positions. A denser grid is a last resort.
    for (let spacing = 1; spacing > 0.09; spacing *= 0.9) {
      const rand = randomSequence(18473 + cell.id);
      const chosen = Array(count);
      const reserved = [];
      const valid = (p) => inside(shape, p, 31 * spacing + 6) && Traffic.outside(p, box);
      const apart = (a, b) => Math.abs(a.x - b.x) > 33 * spacing || Math.abs(a.y - b.y) > 44 * spacing;
      for (let i = 0; i < count; i++) {
        if (!preferred[i]) continue;
        const p = Traffic.center(preferred[i]);
        if (valid(p) && reserved.every((q) => apart(p, q))) {
          reserved.push(p);
          chosen[i] = p;
        }
      }
      const spots = [];
      if (reserved.length < count) {
        for (let py = top + 40 * spacing; py < bottom; py += 54 * spacing) {
          for (let px = left + 38 * spacing; px < right; px += 43 * spacing) {
            const p = { x: px + (rand() - 0.5) * 9 * spacing, y: py + (rand() - 0.5) * 8 * spacing };
            if (valid(p) && reserved.every((q) => apart(p, q))) spots.push(p);
          }
        }
      }
      if (spots.length + reserved.length < count) continue;
      for (let i = 0; i < count; i++) {
        if (chosen[i]) continue;
        const want = preferred[i] && Traffic.center(preferred[i]);
        let j = Math.floor(rand() * spots.length);
        if (want)
          for (let k = 0; k < spots.length; k++) if (dist(want, spots[k]) < dist(want, spots[j])) j = k;
        chosen[i] = spots.splice(j, 1)[0];
      }
      return chosen.map((p) => ({ x: p.x, y: p.y + 14 * spacing, spacing }));
    }
    throw new Error('Insufficient district space');
  }

  function planMovement(scene, wide, width = 960) {
    const mapAt = (companies, phase = 1) => layout({ companies }, wide, phase, width);
    return Traffic.build(scene, mapAt, residents);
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

  function createPainter(canvas, scene, wide, width) {
    const plan = planMovement(scene, wide, width);
    const { finish: final } = plan;
    const { W, H } = final;
    let { roads, cells } = final;
    let phase;
    const onEdge = (p) => p.x === 0 || p.x === W || p.y === 0 || p.y === H;
    const cast = new Map();
    function citizen(id) {
      if (!cast.has(id)) {
        const rand = randomSequence(Math.imul(id + 1, 2654435761));
        cast.set(id, {
          k: rand() * 14,
          skin: Math.floor(rand() * 5),
          hair: Math.floor(rand() * 5),
          cap: rand() < 0.26,
          size: 0.92 + rand() * 0.16,
        });
      }
      return cast.get(id);
    }
    const colors = scene.companies.map((c) => palette(c.color));
    const commuters = Array.from({ length: 48 }, (_, i) => ({
      ...citizen(-i - 1),
      speed: 35 + ((i * 7) % 12),
    }));

    function reshape(progress) {
      phase = progress;
      const world = plan.worldAt(progress);
      ({ roads, cells } = world);
      for (const c of cells) {
        Object.assign(c, colors[c.id]);
        c.path = polyline(c.shape, 92);
      }
    }
    const ctx = canvas.getContext('2d');
    if (!ctx || !ctx.roundRect) throw new Error('Canvas drawing is unavailable');
    const layer = document.createElement('canvas');
    const backdrop = layer.getContext('2d');
    let g = ctx,
      pixelRatio = 1,
      textSize = 34,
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
      const tier = phase < 0.5 ? scene.companies[id].previousLevel : scene.companies[id].level;
      // All five silhouettes fit the same reserved lot, below the customer count.
      const h = [42, 66, 85, 73, 94][tier] - (me ? 0 : (id % 3) * 3);
      const w = [90, 98, 74, 60, 48][tier];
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
      if (tier === 0) {
        // Roll-up door and pitched roof.
        const top = 55 - h;
        polygon(
          [
            [-58, top],
            [-11, top - 27],
            [36, top],
            [36, 55],
            [-58, 55],
          ],
          '#fff'
        );
        polygon(
          [
            [36, top],
            [65, top - 19],
            [65, 36],
            [36, 55],
          ],
          deep
        );
        polygon(
          [
            [-11, top - 27],
            [18, top - 46],
            [70, top - 19],
            [40, top + 3],
          ],
          light
        );
        line(-62, top, -11, top - 27, 8, color);
        line(-11, top - 27, 40, top, 8, color);
        rect(-48, top + 8, 74, h - 8, 3, deep);
        for (let j = 1; j <= 3; j++) line(-46, 55 - j * 7, 24, 55 - j * 7, 3, light);
      } else {
        if (tier === 2) tower(-84, 42, 54, 44, false);
        if (tier === 3) {
          tower(-92, 42, 52, 65, false);
          tower(24, 34, 49, 72, false);
          rect(-55, -2, 110, 17, 3, deep);
          rect(-55, 0, 110, 8, 2, light);
        }
        if (tier === 4) {
          tower(-78, 42, 126, 36, false);
          tower(-60, 46, 88, 57, false);
        }
        tower(-w / 2 - 11, 55, w, h, true);
      }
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
        big = me ? textSize + 2 : textSize;

      g.save();
      g.translate(c.x, c.y);
      const y = c.sign;
      g.font = '800 ' + big + 'px system-ui,sans-serif';
      const suffix = me ? ' · You' : '';
      const letters = Array.from(pt.name);
      const limit = 2 * c.half - 30;
      let text = pt.name + suffix;
      while (letters.length && g.measureText(text).width > limit) {
        letters.pop();
        text = letters.join('').trimEnd() + '…' + suffix;
      }
      if (!letters.length && me) text = 'You';
      const width = g.measureText(text).width + 30;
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
      label(num(lerp(pt.before, pt.customers, progress)), 0, y + 48, textSize - 4, c.deep, 760);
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

    // Reuse the backdrop until the camera, viewport or boundary weights change.
    function prepare(camera, progress) {
      if (phase !== progress) reshape(progress);
      const { x, y, z } = camera;
      const resolution = clamp(window.devicePixelRatio, 2, 3);
      const width = Math.round(canvas.clientWidth * resolution),
        height = Math.round(canvas.clientHeight * resolution);
      textSize = clamp(Math.round((10 * W) / canvas.clientWidth), 34, 40);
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

    function paint(time, timeFraction, camera, detail) {
      const shape = Traffic.boundaryPhase(timeFraction);
      const progress = smooth(clamp((timeFraction - 0.07) / 0.74, 0, 1));
      if (shape !== phase) prepare(camera, shape);
      t = time;
      ctx.save();
      ctx.resetTransform();
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
      let next = 0;
      for (const { a, b, len } of roads) {
        if (len < 165) continue;
        const count = Math.floor(len / 103);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        for (let i = 0; i < count; i++) {
          const index = next++;
          if (index % detail) continue;
          const p = commuters[index % commuters.length];
          const f = ((i + 0.5) / count + (t * p.speed) / len) % 2;
          const loc = mix(a, b, 0.05 + 0.9 * (f < 1 ? f : 2 - f));
          const side = 10 * Math.tanh(Math.sin(f * Math.PI) * 8);
          loc.x -= Math.sin(angle) * side;
          loc.y += Math.cos(angle) * side;
          actor(p, loc, -1, true, f < 1 ? angle : angle + Math.PI, 0.84);
        }
      }
      const walkers = [];
      for (const p of Traffic.frame(plan, timeFraction, inside, cells)) {
        if (p.at) {
          walkers.push(p);
          continue;
        }
        const a = citizen(p.id);
        const { spacing, x, y } = p.spot;
        const swing = t * 0.75 + a.k;
        const direction = Math.cos(swing);
        const loc = { x: x + Math.sin(swing) * 6 * spacing, y: y + Math.sin(swing * 1.65) * 4 * spacing };
        if (p.opacity != null) g.globalAlpha = p.opacity;
        actor(a, loc, p.owner, Math.abs(direction) > 0.65, direction > 0 ? 0.22 : 2.82, spacing);
        g.globalAlpha = 1;
      }
      for (const p of walkers) {
        const { at, owner, to } = p;
        const accent = to < 0 ? '#637598' : cells[to].c;
        const pulse = Math.min(1, p.p * 9, (1 - p.p) * 9);
        // A white outline and fading footprints pick crossings out from the
        // ambient gray shoppers. The shirt changes only at the destination.
        g.save();
        for (const [j, point] of p.trail.entries()) {
          g.globalAlpha = pulse * (1 - j * 0.18);
          oval(point.x, point.y + 6, 8 - j, 8 - j, 'white');
          oval(point.x, point.y + 6, 6 - j, 6 - j, accent);
        }
        g.globalAlpha = 0.91 * pulse;
        oval(at.x, at.y, 33, 33, 'white');
        oval(at.x, at.y, 29, 29, accent);
        oval(at.x, at.y, 24, 24, '#f9fcff');
        g.restore();
        const size = 1 + 0.29 * pulse;
        actor(citizen(p.id), { x: at.x, y: at.y + 16 * size }, owner, true, at.angle, size);
        // The sign is relative to the player, independent of the shirt color.
        g.save();
        g.globalAlpha = pulse;
        const x = at.x + 22,
          y = at.y - 20;
        oval(x, y, 15, 15, 'white');
        oval(x, y, 12, 12, to === 0 ? '#067659' : '#b53828');
        line(x - 6, y, x + 6, y, 4, 'white');
        if (to === 0) line(x, y - 6, x, y + 6, 4, 'white');
        g.restore();
      }
      for (const c of cells) nameplate(c, progress);
    }
    return {
      W,
      H,
      duration: plan.duration,
      get cells() {
        return cells;
      },
      prepare,
      paint,
    };
  }

  // Keep the same point in the world under the fingers (or mouse) as
  // the gesture moves and changes scale. All points are in map units.
  function transform(camera, world, start, end, factor) {
    const { W, H } = world;
    const z = clamp(camera.z * factor, 1, 3);
    return {
      x: camera.x + (start.x - W / 2) / camera.z - (end.x - W / 2) / z,
      y: camera.y + (start.y - H / 2) / camera.z - (end.y - H / 2) / z,
      z,
    };
  }

  function bindGestures(canvas, on, current, move, tap) {
    const pointers = new Map();
    let gesture;
    function local(e) {
      const r = canvas.getBoundingClientRect();
      const { W, H } = current().world;
      return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height };
    }
    function center() {
      const [a, b] = pointers.values();
      return b ? { ...mix(a, b, 0.5), distance: Math.max(1, dist(a, b)) } : { ...a, distance: 1 };
    }
    function begin(moved) {
      gesture = { origin: center(), camera: current().camera, moved };
    }
    on(canvas, 'pointerdown', (e) => {
      if (e.button !== 0 || pointers.size >= 2) return;
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, local(e));
      begin(pointers.size > 1);
    });
    on(canvas, 'pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, local(e));
      const end = center(),
        { camera, origin } = gesture;
      if (dist(origin, end) > 14) gesture.moved = true;
      if (gesture.moved && (pointers.size === 2 || camera.z > 1))
        move(transform(camera, current().world, origin, end, end.distance / origin.distance));
    });
    function release(e) {
      if (!pointers.delete(e.pointerId)) return;
      // Dropping a finger after a pinch must not jump or select a company.
      if (pointers.size) begin(true);
      else if (!gesture.moved && e.type === 'pointerup') tap(local(e));
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) on(canvas, type, release);
    // Leave single-finger page scrolling native in Market view.
    on(
      canvas,
      'touchmove',
      (e) => {
        if (e.cancelable && (e.touches.length > 1 || canvas.matches('.zoomed, .fullmap canvas')))
          e.preventDefault();
      },
      { passive: false }
    );
    on(
      canvas,
      'wheel',
      (e) => {
        const { world, camera } = current();
        if (
          !e.ctrlKey &&
          !canvas.closest('.fullmap') &&
          camera.z === 1 &&
          (e.deltaY >= 0 || canvas.getBoundingClientRect().top < 0)
        )
          return;
        if (e.cancelable) e.preventDefault();
        const pt = local(e);
        const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1);
        move(transform(camera, world, pt, pt, Math.exp(-delta * (e.ctrlKey ? 0.011 : 0.0025))));
      },
      { passive: false }
    );
  }

  function icon(path) {
    return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
  }

  // Compare gross flows before rounding. A win and a loss can cancel in the net change.
  function leadMovement(companies) {
    const totals = Traffic.totals(companies);
    const types = ['fresh', 'won', 'lost', 'exited'];
    const kind = types.reduce((a, b) => (totals[b] > totals[a] ? b : a));
    if (totals[kind] <= 0) return null;
    let slot = 0;
    const field = kind === 'won' ? 'in' : kind === 'lost' ? 'out' : null;
    if (field) {
      for (let i = 1; i < companies.length; i++) {
        const amount = companies[i].traffic?.[field] || 0;
        if (amount && (!slot || amount > companies[slot].traffic[field])) slot = i;
      }
    }
    return { kind, amount: totals[kind], slot };
  }

  const count = (n) => (n > 0 && n < 0.5 ? '&lt;1' : num(n));

  function movementButton(lead) {
    if (!lead) return '';
    const { amount, kind } = lead;
    const buyers = Math.round(amount) === 1 ? 'buyer' : 'buyers';
    const text = {
      fresh: 'first-time ' + buyers + ' joined you',
      won: buyers + ' switched to you',
      lost: buyers + ' switched to rivals',
      exited: buyers + ' left the market',
    }[kind];
    const gain = kind === 'fresh' || kind === 'won';
    return `<button type="button" class="district-lead" data-action="breakdown">
      <span class="${gain ? 'good' : 'bad'}">${gain ? '+' : '−'}</span>
      <span>${count(amount)} ${text}<small></small></span> ${icon('M9 6l6 6-6 6')}
    </button>`;
  }

  function milestone(co, stages) {
    const { level, previous, target, months, required, prior } = co.progress;
    const share = (value) => (value * 100).toFixed(1) + '%';
    const reason =
      level > previous
        ? `You held at least ${share(required)} for 3 months.`
        : level < previous
          ? `Your share fell below ${share(prior)}.`
          : '';
    const title = level === previous ? stages[level] : stages[previous] + ' → ' + stages[level];
    const description =
      target == null
        ? 'Top tier · Keep at least ' + share(required) + ' share to stay here'
        : `${stages[level + 1]} needs ${share(target)} share for 3 months in a row`;
    return `<div class="district-stage">
      <div><strong>${title}</strong>
        ${
          target == null
            ? ''
            : `<span>${stages[level + 1]} · ${months}/3 months</span>
          <div aria-hidden="true">${[1, 2, 3].map((n) => `<i class="${n <= months ? 'held' : ''}"></i>`).join('')}</div>`
        }
      </div>${reason ? '<p>' + reason + '</p>' : ''}${description}
    </div>`;
  }

  function segmentTable(co, rival) {
    const rows = Object.entries(co.traffic.bySegment || {});
    if (!rows.length) return '';
    return `<table>
      <caption>${rival ? 'Switches between your companies' : 'First-time buyers and market exits'}</caption>
      <thead><tr><th>Segment</th><th class="n">${rival ? 'You won' : 'New'}</th>
        <th class="n">${rival ? 'You lost' : 'Exited'}</th></tr></thead>
      <tbody>${rows
        .map(
          ([segment, flow]) => `<tr>
        <td>${Sim.SEG_INFO[segment].short}</td><td class="n good">${count(flow.in)}</td>
        <td class="n bad">${count(flow.out)}</td></tr>`
        )
        .join('')}</tbody>
    </table>`;
  }

  function trafficSummary(companies) {
    const { fresh, won, lost, exited } = Traffic.totals(companies);
    const item = (label, n, gain, title) => {
      const sign = n ? (gain ? '+' : '−') : '';
      const amount = count(n);
      return `<div title="${title}">${label}<b class="${gain ? 'good' : 'bad'}">${sign}${amount}</b></div>`;
    };
    return `<div class="district-flows" role="group" aria-label="Your customer movements this month">
      ${item('New', fresh, true, 'First-time buyers')}
      ${item('Won', won, true, 'Switched to you')}
      ${item('Lost', lost, false, 'Switched to a rival')}
      ${item('Exited', exited, false, 'Left the market')}
    </div>`;
  }

  function render(el, state, report, { animate, speed = 1, view, progression, stages, skin }) {
    const scene = snapshot(state, report, view.reports);
    // A cosmetic changes the HQ, while the owners' colors on the map stay stable.
    const hqColor = (style) => (style === 'ocean' ? '#488fdf' : style === 'plum' ? '#b461b9' : null);
    scene.hqColor = hqColor(skin);
    const { companies, unit } = scene;
    for (const co of companies) {
      const c = state.companies.find((c) => c.id === co.seat);
      co.progress = progression(c);
      co.level = co.progress.level;
      co.previousLevel = report ? co.progress.previous : co.level;
    }
    const showFlows = (animate || state.playback) && report?.routes;
    const lead = showFlows ? leadMovement(companies) : null;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const monthTitle = 'Month ' + (animate && report ? scene.result : scene.round);
    const title = view.preview ? 'Preview' : state.playback ? stages[companies[0].level] : monthTitle;
    el.classList.add('districts');
    el.innerHTML = `
      <div class="district-head"><b>${title}</b>
        <span>1 bot ≈ ${num(unit)} buyers<small>Gray bots browse</small></span>
        ${state.playback ? '' : `<button type="button" data-action="jump">${view.preview ? 'Start' : animate ? 'Results' : 'Plan'} ↓</button>`}
        ${view.next ? '<button type="button" data-action="next"></button>' : ''}
        <button type="button" id="expand" aria-label="Full map" title="Full map" aria-expanded="false">
          ${icon('M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5')}<span>Full map</span>
        </button>
      </div>
      <canvas tabindex="0" aria-label="Six business districts. Choose a company below to inspect it. Plus and minus zoom, arrows pan, H returns to HQ and M shows the market."></canvas>
      ${movementButton(lead)}
      <div class="district-controls" role="group" aria-label="Map controls">
        <i class="district-progress" aria-hidden="true" hidden></i>
        <div class="district-group">
          <button type="button" data-action="home" title="My HQ (H)">${icon('M3 21h18M5 21V5l10-2v18m0-12h4v12M9 8h2m-2 4h2m-2 4h2')}My HQ</button>
          <button type="button" data-action="market" title="Market (M)">${icon('M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3ZM9 3v15m6-12v15')}Market</button>
        </div>
        <div class="district-group">
          <button type="button" data-action="out" aria-label="Zoom out" title="Zoom out (−)">${icon('M5 12h14')}</button>
          <output aria-label="Map zoom" aria-live="off"></output>
          <button type="button" data-action="in" aria-label="Zoom in" title="Zoom in (+)">${icon('M5 12h14M12 5v14')}</button>
        </div>
        <button type="button" data-action="motion"></button>
        <button type="button" data-action="replay" aria-label="Replay" title="Replay" ${report ? '' : 'hidden'}>${icon('M4 10a8.5 8.5 0 1 1 1 7M4 4v6h6')}</button>
      </div>
      ${showFlows ? trafficSummary(companies) : ''}
      <div class="district-info">
        <div class="district-company">
          <div aria-hidden="true"><strong></strong><small></small></div>
          ${icon('M6 9l6 6 6-6')}
          <select aria-label="Inspect company"></select>
        </div>
        <div id="inspection" aria-live="polite"></div>
      </div>
      ${view.preview ? '' : milestone(companies[0], stages)}`;
    if (lead) {
      const co = companies[lead.slot];
      const field = lead.kind === 'fresh' || lead.kind === 'won' ? 'in' : 'out';
      const note = el.querySelector('.district-lead small');
      if (lead.slot) {
        note.textContent = num(co.traffic[field]) + (field === 'in' ? ' from ' : ' to ') + co.name;
      } else {
        const rows = Object.entries(co.traffic.bySegment || {});
        const top = rows.sort((a, b) => b[1][field] - a[1][field])[0];
        if (top) note.textContent = Sim.SEG_INFO[top[0]].name + ' · ' + num(top[1][field]);
      }
    }
    const canvas = el.querySelector('canvas');
    canvas.setAttribute('aria-label', canvas.getAttribute('aria-label') + ' ' +
      companies.map((c, slot) => c.name + (slot ? '' : ' (you)') + ', ' + num(c.customers) + ' buyers, ' + stages[c.level]).join('. '));
    const selector = el.querySelector('select');
    const expand = el.querySelector('#expand');
    const home = el.querySelector('[data-action="home"]');
    const market = el.querySelector('[data-action="market"]');
    const zoomIn = el.querySelector('[data-action="in"]');
    const zoomOut = el.querySelector('[data-action="out"]');
    const scale = el.querySelector('output');
    const motion = el.querySelector('[data-action="motion"]');
    const replay = el.querySelector('[data-action="replay"]');
    const meter = el.querySelector('.district-progress');
    const details = el.querySelector('#inspection');
    companies.forEach((c, i) => selector.add(new Option(c.name + ' · ' + stages[c.level], String(i))));
    const controller = new AbortController();
    const on = (node, type, fn, options) =>
      node.addEventListener(type, fn, { ...options, signal: controller.signal });
    let painter, camera, frame, observer, visibility;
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
      selector.parentElement.style.setProperty('--owner', co.color);
      el.querySelector('.district-company strong').textContent = co.name;
      el.querySelector('.district-company small').textContent = (i === 0 ? 'You · ' : '') + stages[co.level];
      const delta = Math.round(co.change);
      const change = report ? ' (' + (delta > 0 ? '+' : '') + num(delta) + ')' : '';
      const stats = document.createElement('div');
      stats.className = 'district-stats';
      stats.textContent = num(co.customers) + ' buyers';
      details.replaceChildren(stats);
      if (change) {
        const net = document.createElement('b');
        net.className = delta < 0 ? 'bad' : delta > 0 ? 'good' : '';
        net.textContent = change;
        stats.append(net);
      }
      const more = document.createElement('span');
      more.textContent = (co.share * 100).toFixed(2) + '% share · ' +
        (co.price == null ? 'Price unavailable' : '$' + co.price.toFixed(2));
      selector.title = co.name + ' · ' + stages[co.level];
      stats.append(more);
      if (co.traffic) {
        const traffic = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = i
          ? 'You won ' + num(co.traffic.in) + ' · Lost ' + num(co.traffic.out)
          : 'Buyer breakdown';
        traffic.append(summary);
        const table = segmentTable(co, i !== 0);
        if (table) {
          traffic.insertAdjacentHTML('beforeend', table);
          if (i) traffic.querySelector('caption').textContent = 'Switches between you and ' + co.name;
        }
        if (!i && !showFlows) traffic.insertAdjacentHTML('beforeend', trafficSummary(companies));
        traffic.ontoggle = () => {
          if (traffic.open && !el.classList.contains('fullmap')) traffic.scrollIntoView({ block: 'nearest' });
        };
        details.append(traffic);
      }
    }
    let intro = view.intro && running && !view.camera;
    let flight;
    // Only thin the decorative gray crowd on a slow device. Keep every
    // counted resident, recorded transfer and the map geometry intact.
    let detail = 1, slowFrames = 0;
    function draw() {
      painter?.paint(elapsed, progress, camera, detail);
      if (!report) return;
      if (progress < 1) meter.style.transform = 'scaleX(' + progress + ')';
      const action = progress < 1 ? 'skip' : 'replay';
      if (replay.dataset.action !== action) {
        meter.hidden = progress === 1;
        replay.dataset.action = action;
        replay.title = progress < 1 ? 'Skip movement' : 'Replay';
        replay.setAttribute('aria-label', replay.title);
        replay.innerHTML = progress < 1 ? 'Skip' : icon('M4 10a8.5 8.5 0 1 1 1 7M4 4v6h6');
      }
    }
    function place({ x, y, z, target }) {
      const { W, H } = painter;
      const m = W / 2 / z,
        n = H / 2 / z;
      camera = { x: clamp(x, m, W - m), y: clamp(y, n, H - n), z, target };
      view.camera = { ...camera, W, H };
      home.setAttribute('aria-pressed', String(target === 0));
      market.setAttribute('aria-pressed', String(z === 1));
      zoomOut.disabled = z <= 1;
      zoomIn.disabled = z >= 3;
      scale.value = Math.round(z * 100) + '%';
      canvas.classList.toggle('zoomed', z > 1 && !intro && !flight?.tour);
      painter.prepare(camera, Traffic.boundaryPhase(progress));
    }
    function destination(id) {
      const { W, H, cells } = painter;
      if (id == null) return { x: W / 2, y: H / 2, z: 1 };
      const c = cells[id];
      return { x: c.x, y: c.y - 44, z: id === 0 ? 1.85 : 2.05, target: id };
    }
    function interrupt() {
      intro = false;
      flight = null;
    }
    function move(to) {
      interrupt();
      place(to);
      draw();
    }
    function visit(id) {
      interrupt();
      if (id != null) {
        inspect(id);
        if (!el.classList.contains('fullmap') && matchMedia('(max-width: 539px)').matches)
          el.querySelector('.district-info').scrollIntoView({ block: 'nearest' });
      }
      const to = destination(id);
      if (!running || reduced.matches) move(to);
      else flight = { from: camera, to, start: elapsed, duration: 0.34 };
    }
    function zoom(factor) {
      const middle = { x: painter.W / 2, y: painter.H / 2 };
      move(transform(camera, painter, middle, middle, factor));
    }
    function resize() {
      if (controller.signal.aborted || !canvas.clientWidth || !canvas.clientHeight) return;
      const wide = canvas.clientWidth > canvas.clientHeight;
      const width = wide
        ? 1500
        : clamp(Math.round((1500 * canvas.clientWidth) / canvas.clientHeight), 960, 1260);
      const prev = view.camera;
      if (!painter || width !== painter.W) {
        flight = null;
        painter = createPainter(canvas, scene, wide, width);
      }
      // Portrait and landscape use transposed anchors. Keep the same block
      // in view on rotation, through tab changes and when expanding the map.
      if (!prev) place(destination(intro ? 0 : null));
      else if (prev.target != null) place(destination(prev.target));
      else {
        const u = prev.x / prev.W,
          v = prev.y / prev.H;
        const rotated = wide !== (prev.W > prev.H);
        place({ x: (rotated ? v : u) * painter.W, y: (rotated ? u : v) * painter.H, z: prev.z });
      }
      draw();
    }
    function toggleFull() {
      const open = el.classList.toggle('fullmap');
      if (state.playback) el.querySelector('.district-head b').textContent = open ? monthTitle : title;
      expand.title = open ? 'Close map' : 'Full map';
      expand.setAttribute('aria-label', expand.title);
      expand.setAttribute('aria-expanded', String(open));
      expand.querySelector('span').textContent = expand.title;
      expand
        .querySelector('path')
        .setAttribute('d', open ? 'M6 6l12 12M18 6 6 18' : 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5');
      expand.focus({ preventScroll: true });
      resize();
    }

    // Animation only reads the monthly snapshots. No decisions or timers in Sim are touched.
    function tick(now) {
      if (controller.signal.aborted) return;
      if (!el.isConnected) return dispose();
      // Follow the display during short reveals and camera moves. Idle shoppers
      // need fewer frames, especially on high refresh rate screens.
      const interval = progress < 1 || flight ? 16 : 32;
      if (now - lastTime >= interval) {
        const dt = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0;
        slowFrames = dt > 0.042 ? slowFrames + 1 : 0;
        if (slowFrames >= 4 && detail < 4) {
          detail *= 2;
          slowFrames = 0;
        }
        lastTime = now;
        elapsed += dt;
        progress = Math.min(1, progress + dt * speed / painter.duration);
        if (intro && elapsed >= 1.35) {
          intro = false;
          flight = { from: camera, to: destination(null), start: elapsed, duration: 0.9, tour: true };
        }
        if (flight) {
          const { from, to, start, duration } = flight;
          const f = smooth(clamp((elapsed - start) / duration, 0, 1));
          if (f === 1) {
            place(to);
            flight = null;
          } else place({ ...mix(from, to, f), z: lerp(from.z, to.z, f) });
        }
        draw();
      }
      frame = requestAnimationFrame(tick);
    }
    function playback() {
      cancelAnimationFrame(frame);
      lastTime = 0;
      motion.title = running ? 'Pause' : 'Play';
      motion.setAttribute('aria-label', motion.title);
      motion.innerHTML = icon(running ? 'M8 5v14m8-14v14' : 'M6 4v16l13-8Z');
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
      if (intro) {
        const cancelTour = () => {
          if (intro || flight?.tour) interrupt();
        };
        for (const type of ['pointerdown', 'wheel', 'keydown', 'input', 'click'])
          on(document, type, cancelTour, { capture: true, passive: true });
      }
      if (view.next) {
        const next = el.querySelector('[data-action="next"]');
        next.textContent = view.next.textContent;
        on(next, 'click', () => view.next.click());
      }
      if (lead) {
        on(el.querySelector('[data-action="breakdown"]'), 'click', () => {
          visit(lead.slot);
          const breakdown = details.querySelector('details');
          breakdown.open = true;
          breakdown.querySelector('summary').focus({ preventScroll: true });
        });
      }
      on(selector, 'change', () => visit(Number(selector.value)));
      on(home, 'click', () => visit(0));
      on(market, 'click', () => visit(null));
      on(zoomIn, 'click', () => zoom(1.4));
      on(zoomOut, 'click', () => zoom(1 / 1.4));
      on(expand, 'click', toggleFull);
      on(motion, 'click', () => {
        interrupt();
        running = !running;
        view.paused = !running;
        playback();
      });
      on(replay, 'click', () => {
        if (progress < 1) progress = 1;
        else {
          progress = 0;
          speed = 1;
          running = true;
          view.paused = false;
        }
        draw();
        playback();
      });
      function motionPreference() {
        interrupt();
        running = !reduced.matches && !view.paused;
        progress = 1;
        draw();
        playback();
      }
      on(reduced, 'change', motionPreference);
      on(document, 'visibilitychange', playback);
      on(el, 'keydown', (e) => {
        if (e.key === 'Escape' && el.classList.contains('fullmap')) return toggleFull();
        if (e.target !== canvas || e.ctrlKey || e.metaKey || e.altKey) return;
        const { x, y, z } = camera;
        switch (e.key.toLowerCase()) {
          case '+':
          case '=':
            zoom(1.4);
            break;
          case '-':
            zoom(1 / 1.4);
            break;
          case 'h':
          case 'home':
            visit(0);
            break;
          case 'm':
          case '0':
            visit(null);
            break;
          case 'arrowleft':
            move({ x: x - 120 / z, y, z });
            break;
          case 'arrowright':
            move({ x: x + 120 / z, y, z });
            break;
          case 'arrowup':
            move({ x, y: y - 120 / z, z });
            break;
          case 'arrowdown':
            move({ x, y: y + 120 / z, z });
            break;
          default:
            return;
        }
        e.preventDefault();
      });
      bindGestures(
        canvas,
        on,
        () => ({ world: painter, camera }),
        move,
        (p) => {
          const q = {
            x: camera.x + (p.x - painter.W / 2) / camera.z,
            y: camera.y + (p.y - painter.H / 2) / camera.z,
          };
          const target = painter.cells.find((c) => inside(c.shape, q));
          if (target) visit(camera.target === target.id ? null : target.id);
        }
      );
      observer = new ResizeObserver(resize);
      observer.observe(canvas);
      visibility = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        playback();
      });
      visibility.observe(canvas);
      playback();
      return {
        dispose,
        setSkin(style) {
          scene.hqColor = hqColor(style);
          // Repaint the backdrop without restarting the turn, camera or animation.
          if (painter) {
            painter.prepare(camera, Traffic.boundaryPhase(progress));
            draw();
          }
        },
      };
    } catch (error) {
      dispose();
      throw error;
    }
  }

  return {
    render,
    leadMovement,
    snapshot,
    layout,
    residents,
    transform,
    planMovement,
    frame: (plan, time) => Traffic.frame(plan, time, inside),
  };
});
