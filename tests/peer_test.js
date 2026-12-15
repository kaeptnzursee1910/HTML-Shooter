/* Transport-Test: NetSys über ein simuliertes PeerJS (im Speicher).
   Prüft Raumcode-Vergabe, mehrere Gäste gleichzeitig, Weiterleitung über den Host,
   volle Räume, unbekannte Codes (mit Wiederholung), Verbindungsabbruch und TURN-Konfiguration. */
"use strict";
const fs = require("fs");
const vm = require("vm");

/* ---- Fake-PeerJS ---- */
const registry = new Map();
class Emitter {
  constructor() { this._h = {}; }
  on(e, f) { (this._h[e] = this._h[e] || []).push(f); return this; }
  emit(e, ...a) { for (const f of (this._h[e] || []).slice()) f(...a); }
}
class Conn extends Emitter {
  constructor(peer) { super(); this.peer = peer; this.open = false; this.other = null; }
  send(s) { if (!this.open) throw new Error("not open"); const o = this.other; setImmediate(() => o.open && o.emit("data", s)); }
  close() { if (!this.open) return; this.open = false; const o = this.other; this.emit("close"); setImmediate(() => { if (o.open) { o.open = false; o.emit("close"); } }); }
}
class FakePeer extends Emitter {
  constructor(id, opts) {
    super();
    if (typeof id === "object") { opts = id; id = null; }
    FakePeer.created.push({ id, opts });
    this.id = id || "anon" + Math.random().toString(36).slice(2, 8);
    this.destroyed = false; this.disconnected = false;
    setImmediate(() => {
      if (registry.has(this.id)) { this.emit("error", { type: "unavailable-id" }); return; }
      registry.set(this.id, this); this.emit("open", this.id);
    });
  }
  connect(id, opts) {
    const mine = new Conn(id), theirs = new Conn(this.id);
    mine.label = theirs.label = (opts && opts.label) || "main"; mine.reliable = (opts && opts.reliable) !== false;
    mine.other = theirs; theirs.other = mine;
    setImmediate(() => {
      const t = registry.get(id);
      if (!t) { this.emit("error", { type: "peer-unavailable" }); return; }
      t.emit("connection", theirs);
      mine.open = theirs.open = true; mine.emit("open"); theirs.emit("open");
    });
    return mine;
  }
  destroy() { this.destroyed = true; if (registry.get(this.id) === this) registry.delete(this.id); }
}
FakePeer.created = [];

function makeNet(name) {
  const els = {}, store = {};
  const el = id => els[id] || (els[id] = { id, style: {}, textContent: "", value: "" });
  const log = { game: [], status: [] };
  const sb = {
    console, setTimeout, clearTimeout, performance, Date, Math, JSON, TextEncoder, TextDecoder, btoa, atob, setImmediate,
    Peer: FakePeer,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => delete store[k] },
    document: { getElementById: el },
    THREE: { Raycaster: function () {} },
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync("js/core.js", "utf8") + "\n;" + fs.readFileSync("js/net.js", "utf8") +
    "\n;globalThis.__N = NetSys;", sb, { filename: "net-bundle.js" });
  const N = sb.__N;
  N.init();
  // Spiellogik stubben – hier zählt nur der Transport
  N.startSession = function () { this.active = true; };
  N.endSession = function () { this.active = false; this._closeTransport(); this.connected = false; };
  N._sendHello = function () { this._send({ t: "hello", name }); };
  N._sendCfg = function () {};
  N._onGameMsg = (m) => { log.game.push(m); };
  sb.UISys = { toast() {}, showScreen() {} };
  N._setStatus = t => { el("netStatus").textContent = t; log.status.push(t); };
  N.log = log; N.sb = sb;
  return N;
}

let failures = 0;
const check = (c, msg) => { if (!c) { failures++; console.log("FAIL:", msg); } else console.log("ok:", msg); };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 2000) { const t = Date.now(); while (!f() && Date.now() - t < ms) await wait(5); return f(); }

