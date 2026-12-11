/* Link routing: draws a link as straight horizontal and vertical segments that go around cards, never under them.
   Method: build a sparse grid from the card edges (each card grown by a margin), then find the shortest path
   with few bends from any side of the first card to any side of the second (A* search). */
const Route = (() => {
  const M = 16;          // gap kept between a line and any card
  const BEND = 36;       // extra cost of one bend, so routes prefer fewer corners
  const NEAR = 420;      // first try with the cards near the two ends only (fast); then with all cards
  const R = 7;           // corner radius when drawing

  const grow = (r, m) => ({ x1: r.x - m, y1: r.y - m, x2: r.x + r.w + m, y2: r.y + r.h + m });
  const inside = (o, x, y) => x > o.x1 + 0.5 && x < o.x2 - 0.5 && y > o.y1 + 0.5 && y < o.y2 - 0.5;
  const overlap = (a, b) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;

  // The four places a line can leave or enter a card: the middle of each side, plus a short stub outwards.
  function ports(r) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    return [
      { p: { x: r.x + r.w, y: cy }, s: { x: r.x + r.w + M, y: cy }, d: 0 },  // right
      { p: { x: cx, y: r.y + r.h }, s: { x: cx, y: r.y + r.h + M }, d: 1 },  // down
      { p: { x: r.x, y: cy }, s: { x: r.x - M, y: cy }, d: 2 },              // left
      { p: { x: cx, y: r.y }, s: { x: cx, y: r.y - M }, d: 3 },              // up
    ];
  }
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];

  function uniq(list) {
    list.sort((p, q) => p - q);
    const out = [];
    for (const v of list) if (!out.length || v - out[out.length - 1] > 0.5) out.push(v);
    // midpoints between neighbouring lines, so routes run down the middle of the gaps between cards
    const res = [];
    for (let i = 0; i < out.length; i++) {
      res.push(out[i]);
      if (i + 1 < out.length && out[i + 1] - out[i] > 2 * M) res.push((out[i] + out[i + 1]) / 2);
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
  function find(a, b, others) {
    const A = grow(a, M), B = grow(b, M);
    if (overlap(A, B)) return null;                   // cards touching: no room for a route
    const obs = [A, B, ...others.map((r) => grow(r, M))];
    const sa = ports(a).filter((q) => !obs.some((o) => inside(o, q.s.x, q.s.y)));
    const sb = ports(b).filter((q) => !obs.some((o) => inside(o, q.s.x, q.s.y)));
    if (!sa.length || !sb.length) return null;

    const xsRaw = [], ysRaw = [];
    let bx1 = Infinity, by1 = Infinity, bx2 = -Infinity, by2 = -Infinity;
    for (const o of obs) {
      xsRaw.push(o.x1, o.x2); ysRaw.push(o.y1, o.y2);
      bx1 = Math.min(bx1, o.x1); by1 = Math.min(by1, o.y1); bx2 = Math.max(bx2, o.x2); by2 = Math.max(by2, o.y2);
    }
    xsRaw.push(bx1 - M * 2, bx2 + M * 2); ysRaw.push(by1 - M * 2, by2 + M * 2);   // a lane all the way round
    for (const q of sa.concat(sb)) { xsRaw.push(q.s.x); ysRaw.push(q.s.y); }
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
        const g2 = n.g + Math.abs(x2 - x1) + Math.abs(y2 - y1) + (nd !== d ? BEND : 0);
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

  // Route from card a to card b around the cards in `all` (rectangles with ids). Returns points or null.
  function route(a, b, all) {
    const near = (r) => r.x < Math.max(a.x + a.w, b.x + b.w) + NEAR && r.x + r.w > Math.min(a.x, b.x) - NEAR &&
                        r.y < Math.max(a.y + a.h, b.y + b.h) + NEAR && r.y + r.h > Math.min(a.y, b.y) - NEAR;
    const others = all.filter((r) => r !== a && r !== b);
    const close = others.filter(near);
    return find(a, b, close) || (close.length < others.length ? find(a, b, others) : null);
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

  return { route, path, labelAt, clear };
})();
