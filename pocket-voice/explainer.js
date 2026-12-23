// "How a voice gets made": an animated diagram of Pocket TTS, after Kyutai's own description,
// drawn in the mood of Quanta Magazine's editorial illustrations: a light scene with a soft,
// lightly speckled periwinkle cloud and faint sunset columns, the model's parts as navy circles
// with looping line art inside, and the 80 ms frames riding a coral-to-lavender ribbon.
//
// Text → backbone → one vector per 80 ms frame → sampling head (+ noise) → compressed frame
// → Mimi decoder → 24 kHz sound. The buttons resize each circle to its real parameter count
// (Kyutai, "The tiny TTS was actually 10x too big") and play that model reading the poem.

const PARTS = {
  // millions of parameters per part
  "en-100m": { label: "100M", text: 4.1, backbone: 75.6, head: 9.76, decoder: 10.3 },
  "en-18m": { label: "18M", text: 0, backbone: 14.7, head: 0.84, decoder: 2.6 }, // text table counted in backbone
  "en-7m": { label: "7M", text: 0, backbone: 3.4, head: 0.84, decoder: 2.6 },
  "en-2m": { label: "2M", text: 0, backbone: 0.78, head: 0.10, decoder: 1.0 },
};
const C = {
  night: "#1c1f4d", night2: "#33388a", arch: "#141638", coral: "#f0645a", orange: "#f6a04d",
  peach: "#f7c9a9", pink: "#ef8fae", lavender: "#a99af0", cyan: "#62c4e6", cream: "#f8eee4",
};
const LOOPS = [C.coral, C.orange, C.lavender, C.cyan, C.pink];
const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.append(e);
  return e;
};
const rnd = (i) => Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1);

