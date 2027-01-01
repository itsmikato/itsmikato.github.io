// table.js – the table of "Scent": shows a game of engine.mjs, takes your moves, plays the other divers
import { newGame, spots, swims, smells, lay, crawl, end, think, choose, stuck, score, count, PLACES, SPECIES } from "./engine.mjs";
const $ = (id) => document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms)), pic = (id) => `../play/cards/${id}.webp`;
const INK = ["#ff665e", "#765ba7", "#00a95c", "#ffe800", "#ff48b0", "#00838a"], NAMES = ["you", "Ola", "Mar", "Sol"];
// phase: "food" = choose a card and a field, "swim" = choose where to swim, "ask" = choose an animal's way, "" = not your turn
let game, phase = "", picked = -1, pending = null, asking = null, run = 0, began = 0, fresh = -1;
const el = (tag, cls, html = "") => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };
const say = (t) => { $("say").textContent = t; }, put = (e, f) => { e.style.setProperty("--x", f % 4); e.style.setProperty("--y", f >> 2); return e; };

/* everything on the map keeps its element, so it glides */
const things = new Map();
function thing(id, make) { let e = things.get(id); if (!e) { e = make(); things.set(id, e); } if (!e.isConnected) $("sea").append(e); return e; }
function sea() {
    const seen = new Set(), use = (id, f, make) => { seen.add(id); return put(thing(id, make), f); };
    game.food.forEach((c, f) => { if (c) use(c.id, f, () => el("div", "food", `<div class="in"><img src="${pic(c.id)}" alt="${PLACES[c.p]}"></div>`)).classList.toggle("fresh", fresh === f); });
    for (const a of game.animals) {
        const e = use("a" + a.id, a.at, () => { const d = el("div", "animal", `<div class="in"><img src="${pic("animal-" + a.id)}" alt="${SPECIES[a.kind].name}"></div><span class="eats">${PLACES[a.eats]}</span>`); d.style.setProperty("--c", INK[a.eats]); return d; });
        e.querySelectorAll(".way").forEach((w) => w.remove());
        for (const to of smells(game, a)) { const dx = to % 4 - a.at % 4, dy = (to >> 2) - (a.at >> 2), w = el("span", "way", '<svg viewBox="0 0 24 24"><path d="M5 3 21 12 5 21Z"/></svg>'); w.style.cssText = `--dx:${dx};--dy:${dy};--r:${Math.atan2(dy, dx)}rad`; e.append(w); }
    }
    game.players.forEach((p, i) => use("p" + i, pending?.to !== undefined && i === 0 ? pending.to : p.at, () => { const d = el("div", "pawn", `<i class="diver${i ? "" : " you"}">${NAMES[i][0].toUpperCase()}</i>`); d.style.setProperty("--i", i); return d; }));
    for (const [id, e] of things) if (!seen.has(id)) { e.remove(); things.delete(id); }
    $("sea").querySelectorAll(".spot").forEach((e) => e.remove());
    const where = phase === "food" && picked >= 0 ? spots(game, game.players[0].hand[picked].p) : phase === "swim" ? swims(game, 0) : phase === "ask" ? asking.ways : [];
    for (const f of where) { const here = phase === "swim" && f === game.players[0].at, e = put(el("button", `spot${phase === "food" ? "" : " " + phase}${here ? " here" : ""}`, here ? "<b><span>stay</span></b>" : ""), f); e.dataset.f = f; e.setAttribute("aria-label", `${phase === "food" ? "lay food at" : phase === "swim" ? "swim to" : "crawl to"} column ${f % 4 + 1}, row ${(f >> 2) + 1}`); e.onclick = () => tap(f); $("sea").append(e); }
}
const guide = (pl, i, on) => el("div", `guide${on ? " on" : ""}`, `<h3><span>${NAMES[i]}</span><span>${pl.deep ? `<span class="deep">${pl.deep} deep</span> ` : ""}${score(pl)}</span></h3><div>${count(pl).map((n, k) => (n ? `<span class="kind"><span class="card" style="display:block"><img src="${pic(`animal-${k}-0`)}" alt="${SPECIES[k].name}"></span>${n > 1 ? `<i>${n}</i>` : ""}</span>` : "")).join("")}</div>`);
function hand() {
    $("hand").className = phase === "food" ? "" : "wait";
    $("hand").replaceChildren(...game.players[0].hand.map((c, i) => {
        const e = el("button", "", `<div class="card"><img src="${pic(c.id)}" alt=""></div>${PLACES[c.p]}`); e.setAttribute("aria-pressed", i === picked); e.disabled = phase !== "food"; if (pending && pending.i === i) e.style.visibility = "hidden";
        e.onpointerdown = (ev) => drag(ev, i, c); e.onclick = () => { if (!dragged) pick(i === picked ? -1 : i); }; return e;
    }));
}
function all() {
    sea(); hand(); $("guides").replaceChildren(...game.players.map((p, i) => guide(p, i, !game.over && i === game.turn))); $("back").hidden = phase !== "swim" || !pending || pending.f === null;
    const on = { food: 0, swim: 1, ask: 2 }[phase]; $("steps").querySelectorAll("li").forEach((e, i) => e.classList.toggle("on", i === on)); $("left").textContent = `${game.stack.length} more animals, ${game.deck.length} more food cards`;
}
const last = () => (game.stack.length && game.deck.length ? "" : "Last round. ");
function pick(i) { if (phase !== "food") return; picked = i; say(i < 0 ? `${last()}Your turn. Choose some food.` : spots(game, game.players[0].hand[i].p).length ? "Where do you lay it?" : "This one fits nowhere now. Choose another."); all(); }
/* food and swimming are only tried out until both are chosen */
function tap(f) {
    if (phase === "food") { const c = game.players[0].hand[picked]; pending = { i: picked, f, c, was: game.food[f] }; game.food[f] = c; fresh = f; picked = -1; phase = "swim"; say("Now swim, up to two fields."); all(); }
    else if (phase === "swim") { const p = pending; undo(); phase = ""; pending = null; turn(p.i, p.f, f); }
    else if (phase === "ask") { phase = ""; asking.done(f); }
}
const undo = () => { if (pending && pending.f !== null) game.food[pending.f] = pending.was; };
$("back").onclick = () => { if (phase !== "swim") return; const i = pending.i; undo(); pending = null; fresh = -1; phase = "food"; pick(i); };
let dragged = false;
function drag(ev, i, c) {
    dragged = false; if (phase !== "food" || ev.button || !ev.isPrimary) return; const x0 = ev.clientX, y0 = ev.clientY, me = run; let ghost = null, aim = null;
    const move = (e) => {
        if (e.pointerId !== ev.pointerId) return;      // another finger
        if (!ghost) { if (Math.hypot(e.clientX - x0, e.clientY - y0) < 9) return; dragged = true; picked = i; sea(); ghost = el("div", "card drag", `<img src="${pic(c.id)}" alt="">`); document.body.append(ghost); $("hand").children[i].style.opacity = 0.25; }
        ghost.style.left = `${e.clientX}px`; ghost.style.top = `${e.clientY}px`; const now = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".spot"); if (now !== aim) { aim?.classList.remove("aim"); now?.classList.add("aim"); aim = now; }
    };
    const stop = (e) => { if (e.pointerId !== ev.pointerId) return; removeEventListener("pointermove", move); removeEventListener("pointerup", stop); removeEventListener("pointercancel", stop); if (!ghost) return; ghost.remove(); setTimeout(() => { dragged = false; }); if (me !== run) return; if (aim && e.type === "pointerup") tap(+aim.dataset.f); else pick(-1); };
    addEventListener("pointermove", move); addEventListener("pointerup", stop); addEventListener("pointercancel", stop);
}

