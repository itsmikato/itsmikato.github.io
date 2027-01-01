// table.js – the table to play on: shows a game of engine.mjs, takes your moves, plays the other divers
import { newGame, spots, finds, play, think, box, score, count, PLACES, SPECIES } from "./engine.mjs";
const $ = (id) => document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms)), pic = (id) => `cards/${id}.webp`;
const INK = ["#ff665e", "#765ba7", "#00a95c", "#ffe800", "#ff48b0", "#00838a"], NAMES = ["you", "Ola", "Mar", "Sol"];
let game, picked = -1, busy = true, hints = false, run = 0, began = 0;
const el = (tag, cls, html = "") => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };
const say = (t) => { $("say").textContent = t; }, mine = () => !busy && !game.over && game.turn === 0;

/* the reef: cards keep their element, so they glide when the reef gets bigger */
const cards = new Map(), key = (x, y) => `${x},${y}`;
function reef() {
    const b = box(game), room = $("reef").getBoundingClientRect(), gap = 6, open = picked >= 0 && mine() ? spots(game, game.players[0].hand[picked].p) : [];
    // always room for one more card on each side that can still grow
    const wide = b.x1 - b.x0 < 4 ? 1 : 0, high = b.y1 - b.y0 < 4 ? 1 : 0, x0 = b.x0 - wide, y0 = b.y0 - high, nx = b.x1 - b.x0 + 1 + 2 * wide, ny = b.y1 - b.y0 + 1 + 2 * high;
    const w = Math.max(10, Math.min((room.width - gap * (nx - 1)) / nx, (room.height - gap * (ny - 1)) / ny * 63 / 88, 150)), h = w * 88 / 63, left = (room.width - nx * (w + gap) + gap) / 2, top = (room.height - ny * (h + gap) + gap) / 2;
    const put = (e, x, y) => { e.style.width = `${w}px`; e.style.transform = `translate(${left + (x - x0) * (w + gap)}px, ${top + (y - y0) * (h + gap)}px)`; };
    for (const { x, y, card } of game.reef.values()) {
        let e = cards.get(key(x, y));
        if (!e || e.dataset.id !== card.id) { e?.remove(); e = el("div", "card laid", `<img src="${pic(card.id)}" alt="${PLACES[card.p]}">`); e.dataset.id = card.id; cards.set(key(x, y), e); $("table").append(e); }
        put(e, x, y);
    }
    $("table").querySelectorAll(".spot").forEach((e) => e.remove());
    for (const s of open) {
        const p = game.players[0].hand[picked].p, good = hints && finds(game, p, s.x, s.y).length, e = el("button", `spot${s.over ? " over" : ""}${good ? " good" : ""}`);
        e.dataset.x = s.x; e.dataset.y = s.y; e.setAttribute("aria-label", `lay ${PLACES[p]} ${s.over ? "on top of" : "at"} column ${s.x - b.x0 + 1}, row ${s.y - b.y0 + 1}${good ? ", finds an animal" : ""}`); put(e, s.x, s.y); e.onclick = () => lay(s.x, s.y); $("table").append(e);
    }
}
function traces() {
    $("traces").replaceChildren(...game.open.map((t) => {
        const e = el("button", "trace", `<div class="card"><img src="${pic("trace-" + t.id)}" alt="trace"></div><ul>${t.need.map((p) => `<li style="--c:${INK[p]}">${PLACES[p]}</li>`).join("")}</ul>`);
        e.dataset.id = t.id; e.onclick = () => { $("zoom").querySelector("img").src = pic("trace-" + t.id); $("zoom").showModal(); }; return e;
    }), el("p", "left", game.stack.length ? `${game.stack.length} more in the stack` : "last round"));
}
const guide = (pl, i, on) => el("div", `guide${on ? " on" : ""}`, `<h3><span>${NAMES[i]}</span><span>${score(pl)}</span></h3><div>${count(pl).map((n, k) => (n ? `<span class="kind"><span class="card" style="display:block"><img src="${pic(`animal-${k}-0`)}" alt="${SPECIES[k].name}"></span>${n > 1 ? `<i>${n}</i>` : ""}</span>` : "")).join("")}</div>`);
const guides = () => $("guides").replaceChildren(...game.players.map((p, i) => guide(p, i, !game.over && i === game.turn)));
function hand() {
    $("hand").className = mine() ? "" : "wait";
    $("hand").replaceChildren(...game.players[0].hand.map((c, i) => {
        const e = el("button", "", `<div class="card"><img src="${pic(c.id)}" alt=""></div>${PLACES[c.p]}`); e.setAttribute("aria-pressed", i === picked); e.disabled = !mine();
        e.onpointerdown = (ev) => drag(ev, i, c); e.onclick = () => { if (dragged) return; pick(i === picked ? -1 : i); }; return e;
    }));
}
const all = () => { reef(); traces(); guides(); hand(); };
function pick(i) { if (!mine()) return; picked = i; say(i < 0 ? "Your turn. Choose a card." : game.reef.size === 25 ? "The reef is full. Lay it on top of a different place." : "Now choose where to lay it."); hand(); reef(); }