window.renderExplainer = function (buffers, ctx) {
  const root = document.getElementById("explainer");
  const W = 720, H = 360, CY = 200;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Diagram of how Pocket TTS turns text into sound" }, root);

  // --- definitions: the night sky, the ribbon, and two kinds of print speckle ---------------
  const defs = el("defs", {}, svg);
  const cloud = el("radialGradient", { id: "cloud", cx: ".5", cy: ".5", r: ".5" }, defs);
  el("stop", { offset: "0", "stop-color": "#c9c3f4", "stop-opacity": ".75" }, cloud);
  el("stop", { offset: ".75", "stop-color": "#d9d5f7", "stop-opacity": ".45" }, cloud);
  el("stop", { offset: "1", "stop-color": "#e6e3fa", "stop-opacity": "0" }, cloud);
  const ribbon = el("linearGradient", { id: "ribbon", x1: "0", y1: "0", x2: "1", y2: "0" }, defs);
  el("stop", { offset: "0", "stop-color": C.peach }, ribbon);
  el("stop", { offset: ".45", "stop-color": C.coral }, ribbon);
  el("stop", { offset: "1", "stop-color": C.lavender }, ribbon);
  const column = el("linearGradient", { id: "column", x1: "0", y1: "0", x2: "0", y2: "1" }, defs);
  el("stop", { offset: "0", "stop-color": C.peach, "stop-opacity": ".45" }, column);
  el("stop", { offset: "1", "stop-color": C.pink, "stop-opacity": "0" }, column);
  // light speckle (white dots), for dark shapes
  const light = el("filter", { id: "speckle-light", x: "0", y: "0", width: "100%", height: "100%" }, defs);
  el("feTurbulence", { type: "fractalNoise", baseFrequency: "1.3", numOctaves: "1", seed: "4", result: "n" }, light);
  el("feColorMatrix", { in: "n", values: "0 0 0 0 1  0 0 0 0 0.96  0 0 0 0 0.92  0 0 0 22 -14.2", result: "dots" }, light);
  el("feComposite", { in: "dots", in2: "SourceGraphic", operator: "in" }, light); // speckle only inside the shape
  // soft periwinkle speckle, for the light cloud
  const dark = el("filter", { id: "speckle-dark", x: "0", y: "0", width: "100%", height: "100%" }, defs);
  el("feTurbulence", { type: "fractalNoise", baseFrequency: "1.2", numOctaves: "1", seed: "7", result: "n" }, dark);
  el("feColorMatrix", { in: "n", values: "0 0 0 0 0.36  0 0 0 0 0.37  0 0 0 0 0.82  0 0 0 18 -11.4", result: "dots" }, dark);
  el("feComposite", { in: "dots", in2: "SourceGraphic", operator: "in" }, dark);

  // --- the scene: white, faint sunset columns, a soft speckled cloud --------------------------
  el("rect", { x: 0, y: 0, width: W, height: H, rx: 12, fill: "#fff" }, svg);
  for (let i = 0; i < 6; i++) {
    const w = 30 + rnd(i + 3) * 34, x = 40 + i * 116 + rnd(i) * 30, top = 30 + rnd(i + 9) * 80;
    el("path", { d: `M ${x} ${H} L ${x} ${top + w / 2} A ${w / 2} ${w / 2} 0 0 1 ${x + w} ${top + w / 2} L ${x + w} ${H} Z`, fill: "url(#column)" }, svg);
  }
  let blob = "";
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2, k = 1 + 0.07 * Math.sin(3 * a + 1) + 0.04 * Math.cos(5 * a);
    blob += (i ? "L" : "M") + (360 + Math.cos(a) * 320 * k).toFixed(1) + " " + (CY - 6 + Math.sin(a) * 128 * k).toFixed(1);
  }
  el("path", { d: blob + "Z", fill: "url(#cloud)" }, svg);
  el("path", { d: blob + "Z", fill: "#000", filter: "url(#speckle-dark)", opacity: 0.35 }, svg);

  const X = { text: 60, backbone: 228, head: 410, decoder: 560, sound: 646 };
  const MAXSIDE = 150; // diameter of the largest circle (75.6M); area follows the parameter count
  const side = (m) => Math.max(16, Math.sqrt(m / 75.6) * MAXSIDE);

  // --- the ribbon: a gently waving band from text to sound -----------------------------------
  const ribbonPath = el("path", { fill: "none", stroke: "url(#ribbon)", "stroke-width": 7, "stroke-linecap": "round" }, svg);
  const yAt = (x, t) => CY + Math.sin(x / 38 + t * 1.6) * 5;
  function drawRibbon(t) {
    let d = "";
    for (let x = X.text; x <= X.sound; x += 6) d += (x === X.text ? "M" : "L") + x + " " + yAt(x, t).toFixed(1);
    ribbonPath.setAttribute("d", d);
  }
  // noise falls in from the top as small coloured dots (random numbers)
  el("text", { x: X.head + 12, y: 34, class: "qlabel" }, svg).textContent = "noise";

  el("text", { x: X.text - 4, y: CY - 30, class: "qtext", "text-anchor": "middle" }, svg).textContent = "“Hope is";
  el("text", { x: X.text - 4, y: CY - 14, class: "qtext", "text-anchor": "middle" }, svg).textContent = "the thing…”";
  el("text", { x: X.text, y: CY + 36, class: "qlabel", "text-anchor": "middle" }, svg).textContent = "text";
  el("text", { x: X.sound + 22, y: CY + 36, class: "qlabel", "text-anchor": "middle" }, svg).textContent = "sound";

  const pulses = el("g", {}, svg);
  const noiseDigits = el("g", {}, svg);

  // --- the parts: navy circles, a faint white speckle, looping line art inside ------------------------
  const boxes = {};
  for (const part of ["backbone", "head", "decoder"]) {
    const g = el("g", {}, svg);
    const arch = el("path", { fill: C.arch }, g);
    const speck = el("path", { fill: "#000", filter: "url(#speckle-light)", opacity: 0.25 }, g);
    const art = el("g", { fill: "none", "stroke-width": 2.2, "stroke-linecap": "round" }, g);
    const name = el("text", { class: "qname", "text-anchor": "middle" }, g);
    name.textContent = { backbone: "backbone", head: "sampling head", decoder: "Mimi decoder" }[part];
    const size = el("text", { class: "qsize", "text-anchor": "middle" }, g);
    boxes[part] = { arch, speck, art, name, size };
  }

  // looping line art: knots for the backbone, scattered sparks for the head, a waveform for the decoder
  function drawArt(part, cx, cy, w) {
    const a = boxes[part].art; a.replaceChildren();
    if (w < 24) return;
    const r = w * 0.27;
    if (part === "backbone") {
      for (let i = 0; i < 3; i++) {
        el("ellipse", { cx, cy: cy, rx: r, ry: r * 0.45, stroke: LOOPS[i], transform: `rotate(${i * 60} ${cx} ${cy})` }, a);
      }
      el("circle", { cx, cy: cy, r: r * 0.28, stroke: LOOPS[3] }, a);
    } else if (part === "head") {
      for (let i = 0; i < 7; i++) {
        const ang = rnd(i + 5) * 6.28, d = r * (0.3 + rnd(i + 15) * 0.7);
        el("circle", { cx: cx + Math.cos(ang) * d, cy: cy + Math.sin(ang) * d, r: 1.6, fill: LOOPS[i % 5], stroke: "none" }, a);
      }
      el("path", { d: `M ${cx - r} ${cy + r} Q ${cx} ${cy - r} ${cx + r} ${cy + r}`, stroke: C.cyan }, a);
    } else {
      let d = "";
      for (let i = 0; i <= 36; i++) {
        const px = cx - r + (i / 36) * 2 * r, env = Math.sin((i / 36) * Math.PI);
        d += (i ? "L" : "M") + px.toFixed(1) + " " + (cy + Math.sin(i * 1.25) * env * r * 0.7).toFixed(1);
      }
      el("path", { d, stroke: C.orange }, a);
    }
  }

  function place(part, w) {
    const b = boxes[part], r = w / 2, x = X[part] - r;
    const d = `M ${x} ${CY} a ${r} ${r} 0 1 0 ${w} 0 a ${r} ${r} 0 1 0 ${-w} 0 Z`;
    b.arch.setAttribute("d", d); b.speck.setAttribute("d", d);
    drawArt(part, X[part], CY, w);
    const below = CY + r + 18;
    b.name.setAttribute("x", X[part]); b.name.setAttribute("y", Math.max(below, CY + 40));
    b.size.setAttribute("x", X[part]); b.size.setAttribute("y", Math.max(below, CY + 40) + 15);
  }
  let shown = {};
  function setSize(id, animate) {
    const p = PARTS[id], start = performance.now(), from = { ...shown }, to = {};
    for (const part of ["backbone", "head", "decoder"]) {
      to[part] = side(p[part]);
      boxes[part].size.textContent = `${{ backbone: "planner", head: "performer", decoder: "unpacker" }[part]} · ${p[part] < 1 ? p[part].toFixed(2) : p[part].toFixed(1)}M`;
    }
    (function tween(now) {
      const t = animate ? Math.min(1, (now - start) / 750) : 1, e = 1 - Math.pow(1 - t, 3);
      for (const part of ["backbone", "head", "decoder"]) {
        const f = from[part] ?? to[part], w = f + (to[part] - f) * e;
        place(part, w); shown[part] = w;
      }
      if (t < 1) requestAnimationFrame(tween);
    })(start);
  }

  // --- motion ---------------------------------------------------------------------------------
  const wave = el("path", { fill: "none", stroke: C.coral, "stroke-width": 2.2, "stroke-linecap": "round" }, svg);
  let frames = [], playing = null, amp = new Array(34).fill(0), clock = 0;
  function draw(dt) {
    clock += dt;
    drawRibbon(clock);
    pulses.replaceChildren(); noiseDigits.replaceChildren();
    for (const f of frames) {
      f.t += dt;
      const x = X.text + 12 + f.t * 230;
      if (x > X.decoder) { f.done = true; continue; }
      el("circle", { cx: x, cy: yAt(x, clock), r: x < X.head ? 5 : 3.8, fill: x < X.head ? C.orange : C.cyan, stroke: "#fff", "stroke-width": 1.2 }, pulses);
    }
    frames = frames.filter((f) => !f.done);
    // noise: a light drizzle of small dots of random size, falling into the sampling head
    if (playing) for (let i = 0; i < 7; i++) {
      const u = (clock * 0.7 + i / 7) % 1, n = i + Math.floor(clock * 0.7 + i / 7) * 7;
      el("circle", {
        cx: X.head + (rnd(n) - 0.5) * 22, cy: 44 + u * (CY - 110),
        r: 1.2 + rnd(n + 31) * 2.2, fill: LOOPS[n % LOOPS.length], opacity: 0.85 - u * 0.4,
      }, noiseDigits);
    }
    amp.shift(); amp.push(playing ? 0.3 + 0.7 * Math.abs(Math.sin(performance.now() / 65)) : 0.08);
    let d = "";
    for (let i = 0; i < amp.length; i++) {
      const x = X.sound + 8 + i * 1.2, y = CY + Math.sin(i * 0.95) * amp[i] * 18;
      d += (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }
    wave.setAttribute("d", d);
  }
  let last = performance.now(), sinceFrame = 0;
  (function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (playing) { sinceFrame += dt; while (sinceFrame >= 0.08) { frames.push({ t: 0 }); sinceFrame -= 0.08; } }
    draw(dt);
    requestAnimationFrame(loop);
  })(performance.now());

  // --- buttons ----------------------------------------------------------------------------------
  const bar = document.getElementById("explainer-sizes");
  let source = null;
  for (const [id, p] of Object.entries(PARTS)) {
    const b = document.createElement("button");
    b.textContent = p.label; b.dataset.id = id;
    b.onclick = () => {
      bar.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      setSize(id, true);
      const total = p.backbone + p.head + p.decoder + p.text;
      document.getElementById("explainer-total").textContent =
        `${p.label} in total · backbone ${(p.backbone / total * 100).toFixed(0)} % · decoder ${(p.decoder / total * 100).toFixed(0)} %`;
      if (source) { source.onended = null; source.stop(); }
      ctx.resume();
      source = ctx.createBufferSource(); source.buffer = buffers[id]; source.connect(ctx.destination);
      source.start(); playing = id; sinceFrame = 0.08;
      source.onended = () => { playing = null; };
    };
    bar.append(b);
  }
  setSize("en-100m", false);
  bar.querySelector("button").classList.add("on");
  document.getElementById("explainer-total").textContent = "100M in total · backbone 76 % · decoder 10 %";
};