/* one whole turn: food, swim, then every animal crawls */
async function turn(i, f, to) {
    const me = run, who = game.turn, you = who === 0, name = NAMES[who], from = game.players[who].at, c = f === null ? null : game.players[who].hand[i], crawlers = lay(game, i, f, to);
    fresh = f ?? -1;
    if (!you) { game.players[who].at = from; say(c ? `${name} lays ${PLACES[c.p]}.` : `${name} takes new cards.`); all(); await wait(900); if (me !== run) return; game.players[who].at = to; if (to !== from) say(`${name} swims.`); }
    all(); await wait(to !== from ? 650 : 250);
    for (const a of crawlers) {
        if (me !== run) return; const ways = smells(game, a); if (!ways.length) continue; let way = ways[0];
        if (ways.length > 1 && you) { say(`The ${SPECIES[a.kind].name} could go two ways. You choose.`); phase = "ask"; way = await new Promise((done) => { asking = { ways, done }; all(); things.get("a" + a.id).classList.add("on"); }); if (me !== run) return; things.get("a" + a.id)?.classList.remove("on"); }
        else if (ways.length > 1) way = choose(game, ways);
        if (phase !== "ask") say(`The ${SPECIES[a.kind].name} smells ${PLACES[a.eats]}.`);
        const e = things.get("a" + a.id), r = crawl(game, a, way); e.querySelectorAll(".way").forEach((w) => w.remove()); $("sea").querySelectorAll(".spot").forEach((s) => s.remove()); put(e, way); await wait(r ? 750 : 560); if (me !== run) return;
        if (r) { await reveal(a, `${r.who ? NAMES[r.who] : "You"} found the ${SPECIES[a.kind].name}${r.deep ? " in the deep" : ""}${r.who ? "." : "!"}`, r.who === 0); if (me !== run) return; }
        all();
    }
    fresh = -1; end(game); all(); await wait(300); if (me === run) next();
}
async function reveal(a, text, long) {
    const me = run, s = $("show"), img = s.querySelector("img"); img.src = pic("animal-" + a.id); await img.decode().catch(() => {}); if (me !== run) return; s.querySelector("p").textContent = text; say(text); s.hidden = false;
    await Promise.race([wait(long ? 2200 : 1400), new Promise((r) => { s.onclick = r; })]); if (me === run) s.hidden = true;
}
async function next() {
    const me = run; if (game.over) { phase = ""; all(); return finish(); }
    if (game.turn === 0) { if (stuck(game)) { phase = "swim"; pending = { i: -1, f: null }; say("No food fits. You get new cards. Swim first."); all(); return; } phase = "food"; pick(-1); return; }
    phase = ""; all(); say(`${NAMES[game.turn]} is thinking …`); await wait(500); if (me !== run) return; const m = think(game, 0.8, 5); turn(m.i, m.f, m.to);
}
function start(n) {
    run++; game = newGame(NAMES.slice(0, n + 1).map((name) => ({ name }))); phase = ""; picked = -1; pending = asking = null; fresh = -1; began = Date.now(); $("show").hidden = true; $("sea").replaceChildren(); things.clear(); next();
}