/* a card can also be dragged into the reef */
let dragged = false;
function drag(ev, i, c) {
    dragged = false; if (!mine() || ev.button || !ev.isPrimary) return; const x0 = ev.clientX, y0 = ev.clientY; let ghost = null, aim = null;
    const move = (e) => {
        if (e.pointerId !== ev.pointerId) return;      // another finger
        if (!ghost) { if (Math.hypot(e.clientX - x0, e.clientY - y0) < 9) return; dragged = true; picked = i; reef(); ghost = el("div", "card drag", `<img src="${pic(c.id)}" alt="">`); document.body.append(ghost); $("hand").children[i].style.opacity = 0.25; }
        ghost.style.left = `${e.clientX}px`; ghost.style.top = `${e.clientY}px`; const now = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".spot"); if (now !== aim) { aim?.classList.remove("aim"); now?.classList.add("aim"); aim = now; }
    };
    const end = (e) => { if (e.pointerId !== ev.pointerId) return; removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); if (!ghost) return; ghost.remove(); setTimeout(() => { dragged = false; }); if (aim && e.type === "pointerup") lay(+aim.dataset.x, +aim.dataset.y); else pick(-1); };
    addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end);
}

async function lay(x, y) { if (!mine() || picked < 0) return; const i = picked; busy = true; picked = -1; await step(i, x, y); next(); }
/* one move: lay the card, show what it found, fill up */
async function step(i, x, y) {
    const me = run, r = play(game, i, x, y), who = NAMES[r.who], you = r.who === 0;
    say(you ? `You laid ${PLACES[r.card.p]}.` : `${who} laid ${PLACES[r.card.p]}.`); reef(); hand();
    cards.forEach((e) => e.classList.remove("new")); cards.get(key(x, y)).classList.add("new"); await wait(you ? 350 : 700);
    for (const { trace, cells } of r.got) {
        if (me !== run) return;
        cells.forEach(([a, b]) => cards.get(key(a, b)).classList.add("found")); await wait(you ? 700 : 900); if (me !== run) return;
        await reveal(trace, you ? `You found the ${SPECIES[trace.kind].name}!` : `${who} found the ${SPECIES[trace.kind].name}.`, you); cards.forEach((e) => e.classList.remove("found"));
    }
    if (me === run) all();
}
async function reveal(trace, text, long) {
    const me = run, s = $("show"), f = s.querySelector(".flip"), [a, b] = f.children; f.classList.remove("turn"); a.src = pic("trace-" + trace.id); b.src = pic("animal-" + trace.id); s.querySelector("p").textContent = "";
    await Promise.all([a, b].map((q) => q.decode().catch(() => {}))); if (me !== run) return; s.hidden = false; await wait(long ? 650 : 350); if (me !== run) return; f.classList.add("turn"); await wait(500); s.querySelector("p").textContent = text; say(text);
    await Promise.race([wait(long ? 2400 : 1500), new Promise((r) => { s.onclick = r; })]); if (me === run) s.hidden = true;
}
async function next() {
    const me = run; busy = true;
    while (me === run && !game.over && game.turn !== 0) { all(); say(`${NAMES[game.turn]} is looking around …`); await wait(850); if (me !== run) return; const m = think(game); await step(m.i, m.x, m.y); }
    if (me !== run) return; busy = false; all(); if (game.over) return finish(); say((game.stack.length ? "" : "Last round. ") + "Your turn. Choose a card.");
}
function start(n) {
    run++; game = newGame(NAMES.slice(0, n + 1).map((name) => ({ name }))); picked = -1; began = Date.now(); $("show").hidden = true; $("table").replaceChildren(); cards.clear(); all(); next();
}

