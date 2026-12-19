// Spectrum analysis of the recordings, all in the browser:
// an averaged spectrum per model size ("EQ curve") and a spectrogram per recording.
// The recordings are 24 kHz, so they hold frequencies up to 12 kHz.

const N = 2048, HOP = 512;
const MAX_HZ = 12000, MIN_HZ = 60;
const SPEC_HZ = 5000; // spectrograms show 0–5 kHz, where the harmonics and formants of a voice are

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k], ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br; im[i + k] = ai + bi;
        re[i + k + len / 2] = ar - br; im[i + k + len / 2] = ai - bi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

const hann = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));

// power spectra of all frames: frames[t][bin]
function frames(buffer) {
  const x = buffer.getChannelData(0), out = [], rms = [];
  for (let s = 0; s + N <= x.length; s += HOP) {
    const re = new Float32Array(N), im = new Float32Array(N);
    let e = 0;
    for (let i = 0; i < N; i++) { re[i] = x[s + i] * hann[i]; e += x[s + i] * x[s + i]; }
    fft(re, im);
    const p = new Float32Array(N / 2);
    for (let k = 0; k < N / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k];
    out.push(p); rms.push(Math.sqrt(e / N));
  }
  return { out, rms, binHz: buffer.sampleRate / N };
}

function analyse(buffer) {
  const { out, rms, binHz } = frames(buffer);
  // only frames with speech in them (louder than 10 % of the loudest frame)
  const loud = Math.max(...rms), speech = out.filter((_, i) => rms[i] > loud * 0.1);
  const avg = new Float32Array(N / 2);
  for (const p of speech) for (let k = 0; k < avg.length; k++) avg[k] += p[k] / speech.length;

  const maxBin = Math.floor(MAX_HZ / binHz);
  let total = 0, high = 0, centroid = 0;
  for (let k = 1; k < maxBin; k++) {
    total += avg[k]; centroid += avg[k] * k * binHz;
    if (k * binHz >= 4000) high += avg[k];
  }
  // flatness: how noise-like (1) or tonal (0) the sound is, averaged over speech frames
  let flat = 0;
  for (const p of speech) {
    let lg = 0, ar = 0, n = 0;
    for (let k = 2; k < maxBin; k++) { lg += Math.log(p[k] + 1e-12); ar += p[k]; n++; }
    flat += Math.exp(lg / n) / (ar / n);
  }
  // first and last frame with speech, so recordings can be lined up
  const isLoud = rms.map((r) => r > loud * 0.1);
  const start = isLoud.indexOf(true), end = isLoud.lastIndexOf(true);
  return {
    avg, binHz, out, maxBin, start, end, rms, hopSec: HOP / buffer.sampleRate, duration: buffer.duration,
    centroid: centroid / total,
    highShare: high / total,
    flatness: flat / speech.length,
  };
}

// the illustration's palette: navy for the full model, lavender, cyan and coral for the small ones
const PAL = { "en-100m": [28, 31, 77], "en-18m": [169, 154, 240], "en-7m": [98, 196, 230], "en-2m": [240, 100, 90] };
const rgb = (c) => `rgb(${c.join(",")})`;
const COLORS = Object.fromEntries(Object.entries(PAL).map(([k, v]) => [k, rgb(v)]));

function drawCurves(canvas, items) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext("2d"); g.scale(dpr, dpr);
  const L = 34, R = 8, T = 8, B = 22, pw = w - L - R, ph = h - T - B, RANGE = 60;
  const xOf = (hz) => L + (Math.log(hz / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ)) * pw;

  g.font = "11px Mono, monospace"; g.fillStyle = "rgba(20,20,20,.5)"; g.strokeStyle = "rgba(20,20,20,.1)";
  for (const hz of [100, 250, 500, 1000, 2000, 4000, 8000]) {
    const x = xOf(hz); g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke();
    g.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, x - 8, h - 6);
  }
  for (let db = 0; db >= -RANGE; db -= 20) {
    const y = T + (-db / RANGE) * ph; g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.stroke();
    g.fillText(`${db}`, 4, y + 4);
  }
  // every curve in dB, its loudest point at 0, smoothed over ~1/6 octave
  for (const it of items) {
    const { avg, binHz } = it.a;
    const db = Array.from(avg, (p) => 10 * Math.log10(p + 1e-12));
    const peak = Math.max(...db.slice(2, it.a.maxBin));
    g.beginPath(); g.lineWidth = it.id === "en-100m" ? 2.4 : 1.6; g.strokeStyle = COLORS[it.id];
    let first = true;
    for (let px = 0; px <= pw; px += 2) {
      const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, px / pw);
      const lo = Math.max(1, Math.floor((hz * 0.94) / binHz)), hi = Math.max(lo + 1, Math.ceil((hz * 1.06) / binHz));
      let s = 0; for (let k = lo; k < hi; k++) s += db[k]; const v = s / (hi - lo) - peak;
      const y = T + Math.min(1, -v / RANGE) * ph;
      first ? g.moveTo(L + px, y) : g.lineTo(L + px, y); first = false;
    }
    g.stroke();
  }
}

