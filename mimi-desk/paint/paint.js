// A voice, painted: layer 1 of Mimi as ink, layers 2–32 as paint.
(async () => {
  const $ = (id) => document.getElementById(id);
  const [D, axesBuf] = await Promise.all([
    fetch("data/data.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("data/axes.bin", { cache: "no-cache" }).then((r) => r.arrayBuffer()),
  ]);
  let WV = null;                                               // decoded wave outlines, loaded on first use
  const waves = () => WV || (WV = fetch("data/waves.bin", { cache: "no-cache" }).then((r) => r.arrayBuffer()).then((b) => (WV = new Uint8Array(b))));
  let SK = null;                                               // the same for the sketch alone (layers 2–n)
  const sketches = () => SK || (SK = fetch("data/sketch.bin", { cache: "no-cache" }).then((r) => r.arrayBuffer()).then((b) => (SK = new Uint8Array(b))));
  const AX = new Uint8Array(axesBuf);                         // [32][2048][4]
  const ax = (k, tok, i) => AX[(k * 2048 + tok) * 4 + i] / 255;
  const rec = (s, v) => D.recordings.find((r) => r.s === s && r.v === v);

  const STYLE0 = new URLSearchParams(location.search).get("style");
  const S = { s: 0, v: [0, 5], n: 32, nShow: 32, ink: true, shared: false, style: ["brush", "lines", "strips", "rings", "waves"].includes(STYLE0) ? STYLE0 : "waves" };
  const playing = [null, null];                                // per canvas: {src, t0}

  // paint colour: where the sketch so far sits on the three directions in which voices differ most (OKLab)
  function oklab(L, a, b) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
      s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
    return lin.map((x) => Math.round(255 * Math.max(0, Math.min(1, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055))));
  }
  const deep = (r, k, f) => { const [p, q, z] = r.paint[k - 1][f]; return oklab(0.42 + 0.22 * (z / 255), 0.4 * (p / 255 - 0.5), 0.4 * (q / 255 - 0.5)); };
  const colour = (r, k, f) => { const [p, q, z] = r.paint[k - 1][f]; return oklab(0.62 + 0.2 * (z / 255), 0.34 * (p / 255 - 0.5), 0.34 * (q / 255 - 0.5)); };

  // ---------- drawing ----------
  // Every mark is drawn from a random generator seeded by its layer and token, so the same token
  // always makes the same mark; only its place and colour change.
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const gauss = (R) => Math.sqrt(-2 * Math.log(R() || 1e-9)) * Math.cos(2 * Math.PI * R());
  const rgb = ([r, g, b], d = 0, a = 1) => `rgba(${Math.round(r + d)},${Math.round(g + d)},${Math.round(b + d)},${a})`;
  const PAPER = [246, 241, 231];

  // paper: warm, grainy, with faint blotches; made once per size
  const papers = new Map();
  function paper(W, H) {
    const key = W + "x" + H; if (papers.has(key)) return papers.get(key);
    const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
    g.fillStyle = rgb(PAPER); g.fillRect(0, 0, W, H);
    const R = rng(7);
    for (let i = 0; i < 40; i++) {
      const x = R() * W, y = R() * H, r = (0.05 + R() * 0.25) * W, gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(180,160,120,${0.025 + R() * 0.03})`); gr.addColorStop(1, "rgba(180,160,120,0)");
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    }
    const img = g.getImageData(0, 0, W, H), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const n = (R() - 0.5) * 16 + (R() < 0.004 ? -25 : 0); d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(img, 0, 0);
    papers.set(key, c); return c;
  }

  // watercolour: a ragged blob, laid down as many thin glazes, with darker edges where the pigment pools
  function deform(pts, R, amt) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]), v = (p[2] + q[2]) / 2;
      out.push(p, [(p[0] + q[0]) / 2 + gauss(R) * len * amt * v, (p[1] + q[1]) / 2 + gauss(R) * len * amt * v, v * (0.7 + R() * 0.6)]);
    }
    return out;
  }
  function blob(g, x, y, rx, ry, rot, col, R, glazes, alpha) {
    let base = [];
    for (let i = 0; i < 10; i++) { const t = (i / 10) * Math.PI * 2; base.push([Math.cos(t) * rx, Math.sin(t) * ry, 0.4 + R() * 0.8]); }
    base = deform(deform(deform(base, R, 0.45), R, 0.4), R, 0.35);
    g.save(); g.translate(x, y); g.rotate(rot); g.globalCompositeOperation = "multiply";
    for (let i = 0; i < glazes; i++) {
      const p = deform(deform(base, R, 0.3), R, 0.25);
      g.beginPath(); p.forEach(([a, b], j) => j ? g.lineTo(a, b) : g.moveTo(a, b)); g.closePath();
      g.fillStyle = rgb(col, (R() - 0.5) * 14, alpha); g.fill();
      if (i % 3 === 0) { g.strokeStyle = rgb(col, -40, alpha * 0.9); g.lineWidth = 0.8 + R(); g.stroke(); }
    }
    g.restore();
  }

  // a stroke of a loaded brush: a soft body and the tracks of single bristles
  function brush(g, x, y, L, W, ang, col, R, alpha) {
    const dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy, ny = dx, bend = gauss(R) * W * 0.5;
    const n = Math.max(3, Math.round(W / 1.2));
    g.save(); g.lineCap = "round";
    g.globalAlpha = alpha * 0.35; g.fillStyle = rgb(col);                    // body
    g.beginPath(); g.ellipse(x, y, L / 2, W / 2, ang, 0, 7); g.fill();
    for (let i = 0; i < n; i++) {                                         // bristles
      const o = ((i + 0.5) / n - 0.5) * W + gauss(R) * 0.4, s0 = -L / 2 * (0.7 + R() * 0.4), s1 = L / 2 * (0.6 + R() * 0.5);
      const cx = x + nx * (o + bend), cy = y + ny * (o + bend);
      g.beginPath(); g.moveTo(x + dx * s0 + nx * o, y + dy * s0 + ny * o);
      g.quadraticCurveTo(cx, cy, x + dx * s1 + nx * o * 0.8, y + dy * s1 + ny * o * 0.8);
      g.globalAlpha = alpha * (0.35 + R() * 0.65); g.strokeStyle = rgb(col, (R() - 0.5) * 50);
      g.lineWidth = 0.5 + R() * 1.1; g.stroke();
    }
    g.restore();
  }

  // ink: a brush-pen stroke that bleeds a little into the paper, with dry gaps
  function ink(g, cx, cy, cw, a0, a1, a2, color, R) {
    const th = (a0 - 0.5) * Math.PI, L = cw * (0.9 + 1.8 * a1);
    const dx = Math.cos(th), dy = Math.sin(th), nx = -dy, ny = dx, bend = (a2 - 0.5) * L * 1.3;
    const P = (s) => {
      const x0 = cx - dx * L / 2, y0 = cy - dy * L / 2, x2 = cx + dx * L / 2, y2 = cy + dy * L / 2;
      const x1 = cx + nx * bend, y1 = cy + ny * bend, m = 1 - s;
      return [m * m * x0 + 2 * m * s * x1 + s * s * x2, m * m * y0 + 2 * m * s * y1 + s * s * y2];
    };
    const N = 24, left = [], right = [], mid = [], press = (2.2 + 2.2 * R()) * Math.max(0.4, Math.min(1, cw / 24));
    for (let i = 0; i <= N; i++) {
      const s = i / N, [x, y] = P(s), [x2, y2] = P(Math.min(1, s + 0.01)), [x1, y1] = P(Math.max(0, s - 0.01));
      let tx = x2 - x1, ty = y2 - y1; const len = Math.hypot(tx, ty) || 1; tx /= len; ty /= len;
      const wd = 0.4 * Math.min(1, cw / 24) + press * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.25)), 0.7) * (1 - 0.35 * s);
      left.push([x - ty * wd, y + tx * wd]); right.push([x + ty * wd, y - tx * wd]); mid.push([x, y, -ty, tx, wd]);
    }
    g.save(); g.fillStyle = color; g.shadowColor = color; g.shadowBlur = 1.6; g.globalAlpha = 0.9;
    g.beginPath(); left.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
    right.reverse().forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fill();
    g.shadowBlur = 0; g.strokeStyle = rgb(PAPER); g.lineCap = "round";          // dry brush: hairlines of bare paper in the tail
    for (let j = 0; j < 2; j++) {
      const o = (R() - 0.5) * 1.0, from = Math.floor(N * (0.6 + R() * 0.25));
      g.globalAlpha = 0.15 + R() * 0.2; g.lineWidth = 0.4 + R() * 0.5; g.beginPath();
      for (let i = from; i <= N; i++) { const [x, y, px, py, wd] = mid[i]; const X = x + px * wd * o, Y = y + py * wd * o; i === from ? g.moveTo(X, Y) : g.lineTo(X, Y); }
      g.stroke();
    }
    g.restore();
  }

  // finer layers are thinner glazes: their colour leans towards the paper, so detail reads as texture, not confetti
  const soften = (col, k) => { const m = Math.min(0.5, Math.max(0, (k - 6) / 26) * 0.5); return col.map((c, i) => c + (PAPER[i] - c) * m); };

  // the painter's hand: strokes follow a slow sweep across the canvas; the token turns each one a little
  const flow = (x, yv) => -0.5 + 0.45 * Math.sin(x / 110) + 0.5 * (yv - 0.5);

  // the marks of one recording, in the order they are painted: moment by moment, and within a
  // moment the ink first, then layer 2's wash, then ever finer layers
  function marksBrush(r, w, h, n) {
    const pad = 16, cw = (w - 2 * pad) / r.refFrames, X = (f) => pad + (r.warp[f] + 0.5) * cw, out = [];
    for (let f = 0; f < r.frames; f++) {
      const t = r.codes[0][f];
      out.push({ t: f * 0.08, k: 0, f, draw: (g, color) => ink(g, X(f), h / 2 + (ax(0, t, 3) - 0.5) * h * 0.42, cw, ax(0, t, 0), ax(0, t, 1), ax(0, t, 2), color, rng(t + 1)) });
      for (let k = 1; k < Math.min(n, 32); k++) {
        const tok = r.codes[k][f], u = ax(k, tok, 0), l = ax(k, tok, 1), yv = ax(k, tok, 2), rot = ax(k, tok, 3);
        const col = colour(r, k, f), seed = k * 4096 + tok;
        const draw = k === 1
          ? (g) => blob(g, X(f), h * (0.32 + 0.36 * yv), cw * (1.3 + 0.5 * l), h * (0.26 + 0.1 * u), (rot - 0.5) * 0.8, col.map((c) => c + 18), rng(seed), 9, 0.05)
          : k < 5
          ? (g) => blob(g, X(f) + (u - 0.5) * cw, h * (0.15 + 0.7 * yv), cw * (0.9 - 0.12 * k), cw * (0.6 - 0.08 * k), flow(X(f), yv) + (rot - 0.5) * 1.2, col.map((c) => c + 8), rng(seed), 5, 0.07)
          : (g) => brush(g, X(f) + (u - 0.5) * cw * 1.2, h * (0.1 + 0.8 * yv), cw * 2.4 * Math.pow(k, -0.45), cw * 1.1 * Math.pow(k, -0.5),
              flow(X(f), yv) + (rot - 0.5) * 0.6, soften(col, k), rng(seed), k < 12 ? 0.55 - 0.025 * k : 0.26 - 0.18 * (k - 12) / 19);
        out.push({ t: f * 0.08 + k * 0.018, k, f, draw });
      }
    }
    return out;
  }

  // each canvas keeps a paint layer and an ink layer; while playing, new marks are added as their moment is spoken
  const views = new Map();
  function view(cv) {
    const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight, W = Math.round(w * dpr), H = Math.round(h * dpr);
    let v = views.get(cv);
    if (!v || v.W !== W || v.H !== H) {
      cv.width = W; cv.height = H;
      const mk = () => { const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"); g.scale(dpr, dpr); return [c, g]; };
      const [pc, pg] = mk(), [ic, ig] = mk();
      v = { W, H, w, h, pc, pg, ic, ig, key: null, list: [], done: 0 }; views.set(cv, v);
    }
    return v;
  }
  // ---------- sharp styles: the same tokens, drawn as exact geometry ----------
  const geo = (r, w) => { const pad = 16, cw = (w - 2 * pad) / r.refFrames; return { cw, X: (f) => pad + (r.warp[f] + 0.5) * cw }; };
  // ink as a clean pen line: shape from the layer-1 token only
  function pen(g, cx, cy, cw, t, color) {
    const a0 = ax(0, t, 0), a1 = ax(0, t, 1), a2 = ax(0, t, 2);
    const th = (a0 - 0.5) * Math.PI, L = cw * (0.7 + 1.3 * a1), dx = Math.cos(th), dy = Math.sin(th), bend = (a2 - 0.5) * L * 1.1;
    g.save(); g.strokeStyle = color; g.lineWidth = Math.max(1.3, Math.min(2.6, cw / 11)); g.lineCap = "round";
    g.beginPath(); g.moveTo(cx - dx * L / 2, cy - dy * L / 2); g.quadraticCurveTo(cx - dy * bend, cy + dx * bend, cx + dx * L / 2, cy + dy * L / 2);
    g.stroke(); g.restore();
  }
  const rgbs = (c) => `rgb(${c.map(Math.round).join(",")})`;

  // Lines: every layer is one line across the page; it rises where its token says, coarse layers rise most.
  // Lower lines hide the ones above them, like a range of hills.
  function marksLines(r, w, h, n) {
    const { cw, X } = geo(r, w), top = h * 0.26, bottom = h - 12, sp = (bottom - top) / 30, out = [];
    const inkY = (f) => top - 14 - ax(0, r.codes[0][f], 3) * h * 0.16;
    for (let f = 0; f < r.frames; f++) {
      out.push({ t: f * 0.08, k: 0, f, draw: (g, color) => {
        g.save(); g.strokeStyle = color; g.lineWidth = 2.4; g.lineCap = "round"; g.beginPath();
        const x0 = X(f), y0 = inkY(f);
        if (f + 1 < r.frames) { const x1 = X(f + 1), y1 = inkY(f + 1), m = (x0 + x1) / 2; g.moveTo(x0, y0); g.bezierCurveTo(m, y0, m, y1, x1, y1); }
        else { g.moveTo(x0, y0); g.lineTo(x0 + 0.1, y0); }
        g.stroke(); g.restore();
      } });
    }
    // the sketch: moments that the warp puts on the same x are merged into one point (their average), so the
    // lines never jump straight down. Each point-to-point span is a column clipped to whole device pixels; inside
    // it the line is drawn one point wider on each side, so neighbouring columns meet on the same continuous
    // curve (no caps, no anti-aliased seams), and its colour blends from one point to the next.
    const G = [];
    for (let f = 0; f < r.frames; f++) { const x = X(f); if (G.length && Math.abs(G[G.length - 1].x - x) < 0.01) G[G.length - 1].fs.push(f); else G.push({ x, fs: [f] }); }
    const dpr = devicePixelRatio || 1, px = (x) => Math.round(x * dpr) / dpr;
    for (let j = 0; j + 1 < G.length; j++) {
      const xa = px(G[j].x), xb = px(G[j + 1].x), f = G[j].fs[0], J = [j - 1, j, j + 1, j + 2].filter((i) => i >= 0 && i < G.length);
      for (let k = 1; k < Math.min(n, 32); k++) {
        const base = top + (k - 1) * sp, amp = sp * 5.5 * Math.pow(k, -0.55);
        const c0 = rgbs(deep(r, k, f)), c1 = rgbs(deep(r, k, G[j + 1].fs[0]));
        const P = J.map((i) => [G[i].x, base - G[i].fs.reduce((a, q) => a + ax(k, r.codes[k][q], 2), 0) / G[i].fs.length * amp]);
        const curve = (g) => { g.moveTo(P[0][0], P[0][1]); for (let i = 1; i < P.length; i++) { const [x0, y0] = P[i - 1], [x1, y1] = P[i], m = (x0 + x1) / 2; g.bezierCurveTo(m, y0, m, y1, x1, y1); } };
        out.push({ t: f * 0.08 + k * 0.018, k, f, draw: (g) => {
          if (xb <= xa) return;
          g.save(); g.beginPath(); g.rect(xa, 0, xb - xa, h); g.clip();
          g.beginPath(); curve(g); g.lineTo(P[P.length - 1][0], h); g.lineTo(P[0][0], h); g.closePath(); g.fillStyle = rgbs(PAPER); g.fill();
          const grad = g.createLinearGradient(G[j].x, 0, G[j + 1].x, 0); grad.addColorStop(0, c0); grad.addColorStop(1, c1);
          g.beginPath(); curve(g); g.strokeStyle = grad; g.lineWidth = 1.5 - 0.6 * k / 31; g.stroke();
          g.restore();
        } });
      }
    }
    return out.sort((p, q) => p.t - q.t);                // drawn and revealed in time order
  }

  // Strips: each moment is a strip, built up from the bottom. Every sketch layer adds one band, as tall as that
  // layer's correction is big (measured: the length of its vector), coloured by the sketch so far.
  // Layer 2 lays the broad base; each later layer adds a thinner band on top. The caption is the pen line above.
  function marksStrips(r, w, h, n) {
    const { cw, X } = geo(r, w), base = h - 12, H = h * 0.68, inkTop = 14, inkH = h * 0.2, out = [];
    for (let f = 0; f < r.frames; f++) {
      const t0 = r.codes[0][f], x = X(f) - cw / 2 + 0.75, wd = Math.max(1, cw - 1.5);
      out.push({ t: f * 0.08, k: 0, f, draw: (g, color) => pen(g, X(f), inkTop + cw * 0.4 + ax(0, t0, 3) * inkH, cw, t0, color) });
      let y = base;
      for (let k = 1; k < Math.min(n, 32); k++) {
        const bh = r.mag[k - 1][f] / 1000 * H, y0 = y - bh, col = rgbs(deep(r, k, f));
        y = y0;
        out.push({ t: f * 0.08 + k * 0.018, k, f, draw: (g) => {
          g.fillStyle = col; g.fillRect(x, y0, wd, bh);
          if (bh > 2.5) { g.fillStyle = rgbs(PAPER); g.fillRect(x, y0, wd, 0.8); }
        } });
      }
    }
    return out;
  }

  // Rings: each moment is a small dial. The caption sets where it sits and its needle; layers 2–32 are rings
  // from the outside in, each a thinner arc whose start and length come from its token.
  function marksRings(r, w, h, n) {
    const { cw, X } = geo(r, w), R = Math.min(cw * 0.8, h * 0.2), out = [];
    for (let f = 0; f < r.frames; f++) {
      const t0 = r.codes[0][f], cx = X(f), cy = h / 2 + (ax(0, t0, 3) - 0.5) * h * 0.55;
      out.push({ t: f * 0.08, k: 0, f, draw: (g, color) => {
        const th = ax(0, t0, 0) * Math.PI * 2, L = R * (0.6 + 0.6 * ax(0, t0, 1));
        g.save(); g.strokeStyle = color; g.fillStyle = color; g.lineWidth = Math.max(1.2, R / 12); g.lineCap = "round";
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(th) * L, cy + Math.sin(th) * L); g.stroke();
        g.beginPath(); g.arc(cx, cy, Math.max(1.5, R * 0.1), 0, 7); g.fill(); g.restore();
      } });
      for (let k = 1; k < Math.min(n, 32); k++) {
        const tok = r.codes[k][f], rad = R * (1 - (k - 1) / 34), a = ax(k, tok, 0) * Math.PI * 2, len = Math.PI * 2 * (0.12 + 0.55 * ax(k, tok, 1));
        const col = rgbs(deep(r, k, f)), lw = Math.max(0.5, (R / 22) * (1.7 - k / 31));
        out.push({ t: f * 0.08 + k * 0.018, k, f, draw: (g) => {
          g.save(); g.strokeStyle = col; g.lineWidth = lw; g.globalAlpha = 0.9; g.beginPath(); g.arc(cx, cy, rad, a, a + len); g.stroke(); g.restore();
        } });
      }
    }
    return out;
  }
  // Waves: one waveform – what Mimi actually plays (its loudness outline, mirrored): layers 1 to n, or with
  // the caption off, the sketch alone (layers 2 to n). Moving the fader morphs it from one real decode to the
  // next. The thin line is the full 32-layer decode, the target.
  function marksWaves(r, w, h, n) {
    const need = S.ink ? WV : SK;
    if (!(need instanceof Uint8Array)) { (S.ink ? waves() : sketches()).then(() => { views.forEach((v) => v.key = null); render(); }); return []; }
    if (!(WV instanceof Uint8Array)) { waves().then(() => { views.forEach((v) => v.key = null); render(); }); return []; }
    const { cw, X } = geo(r, w), B = D.waves.bins, T = r.frames * B, ri = D.recordings.indexOf(r);
    const mid = h * 0.5, A = h * 0.44, out = [], first = S.ink ? 1 : 2;
    const full = (i) => WV[D.waves.offsets[ri] + 31 * T + Math.min(i, T - 1)] / 255;
    const raw = S.ink ? (p, i) => WV[D.waves.offsets[ri] + (p - 1) * T + Math.min(i, T - 1)] / 255
                      : (p, i) => SK[D.sketch.offsets[ri] + (p - 2) * T + Math.min(i, T - 1)] / 255;
    const nn = Math.min(32, S.nShow);
    const lo = Math.max(first, Math.floor(nn)), hi = Math.max(first, Math.ceil(nn)), fr = nn < first ? 0 : nn - Math.floor(nn);
    const val = (i) => Math.pow(raw(lo, i) * (1 - fr) + raw(hi, i) * fr, 0.8);
    const xs = (f, j) => X(f) + (j / B - 0.5) * cw;
    for (let f = 0; f < r.frames; f++) {
      const k = Math.min(31, Math.round(nn) - 1), col = k >= 1 ? deep(r, k, f) : [25, 27, 63], show = nn >= first;
      out.push({ t: f * 0.08 + 0.02, k: 1, f, draw: (g) => {
        const up = [], dn = [], tgt = [];
        for (let j = 0; j <= B; j++) { const v = show ? val(f * B + j) * A : 0, x = xs(f, j); up.push([x, mid - v]); dn.push([x, mid + v]); tgt.push([x, Math.pow(full(f * B + j), 0.8) * A]); }
        if (show) {
          g.beginPath(); up.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); dn.reverse().forEach(([x, y]) => g.lineTo(x, y)); g.closePath();
          g.fillStyle = rgbs(col); g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1;
        }
        g.strokeStyle = "rgba(25,27,63,.45)"; g.lineWidth = 0.8;                  // the 32-layer target, above and below
        for (const sgn of [-1, 1]) { g.beginPath(); tgt.forEach(([x, v], i) => i ? g.lineTo(x, mid + sgn * v) : g.moveTo(x, mid + sgn * v)); g.stroke(); }
      } });
    }
    return out;
  }
  const marks = (r, w, h, n) => ({ brush: marksBrush, lines: marksLines, strips: marksStrips, rings: marksRings, waves: marksWaves }[S.style])(r, w, h, n);

  function paint(cv, r, n, now, sharedSet) {
    const v = view(cv), key = `${r.s}-${r.v}-${n}-${S.shared}-${S.style}-${S.style === "waves" ? S.nShow.toFixed(3) + S.ink : ""}`;
    if (v.key !== key || now < v.last) {                                    // start over
      v.key = key; v.list = marks(r, v.w, v.h, n); v.done = 0;
      v.pg.clearRect(0, 0, v.w, v.h); v.ig.clearRect(0, 0, v.w, v.h);
    }
    v.last = now;
    while (v.done < v.list.length && v.list[v.done].t <= now) {
      const m = v.list[v.done++];
      if (m.k === 0) { if (n >= 1) m.draw(v.ig, sharedSet && sharedSet.has(m.f) ? "#d8402f" : "#191b3f"); }
      else m.draw(v.pg);
    }
    const g = cv.getContext("2d"), P = paper(v.W, v.H);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.drawImage(P, 0, 0);
    g.drawImage(v.pc, 0, 0);
    g.globalCompositeOperation = "multiply"; g.globalAlpha = 0.6; g.drawImage(P, 0, 0);   // the paper's grain shows through the paint
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    if (S.ink) g.drawImage(v.ic, 0, 0);
  }

  // frames of one recording whose layer-1 entry the other recording also wrote at about the same place
  function shared(r, o) {
    const out = new Set();
    for (let f = 0; f < r.frames; f++)
      for (let j = 0; j < o.frames; j++)
        if (Math.abs(o.warp[j] - r.warp[f]) <= 1.5 && o.codes[0][j] === r.codes[0][f]) { out.add(f); break; }
    return out;
  }

  // ---------- audio ----------
  let ctx = null; const cache = new Map();
  const audio = () => ctx || (ctx = new (window.AudioContext || window.webkitAudioContext)());
  const stop_ = () => Math.max(...D.stops.filter((x) => x <= Math.max(1, S.n)));
  function load(r) {
    if (!S.ink && S.n < 2) return Promise.resolve(null);                   // no caption and no sketch: nothing to hear
    const key = S.ink ? `${r.s}-${r.v}-${stop_()}` : `${r.s}-${r.v}-s${stop_()}`;   // ink off: the sketch alone
    if (!cache.has(key)) cache.set(key, fetch(`data/audio/${key}.m4a`).then((x) => x.arrayBuffer()).then((b) => audio().decodeAudioData(b)));
    return cache.get(key);
  }
  function stopAll() {
    playing.forEach((p, i) => { if (p) { try { p.src.stop(); } catch {} playing[i] = null; } });
    document.querySelectorAll(".play").forEach((b) => b.textContent = "▶\uFE0E");
  }
  async function play(i, then) {
    if (playing[i]) { stopAll(); return render(); }
    stopAll();
    const c = audio(); c.resume(); const r = rec(S.s, S.v[i]); const b = await load(r); if (!b) return then && then();
    const src = c.createBufferSource(); src.buffer = b; src.connect(c.destination); src.start();
    playing[i] = { src, t0: c.currentTime };
    rows[i].querySelector(".play").textContent = "■\uFE0E";
    src.onended = () => { if (playing[i] && playing[i].src === src) { playing[i] = null; rows[i].querySelector(".play").textContent = "▶\uFE0E"; render(); if (then) then(); } };
  }

  // ---------- page ----------
  const rows = [$("rowA"), $("rowB")];
  rows.forEach((row, i) => {
    row.innerHTML = `<div class="head"><button class="play" aria-label="Play">▶\uFE0E</button><select>${D.voices.map((v, j) => `<option value="${j}">${v}</option>`).join("")}</select>
      <span class="mono"></span></div><canvas class="paint"></canvas>`;
    const sel = row.querySelector("select"); sel.value = S.v[i];
    sel.onchange = () => { stopAll(); S.v[i] = +sel.value; render(); };
    row.querySelector(".play").onclick = () => play(i);
  });
  D.sentences.forEach((t, i) => {
    const b = document.createElement("button"); b.className = "pill"; b.textContent = t.split(" ").slice(0, 3).join(" ") + "…";
    b.onclick = () => { stopAll(); S.s = i; render(); }; $("sentences").append(b);
  });
  $("n").oninput = () => { S.n = +$("n").value; stopAll(); morph(); };
  // the wave glides to the new number of layers instead of jumping
  let morphing = false;
  function morph() {
    if (S.style !== "waves") { S.nShow = S.n; return render(); }
    if (morphing) return; morphing = true;
    (function step() {
      const d = S.n - S.nShow; S.nShow = Math.abs(d) < 0.02 ? S.n : S.nShow + d * 0.22;
      render(); if (S.nShow !== S.n) requestAnimationFrame(step); else morphing = false;
    })();
  }
  $("ink").onclick = () => { S.ink = !S.ink; stopAll(); render(); };
  $("shared").onclick = () => { S.shared = !S.shared; render(); };
  $("paintit").onclick = () => play(0, () => play(1));
  $("save").onclick = save;
  document.querySelectorAll("[data-style]").forEach((b) => b.onclick = () => { stopAll(); S.style = b.dataset.style; S.nShow = S.n; render(); });

  // one picture of both paintings, to keep or send
  async function save() {
    const cvs = rows.map((r) => r.querySelector("canvas")), dpr = devicePixelRatio || 1;
    const w = cvs[0].width, h = cvs[0].height, m = Math.round(40 * dpr), top = Math.round(96 * dpr), gap = Math.round(46 * dpr);
    const c = document.createElement("canvas"); c.width = w + 2 * m; c.height = top + 2 * h + gap + Math.round(70 * dpr);
    const g = c.getContext("2d"); g.fillStyle = "#fffdf8"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = "#1d1f4f";
    g.font = `italic ${28 * dpr}px Garamond, Georgia, serif`; g.fillText(`“${D.sentences[S.s]}”`, m, top - 40 * dpr);
    g.font = `600 ${13 * dpr}px Inter, sans-serif`;
    cvs.forEach((cv, i) => { const y = top + i * (h + gap); g.fillText(D.voices[S.v[i]], m, y - 10 * dpr); g.drawImage(cv, m, y); });
    g.font = `${12 * dpr}px Mono, monospace`; g.fillStyle = "rgba(29,31,79,.6)";
    g.fillText(`Mimi · ${$("nlabel").textContent}`, m, c.height - 40 * dpr);
    g.fillText("A voice, painted · itsmikato.github.io/mimi-desk/paint", m, c.height - 20 * dpr);
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    const file = new File([blob], `mimi-painting-${D.voices[S.v[0]]}-${D.voices[S.v[1]]}.png`.toLowerCase(), { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ files: [file], title: "A voice, painted" }); return; } catch {}
    }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // speaker guess from one moment: ink alone, then paint up to each layer
  function chart() {
    const W = 640, H = 230, L = 46, R = 16, T = 14, B = 40, acc = D.voiceAcc;
    const X = (k) => L + (k - 1) / 31 * (W - L - R), Y = (p) => T + (1 - p / 0.8) * (H - T - B);
    let o = "";
    for (const p of [0, 0.2, 0.4, 0.6, 0.8]) o += `<line x1="${L}" x2="${W - R}" y1="${Y(p)}" y2="${Y(p)}" stroke="rgba(29,31,79,.1)"/><text x="${L - 8}" y="${Y(p) + 4}" text-anchor="end" fill="rgba(29,31,79,.6)">${p * 100}%</text>`;
    o += `<line x1="${L}" x2="${W - R}" y1="${Y(D.chance)}" y2="${Y(D.chance)}" stroke="#1d1f4f" stroke-dasharray="3 4" opacity=".5"/><text x="${W - R}" y="${Y(D.chance) - 6}" text-anchor="end" fill="rgba(29,31,79,.6)">blind guess ${Math.round(D.chance * 100)}%</text>`;
    o += `<path d="${acc.paint.map((p, i) => `${i ? "L" : "M"}${X(i + 2)},${Y(p)}`).join("")}" fill="none" stroke="#8a5cc2" stroke-width="2.5"/>`;
    o += `<circle cx="${X(1)}" cy="${Y(acc.ink)}" r="5" fill="#191b3f"/><text x="${X(1) + 10}" y="${Y(acc.ink) - 8}" fill="#191b3f">caption only ${Math.round(acc.ink * 100)}%</text>`;
    o += `<text x="${X(32)}" y="${Y(acc.paint[30]) - 10}" text-anchor="end" fill="#8a5cc2">all of the sketch ${Math.round(acc.paint[30] * 100)}%</text>`;
    for (const k of [1, 2, 8, 16, 32]) o += `<text x="${X(k)}" y="${H - B + 18}" text-anchor="middle" fill="rgba(29,31,79,.6)">${k}</text>`;
    o += `<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle" fill="rgba(29,31,79,.6)">layers (1 = caption, 2–32 = sketch up to that layer)</text>`;
    const n = S.n; if (n >= 1) o += `<circle cx="${X(n)}" cy="${Y(n === 1 ? acc.ink : acc.paint[n - 2])}" r="8" fill="none" stroke="#e5483d" stroke-width="2"/>`;
    $("chart").innerHTML = o;
  }

  function label(n) {
    if (n === 0) { $("who").textContent = ""; return "nothing yet"; }
    const acc = n === 1 ? D.voiceAcc.ink : D.voiceAcc.paint[n - 2], pc = (x) => Math.round(100 * x) + "%";
    $("who").textContent = `guess who speaks from one 80 ms moment of ${n === 1 ? "caption" : "sketch"}: right ${pc(acc)} of the time (chance ${pc(D.chance)})`;
    if (!S.ink) return n < 2 ? "no caption, no sketch: nothing" : `sketch only: layers 2–${n}, no caption`;
    if (n === 1) return "caption only: what is said";
    return `caption + ${n - 1} layer${n > 2 ? "s" : ""} of sketch`;
  }
  function render() {
    [...$("sentences").children].forEach((b, j) => b.classList.toggle("on", j === S.s));
    $("text").className = ""; $("text").textContent = `“${D.sentences[S.s]}”`;
    $("nlabel").innerHTML = label(S.n); chart();
    document.querySelectorAll("[data-style]").forEach((b) => b.classList.toggle("on", b.dataset.style === S.style));
    $("ink").textContent = S.ink ? "Caption on" : "Caption off";
    $("shared").hidden = S.style === "waves";
    $("ink").classList.toggle("on", S.ink); $("shared").classList.toggle("on", S.shared);
    const A = rec(S.s, S.v[0]), B = rec(S.s, S.v[1]);
    const sh = [shared(A, B), shared(B, A)];
    $("stat").textContent = S.v[0] === S.v[1] ? "" :
      `same ink mark at about the same moment: ${Math.round(100 * sh[0].size / A.frames)}% of ${D.voices[S.v[0]]}’s, ${Math.round(100 * sh[1].size / B.frames)}% of ${D.voices[S.v[1]]}’s`;
    [A, B].forEach((r, i) => {
      const ri = D.recordings.indexOf(r), dist = S.style !== "waves" || S.n < 1 ? "" :
        S.ink ? ` · layers 1–${S.n}: ${D.waves.distance[ri][S.n - 1].toFixed(1)} dB from the real recording`
        : S.n >= 2 && D.sketch ? ` · layers 2–${S.n}, no caption: ${D.sketch.distance[ri][S.n - 2].toFixed(1)} dB from the real recording` : "";
      rows[i].querySelector(".mono").textContent = `${r.frames} moments · ${(r.frames * 0.08).toFixed(1)} s${dist}`;
      const p = playing[i], now = p ? audio().currentTime - p.t0 : Infinity;   // while spoken: paint up to this moment
      paint(rows[i].querySelector("canvas"), r, S.n, now, S.shared ? sh[i] : null);
    });
  }
  (function tick() { if (playing.some(Boolean)) render(); requestAnimationFrame(tick); })();
  addEventListener("resize", render);
  render();
})();
