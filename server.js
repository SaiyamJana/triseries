import "dotenv/config";
import express from "express"; import http from "http"; import mongoose from "mongoose";
import bcrypt from "bcryptjs"; import jwt from "jsonwebtoken"; import { Server } from "socket.io";
const { MONGODB_URI, JWT_SECRET, PORT = 3000 } = process.env;
if (!MONGODB_URI || !JWT_SECRET) throw new Error("Set MONGODB_URI and JWT_SECRET in .env");
const DUR = 30000, BASE = 5, PURSE = 100;
const TEAMS = [["RCB","Arjun H Nair","arjun"],["AKR","Donvan Ferreira","donvan"],["DC","KL Rahul","rahul"]];
const Doc = mongoose.model("State", new mongoose.Schema({ _id: String, data: Object }, { minimize: false }));
await mongoose.connect(MONGODB_URI);
let S = (await Doc.findById("app").lean())?.data;
if (!S) S = { users: ["saiyam", ...TEAMS.map(t => t[2])].map(id => ({ id, hash: bcrypt.hashSync("1234", 10), v: 0 })), matches: [], notes: [] };
let queue = Promise.resolve();
const save = () => queue = queue.then(() => Doc.updateOne({ _id: "app" }, { data: S }, { upsert: true })).catch(e => console.error("SAVE FAILED", e));
const live = () => S.matches.find(m => m.status === "live" || m.status === "paused");
for (const m of S.matches) if (m.status === "live") { m.status = "paused"; m.left = Math.max(1000, m.end - Date.now()); }
await save();

const app = express(), server = http.createServer(app), io = new Server(server);
app.use("/assets", express.static((import.meta.dirname ?? ".") + "/assets"));
app.get("/", (_, res) => res.sendFile("index.html", { root: import.meta.dirname ?? "." }));
const view = () => ({ teams: TEAMS, notes: S.notes, matches: S.matches.map(m => ({ ...m, left: m.status === "live" ? Math.max(0, m.end - Date.now()) : m.left })) });
let timer;
function arm() {
  clearTimeout(timer); const m = live();
  if (m?.status === "live" && m.players[m.i].status === "pending")
    timer = setTimeout(() => { close(m, m.bidder != null); push(); }, Math.max(0, m.end - Date.now()));
}
function push() { arm(); io.emit("state", view()); save(); }
function close(m, sold) {
  const p = m.players[m.i];
  if (p.status !== "pending") return;
  Object.assign(p, sold ? { status: "sold", team: m.bidder, price: m.bid } : { status: "unsold" });
  m.v++;
}
function fresh(m) { Object.assign(m, { bid: BASE, bidder: null, end: Date.now() + DUR, left: DUR, v: m.v + 1, log: [] }); }
const need = (c, msg) => { if (!c) throw new Error(msg); };

function bid(user, { v }) {
  const m = live(), t = TEAMS.findIndex(x => x[2] === user);
  need(m && m.status === "live", "Auction is not running");
  need(m.teams.includes(t), "You are not playing this match");
  need(v === m.v, "Price changed, bid again");
  need(m.players[m.i].status === "pending" && Date.now() < m.end, "Bidding is closed");
  need(m.bidder !== t, "You already lead");
  const amount = m.bidder == null ? BASE : m.bid + (m.bid < 20 ? 1 : 2);
  const won = m.players.filter(p => p.team === t), spent = won.reduce((a, p) => a + p.price, 0);
  need(won.length < 6, "Squad is full");
  // keep enough purse to reach the 5-player minimum (4 bought + captain)
  need(amount <= PURSE - spent - BASE * Math.max(0, 3 - won.length), "Not enough purse");
  Object.assign(m, { bid: amount, bidder: t, end: Date.now() + DUR, v: m.v + 1 });
  m.log.unshift({ t, amount });
}