/* the end, and notes about the game: they stay in this browser */
const saved = () => { try { return JSON.parse(localStorage.getItem("field-guide-notes")) || []; } catch { return []; } };
function finish() {
    say("The reef is mapped."); const pts = game.players.map(score), top = Math.max(...pts), best = pts.flatMap((v, i) => (v === top ? [i] : []));
    $("won").textContent = best.length > 1 ? `${best.map((i) => NAMES[i]).join(" and ").replace(/^you/, "You")} share first place` : best[0] === 0 ? "You know this reef best" : `${NAMES[best[0]]} knows this reef best`;
    $("result").replaceChildren(...game.players.map((p, i) => [p, i]).sort((a, b) => pts[b[1]] - pts[a[1]]).map(([p, i]) => guide(p, i, best.includes(i))));
    $("note").value = ""; document.querySelectorAll("[name=fun]").forEach((e) => { e.checked = false; }); $("end").showModal();
}
function keep() {
    const fun = document.querySelector("[name=fun]:checked"), note = $("note").value.trim(); if (!fun && !note) return;
    const list = saved(); list.push({ when: new Date().toLocaleString("sv").slice(0, 16), divers: game.players.length, minutes: Math.round((Date.now() - began) / 60000), turns: game.moves, points: game.players.map(score).join("/"), hints, fun: fun?.parentElement.textContent || "-", note });
    try { localStorage.setItem("field-guide-notes", JSON.stringify(list)); } catch { /* private window: the notes are gone after this game */ }
    $("note").value = ""; if (fun) fun.checked = false;
}
$("next").onclick = () => { keep(); $("end").close(); $("start").showModal(); };
$("copy").onclick = async () => { keep(); const t = saved().map((o) => `${o.when} · ${o.divers} players · ${o.minutes} min · ${o.turns} turns · points ${o.points}${o.hints ? " · with hints" : ""} · fun: ${o.fun}${o.note ? `\n  ${o.note}` : ""}`).join("\n"); let ok = true; try { await navigator.clipboard.writeText(t); } catch { $("note").value = t; $("note").select(); ok = document.execCommand("copy"); if (ok) $("note").value = ""; }   // no clipboard over plain Wi-Fi, or refused
    $("copy").textContent = !t ? "no notes yet" : ok ? "copied" : "copy them from the field"; setTimeout(() => { $("copy").textContent = "copy all my notes"; }, 2500); };
$("go").onclick = () => start(+document.querySelector("[name=n]:checked").value);
$("again").onclick = () => { $("rules").close(); $("start").showModal(); };
$("how").onclick = () => $("rules").showModal();
$("hint").onclick = () => { hints = !hints; $("hint").setAttribute("aria-pressed", hints); if (game) reef(); };
$("end").addEventListener("cancel", (e) => e.preventDefault()); $("start").addEventListener("cancel", (e) => { if (!game || game.over) e.preventDefault(); });
$("zoom").onclick = () => $("zoom").close();
new ResizeObserver(() => { if (game) reef(); }).observe($("reef"));
$("start").showModal();
// load the rest of the pictures quietly
setTimeout(() => { for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) { new Image().src = pic(`place-${i}-${k}`); if (k < 3) { new Image().src = pic(`trace-${i}-${k}`); new Image().src = pic(`animal-${i}-${k}`); } } }, 600);
