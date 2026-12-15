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

function makeNet(name, real) {
  const els = {}, store = {};
  const el = id => els[id] || (els[id] = { id, style: {}, textContent: "", value: "" });
  const log = { game: [], status: [] };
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
  N.endSession = function () { this.active = false; this._rc = null; clearTimeout(this._rcTimer); this._closeTransport(); this.connected = false; };
  N._sendHello = function () { this._send({ t: "hello", name }); };
  N._sendCfg = function () {};
  if (!real) N._onGameMsg = (m) => { log.game.push(m); };
  else { N._onState = N._onCfg = N._onKill = N._onRemoteShot = N._onHitConfirm = () => {}; N.stats = {}; }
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
  for (const g of guests) { const o = g._dc.state.send; g._dc.state.send = s => { sent.push(typeof s === "string" ? JSON.parse(s).t : (new Uint8Array(s)[0] === 83 ? "st" : "bin")); o.call(g._dc.state, s); }; }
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

  // ---- Binäres Zustandspaket ----
  const Z = makeNet("Z");
  Z.peerId = "abc123";
  const pk = Z._encState({ from: Z.peerId, q: 65535, x: -123.456, y: 7.25, z: 199.9, yaw: 7.5, pitch: -1.2, hp: 87.4, w: "shotgun", vx: 5.43, vz: -8.6 });
  const dk = Z._decState(pk);
  check(pk.byteLength === 31, "Zustandspaket hat 31 Byte (JSON ≈ 130)");
  check(dk && dk.from === "abc123" && dk.q === 65535 && dk.w === "shotgun" && dk.hp === 87, "Paket: Absender, Nummer, Waffe, HP");
  check(Math.abs(dk.x + 123.456) < 1e-3 && Math.abs(dk.z - 199.9) < 1e-3 && Math.abs(dk.vx - 5.43) < .011 && Math.abs(dk.vz + 8.6) < .011, "Paket: Position und Geschwindigkeit");
  const wrapped = 7.5 - 2 * Math.PI;
  check(Math.abs(dk.yaw - wrapped) < 2e-4 && Math.abs(dk.pitch + 1.2) < 1e-3, "Paket: Blickwinkel (Yaw wird normalisiert)");
  check(Z._decState(new ArrayBuffer(10)) === null && Z._decState(new Uint8Array(31).buffer) === null, "Ungültige Pakete werden verworfen");
  const jsonLen = JSON.stringify({ t: "st", q: 65535, x: -123.456, y: 7.25, z: 199.9, yaw: 1.2, pitch: -1.2, hp: 87, w: "shotgun", from: "abc123" }).length;
  check(pk.byteLength < jsonLen / 3, "Paket ist weniger als ein Drittel so groß wie JSON (" + pk.byteLength + " statt " + jsonLen + " Byte)");

  // ---- Dead-Reckoning (Sender) ----
  const base = { x: 10, y: 0, z: 10, yaw: 1, pitch: 0, vx: 5, vz: 0, hp: 100, w: "pistol" };
  Z._lastSent = Object.assign({ t: 1000 }, base);
  check(!Z._needSend(Object.assign({}, base, { x: 10 + 5 * .1 }), 1100), "Läuft wie vorhergesagt → nichts senden");
  check(Z._needSend(Object.assign({}, base, { x: 10, vx: 0 }), 1200), "Bleibt stehen (Vorhersage läge daneben) → senden");
  check(Z._needSend(Object.assign({}, base, { yaw: 1.1, x: 10.1 }), 1020), "Blickrichtung ändert sich → senden");
  check(Z._needSend(Object.assign({}, base, { hp: 90, x: 10.1 }), 1020), "Trefferpunkte ändern sich → senden");
  check(Z._needSend(Object.assign({}, base, { x: 11 }), 1300), "Lebenszeichen nach 250 ms");
  Z._lastSent = null; check(Z._needSend(base, 0), "Erstes Paket wird immer gesendet");

  // ---- Paketverlust + u16-Umlauf (Empfänger) ----
  const mkPeer = () => ({ group: { position: { x: 0, y: 0, z: 0, set() {} } }, groundY: 0 });
  Z.peers.far = mkPeer();
  const st = q => Z._onState({ t: "st", from: "far", q, x: 1, y: 0, z: 1, yaw: 0, hp: 100, w: "pistol", vx: 3, vz: 0 });
  for (let q = 65400; q !== 20; q = (q + 1) & 0xffff) if (q % 5 !== 0) st(q);       // über den Umlauf, jedes 5. Paket „verloren"
  const pf = Z.peers.far, tot = pf.lossGot + pf.lossLost;
  check(pf.lossGot > 20 && Math.abs(pf.lossLost / tot - .2) < .06, "Verlust ≈ 20 % erkannt, auch über den 16-Bit-Umlauf (" + Math.round(100 * pf.lossLost / tot) + " %)");
  const gotBefore = pf.lossGot; st(10); st(10);
  check(pf.lossGot === gotBefore, "Doppelte/veraltete Pakete werden nicht gezählt");
  check(Z.netInfo("far").loss !== null, "Verlust steht in der Netzinfo");

  // ---- Vorhersage beim Empfänger ----
  Z.peers.far.stT = performance.now() - 200; Z.peers.far.tx = 1; Z.peers.far.tz = 1; Z.peers.far.vx = 4; Z.peers.far.vz = 0;
  Z.peers.far.hp = 100; Z.peers.far.group.position.x = 1; Z.peers.far.group.position.z = 1; Z.peers.far.group.rotation = { y: 0, x: 0 };
  Z.peers.far.ty = 0; Z.peers.far.tyaw = 0; Z.peers.far.walkPhase = 0;
  const EnemySysStub = { animate() {} }; Z.sb.EnemySys = EnemySysStub;
  for (let i = 0; i < 30; i++) Z._animateAvatar(Z.peers.far, .016);
  check(Z.peers.far.group.position.x > 1.6 && Z.peers.far.group.position.x < 2.0, "Avatar läuft bei ausbleibenden Paketen weiter (x = " + Z.peers.far.group.position.x.toFixed(2) + ")");

  // ---- Roster / Netzinfo ----
  const R = makeNet("R"); R.isHost = false; R._hostId = "host01"; R.pings = { host01: 42 }; R.via = { host01: "direkt" };
  R.roster = { other1: [88, "Relay"] }; R.latency = 42;
  check(R.netInfo("host01").ping === 42 && R.netInfo("host01").via === "direkt", "Gast sieht Ping/Weg zum Host");
  check(R.netInfo("other1").ping === 88 && R.netInfo("other1").via === "Relay", "Gast sieht Ping/Weg anderer Spieler über die Host-Liste");
  check(R.netInfo(R.peerId).ping === 42, "Eigener Ping = Ping zum Host");
  R.logNet("Test-Eintrag"); check(R._log.some(l => /Test-Eintrag/.test(l)), "Verbindungsprotokoll nimmt Einträge auf");

  // ---- Uhr-Sync ----
  const CK = makeNet("CK", true); CK.isHost = false; CK._hostId = "h00000";
  for (let i = 0; i < 6; i++) {                       // Host-Uhr geht 5 s vor, Laufzeit je Richtung 50 ms (+ Jitter)
    const jit = i === 2 ? 120 : 0;
    CK._onGameMsg({ t: "pong", to: CK.peerId, from: "h00000", ts: Date.now() - 100 - jit, ht: Date.now() - 100 - jit + 50 + 5000 }, "x");
  }
  check(Math.abs(CK.netNow() - (Date.now() + 5000)) < 20, "Gast schätzt die Uhr des Hosts (Offset ≈ 5000 ms, Fehler " + Math.round(CK.netNow() - Date.now() - 5000) + " ms)");
  const hostClock = makeNet("HC"); hostClock.isHost = true;
  check(Math.abs(hostClock.netNow() - Date.now()) < 3, "Host: Netzzeit = eigene Zeit");

  // ---- Wiederverbinden + Host-Wechsel ----
  const RH = makeNet("RH", true); let rcode = null; RH.host(c => { rcode = c; });
  await until(() => rcode);
  const RG1 = makeNet("RG1", true), RG2 = makeNet("RG2", true);
  RG1._rcBase = RG2._rcBase = 25;
  RG1.join(rcode); await until(() => RG1.connected && RH._guests.length === 1);
  RG2.join(rcode); await until(() => RG2.connected && RH._guests.length === 2);
  await until(() => RH._order.length === 2);
  RH._sendRoster(); await until(() => RG1.order.length === 2 && RG2.order.length === 2);
  check(RG1.order[0] === RG1.peerId && RG2.order[1] === RG2.peerId && RG1._hostId === RH.peerId, "Gäste kennen Host und Nachfolge-Reihenfolge");

  // Netz von Gast 2 bricht weg → automatisch wieder rein, gleiche Kennung, Bilanz bleibt
  const id2 = RG2.peerId; RH.stats[id2] = { name: "RG2", k: 4, d: 1 };
  RG2._dc.conn.close();
  check(await until(() => RG2._rc !== null || RG2.connected === false, 500), "Gast erkennt den Abbruch und startet das Wiederverbinden");
  check(await until(() => RG2.connected && RG2._rc === null && RH._guests.length === 2, 3000), "Gast ist nach dem Abbruch wieder verbunden");
  await until(() => RH._guests.filter(g => g.pid === id2).length === 1 && RH.stats[id2] && !RH.stats[id2].away, 1500);
  check(RG2.peerId === id2 && RH._guests.filter(g => g.pid === id2).length === 1, "Gleiche Kennung, keine doppelte Verbindung beim Host");
  check(RH.stats[id2] && RH.stats[id2].k === 4 && !RH.stats[id2].away, "Host hat die Bilanz (4 Kills) behalten und der Spieler ist wieder „online“");

  // Bewusstes Verlassen: Bilanz sofort weg
  RG2._send({ t: "leave" }); await wait(30);
  RG2._dc.close();
  check(await until(() => !RH.stats[id2], 1000), "Bewusstes Verlassen („leave“) entfernt die Bilanz sofort");
  RG2.join(rcode); await until(() => RG2.connected && RH._guests.length === 2);

  // Host fällt aus → erster Nachfolger (RG1) übernimmt den Raumcode, RG2 verbindet sich dort neu
  RH._sendRoster(); await until(() => RG1.order.length === 2);
  RH._closeTransport();                                // Host-Peer weg, Verbindungen zu
  check(await until(() => RG1.isHost && RG1._peer && !RG1._rc, 3000), "Erster Nachfolger wird neuer Host (gleicher Raumcode " + rcode + ")");
  check(await until(() => RG2.connected && !RG2.isHost && RG1._guests.length === 1, 4000), "Zweiter Gast verbindet sich mit dem neuen Host");
  RG1._sendRoster(); await until(() => RG2._hostId === RG1.peerId);
  check(RG2._hostId === RG1.peerId, "Zweiter Gast erkennt RG1 als Host");
  check(RG1.stats[RH.peerId] === undefined || RG1.stats[RH.peerId].away, "Alter Host gilt als offline");
  check(RG1.active && RG2.active, "Sitzung läuft bei beiden weiter");

  // Kein Nachfolger bekannt, Host weg → nach den Versuchen aufgeben
  const GH = makeNet("GH", true); let gcode = null; GH.host(c => { gcode = c; }); await until(() => gcode);
  const GG = makeNet("GG", true); GG._rcBase = 5; GG.join(gcode); await until(() => GG.connected);
  GH._closeTransport();
  check(await until(() => GG.active === false, 6000), "Ohne Nachfolger: Gast gibt nach " + 12 + " Versuchen auf");
  RG1._closeTransport(); RG2._closeTransport();

  // Host beendet → Gäste merken es
  H._closeTransport();
  check(await until(() => guests[0].connected === false || !guests[0]._dc || guests[0]._dc.readyState === "closed"), "Gäste erkennen das Ende der Host-Verbindung");

  console.log(failures === 0 ? "PEER_OK" : "PEER_FAIL (" + failures + ")");
  process.exit(failures === 0 ? 0 : 1);
})();