/* the end, and notes about the game: they stay in this browser */
const saved = () => { try { return JSON.parse(localStorage.getItem("scent-notes")) || []; } catch { return []; } };
function finish() {
    say("Everyone swims up."); const pts = game.players.map(score), top = Math.max(...pts), best = pts.flatMap((v, i) => (v === top ? [i] : []));
    $("won").textContent = best.length > 1 ? `${best.map((i) => NAMES[i]).join(" and ").replace(/^you/, "You")} share first place` : best[0] === 0 ? "You know these animals best" : `${NAMES[best[0]]} knows these animals best`;
    $("result").replaceChildren(...game.players.map((p, i) => [p, i]).sort((a, b) => pts[b[1]] - pts[a[1]]).map(([p, i]) => guide(p, i, best.includes(i))));
    $("note").value = ""; document.querySelectorAll("[name=fun]").forEach((e) => { e.checked = false; }); $("end").showModal();
}
function keep() {
    const fun = document.querySelector("[name=fun]:checked"), note = $("note").value.trim(); if (!fun && !note) return;
    const list = saved(); list.push({ when: new Date().toLocaleString("sv").slice(0, 16), divers: game.players.length, minutes: Math.round((Date.now() - began) / 60000), turns: game.moves, points: game.players.map(score).join("/"), fun: fun?.parentElement.textContent || "-", note });
    try { localStorage.setItem("scent-notes", JSON.stringify(list)); } catch { /* private window: the notes are gone after this game */ }
    $("note").value = ""; if (fun) fun.checked = false;
}
$("next").onclick = () => { keep(); $("end").close(); $("start").showModal(); };
$("copy").onclick = async () => {
    keep(); const t = saved().map((o) => `Scent · ${o.when} · ${o.divers} players · ${o.minutes} min · ${o.turns} turns · points ${o.points} · fun: ${o.fun}${o.note ? `\n  ${o.note}` : ""}`).join("\n");
    let ok = true; try { await navigator.clipboard.writeText(t); } catch { $("note").value = t; $("note").select(); ok = document.execCommand("copy"); if (ok) $("note").value = ""; }      // no clipboard over plain Wi-Fi, or refused
    $("copy").textContent = !t ? "no notes yet" : ok ? "copied" : "copy them from the field"; setTimeout(() => { $("copy").textContent = "copy all my notes"; }, 2500);
};
$("go").onclick = () => start(+document.querySelector("[name=n]:checked").value);
$("again").onclick = () => { $("rules").close(); $("start").showModal(); };
$("how").onclick = () => $("rules").showModal();
$("end").addEventListener("cancel", (e) => e.preventDefault()); $("start").addEventListener("cancel", (e) => { if (!game || game.over) e.preventDefault(); });
$("start").showModal();
setTimeout(() => { for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) { new Image().src = pic(`place-${i}-${k}`); if (k < 3) new Image().src = pic(`animal-${i}-${k}`); } }, 600);