const owner = {
  setup({ id, no, title, teams, players }) {
    const names = String(players).split("\n").map(s => s.trim()).filter(Boolean);
    need(names.length, "Add players, one per line");
    need(teams?.length === 2 && teams[0] !== teams[1] && teams.every(t => TEAMS[t]), "Pick two different teams");
    const old = S.matches.find(m => m.id === id);
    need(!old || old.status === "ready", "Match already started");
    const m = { id: old?.id ?? Date.now(), no, title, teams, status: "ready", i: 0, v: 0, players: names.map(n => ({ n, status: "pending" })) };
    old ? Object.assign(old, m) : S.matches.push(m);
  },
  start({ id }) { const m = S.matches.find(m => m.id === id); need(!live(), "Finish the current auction first"); need(m?.status === "ready", "Not ready"); m.status = "live"; fresh(m); },
  control({ cmd }) {
    const m = live(); need(m, "No auction running");
    const pending = m.players[m.i].status === "pending";
    if (cmd === "pause" && m.status === "live") { m.left = Math.max(0, m.end - Date.now()); m.status = "paused"; }
    else if (cmd === "resume" && m.status === "paused") { m.status = "live"; m.end = Date.now() + m.left; }
    else if (cmd === "restart" && pending) { m.end = Date.now() + DUR; m.left = DUR; }
    else if (cmd === "sold" && pending) { need(m.bidder != null, "No bid yet"); close(m, true); }
    else if (cmd === "unsold" && pending) close(m, false);
    else if (cmd === "next") { need(!pending, "Mark this player first"); need(m.i < m.players.length - 1, "That was the last player"); m.i++; fresh(m); if (m.status === "paused") m.status = "live"; }
    else if (cmd === "complete") { for (const p of m.players) if (p.status === "pending") p.status = "not presented"; m.status = "done"; }
    else if (cmd === "cancel") m.status = "cancelled";
    else need(false, "Not possible now");
    m.v++;
  },
  note({ op, id, kind, title, body }) {
    const i = S.notes.findIndex(n => n.id === id), n = S.notes[i];
    if (op === "save") { need(title?.trim(), "Title required"); n ? Object.assign(n, { title, body }) : S.notes.push({ id: Date.now(), kind, title, body }); return; }
    need(n, "Not found");
    if (op === "del") S.notes.splice(i, 1);
    if (op === "pin") n.pin = !n.pin;
    if (op === "up") { const j = S.notes.slice(0, i).findLastIndex(x => x.kind === n.kind && !!x.pin === !!n.pin); if (j >= 0) [S.notes[i], S.notes[j]] = [S.notes[j], n]; }
  },
  password({ user, password }) {
    const u = S.users.find(u => u.id === user); need(u && password?.length >= 4, "Minimum 4 characters");
    u.hash = bcrypt.hashSync(password, 10); u.v++;
    for (const s of io.sockets.sockets.values()) if (s.data.user === user) { s.data = {}; s.emit("logout"); }
  },
  reset() { S.matches = []; S.notes = []; },
};

const tries = new Map();
io.on("connection", s => {
  const watching = () => io.emit("watching", io.of("/").sockets.size);
  watching(); s.on("disconnect", watching);
  s.emit("state", view());
  s.on("login", ({ user, password, token } = {}, ack) => {
    if (typeof ack !== "function") return;
    try {
      let u;
      if (token) { const d = jwt.verify(token, JWT_SECRET); u = S.users.find(u => u.id === d.id && u.v === d.v); }
      else {
        const ip = s.handshake.address, r = tries.get(ip) ?? { n: 0, at: Date.now() };
        if (Date.now() - r.at > 60000) Object.assign(r, { n: 0, at: Date.now() });
        tries.set(ip, r); need(++r.n <= 20, "Too many attempts, wait a minute");
        u = S.users.find(u => u.id === user); if (u && !bcrypt.compareSync(String(password), u.hash)) u = null;
      }
      need(u, "Login failed"); s.data.user = u.id;
      ack({ user: u.id, token: jwt.sign({ id: u.id, v: u.v }, JWT_SECRET, { expiresIn: "7d" }) });
    } catch (e) { ack({ error: e.message }); }
  });
  s.on("logout", () => s.data = {});
  s.on("act", (msg, ack) => {
    if (typeof ack !== "function") return;
    try {
      const { type, ...d } = msg, user = s.data.user; need(user, "Log in first");
      if (type === "bid") bid(user, d);
      else { need(user === "saiyam" && Object.hasOwn(owner, type), "Not allowed"); owner[type](d); }
      push(); ack({});
    } catch (e) { s.emit("state", view()); ack({ error: e.message }); }
  });
});
arm(); server.listen(PORT, () => console.log("TRI SERIES on http://localhost:" + PORT));
