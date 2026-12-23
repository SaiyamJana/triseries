const io_ = io(), D = {}; let S, me = localStorage.user, tab = "Auction", end = 0, seen;
const $ = id => document.getElementById(id);

// Sound: Web Audio lets sounds overlap, loops without gaps, and controls volume on iPhones too.
const VOL = { idle: 0.03, live: 0.4, button: 1, sold: 1 }; // change loudness here (0 to 1)
const ctx = new (window.AudioContext || window.webkitAudioContext)(), buffers = {};
const bed = ctx.createGain(); bed.gain.value = VOL.idle; bed.connect(ctx.destination);
function source(name, out) { const s = ctx.createBufferSource(); s.buffer = buffers[name]; s.connect(out); s.start(); return s; }
function play(name) {
  // a click may still be unlocking audio, but other sounds must not queue up while audio is blocked
  if (!buffers[name] || (name !== "button" && ctx.state !== "running")) return;
  const g = ctx.createGain(); g.gain.value = VOL[name]; g.connect(ctx.destination); source(name, g);
}
function bedVolume(v) { bed.gain.cancelScheduledValues(ctx.currentTime); bed.gain.setTargetAtTime(v, ctx.currentTime, 0.1); }
for (const [name, file] of Object.entries({ auction: "auction", button: "button", sold: "sold_GYNP5ZNZ" }))
  fetch(`/assets/audio/${file}.mp3`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .then(data => ctx.decodeAudioData(data))
    .then(b => { buffers[name] = b; if (name === "auction") source(name, bed).loop = true; })
    .catch(e => console.error("Sound failed to load:", file, e));
// browsers block audio until the user interacts with the page
for (const type of ["click", "keydown", "touchend"])
  document.addEventListener(type, () => ctx.state !== "running" && ctx.resume(), true);
document.addEventListener("click", e => e.target.closest("button") && play("button"), true);
const soldCount = s => s.matches.reduce((n, m) => n + m.players.filter(p => p.status === "sold").length, 0);
let soldSeen = null; // null until the first state, so old sales stay silent
io_.on("disconnect", () => soldSeen = null);
const h = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const val = (id, d = "") => h(D[id] ?? d);
const field = (id, ph, d) => `<input id="${id}" placeholder="${ph}" value="${val(id, d)}">`;
const btn = (label, code) => `<button onclick="${code}">${label}</button>`;
const act = (type, d = {}, ok) => io_.timeout(5000).emit("act", { type, ...d }, (err, r) => err || r.error ? toast(err ? "No connection. Try again." : r.error) : ok && (ok(), draw()));
function login(data) { io_.emit("login", data, r => { if (!r.error) loginOpen = false; if (r.error) { me = null; localStorage.clear(); if (!data.token) toast(r.error); } else { me = localStorage.user = r.user; localStorage.token = r.token; } draw(); }); }
function out() { io_.emit("logout"); me = null; localStorage.clear(); draw(); }
io_.on("connect", () => localStorage.token && login({ token: localStorage.token }));
io_.on("logout", out);
let watching = 0;
io_.on("watching", n => { watching = n; if ($("watch")) $("watch").textContent = n; });
io_.on("state", s => {
  S = s; const m = cur(); end = Date.now() + (m?.left ?? 0);
  const sold = soldCount(s); if (soldSeen !== null && sold > soldSeen) play("sold"); soldSeen = sold;
  bedVolume(m?.status === "live" ? VOL.live : VOL.idle);
  draw();
});
document.addEventListener("input", e => D[e.target.id] = e.target.value);
const cur = () => S.matches.find(m => m.status === "live" || m.status === "paused");
function squads(m) { return `<div class="teams">${m.teams.map(t => { const w = m.players.filter(p => p.team === t), spent = w.reduce((a, p) => a + p.price, 0);
  return `<section class="card team t${t}"><h3>${S.teams[t][0]}</h3><small>${h(S.teams[t][1])} (C)</small><div class="purse"><b>${100 - spent}</b> left</div><div class="meter"><i style="width:${100 - spent}%"></i></div><small>Spent ${spent}, squad ${w.length + 1}/7</small><ul>${w.map(p => `<li><span>${h(p.n)}</span><b>${p.price}</b></li>`).join("")}</ul></section>`; }).join("")}</div>`; }
const others = m => ["unsold", "not presented", "pending"].map(k => { const a = m.players.filter(p => p.status === k); return a.length ? `<p>${k}: ${a.map(p => h(p.n)).join(", ")}</p>` : ""; }).join("");
const CTL = { pause: "Pause", resume: "Resume", restart: "Restart timer", sold: "Mark sold", unsold: "Mark unsold", next: "Next player", complete: "Complete", cancel: "Cancel auction" };
function liveView(m) {
  const p = m.players[m.i], t = S.teams.findIndex(x => x[2] === me), open = p.status === "pending";
  const key = m.id + ":" + m.v + p.status, pop = key !== seen ? "pop" : ""; seen = key;
  const who = open ? m.bidder : p.team;
  return `<section class="stage ${who != null ? "t" + who : ""}"><div class="meta"><span>Match ${h(m.no)} ${h(m.title)}</span><span class="live ${m.status}">${m.status === "live" ? "Live" : "Paused"}</span></div>
  <small>Player ${m.i + 1} of ${m.players.length}</small><h2 class="player">${h(p.n)}</h2>
  <div class="score">${open ? '<div id="ring"><span id="clock"></span></div>' : ""}<div aria-live="polite">${open ? `<div class="amount ${pop}">${m.bid}</div>` : `<div class="stamp ${p.status} ${pop}">${p.status === "sold" ? "Sold " + p.price : "Unsold"}</div>`}<b>${who == null ? (open ? "Base price" : "") : S.teams[who][0] + (open ? " leads" : "")}</b></div></div></section>
  ${m.teams.includes(t) && open && m.status === "live" ? `<div class="dock"><button class="bid" ${m.bidder === t ? "disabled" : ""} onclick="act('bid',{v:${m.v}})">${m.bidder === t ? "You lead" : "Bid " + (m.bidder == null ? 5 : m.bid + (m.bid < 20 ? 1 : 2))}</button></div>` : ""}
  ${me === "saiyam" ? `<div class="controls">${Object.keys(CTL).filter(c => c !== (m.status === "live" ? "resume" : "pause")).map(c => `<button class="c-${c}" onclick="ctl('${c}')">${CTL[c]}</button>`).join("")}</div>` : ""}
  ${squads(m)}${m.log.length ? `<div class="card"><h3>Recent bids</h3>${m.log.slice(0, 5).map(l => `<div class="line t${l.t}"><span>${S.teams[l.t][0]}</span><b>${l.amount}</b></div>`).join("")}</div>` : ""}<div class="card">${others(m)}</div>`;
}
const ctl = cmd => { const go = () => act("control", { cmd }); cmd === "cancel" || cmd === "complete" ? ask(CTL[cmd] + "? This ends the auction.", go) : go(); };
const pick = (id, d) => `<select id="${id}">${S.teams.map((t, i) => `<option value="${i}" ${+(D[id] ?? d) === i ? "selected" : ""}>${t[0]} — ${t[1]}</option>`).join("")}</select>`;
function organizer() {
  return `<div class="card"><h3>Organizer</h3>${field("no", "Match number")}${field("title", "Title")}<br>${pick("a", 0)}${pick("b", 1)}
  <textarea id="players" placeholder="One player per line, in auction order">${val("players")}</textarea><br>${btn(D.mid ? "Update match" : "Save match", "saveMatch()")}</div>
  ${S.matches.filter(m => m.status === "ready").map(m => `<div class="card">Match ${h(m.no)} ${h(m.title)}: ${m.teams.map(t => S.teams[t][0]).join(" vs ")}<br>${m.players.length} players: ${m.players.map(p => h(p.n)).join(", ")}<br>${btn("Edit", `edit(${m.id})`)}${btn("START AUCTION", `act('start',{id:${m.id}})`)}</div>`).join("")}`;
}
function saveMatch() { act("setup", { id: D.mid, no: $("no").value, title: $("title").value, players: $("players").value, teams: [+$("a").value, +$("b").value] }, () => { for (const k of ["mid","no","title","players","a","b"]) delete D[k]; }); }
function edit(id) { const m = S.matches.find(m => m.id === id); Object.assign(D, { mid: id, no: m.no, title: m.title, a: m.teams[0], b: m.teams[1], players: m.players.map(p => p.n).join("\n") }); draw(); }
const results = () => S.matches.filter(m => m.status === "done").reverse().map(m => `<details class="card" data-k="m${m.id}"><summary>Results: Match ${h(m.no)} ${h(m.title)} · ${m.players.filter(p => p.status === "sold").length} sold</summary>${squads(m)}${others(m)}</details>`).join("");
function notes(kind, label) {
  const own = me === "saiyam", id = kind + "-t", body = kind + "-b";
  return `<h2>${label}</h2>${S.notes.filter(n => n.kind === kind).sort((a, b) => !!b.pin - !!a.pin).map(n => `<details class="card" data-k="n${n.id}"><summary>${n.pin ? "📌 " : ""}${h(n.title)}</summary><pre>${h(n.body)}</pre>${own ? btn("Edit", `editNote(${n.id})`) + ["pin","up","del"].map(op => btn({ pin: n.pin ? "Unpin" : "Pin", up: "Move up", del: "Delete" }[op], `noteOp('${op}',${n.id})`)).join("") : ""}</details>`).join("")}
  ${own ? `<div class="card">${field(id, kind === "stat" ? "Category name" : "Match title, number, date, result")}<textarea id="${body}" placeholder="${kind === "stat" ? "One entry per line" : "Paste the match report"}">${val(body)}</textarea>${btn("Save", `saveNote('${kind}')`)}</div>` : ""}`;
}
function editNote(id) { const n = S.notes.find(n => n.id === id); D[n.kind + "-id"] = id; D[n.kind + "-t"] = n.title; D[n.kind + "-b"] = n.body; draw(); }
function saveNote(k) { act("note", { op: "save", kind: k, id: D[k + "-id"], title: $(k + "-t").value, body: $(k + "-b").value }, () => { delete D[k + "-id"]; delete D[k + "-t"]; delete D[k + "-b"]; }); }
const noteOp = (op, id) => { const go = () => act("note", { op, id }); op === "del" ? ask("Delete this record?", go) : go(); };
function settings() { return `<div class="card">${["saiyam", ...S.teams.map(t => t[2])].map(u => `<div>${u} <input type="password" id="pw-${u}" placeholder="New password" value="${val("pw-" + u)}">${btn("Change", `setPw('${u}')`)}</div>`).join("")}</div><div class="card">${btn("RESET APPLICATION", "reset()")}</div>`; }
function setPw(user) { ask("Change password for " + user + "? They will be logged out everywhere.", () => act("password", { user, password: $("pw-" + user).value }, () => delete D["pw-" + user])); }
const reset = () => ask("This erases all matches, stats and history. Type RESET to confirm.", () => act("reset"), "RESET");
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONS = { Auction: "M14 4l6 6M11 7l6 6M15 9l-9 9a2 2 0 01-3-3l9-9M13 21h8", Stats: "M5 21V10M12 21V3M19 21v-7", "Extra Settings": "M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6" };
let loginOpen = false, shown;
function go(t) { tab = t; draw(); scrollTo(0, 0); }
function toggleLogin() { loginOpen = !loginOpen; draw(); $("u")?.focus(); }
function draw() {
  if (!S) return;
  const a = document.activeElement, f = a?.id, pos = a?.selectionStart, own = me === "saiyam", m = cur();
  const open = [...document.querySelectorAll("details[open]")].map(d => d.dataset.k);
  if (tab === "Extra Settings" && !own) tab = "Auction";
  const view = tab === "Stats" ? notes("stat", "Statistics") + notes("history", "Match history") : tab === "Extra Settings" ? settings() : (m ? liveView(m) : own ? organizer() : "<div class='card empty'>Waiting for the next auction</div>") + results();
  $("app").innerHTML = `<header><h1>TRI SERIES</h1>${me ? `<button class="ghost" onclick="out()">Log out ${me}</button>` : `<button class="ghost" onclick="toggleLogin()">${loginOpen ? "Close" : "Log in"}</button>`}</header>
  <nav aria-label="Main">${(own ? ["Auction","Stats","Extra Settings"] : ["Auction","Stats"]).map(t => `<button class="${t === tab ? "on" : ""}" ${t === tab ? 'aria-current="page"' : ""} onclick="go('${t}')">${icon(ICONS[t])}<span>${t}</span></button>`).join("")}</nav>
  ${loginOpen && !me ? `<div class="card login">${field("u", "Username")}<input id="p" type="password" placeholder="Password" value="${val("p")}"><button onclick="login({user:$('u').value,password:$('p').value});delete D.p">Log in</button></div>` : ""}
  <main class="${shown !== tab ? "enter" : ""}">${tab === "Auction" ? `<p class="watch">Watching: <b id="watch">${watching}</b></p>` : ""}${view}</main>`;
  shown = tab;
  for (const d of document.querySelectorAll("details")) d.open = open.includes(d.dataset.k);
  if (f && $(f)) { $(f).focus(); if (pos != null) $(f).setSelectionRange(pos, pos); }
  tick();
}
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(t.timer); t.timer = setTimeout(() => t.classList.remove("show"), 2500); }
function ask(msg, yes, word) {
  const d = $("dlg"); $("dlg-msg").textContent = msg; $("dlg-word").hidden = !word; $("dlg-word").value = "";
  d.onclose = () => d.returnValue === "yes" && (!word || $("dlg-word").value === word) && yes();
  d.returnValue = ""; d.showModal();
}
function tick() {
  const m = S && cur(), c = $("clock"); if (!m || !c) return;
  const ms = m.status === "live" ? Math.max(0, end - Date.now()) : m.left, s = Math.ceil(ms / 1000);
  c.textContent = s; $("ring").style.setProperty("--p", ms / 300 + "%"); $("ring").classList.toggle("low", s <= 5);
}
setInterval(tick, 200);