// Two spectrograms on top of each other. Each is cut to its speech and stretched to the
// same width; where both have energy the pixel is navy, where only one does it takes
// that one's colour. Shifted colour stripes = the same sound at a different moment.
const BOTH = [28, 31, 77], ONLY_A = [246, 160, 77]; // full model alone: the illustration's orange
// in the overlay the pale lavender of 18M fades into white, so it gets a deeper shade there
const OVERLAY_PAL = { ...PAL, "en-18m": [112, 88, 214] };

function inkGrid(a, W, H) {
  const specBins = Math.floor(SPEC_HZ / a.binHz), len = a.end - a.start + 1;
  let peak = -Infinity;
  const db = [];
  for (let f = a.start; f <= a.end; f++) {
    const row = new Float32Array(specBins);
    for (let k = 0; k < specBins; k++) { const d = 10 * Math.log10(a.out[f][k] + 1e-12); row[k] = d; if (d > peak) peak = d; }
    db.push(row);
  }
  const grid = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const k = Math.min(specBins - 1, Math.floor(((H - 1 - y) / (H - 1)) * specBins));
    for (let x = 0; x < W; x++) {
      const f = Math.min(len - 1, Math.floor((x / W) * len));
      const v = Math.max(0, Math.min(1, 1 + (db[f][k] - peak) / 60)); // 60 dB range
      grid[y * W + x] = Math.pow(v, 1.5);
    }
  }
  return grid;
}

function drawOverlay(canvas, a, b, ONLY_B) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height, img = g.createImageData(W, H);
  const A = inkGrid(a, W, H), B = inkGrid(b, W, H);
  for (let i = 0; i < W * H; i++) {
    const both = Math.min(A[i], B[i]), oa = A[i] - both, ob = B[i] - both, o = i * 4;
    for (let c = 0; c < 3; c++) {
      const v = 255 - both * (255 - BOTH[c]) - oa * 1.6 * (255 - ONLY_A[c]) - ob * 1.6 * (255 - ONLY_B[c]);
      img.data[o + c] = Math.max(0, Math.min(255, v));
    }
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

// Where a voice speaks and where it pauses: frames louder than ~-30 dB of the peak count as
// speech, gaps shorter than 100 ms are joined, so what is left are the real pauses.
function segments(a) {
  const sm = a.rms.map((_, i) => { let s = 0, n = 0; for (let j = i - 3; j <= i + 3; j++) if (a.rms[j] != null) { s += a.rms[j]; n++; } return s / n; });
  const thr = Math.max(...sm) * 0.03, out = [];
  let on = null;
  sm.forEach((v, i) => {
    if (v > thr && on === null) on = i;
    if ((v <= thr || i === sm.length - 1) && on !== null) { out.push([on * a.hopSec, i * a.hopSec]); on = null; }
  });
  const merged = [];
  for (const sg of out) {
    const last = merged[merged.length - 1];
    if (last && sg[0] - last[1] < 0.1) last[1] = sg[1]; else merged.push([...sg]);
  }
  return merged.filter((sg) => sg[1] - sg[0] > 0.06);
}

function drawTimeline(canvas, rows, maxT, playhead) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext("2d"); g.scale(dpr, dpr);
  const L = 52, R = 10, pw = w - L - R, xOf = (t) => L + (t / maxT) * pw;
  const rowH = 22, gap = 14, top = 8, bottom = top + rows.length * (rowH + gap) - gap;
  g.font = "11px Mono, monospace"; g.fillStyle = "rgba(29,31,79,.45)"; g.strokeStyle = "rgba(29,31,79,.08)"; g.lineWidth = 1;
  for (let t = 0; t <= maxT; t += 1) {
    const x = xOf(t); if (x > w - 24) break;
    g.beginPath(); g.moveTo(x, top - 4); g.lineTo(x, bottom + 4); g.stroke();
    g.fillText(`${t} s`, x - 6, h - 4);
  }
  // where the full model breathes: dashed guides through every row
  const ref = rows[0].segs;
  g.setLineDash([3, 3]); g.strokeStyle = "rgba(28,31,77,.55)"; g.lineWidth = 1.2;
  for (let i = 1; i < ref.length; i++) {
    const x = xOf((ref[i - 1][1] + ref[i][0]) / 2);
    g.beginPath(); g.moveTo(x, top - 4); g.lineTo(x, bottom + 4); g.stroke();
  }
  g.setLineDash([]);
  rows.forEach((row, r) => {
    const y = top + r * (rowH + gap);
    g.fillStyle = "#1d1f4f"; g.font = "600 13px Inter, sans-serif"; g.fillText(row.label, 0, y + rowH / 2 + 5);
    g.fillStyle = row.color;
    for (const [a, b] of row.segs) {
      const x = xOf(a), ww = Math.max(2, xOf(b) - x);
      g.beginPath(); g.roundRect(x, y, ww, rowH, Math.min(rowH / 2, ww / 2)); g.fill();
    }
  });
  if (playhead) {
    const y = top + playhead.row * (rowH + gap), x = xOf(playhead.t);
    g.fillStyle = "#f6a04d"; g.fillRect(x - 1.5, y - 5, 3, rowH + 10);
  }
}

