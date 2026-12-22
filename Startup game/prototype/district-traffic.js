// Pure projection of the viewer's public history and monthly routes. No simulation RNG.
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else window.DistrictTraffic = factory();
})(function () {
  'use strict';

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mix = (a, b, p) => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p });
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const ease = (t) => t * t * (3 - 2 * t);
  const sum = (a) => a.reduce((total, v) => total + v, 0);

  // Slot 0 is the viewer. -1 is the market edge (new buyers and exits).
  function totals(companies) {
    const [me, ...others] = companies.map((c) => c.traffic || { in: 0, out: 0 });
    const won = sum(others.map((r) => r.in)),
      lost = sum(others.map((r) => r.out));
    return { fresh: me.in, won, lost, exited: me.out, net: me.in + won - lost - me.out };
  }

  // Assign whole walkers by largest remaining quota, first between the street
  // and all rivals together, then between rivals. Several small switches can
  // add up to a visible flow. Never take more bots than a lot actually has.
  function distribute(n, quantities, capacities) {
    const count = quantities.map(() => 0);
    const total = sum(quantities);
    for (let j = 0; j < n; j++) {
      let best = -1,
        score = -Infinity;
      quantities.forEach((v, i) => {
        if (!v || count[i] >= capacities[i]) return;
        const remainder = (n * v) / total - count[i];
        if (remainder > score) {
          best = i;
          score = remainder;
        }
      });
      if (best < 0) break;
      count[best]++;
    }
    return count;
  }

  function allocation(companies, unit) {
    const before = companies.map((c) => Math.round(c.before / unit));
    const after = companies.map((c) => Math.round(c.customers / unit));
    const exact = totals(companies);
    const delta = after[0] - before[0];
    // Jointly round the two directions around the required change in the
    // local crowd. Opposing transfers still occur on a flat month.
    const idealOut = Math.round(((exact.fresh + exact.won + exact.lost + exact.exited) / unit - delta) / 2);
    const out = Math.min(before[0], Math.max(0, -delta, idealOut));
    const incoming = out + delta;
    function split(n, key, limits) {
      const [street, ...rivals] = companies.map((c) => c.traffic?.[key] || 0);
      const caps = limits.slice(1).map((v, i) => (rivals[i] > 0 ? v : 0));
      const [a, b] = distribute(n, [street, sum(rivals)], [n, sum(caps)]);
      return [a, ...distribute(b, rivals, caps)];
    }
    return {
      exact,
      before,
      after,
      arrivals: split(incoming, 'in', before),
      departures: split(out, 'out', after),
    };
  }

  // Rebuild identities from saved reports, including old saves. Carry the
  // same id across a switch. Unreported rival changes only fade in/out in
  // their own lot and are never interpreted as rival-to-rival transfers.
  function populate(scene, mapAt, residents) {
    let nextId = 0;
    const first = scene.past?.[0] || scene.companies;
    const origin = mapAt(first.map((c) => ({ customers: c.before })));
    let people = first.map((c, i) =>
      residents(origin.cells[i], Math.round(c.before / scene.unit)).map((spot) => ({
        id: nextId++,
        owner: i,
        spot,
      }))
    );
    let world = origin;

    function resolve(companies) {
      const previous = people,
        start = world;
      const flows = allocation(companies, scene.unit);
      const pending = previous.map((row) => row.slice());
      const incoming = previous.map(() => []);
      const trips = [];
      function transfer(from, to, count) {
        for (let i = 0; i < count; i++) {
          const id = from === -1 ? nextId++ : pending[from].pop().id;
          trips.push({ id, from, to });
          if (to >= 0) incoming[to].push(id);
        }
      }
      flows.departures.forEach((n, i) => transfer(0, i || -1, n));
      flows.arrivals.forEach((n, i) => transfer(i || -1, 0, n));
      world = mapAt(companies);
      people = pending.map((row, i) => {
        const size = flows.after[i];
        const stay = row.slice(0, size - incoming[i].length);
        const ids = stay.map((p) => p.id).concat(incoming[i]);
        while (ids.length < size) ids.push(nextId++);
        const spots = residents(
          world.cells[i],
          size,
          stay.map((p) => p.spot)
        );
        return ids.map((id, j) => ({ id, owner: i, spot: spots[j] }));
      });
      return { start, finish: world, previous, people, trips, flows };
    }
    for (const month of scene.past || []) resolve(month);
    return resolve(scene.companies);
  }

  // Path coordinates track body centers. Allow room above feet for the head.
  const center = (p) => ({ x: p.x, y: p.y - 14 * p.spacing });
  function obstacle(c) {
    return { l: c.x - c.half - 17, r: c.x + c.half + 17, t: c.y + c.sign - 50, b: c.y + 66 * c.size + 22 };
  }
  const outside = (p, box) => p.x <= box.l || p.x >= box.r || p.y <= box.t || p.y >= box.b;

  // Intersect segment parameter intervals for the two axes. Travelling along
  // the outside of the padded sign/office rectangle is allowed.
  function clear(a, b, box) {
    let lo = 0,
      hi = 1;
    for (const [p, q, min, max] of [
      [a.x, b.x, box.l, box.r],
      [a.y, b.y, box.t, box.b],
    ]) {
      if (p === q) {
        if (p <= min || p >= max) return true;
        continue;
      }
      const u = (min - p) / (q - p),
        v = (max - p) / (q - p);
      lo = Math.max(lo, Math.min(u, v));
      hi = Math.min(hi, Math.max(u, v));
    }
    return lo >= hi - 1e-8;
  }

  function approach(a, b, box) {
    if (clear(a, b, box)) return [a, b];
    const corners = [
      { x: box.l, y: box.t },
      { x: box.r, y: box.t },
      { x: box.r, y: box.b },
      { x: box.l, y: box.b },
    ];
    let best,
      cost = Infinity;
    for (const first of corners) {
      if (!clear(a, first, box)) continue;
      for (const last of corners) {
        if (!clear(first, last, box) || !clear(last, b, box)) continue;
        const d = distance(a, first) + distance(first, last) + distance(last, b);
        if (d < cost) {
          cost = d;
          best = [a, first, last, b];
        }
      }
    }
    return best;
  }

  // Split each street into shared intersections and doors. Shortest paths
  // are computed once for this geometry and reused by every traveller.
  function streets({ roads, cells, W, H }) {
    const points = [],
      links = [],
      gates = cells.map(() => []),
      entries = [];
    function node(p) {
      const hit = points.findIndex((q) => distance(p, q) < 0.01);
      if (hit >= 0) return hit;
      const id = points.push(p) - 1;
      if (p.x === 0 || p.y === 0 || p.x === W || p.y === H) entries.push(id);
      return id;
    }
    for (const { a, b, len, lots } of roads) {
      let prev = node(a);
      if (len > 90)
        for (const t of len > 220 ? [0.23, 0.5, 0.77] : [0.5]) {
          const id = node(mix(a, b, t));
          for (const lot of lots) gates[lot].push(id);
          links.push([prev, id]);
          prev = id;
        }
      links.push([prev, node(b)]);
    }
    const cost = points.map((_, i) => points.map((_, j) => (i === j ? 0 : Infinity)));
    const next = points.map(() => points.map((_, j) => j));
    for (const [a, b] of links) cost[a][b] = cost[b][a] = distance(points[a], points[b]);
    const n = points.length;
    for (let k = 0; k < n; k++)
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const d = cost[i][k] + cost[k][j];
          if (d < cost[i][j]) {
            cost[i][j] = d;
            next[i][j] = next[i][k];
          }
        }
    function options(slot, spot) {
      if (slot < 0)
        return entries.map((id) => {
          const { x, y } = points[id];
          const edge = { x: x === 0 ? -38 : x === W ? W + 38 : x, y: y === 0 ? -38 : y === H ? H + 38 : y };
          return { id, path: [edge, points[id]], length: 38 };
        });
      const box = obstacle(cells[slot]);
      return gates[slot].map((id) => {
        const path = approach(center(spot), points[id], box);
        const length = sum(path.slice(1).map((p, i) => distance(path[i], p)));
        return { id, path, length };
      });
    }
    const use = points.map(() => 0);
    return (trip, from, to) => {
      const left = options(trip.from, from),
        right = options(trip.to, to);
      let best = Infinity,
        source,
        destination;
      for (const a of left)
        for (const b of right) {
          const road = cost[a.id][b.id];
          // Separate opposing streams and give adjacent lots a visible
          // stretch of street, even when they could use the same door.
          const score =
            road + 1.4 * (a.length + b.length) + Math.max(0, 105 - road) * 4 + 110 * (use[a.id] + use[b.id]);
          if (score < best) {
            best = score;
            source = a;
            destination = b;
          }
        }
      use[source.id]++;
      use[destination.id]++;
      const path = source.path.slice();
      for (let i = source.id; i !== destination.id; ) {
        i = next[i][destination.id];
        path.push(points[i]);
      }
      path.push(...destination.path.slice(0, -1).reverse());
      return path;
    };
  }

  function journey(points) {
    const steps = [];
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        d = distance(a, b);
      if (d < 1e-6) continue;
      steps.push({ a, b, d, start: length, angle: Math.atan2(b.y - a.y, b.x - a.x) });
      length += d;
    }
    return { steps, length };
  }
  function along(route, at) {
    const d = clamp(at) * route.length;
    const s = route.steps.find((s) => s.start + s.d >= d) || route.steps.at(-1);
    return { ...mix(s.a, s.b, clamp((d - s.start) / s.d)), angle: s.angle };
  }

  // Travel on the old streets before easing the lots into their new shapes.
  // This keeps every crossing on a connected road even if its junction vanishes.
  const WALK_END = 0.78;
  const boundaryPhase = (time) => ease(clamp((time - WALK_END) / (1 - WALK_END)));
  function build(scene, mapAt, residents) {
    const plan = populate(scene, mapAt, residents);
    const { start, previous, people, trips } = plan;
    const old = new Map(previous.flat().map((p) => [p.id, p]));
    const ending = new Map();
    const moving = new Set(trips.map((t) => t.id));
    const locals = [];
    for (const [i, row] of people.entries()) {
      const preferred = row.map((p) => (old.get(p.id)?.owner === i ? old.get(p.id).spot : p.spot));
      const spots = residents(start.cells[i], row.length, preferred);
      row.forEach((p, j) => {
        const record = { ...p, middle: spots[j], before: old.get(p.id)?.spot };
        ending.set(p.id, record);
        if (!moving.has(p.id)) locals.push(record);
      });
    }
    for (const p of old.values())
      if (!moving.has(p.id) && !ending.has(p.id))
        locals.push({ id: p.id, owner: p.owner, before: p.spot, middle: p.spot });

    // When a shrinking lot displaces a resident, walk around its office.
    // Normalized corners follow the office while its size and position change.
    const boxes = start.cells.map(obstacle),
      finalBoxes = plan.finish.cells.map(obstacle);
    for (const p of ending.values()) {
      const i = p.owner;
      if (!moving.has(p.id) && p.before) p.firstLeg = detour(p.before, p.middle, boxes[i], boxes[i]);
      p.lastLeg = detour(p.middle, p.spot, boxes[i], finalBoxes[i]);
    }

    const connect = trips.length && streets(start);
    // Interleave directions. Spread traffic over the crossing time and
    // stagger people who use the same street.
    const occupied = Array.from({ length: 24 }, () => []);
    trips.sort((a, b) => ((a.id * 37) % 101) - ((b.id * 37) % 101));
    trips.forEach((trip, i) => {
      const before = old.get(trip.id)?.spot;
      const end = ending.get(trip.id);
      const route = journey(connect(trip, before, end?.middle));
      const duration = Math.min(0.61, 0.29 + route.length / 2850);
      // Try nearby departure times when somebody else is already using
      // the same stretch of street. Keep the entire reveal short.
      const preferred = (i + 0.5) / trips.length;
      let delay,
        best = Infinity,
        positions;
      for (const offset of [0, -0.1, 0.1, -0.25, 0.25, -0.4, 0.4]) {
        const start = 0.025 + (WALK_END - duration - 0.05) * clamp(preferred + offset);
        let cost = Math.abs(offset) * 40;
        const samples = occupied.map((others, j) => {
          const at = ((WALK_END * j) / occupied.length - start) / duration;
          if (at <= 0 || at >= 1) return null;
          const p = along(route, at);
          for (const q of others) cost += Math.max(0, 68 - distance(p, q));
          return p;
        });
        if (cost < best) {
          delay = start;
          best = cost;
          positions = samples;
        }
        if (!cost) break;
      }
      positions.forEach((p, j) => {
        if (p) occupied[j].push(p);
      });
      Object.assign(trip, {
        before,
        middle: end?.middle,
        spot: end?.spot,
        lastLeg: end?.lastLeg,
        route,
        delay,
        duration,
      });
    });
    const duration = trips.length ? 4.6 : 1.35;
    const worldAt = (phase) =>
      phase === 0 ? plan.start : phase === 1 ? plan.finish : mapAt(scene.companies, phase);
    return { ...plan, locals, duration, worldAt };
  }

  const unitBox = { l: 0, r: 1, t: 0, b: 1 };
  function relative(spot, box) {
    const p = center(spot);
    return { x: (p.x - box.l) / (box.r - box.l), y: (p.y - box.t) / (box.b - box.t) };
  }
  function detour(a, b, start, end) {
    const path = approach(relative(a, start), relative(b, end), unitBox);
    return path.length > 2 ? journey(path) : null;
  }
  function interpolate(a, b, t, box, route) {
    if (t <= 0) return a;
    if (t >= 1) return b;
    const spacing = a.spacing + (b.spacing - a.spacing) * t;
    const p = mix(center(a), center(b), t);
    if (route) {
      const q = along(route, t);
      p.x = box.l + q.x * (box.r - box.l);
      p.y = box.t + q.y * (box.b - box.t);
    } else if (!outside(p, box)) {
      // The polygon centroid does not necessarily move linearly.
      const margin = Math.min(p.x - box.l, box.r - p.x, p.y - box.t, box.b - p.y);
      if (margin === p.x - box.l) p.x = box.l;
      else if (margin === box.r - p.x) p.x = box.r;
      else if (margin === p.y - box.t) p.y = box.t;
      else p.y = box.b;
    }
    return { x: p.x, y: p.y + 14 * spacing, spacing };
  }

  // Pure time sampling makes pause, replay, skipping and resizing independent
  // of wall-clock speed. A single id can be stationary or travelling, never both.
  function frame(plan, time, inside, cells) {
    if (time === 0) return plan.previous.flat();
    if (time === 1) return plan.people.flat();
    const morph = boundaryPhase(time);
    const ramp = ease(clamp((time - 0.14) / 0.56));
    const result = [];
    cells ||= plan.worldAt(morph).cells;
    const boxes = cells.map(obstacle);
    for (const { id, owner, before, middle, spot, firstLeg, lastLeg } of plan.locals) {
      const opacity = !before ? ramp : !spot ? 1 - ramp : 1;
      if (!opacity) continue;
      const pos =
        time < WALK_END
          ? interpolate(before || middle, middle, ramp, boxes[owner], firstLeg)
          : interpolate(middle, spot, morph, boxes[owner], lastLeg);
      result.push({ id, owner, spot: pos, opacity });
    }
    for (const trip of plan.trips) {
      const { id, from, to, before, middle, spot, delay, duration, route } = trip;
      const p = (time - delay) / duration;
      if (p <= 0) {
        if (before) result.push({ id, owner: from, spot: before });
      } else if (p >= 1) {
        if (spot)
          result.push({ id, owner: to, spot: interpolate(middle, spot, morph, boxes[to], trip.lastLeg) });
      } else {
        const at = along(route, p);
        const inLot = (id) => inside(plan.start.cells[id].shape, at);
        const owner = to < 0 ? (inLot(from) ? from : -1) : inLot(to) ? to : from;
        const trail = [];
        for (let j = 1; j <= 5; j++) trail.push(along(route, p - (j * 14) / route.length));
        result.push({ id, owner, at, trail, from, to, p });
      }
    }
    // A corner can briefly move faster than its street. Constrain any
    // displaced feet to the safe strip between the office and curb.
    if (morph > 0)
      for (const person of result) {
        const { spot, owner } = person;
        const pos = center(spot),
          shape = cells[owner].shape;
        if (inside(shape, pos, 15)) continue;
        const box = boxes[owner];
        let a = { x: Math.max(box.l, Math.min(pos.x, box.r)), y: Math.max(box.t, Math.min(pos.y, box.b)) },
          b = pos;
        for (let n = 0; n < 8; n++) {
          const p = mix(a, b, 0.5);
          if (inside(shape, p, 15)) a = p;
          else b = p;
        }
        person.spot = { x: a.x, y: a.y + 14 * spot.spacing, spacing: spot.spacing };
      }
    return result;
  }

  return { totals, allocation, center, obstacle, outside, build, boundaryPhase, frame };
});