(async () => {
  const H = makeNet("Host");
  let code = null;
  H.host(c => { code = c; });
  check(await until(() => code), "Host bekommt einen Raumcode");
  check(/^\d{4}$/.test(code) && registry.has("htmlshooter-v1-" + code), "Code ist 4-stellig und als Peer-ID registriert");

  // Code schon belegt → neuer Code wird versucht
  const H2 = makeNet("Host2");
  const orig = H2.genCode; let n = 0;
  H2.genCode = () => (n++ === 0 ? code : orig.call(H2));
  let code2 = null; H2.host(c => { code2 = c; });
  check(await until(() => code2) && code2 !== code, "Belegter Code wird übersprungen (unavailable-id → Neuversuch)");
  H2._closeTransport();

  // Mehrere Gäste gleichzeitig (früher: nur eine PeerConnection → Gast 2 überschrieb Gast 1)
  const guests = [];
  for (let i = 0; i < 3; i++) { const g = makeNet("G" + i); g.join(code); guests.push(g); }
  check(await until(() => guests.every(g => g.connected) && H._guests.length === 3), "3 Gäste verbinden sich gleichzeitig");
  check(guests.every(g => g.active) && H.active, "Sitzung startet bei Host und Gästen");

  guests[0]._send({ t: "x", v: 42 });
  check(await until(() => H.log.game.some(m => m.t === "x") && guests[1].log.game.some(m => m.t === "x") && guests[2].log.game.some(m => m.t === "x")),
        "Nachricht von Gast 0 erreicht Host und beide anderen Gäste");
  check(!guests[0].log.game.some(m => m.t === "x"), "…aber nicht ihn selbst zurück");
  H._send({ t: "y" });
  check(await until(() => guests.every(g => g.log.game.some(m => m.t === "y"))), "Host-Broadcast erreicht alle Gäste");

  // Positionsupdates laufen über den eigenen Kanal, Rest über den zuverlässigen
  await until(() => guests.every(g => g._dc.state && g._dc.state.readyState === "open") && H._guests.every(g => g.dc.state));
  check(guests.every(g => g._dc.state) && H._guests.every(g => g.dc.state && g.dc.state.conn.label === "state" && !g.dc.state.conn.reliable),
        "Jeder Gast hat einen eigenen unzuverlässigen Zustandskanal");
  const sent = [];
  for (const g of guests) { const o = g._dc.state.send; g._dc.state.send = s => { sent.push(JSON.parse(s).t); o.call(g._dc.state, s); }; }
  guests[0]._send({ t: "st", q: 1, x: 1 }); guests[0]._send({ t: "chat" });
  check(sent.join() === "st", "„st“ geht über den Zustandskanal, andere Nachrichten nicht");
  check(await until(() => guests[2].log.game.some(m => m.t === "st")), "Zustand erreicht andere Gäste über den Host");
  guests[1]._dc.state.close();
  guests[1]._send({ t: "st", q: 2 });
  check(await until(() => H.log.game.some(m => m.t === "st" && m.q === 2)), "Fällt der Zustandskanal aus, greift der zuverlässige Kanal");

  // Voller Raum: bis 8 Spieler inkl. Host
  const more = [];
  for (let i = 0; i < 5; i++) { const g = makeNet("M" + i); g.join(code); more.push(g); }
  await until(() => H._guests.length >= 7);
  await wait(150);
  check(H._guests.length === 7, "Host nimmt höchstens 7 Gäste (8 Spieler) an, hat " + H._guests.length);
  const rejected = more.filter(g => g.log.game.some(m => m.t === "full"));
  check(rejected.length === 1, "Der überzählige Gast erhält die Meldung „voll“");
  for (const g of more) g._closeTransport();

  // Verbindungsabbruch eines Gasts
  guests[1]._dc.close();
  check(await until(() => H._guests.length < 7 && !H._guests.some(g => g.dc === guests[1]._dc.conn?.other)), "Host bemerkt den Abbruch eines Gasts");

  // Unbekannter Code → Fehlermeldung nach Wiederholung
  const X = makeNet("X");
  X.join("0000");
  check(await until(() => /Kein Raum/.test(X.log.status[X.log.status.length - 1] || ""), 5000), "Unbekannter Code: klare Fehlermeldung nach 2. Versuch");
  check(X.log.status.some(s => /2\. Versuch/.test(s)), "…mit einem zweiten Versuch");

  // Ungültiger Code
  const Y = makeNet("Y"); Y.join("12");
  check(/vierstelligen/.test(Y.log.status[0]), "Ungültiger Code wird abgewiesen");

  // TURN / Verbindungsweg
  const T = makeNet("T");
  check(T._rtcConfig().iceServers.some(s => /turn/.test([].concat(s.urls).join())), "Auto-Modus enthält TURN-Rückfall");
  T.setMode("direct");
  check(!T._rtcConfig().iceServers.some(s => /turn/.test([].concat(s.urls).join())), "Modus „direkt“ ohne TURN");
  T.setMode("relay"); T.setTurnKey("u", "p");
  const c = T._rtcConfig();
  check(c.iceTransportPolicy === "relay" && c.iceServers.every(s => /turns?:/.test([].concat(s.urls).join())) &&
        c.iceServers.some(s => s.username === "u"), "Modus „Relay“: nur TURN, eigener Zugang wird genutzt");
  const created = FakePeer.created.find(p => p.opts && p.opts.config);
  check(!!created, "Peer wird mit ICE-Konfiguration erzeugt");

  // Host beendet → Gäste merken es
  H._closeTransport();
  check(await until(() => guests[0].connected === false || !guests[0]._dc || guests[0]._dc.readyState === "closed"), "Gäste erkennen das Ende der Host-Verbindung");

  console.log(failures === 0 ? "PEER_OK" : "PEER_FAIL (" + failures + ")");
  process.exit(failures === 0 ? 0 : 1);
})();
