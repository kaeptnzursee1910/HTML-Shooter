/* Transport-Test: NetSys über ein simuliertes PeerJS (im Speicher).
   Prüft Raumcode-Vergabe, mehrere Gäste gleichzeitig, den ungeordneten Kanal für Eingaben/Positionen,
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
  const log = { game: [], status: [], gone: [] };
  const sb = {
    console, setTimeout, clearTimeout, performance, Date, Math, JSON, TextEncoder, TextDecoder, btoa, atob, setImmediate,
    Peer: FakePeer,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => delete store[k] },
    document: { getElementById: el },
    THREE: { Raycaster: function () {} },
    WEAPON_DEFS: { pistol: {}, smg: {}, rifle: {}, shotgun: {}, sniper: {} },
    WeaponSys: { pickups: [] },
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync("js/core.js", "utf8") + "\n;" + fs.readFileSync("js/net.js", "utf8") +
    "\n;globalThis.__N = NetSys;", sb, { filename: "net-bundle.js" });
  const N = sb.__N;
  N.init();
  // Spiellogik stubben – hier zählt nur der Transport
  N.startSession = function () { this.active = true; this.stats = this.stats || {}; this.stats[this.peerId] = { name, k: 0, d: 0 }; };
  N.endSession = function () { this.active = false; this._closeTransport(); this.connected = false; };
  N._markPeerDisconnected = id => log.gone.push(id);
  N._removePeer = () => {};
  N._sendSnapshot = () => {};
  N._sendHello = function () { this._send({ t: "hello", name }); };
  N._sendCfg = function () {};
  N._onGameMsg = (m) => { log.game.push(m); };
    sb.VehicleSys = { vehicles: [] };
  sb.UISys = { toast() {}, showScreen() {}, killFeed() {} };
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

  const ids = guests.map(g => g.peerId);
  check(await until(() => ids.every(id => H._guests.some(g => g.pid === id))), "Host ordnet jede Verbindung der Spielerkennung zu");
  H._send({ t: "y" });
  check(await until(() => guests.every(g => g.log.game.some(m => m.t === "y"))), "Host-Broadcast erreicht alle Gäste");

  // Eingaben und Positionen laufen über den eigenen Kanal, Rest über den zuverlässigen
  await until(() => guests.every(g => g._dc.state && g._dc.state.readyState === "open") && H._guests.every(g => g.dc.state));
  check(guests.every(g => g._dc.state) && H._guests.every(g => g.dc.state && g.dc.state.conn.label === "state" && !g.dc.state.conn.reliable),
        "Jeder Gast hat einen eigenen unzuverlässigen Kanal");
  const sent = [];
  const tap = (dc, tag) => { const o = dc.send; dc.send = x => { sent.push(tag + ":" + JSON.parse(x).t); o.call(dc, x); }; };
  tap(guests[0]._dc.state, "fast"); tap(guests[0]._dc, "safe");
  guests[0]._send({ t: "input", seq: 1 }); guests[0]._send({ t: "shotReq" });
  check(sent.join() === "fast:input,safe:shotReq", "Eingaben gehen über den schnellen, Schüsse über den zuverlässigen Kanal (" + sent.join() + ")");
  check(await until(() => H.log.game.some(m => m.t === "input") && H.log.game.some(m => m.t === "shotReq")), "Beides kommt beim Host an");
  guests[1]._dc.state.close();
  guests[1]._send({ t: "input", seq: 2 });
  check(await until(() => H.log.game.some(m => m.t === "input" && m.seq === 2)), "Fällt der schnelle Kanal aus, greift der zuverlässige");
  check(!H.log.game.some(m => m.t === "kill"), "Vorbedingung");
  guests[0]._send({ t: "kill", by: "x" }); await wait(20);
  check(!H.log.game.some(m => m.t === "kill"), "Host ignoriert Nachrichten, die nur er selbst senden darf");

  // Voller Raum: 4 Spieler inkl. Host
  const extra = makeNet("M"); extra.join(code);
  check(await until(() => extra.log.game.some(m => m.t === "full")), "Der fünfte Spieler erhält die Meldung „voll“");
  check(H._guests.length === 3, "Host nimmt höchstens 3 Gäste an");
  extra._closeTransport();

  // „Erneut verbinden“: gleiche Kennung, keine Doppelverbindung
  const G2 = guests[2], id2 = G2.peerId;
  G2.active = true;
  check(G2.reconnect() === true, "Erneut verbinden wird gestartet");
  check(await until(() => G2.connected && H._guests.filter(g => g.pid === id2).length === 1 && H._guests.length === 3, 3000),
        "Danach wieder genau eine Verbindung mit derselben Kennung");

  // Netz weg, Host merkt es noch nicht: Rückkehrer darf trotz „vollem“ Raum wieder rein
  const G0 = guests[0], id0 = G0.peerId, old = G0._dc.conn;
  old.other.open = false; old.open = false;                   // Abbruch kommt beim Host nie an
  G0.active = true; G0.log.game.length = 0; G0.reconnect();
  check(await until(() => G0.connected && H._guests.filter(g => g.pid === id0).length === 1 && H._guests.length === 3, 3000) &&
        !G0.log.game.some(m => m.t === "full"), "Wiederverbinden in vollem Raum ersetzt die hängende Verbindung");

  // Verbindungsabbruch eines Gasts
  const lost = guests[1].peerId;
  guests[1]._dc.conn.close();
  check(await until(() => H._guests.length === 2 && H.log.gone.includes(lost)), "Host bemerkt den Abbruch eines Gasts");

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
  check(await until(() => guests[0].connected === false), "Gäste erkennen das Ende der Host-Verbindung");
  guests.forEach(g => g._closeTransport());

  console.log(failures === 0 ? "PEER_OK" : "PEER_FAIL (" + failures + ")");
  process.exit(failures === 0 ? 0 : 1);
})();
