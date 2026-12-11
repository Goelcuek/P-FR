/* Link routing: draws a link as straight horizontal and vertical segments that go around cards, never under them.
   Method: build a sparse grid from the card edges (each card grown by a margin), then find the shortest path
   with few bends from any side of the first card to any side of the second (A* search). */
const Route = (() => {
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];   // right, down, left, up
  const MARGIN = 16;     // gap kept between a line and any card
  let M = MARGIN;        // smaller for cards that sit very close together
  const BEND = 36;       // extra cost of one bend, so routes prefer fewer corners
  const NEAR = 420;      // first try with the cards near the two ends only (fast); then with all cards
  const R = 7;           // corner radius when drawing
  const GAP = 10;        // distance between two lines running side by side
  const SHARE = 120;     // extra cost of running on top of another line

  const grow = (r, m) => ({ x1: r.x - m, y1: r.y - m, x2: r.x + r.w + m, y2: r.y + r.h + m });
  const inside = (o, x, y) => x > o.x1 + 0.5 && x < o.x2 - 0.5 && y > o.y1 + 0.5 && y < o.y2 - 0.5;
  const overlap = (a, b) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;

  // Where a line can leave or enter a card: one point on each side, plus a short stub outwards.
  // Each link gets its own point: the middle of the side if it is free, otherwise a spot beside it,
  // so lines into and out of the same card never start or end at the same place.
  const SPOTS = [0.5, 0.3, 0.7, 0.15, 0.85, 0.4, 0.6];
  // `o` is the card at the other end: where the two cards face each other, both ends use the middle
  // of the part they share, so the line between them is straight.
  function ports(r, used, o) {
    const out = [];
    const ylo = Math.max(r.y, o.y) + 8, yhi = Math.min(r.y + r.h, o.y + o.h) - 8;
    const xlo = Math.max(r.x, o.x) + 8, xhi = Math.min(r.x + r.w, o.x + o.w) - 8;
    for (let d = 0; d < 4; d++) {
      const side = d === 0 || d === 2;
      const spots = [];
      if (side && yhi > ylo) spots.push((ylo + yhi) / 2);
      if (!side && xhi > xlo) spots.push((xlo + xhi) / 2);
      for (const f of SPOTS) spots.push(side ? r.y + r.h * f : r.x + r.w * f);
      for (const v of spots) {
        const x = d === 0 ? r.x + r.w : d === 2 ? r.x : Math.round(v);
        const y = d === 1 ? r.y + r.h : d === 3 ? r.y : Math.round(v);
        const p = { x, y };
        if (used && used.some((u) => Math.abs(u.x - x) + Math.abs(u.y - y) < 2 * GAP)) continue;   // too close to another line's end
        out.push({ p, s: { x: x + DX[d] * M, y: y + DY[d] * M }, d });
        break;
      }
    }
    return out;
  }

  function uniq(list) {
    list.sort((p, q) => p - q);
    const out = [];
    for (const v of list) if (!out.length || v - out[out.length - 1] > 0.5) out.push(v);
    // midpoints between neighbouring lines, so routes run down the middle of the gaps between cards
    const res = [];
    for (let i = 0; i < out.length; i++) {
      res.push(out[i]);
      if (i + 1 < out.length && out[i + 1] - out[i] > 2 * M) res.push(Math.round((out[i] + out[i + 1]) / 2));
    }
    return res;
  }

  // Small binary heap on f.
  function Heap() { this.a = []; }
  Heap.prototype.push = function (n) {
    const a = this.a; a.push(n); let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= n.f) break; a[i] = a[p]; i = p; }
    a[i] = n;
  };
  Heap.prototype.pop = function () {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      let i = 0; const n = a.length;
      for (;;) {
        let l = 2 * i + 1, r = l + 1, m = i;
        if (l < n && a[l].f < (m === i ? last.f : a[m].f)) m = l;
        if (r < n && a[r].f < (m === i ? last.f : a[m].f)) m = r;
        if (m === i) break;
        a[i] = a[m]; i = m;
      }
      a[i] = last;
    }
    return top;
  };

  // a, b: card rectangles {x,y,w,h}; others: rectangles of the other cards to stay clear of.
  // occ: lines already drawn (see lanes()); running along one of them costs extra, so lines do not merge.
  function find(a, b, others, occ) {
    const A = grow(a, M), B = grow(b, M);
    if (overlap(A, B)) return null;                   // cards touching: no room for a route
    const obs = [A, B, ...others.map((r) => grow(r, M))];
    const used = occ && occ.ports;
    const sa = ports(a, used, b).filter((q) => !obs.some((o) => inside(o, q.s.x, q.s.y)));
    const sb = ports(b, used, a).filter((q) => !obs.some((o) => inside(o, q.s.x, q.s.y)));
    if (!sa.length || !sb.length) return null;

    const xsRaw = [], ysRaw = [];
    let bx1 = Infinity, by1 = Infinity, bx2 = -Infinity, by2 = -Infinity;
    for (const o of obs) {
      xsRaw.push(o.x1, o.x2); ysRaw.push(o.y1, o.y2);
      bx1 = Math.min(bx1, o.x1); by1 = Math.min(by1, o.y1); bx2 = Math.max(bx2, o.x2); by2 = Math.max(by2, o.y2);
    }
    xsRaw.push(bx1 - M * 2, bx2 + M * 2); ysRaw.push(by1 - M * 2, by2 + M * 2);   // a lane all the way round
    for (const q of sa.concat(sb)) { xsRaw.push(q.s.x); ysRaw.push(q.s.y); }
    if (occ) {   // extra lanes beside the lines already drawn, so a new line can run next to one instead of on it
      for (const x of occ.vx) if (x > bx1 - 3 * M && x < bx2 + 3 * M) xsRaw.push(x - GAP, x + GAP);
      for (const y of occ.hy) if (y > by1 - 3 * M && y < by2 + 3 * M) ysRaw.push(y - GAP, y + GAP);
    }
    const xs = uniq(xsRaw), ys = uniq(ysRaw);
    const nx = xs.length, ny = ys.length;
    if (nx * ny > 250000) return null;                // far too many cards to route; fall back to a curve
    const ix = (v) => { let lo = 0, hi = nx - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (xs[m] < v - 0.5) lo = m + 1; else hi = m; } return lo; };
    const iy = (v) => { let lo = 0, hi = ny - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (ys[m] < v - 0.5) lo = m + 1; else hi = m; } return lo; };

    // Which grid points are free (not under any card), worked out once.
    const free = new Uint8Array(nx * ny);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const x = xs[i], y = ys[j];
      let ok = 1;
      for (const o of obs) if (inside(o, x, y)) { ok = 0; break; }
      free[j * nx + i] = ok;
    }
    // A step between two neighbouring free points is blocked if its middle is under a card.
    const blocked = (x, y) => { for (const o of obs) if (inside(o, x, y)) return true; return false; };

    const goals = new Map();   // grid index -> port of b (the line must arrive heading into the card)
    for (const q of sb) goals.set(iy(q.s.y) * nx + ix(q.s.x), q);
    const tx = b.x + b.w / 2, ty = b.y + b.h / 2;
    const h = (i, j) => Math.abs(xs[i] - tx) + Math.abs(ys[j] - ty) - (b.w + b.h) / 2;

    const best = new Float64Array(nx * ny * 4).fill(Infinity);
    const prev = new Int32Array(nx * ny * 4).fill(-1);
    const heap = new Heap();
    for (const q of sa) {
      const i = ix(q.s.x), j = iy(q.s.y), k = (j * nx + i) * 4 + q.d;
      const g = M;
      if (g < best[k]) { best[k] = g; heap.push({ k, g, f: g + Math.max(0, h(i, j)) }); }
    }
    let end = -1, endPort = null, steps = 0;
    while (heap.a.length) {
      const n = heap.pop();
      if (n.g > best[n.k]) continue;
      if (++steps > 400000) break;
      const node = n.k >> 2, d = n.k & 3, i = node % nx, j = (node / nx) | 0;
      const gp = goals.get(node);
      if (gp && d === ((gp.d + 2) & 3)) { end = n.k; endPort = gp; break; }
      // a goal reached from the wrong direction can still turn into the card
      if (gp) {
        const dIn = (gp.d + 2) & 3;
        const k2 = node * 4 + dIn, g2 = n.g + BEND;
        if (dIn !== ((d + 2) & 3) && g2 < best[k2]) { best[k2] = g2; prev[k2] = n.k; heap.push({ k: k2, g: g2, f: g2 }); }
      }
      for (let nd = 0; nd < 4; nd++) {
        if (nd === ((d + 2) & 3)) continue;           // no U-turns
        const i2 = i + DX[nd], j2 = j + DY[nd];
        if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= ny) continue;
        const node2 = j2 * nx + i2;
        if (!free[node2]) continue;
        const x1 = xs[i], y1 = ys[j], x2 = xs[i2], y2 = ys[j2];
        if (blocked((x1 + x2) / 2, (y1 + y2) / 2)) continue;
        const len = Math.abs(x2 - x1) + Math.abs(y2 - y1);
        const g2 = n.g + len + (nd !== d ? BEND : 0) + (occ && shared(occ, x1, y1, x2, y2) ? len * 4 + SHARE : 0);
        const k2 = node2 * 4 + nd;
        if (g2 < best[k2]) { best[k2] = g2; prev[k2] = n.k; heap.push({ k: k2, g: g2, f: g2 + Math.max(0, h(i2, j2)) }); }
      }
    }
    if (end < 0) return null;

    const pts = [endPort.p];
    for (let k = end; k >= 0; k = prev[k]) {
      const node = k >> 2, p = { x: xs[node % nx], y: ys[(node / nx) | 0] };
      const last = pts[pts.length - 1];
      if (Math.abs(last.x - p.x) > 0.1 || Math.abs(last.y - p.y) > 0.1) pts.push(p);
      if (prev[k] < 0) {
        const q = sa.find((s) => Math.abs(s.s.x - p.x) < 0.6 && Math.abs(s.s.y - p.y) < 0.6 && s.d === (k & 3));
        pts.push((q || sa.find((s) => Math.abs(s.s.x - p.x) < 0.6 && Math.abs(s.s.y - p.y) < 0.6)).p);
      }
    }
    pts.reverse();
    return simplify(pts);
  }

  // Drop points in the middle of straight runs.
  function simplify(pts) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = out[out.length - 1], b = pts[i], c = pts[i + 1];
      const straight = (Math.abs(a.x - b.x) < 0.1 && Math.abs(b.x - c.x) < 0.1) || (Math.abs(a.y - b.y) < 0.1 && Math.abs(b.y - c.y) < 0.1);
      if (!straight) out.push(b);
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  // Lines already drawn: horizontal runs by y, vertical runs by x, and the points used on card sides.
  function lanes() { return { h: new Map(), v: new Map(), hy: [], vx: [], ports: [] }; }
  function occupy(occ, pts) {
    occ.ports.push(pts[0], pts[pts.length - 1]);
    for (let i = 0; i + 1 < pts.length; i++) {
      const s = pts[i], e = pts[i + 1];
      if (Math.abs(s.y - e.y) < 0.5) {
        const k = Math.round(s.y); if (!occ.h.has(k)) { occ.h.set(k, []); occ.hy.push(s.y); }
        occ.h.get(k).push([Math.min(s.x, e.x), Math.max(s.x, e.x)]);
      } else {
        const k = Math.round(s.x); if (!occ.v.has(k)) { occ.v.set(k, []); occ.vx.push(s.x); }
        occ.v.get(k).push([Math.min(s.y, e.y), Math.max(s.y, e.y)]);
      }
    }
  }
  // Does the step from (x1,y1) to (x2,y2) run along a line already drawn (closer than GAP)?
  function shared(occ, x1, y1, x2, y2) {
    const horiz = Math.abs(y1 - y2) < 0.5;
    const map = horiz ? occ.h : occ.v, c = horiz ? y1 : x1;
    const lo = horiz ? Math.min(x1, x2) : Math.min(y1, y2), hi = horiz ? Math.max(x1, x2) : Math.max(y1, y2);
    for (let k = Math.round(c) - GAP + 1; k <= Math.round(c) + GAP - 1; k++) {
      const list = map.get(k); if (!list) continue;
      for (const [s, e] of list) if (s < hi - 0.5 && e > lo + 0.5) return true;
    }
    return false;
  }

  // Route from card a to card b around the cards in `all` (rectangles with ids). Returns points or null.
  function route(a0, b0, all0, occ) {
    // whole pixels everywhere, so lines meet exactly and there are no 1-pixel steps
    const rd = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h), src: r });
    const a = rd(a0), b = rd(b0), all = all0.map((r) => (r === a0 ? a : r === b0 ? b : rd(r)));
    const near = (r) => r.x < Math.max(a.x + a.w, b.x + b.w) + NEAR && r.x + r.w > Math.min(a.x, b.x) - NEAR &&
                        r.y < Math.max(a.y + a.h, b.y + b.h) + NEAR && r.y + r.h > Math.min(a.y, b.y) - NEAR;
    const others = all.filter((r) => r !== a && r !== b);
    const close = others.filter(near);
    const attempt = () => find(a, b, close, occ) || (close.length < others.length ? find(a, b, others, occ) : null);
    M = MARGIN;
    let res = attempt();
    if (!res) { M = 5; res = attempt(); M = MARGIN; }   // cards very close together: squeeze through the gap
    return res;
  }

  // SVG path through the points, with small rounded corners.
  function path(pts) {
    let d = `M${pts[0].x},${pts[0].y}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i - 1], c = pts[i], n = pts[i + 1];
      const l1 = Math.abs(c.x - p.x) + Math.abs(c.y - p.y), l2 = Math.abs(n.x - c.x) + Math.abs(n.y - c.y);
      const r = Math.min(R, l1 / 2, l2 / 2);
      const ax = c.x - Math.sign(c.x - p.x) * r, ay = c.y - Math.sign(c.y - p.y) * r;
      const bx = c.x + Math.sign(n.x - c.x) * r, by = c.y + Math.sign(n.y - c.y) * r;
      d += ` L${ax},${ay} Q${c.x},${c.y} ${bx},${by}`;
    }
    const e = pts[pts.length - 1];
    return d + ` L${e.x},${e.y}`;
  }

  // Middle of the longest segment: where a label goes.
  function labelAt(pts) {
    let best = null, len = -1;
    for (let i = 0; i + 1 < pts.length; i++) {
      const l = Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y);
      if (l > len) { len = l; best = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2, vertical: pts[i].x === pts[i + 1].x }; }
    }
    return best;
  }

  // True if no segment of the route runs under any card other than its two ends.
  function clear(pts, rects, a, b) {
    for (const r of rects) {
      if (r === a || r === b) continue;
      const o = grow(r, M - 1);
      for (let i = 0; i + 1 < pts.length; i++) {
        const s = pts[i], e = pts[i + 1];
        if (Math.min(s.x, e.x) < o.x2 && Math.max(s.x, e.x) > o.x1 && Math.min(s.y, e.y) < o.y2 && Math.max(s.y, e.y) > o.y1) return false;
      }
    }
    return true;
  }

  return { route, path, labelAt, clear, lanes, occupy };
})();