window.renderAnalysis = function (sizes, buffers, ctx) {
  const items = sizes.map((s) => ({ ...s, a: analyse(buffers[s.id]) }));
  const curves = document.getElementById("curves");
  const draw = () => drawCurves(curves, items);
  draw(); addEventListener("resize", draw);

  document.getElementById("legend").innerHTML = items.map((it) =>
    `<span><i style="background:${COLORS[it.id]}"></i>${it.label}</span>`).join("");

  document.getElementById("metrics").innerHTML = `
    <tr><th></th>${items.map((it) => `<th>${it.label}</th>`).join("")}</tr>
    <tr><td>brightness <small>spectral centroid</small></td>${items.map((it) => `<td>${Math.round(it.a.centroid)} Hz</td>`).join("")}</tr>
    <tr><td>highs <small>share above 4 kHz</small></td>${items.map((it) => `<td>${(it.a.highShare * 100).toFixed(1)} %</td>`).join("")}</tr>
    <tr><td>noisiness <small>spectral flatness</small></td>${items.map((it) => `<td>${it.a.flatness.toFixed(3)}</td>`).join("")}</tr>`;

  // timing: all four in rows; then a zoom-in that lays one small model over the full one
  const full = items[0], others = items.slice(1);
  for (const it of items) it.segs = segments(it.a);
  const tl = document.getElementById("timeline"), plays = document.getElementById("timeline-play");
  const says = document.getElementById("timeline-says");
  const maxT = Math.ceil(Math.max(...items.map((it) => it.a.duration)));
  let playhead = null, src = null;
  const drawTl = () => drawTimeline(tl, items.map((it) => ({ label: it.label, segs: it.segs, color: COLORS[it.id] })), maxT, playhead);
  function play(r) {
    if (src) { src.onended = null; src.stop(); }
    ctx.resume();
    src = ctx.createBufferSource(); src.buffer = buffers[items[r].id]; src.connect(ctx.destination);
    const t0 = ctx.currentTime; src.start();
    src.onended = () => { playhead = null; src = null; drawTl(); };
    (function tick() { if (!src) return; playhead = { row: r, t: ctx.currentTime - t0 }; drawTl(); requestAnimationFrame(tick); })();
  }
  plays.innerHTML = items.map((it, r) => `<button data-r="${r}"><i style="background:${COLORS[it.id]}"></i>▶ ${it.label}</button>`).join("");
  plays.addEventListener("click", (e) => { const r = e.target.closest("button")?.dataset.r; if (r != null) play(+r); });

  const pauses = (segs) => segs.slice(1).map((sg, i) => (segs[i][1] + sg[0]) / 2);
  const f = (t) => `${t.toFixed(1)} s`;
  const list = (ts) => ts.length ? ts.map(f).join(", ").replace(/, ([^,]*)$/, " and $1") : "nowhere";
  const P0 = pauses(full.segs);
  // group the small models that pause in the same places
  const groups = [];
  for (const it of others) {
    const P = pauses(it.segs), k = list(P), g = groups.find((x) => x.k === k);
    g ? g.labels.push(it.label) : groups.push({ k, P, labels: [it.label] });
  }
  const names = (ls) => ls.join(" and ");
  says.innerHTML = `The full model breathes ${P0.length === 1 ? "once" : `${P0.length} times`}, at <b>${list(P0)}</b> (dashed line). ` +
    groups.map((g) => {
      const on = g.P.some((t) => P0.some((u) => Math.abs(u - t) < 0.3));
      return `<b>${names(g.labels)}</b> ${g.labels.length > 1 ? "pause" : "pauses"} at ${g.k}${on ? "" : " instead"}`;
    }).join("; ") + ".";

  const canvas = document.getElementById("overlay"), pick = document.getElementById("overlay-pick");
  const key = document.getElementById("overlay-key");
  let current = others[0];
  const show = () => {
    pick.querySelectorAll("button").forEach((btn) => btn.classList.toggle("on", btn.dataset.id === current.id));
    key.innerHTML = `<span><i style="background:${rgb(BOTH)}"></i>both voices</span>` +
      `<span><i style="background:${rgb(ONLY_A)}"></i>only ${full.label}</span>` +
      `<span><i style="background:${rgb(OVERLAY_PAL[current.id])}"></i>only ${current.label}</span>`;
    drawTl(); drawOverlay(canvas, full.a, current.a, OVERLAY_PAL[current.id]);
  };
  pick.innerHTML = others.map((it) => `<button data-id="${it.id}">${full.label} vs ${it.label}</button>`).join("");
  pick.addEventListener("click", (e) => {
    const id = e.target.dataset?.id; if (!id) return;
    current = others.find((it) => it.id === id); show();
  });
  show(); addEventListener("resize", show);
  return items;
};
