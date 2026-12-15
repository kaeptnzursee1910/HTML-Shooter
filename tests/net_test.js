/* Netz-Test: zwei komplette Spielinstanzen (Host + Gast) in getrennten
   VM-Kontexten, verbunden über einen simulierten DataChannel.
   Prüft Map-Sync, Namen, Zustand/Avatare, Treffer → Kill → Rangliste,
   Respawn und das Verlassen der Runde. */
"use strict";
const fs = require("fs");
const vm = require("vm");

function ctxStub() {
  return new Proxy({}, {
    get(t, p) {
      if (p === "canvas") return {};
      if (!(p in t)) t[p] = () => ({ addColorStop() {}, width: 10 });
      return t[p];
    },
    set(t, p, v) { t[p] = v; return true; },
  });
}
function makeEl(id) {
  return {
    id, style: {}, textContent: "", innerHTML: "", value: "", className: "",
    width: 170, height: 170, offsetWidth: 0, children: [], firstChild: null, parentNode: null,
    addEventListener() {}, removeEventListener() {}, focus() {},
    appendChild(c) { this.children.push(c); c.parentNode = this; this.firstChild = this.children[0]; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); this.firstChild = this.children[0] || null; c.parentNode = null; },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    classList: { add() {}, remove() {}, toggle() {} },
    getContext() { return ctxStub(); },
    requestPointerLock() { return undefined; },
  };
}

const files = ["vendor/three.min.js", "js/core.js", "js/audio.js", "js/effects.js",
  "js/world.js", "js/weapons.js", "js/enemies.js", "js/player.js", "js/ui.js", "js/net.js", "js/match.js"];
let src = files.map(f => fs.readFileSync(f, "utf8")).join("\n;\n");
src += `
;THREE.WebGLRenderer = function () { this.domElement = __makeEl("canvas"); this.shadowMap = {}; };
THREE.WebGLRenderer.prototype.setSize = function(){};
THREE.WebGLRenderer.prototype.setPixelRatio = function(){};
THREE.WebGLRenderer.prototype.render = function(){};
`;
src += "\n;\n" + fs.readFileSync("js/main.js", "utf8");
// top-level const sind nicht am Kontext-Objekt → explizit exportieren
src += "\n;globalThis.__api = { Game, World, Main, NetSys, Player, WeaponSys, UISys, MatchSys };";
const script = new vm.Script(src, { filename: "game-bundle.js" });

function makeInstance(name) {
  const els = {};
  const store = {};
  const sandbox = {
    console, setTimeout: () => 0, clearTimeout() {}, performance, Date, Math, JSON,
    TextEncoder, TextDecoder, btoa, atob,
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    addEventListener() {}, requestAnimationFrame: () => 0,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    __makeEl: makeEl,
  };
  sandbox.window = sandbox;
  sandbox.document = {
    getElementById(id) { return els[id] || (els[id] = makeEl(id)); },
    createElement(tag) { return makeEl(tag); },
    addEventListener() {}, removeEventListener() {}, exitPointerLock() {},
    body: { appendChild() {} },
  };
  vm.createContext(sandbox);
  sandbox.document.getElementById("netName").value = name;
  script.runInContext(sandbox);
  const api = sandbox.__api;
  api.Game.clock.getDelta = () => 0.05;
  api.els = els;
  return api;
}

/* Simulierter DataChannel: Nachrichten landen in einer Warteschlange */
const queue = [];
function dcPair() {
  const a = { readyState: "open", peer: null, send(s) { queue.push([this.peer, s]); }, close() {} };
  const b = { readyState: "open", peer: a, send(s) { queue.push([this.peer, s]); }, close() {} };
  a.peer = b;
  return [a, b];
}
function pump() {
  let n = 0;
  while (queue.length && n++ < 5000) { const [dc, s] = queue.shift(); if (dc.onmessage) dc.onmessage({ data: s }); }
}

let failures = 0;
const check = (c, msg) => { if (!c) { failures++; console.log("FAIL:", msg); } else console.log("ok:", msg); };

const H = makeInstance("Hosti");
const G = makeInstance("Gasti");
H.Main.selectMap("alps");
check(G.Game.state.mapId === "stadt", "Gast startet auf eigener Karte (stadt)");

H.NetSys.init(); G.NetSys.init();
H.NetSys.isHost = true; G.NetSys.isHost = false;
const [dcH, dcG] = dcPair();
H.NetSys._wireDataChannel(dcH, "guest1");
G.NetSys._wireDataChannel(dcG, "host");
dcH.onopen(); dcG.onopen();
pump();

check(G.Game.state.mapId === "alps", "Map-Sync: Gast lädt die Host-Karte (alps)");
check(H.NetSys.nameOf(G.NetSys.peerId) === "Gasti", "Host kennt den Gastnamen");
check(G.NetSys.nameOf(H.NetSys.peerId) === "Hosti", "Gast kennt den Hostnamen");
check(H.Game.state.mode === "mp" && G.Game.state.mode === "mp", "Beide im MP-Modus");

// --- Match-Ablauf: Warteraum → Countdown → Lauf ---
check(H.MatchSys.st === "lobby" && G.MatchSys.st === "lobby", "Beide starten im Warteraum");
check(H.WeaponSys.canFire() === false, "Im Warteraum kann nicht geschossen werden");
H.MatchSys.setCfg({ mode: "dm", frag: 3, mins: 5 });
pump();
check(G.MatchSys.cfg.frag === 3, "Gast erhält die Host-Einstellungen (Fraglimit 3)");
G.MatchSys.startRound();
check(G.MatchSys.st === "lobby", "Gast darf die Runde nicht starten");
H.MatchSys.startRound(); pump();
check(H.MatchSys.st === "count" && G.MatchSys.st === "count", "Countdown läuft bei beiden");
check(H.WeaponSys.canFire() === false, "Im Countdown kann nicht geschossen werden");
for (const X of [H, G]) { X.MatchSys.startAt = X.NetSys.netNow() - 10000; X.NetSys._protectUntil = 0; }
for (const X of [H, G]) X.Game.state.playing = true;
for (let i = 0; i < 3; i++) { H.Main.frame(); G.Main.frame(); pump(); }
check(H.MatchSys.st === "run" && G.MatchSys.st === "run", "Runde läuft nach dem Countdown");
for (const X of [H, G]) X.NetSys._protectUntil = 0;
for (let i = 0; i < 20; i++) { H.Main.frame(); G.Main.frame(); pump(); }
const avH = H.NetSys.peers[G.NetSys.peerId], avG = G.NetSys.peers[H.NetSys.peerId];
check(!!avH && !!avG, "Beide sehen den Avatar des anderen");
check(avH && Math.hypot(avH.group.position.x - G.Player.pos.x, avH.group.position.z - G.Player.pos.z) < .5,
      "Avatar-Position folgt dem Gast");
const yawDiff = Math.abs(((avH.tyaw - G.Game.state.yaw - Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI));
check(yawDiff < 1e-3 || Math.abs(yawDiff - 2 * Math.PI) < 1e-3, "Avatar schaut in Blickrichtung (+π)");

// Treffer: Host steht 12 m vor dem Gast, freie Sicht, Scharfschütze → Kill
const sp = G.World.MAPS.alps.spawn;
let placed = false;
for (let a = 0; a < 16 && !placed; a++) {
  const ang = a / 16 * Math.PI * 2;
  const hx = sp.x + Math.cos(ang) * 12, hz = sp.z + Math.sin(ang) * 12;
  G.Player.pos.set(sp.x, G.World.heightAt(sp.x, sp.z), sp.z);
  H.Player.pos.set(hx, H.World.heightAt(hx, hz), hz);
  const eyeH = new H.Game.camera.position.constructor(hx, H.Player.pos.y + 1.6, hz);
  const eyeG = new H.Game.camera.position.constructor(sp.x, G.Player.pos.y + 1.6, sp.z);
  if (!H.World.losBlocked(eyeH, eyeG)) placed = true;
}
check(placed, "Freie Schusslinie gefunden");
G.Main.frame(); H.Main.frame(); pump();
const o = H.Game.camera.position.clone();
const target = G.Game.camera.position.clone(); target.y -= .3;      // Körper
const dir = target.sub(o).normalize();
H.NetSys.notifyShot("sniper", o, dir);
pump();
check(G.Player.hp <= 0 && G.Game.state.dead, "Gast wird vom Scharfschützen getroffen und stirbt");
const me = H.NetSys.stats[H.NetSys.peerId], him = H.NetSys.stats[G.NetSys.peerId];
check(me.k === 1 && him.d === 1, "Host-Rangliste: 1 Kill / Gast 1 Tod");
check(G.NetSys.stats[H.NetSys.peerId].k === 1 && G.NetSys.stats[G.NetSys.peerId].d === 1, "Gast-Rangliste stimmt überein");
check(H.Game.state.kills === 1 && H.Game.state.score >= 200, "Kill zählt im HUD (" + H.Game.state.score + " Punkte)");
check(H.NetSys.standings()[0].id === H.NetSys.peerId, "Host führt die Rangliste");

// Rangliste rendern (DOM-Stub)
H.NetSys.showScoreboard(true);
check(H.els.scoreboard.children.length === 4, "Rangliste zeigt Kopf + 2 Spieler + Fußzeile");
H.NetSys.showScoreboard(false);

// Respawn nach 3 s mit voller Gesundheit
for (let i = 0; i < 70; i++) { H.Main.frame(); G.Main.frame(); pump(); }
check(!G.Game.state.dead && G.Player.hp === 100, "Gast respawnt nach 3 s mit 100 HP");
check(Math.hypot(G.Player.pos.x - H.Player.pos.x, G.Player.pos.z - H.Player.pos.z) > 15,
      "Respawn mit Abstand zum Gegner (" + Math.hypot(G.Player.pos.x - H.Player.pos.x, G.Player.pos.z - H.Player.pos.z).toFixed(0) + " m)");
check(avH.group.visible, "Avatar des Gasts nach Respawn wieder sichtbar");

// Pause schützt nicht (der Respawn-Schutz ist hier vorbei)
check(G.NetSys._protectUntil > performance.now() - 5000, "Respawn gibt kurzen Schutz");
G.NetSys._protectUntil = 0;
G.Player.pos.set(sp.x, G.World.heightAt(sp.x, sp.z), sp.z);
G.Main.frame();
H.NetSys.notifyShot("pistol", H.Game.camera.position.clone(),
  G.Game.camera.position.clone().sub(H.Game.camera.position).normalize());
G.Game.state.playing = false;
const hpBefore = G.Player.hp;
pump();
check(G.Player.hp < hpBefore, "Schaden auch im Pausenmenü (kein Esc-Schutz)");

G.Game.state.playing = true;

// Lag-Kompensation: Schuss wird gegen die Position geprüft, die der Schütze beim Zielen sah
{
  let T = 1000000; const gN = G.NetSys; const origNow = gN.netNow; gN.netNow = () => T;
  gN._hist = []; gN._protectUntil = 0; G.Player.hp = 100; G.Game.state.dead = false; G.Game.state.started = true;
  G.Player.pos.set(sp.x, G.World.heightAt(sp.x, sp.z), sp.z);
  for (let i = 0; i < 4; i++) { gN._recordHist(); T += 50; }                  // 4 × am alten Ort (T … T+150)
  G.Game.camera.position.set(G.Player.pos.x, G.Player.pos.y + 1.6, G.Player.pos.z);
  const oldEye = G.Game.camera.position.clone();
  const oldPos = G.Player.pos.clone();
  G.Player.pos.x += 30; G.Game.camera.position.x += 30;                      // Gast rennt weg
  for (let i = 0; i < 4; i++) { gN._recordHist(); T += 50; }                  // 4 × am neuen Ort
  const o2 = H.Game.camera.position.clone();
  const aim = oldEye.clone(); aim.y -= .3; const dir2 = aim.sub(o2).normalize();
  const shot = ts => ({ t: "sh", from: H.NetSys.peerId, wid: "pistol", o: [o2.x, o2.y, o2.z], d: [dir2.x, dir2.y, dir2.z], ts });
  const rw = gN._rewound(T - 150);
  check(rw && Math.hypot(rw.pos.x - oldPos.x, rw.pos.z - oldPos.z) < .5, "Verlauf: 150 ms Laufzeit → Position von vor 300 ms (alter Ort)");
  check(gN._rewound(T) === null && gN._rewound(NaN) === null, "Ohne Laufzeit/Zeitstempel wird nicht zurückgespult");
  let hp0 = G.Player.hp; gN._onRemoteShot(shot(T));
  check(G.Player.hp === hp0, "Ohne Kompensation: Schuss auf den alten Ort geht daneben");
  hp0 = G.Player.hp; gN._onRemoteShot(shot(T - 150));
  check(G.Player.hp < hp0, "Mit Kompensation (150 ms Laufzeit): Schuss trifft, wo der Schütze zielte");
  G.Player.hp = 100; G.Game.state.dead = false; hp0 = 100;
  gN._onRemoteShot(shot(T - 5000));                                           // gefälschter alter Zeitstempel
  check(gN._rewound(T - 5000).ms <= 2 * 175 + 1, "Rückspulen ist auf " + 2 * 175 + " ms begrenzt (kein Missbrauch)");
  gN.netNow = origNow;
  G.Player.hp = 100; G.Game.state.dead = false;
  G.Player.pos.set(sp.x, G.World.heightAt(sp.x, sp.z), sp.z); G.Game.camera.position.set(sp.x, G.Player.pos.y + 1.6, sp.z);
  G.NetSys._hist = [];
}

// Pickups: Host entscheidet, alle sehen das Einsammeln
{
  const hp = H.WeaponSys.pickups, gp = G.WeaponSys.pickups;
  check(hp.length > 0 && hp.length === gp.length && hp.every((p, i) => p.kind === gp[i].kind && p.wid === gp[i].wid),
        "Beide Spieler haben dieselben Pickups (" + hp.length + ", gleiche Arten und Waffen)");
  const i = hp.findIndex(p => p.kind === "health");
  const at = hp[i].group.position;
  G.Player.hp = 40; H.Player.hp = 40; G.Game.state.dead = false;
  G.WeaponSys.updatePickups(.016, { x: at.x, y: at.y, z: at.z });       // Gast steht auf dem Pickup
  H.WeaponSys.updatePickups(.016, { x: at.x, y: at.y, z: at.z });       // Host gleichzeitig – der Host entscheidet
  pump();
  check(!hp[i].active && !gp[i].active, "Pickup ist bei beiden verschwunden");
  check((G.Player.hp === 75) !== (H.Player.hp === 75), "Genau ein Spieler bekommt die Wirkung (Gast " + G.Player.hp + ", Host " + H.Player.hp + ")");
  H.Player.hp = 100; G.Player.hp = 100;
}

// Dritter Spieler: Host leitet weiter, Gäste sehen sich gegenseitig getrennt
const G2 = makeInstance("Dritti");
G2.NetSys.init(); G2.NetSys.isHost = false;
const [dcH2, dcG2] = dcPair();
H.NetSys._wireDataChannel(dcH2, "guest2");
G2.NetSys._wireDataChannel(dcG2, "host");
dcH2.onopen(); dcG2.onopen();
pump();
G2.Game.state.playing = true;
for (let i = 0; i < 10; i++) { H.Main.frame(); G.Main.frame(); G2.Main.frame(); pump(); }
check(G2.Game.state.mapId === "alps", "Dritter Spieler lädt ebenfalls die Host-Karte");
check(Object.keys(G.NetSys.peers).length === 2 && !!G.NetSys.peers[G2.NetSys.peerId],
      "Gast sieht Host und dritten Spieler als zwei Avatare");
check(G2.NetSys.nameOf(G.NetSys.peerId) === "Gasti" && G.NetSys.nameOf(G2.NetSys.peerId) === "Dritti",
      "Namen werden über den Host weitergereicht");
check(G2.NetSys.stats[H.NetSys.peerId].k === 1 && G2.NetSys.stats[G.NetSys.peerId].d === 1,
      "Neuer Spieler übernimmt die bisherige Bilanz");

// Gast verlässt das Spiel
dcH.onclose();
pump();
check(!H.NetSys.peers[G.NetSys.peerId] && H.NetSys.stats[G.NetSys.peerId] && H.NetSys.stats[G.NetSys.peerId].away,
      "Host entfernt den Avatar, hält die Bilanz aber als „offline“ (Wiederverbinden möglich)");
check(G2.NetSys.stats[G.NetSys.peerId] && G2.NetSys.stats[G.NetSys.peerId].away, "Andere Gäste markieren ihn ebenfalls als offline");
check(H.NetSys.standings().some(x => /offline/.test(x.name)), "Rangliste zeigt „(offline)“");
check(!G2.NetSys.peers[G.NetSys.peerId], "Andere Gäste entfernen den Avatar ebenfalls");

// Gelände als Schussblocker
{
  const o = new G.Game.camera.position.constructor(sp.x, G.World.heightAt(sp.x, sp.z) + 1.6, sp.z);
  const down = new o.constructor(0, -1, 0), up = new o.constructor(0, 1, 0);
  const t = G.World.terrainHit(o, down, 50);
  check(Math.abs(t - 1.6) < .2, "terrainHit: Strahl nach unten trifft den Boden nach ca. 1,6 m (" + t.toFixed(2) + ")");
  check(G.World.terrainHit(o, up, 100) === Infinity, "terrainHit: Strahl nach oben trifft nichts");
}

// Match: Fraglimit, Ergebnis, Nochmal, Team-Deathmatch
{
  const M = H.MatchSys, GM = G2.MatchSys;
  const hid = H.NetSys.peerId, g2id = G2.NetSys.peerId;
  M.st = "run"; GM.st = "run"; M.endAt = H.NetSys.netNow() + 60000;
  H.NetSys.stats[hid].k = 3;
  M.onKill(); pump();
  check(M.st === "end" && GM.st === "end", "Fraglimit (3) beendet die Runde bei allen");
  check(/Hosti/.test(GM.winner) && GM.reason === "frag" && GM.results[0].id === hid, "Sieger „" + GM.winner + "“ erreicht den Gast");
  check(H.WeaponSys.canFire() === false, "Nach dem Ende kein Schuss mehr");
  G2.MatchSys.startRound();
  check(GM.st === "end", "Gast kann „Nochmal“ nicht auslösen");
  M.startRound(); pump();
  check(M.st === "count" && GM.st === "count" && H.NetSys.stats[hid].k === 0, "„Nochmal“ startet Countdown und setzt Kills zurück");
  M.st = "run"; M.endAt = H.NetSys.netNow() - 1; M.update(.016); pump();
  check(M.st === "end" && GM.reason === "time", "Zeitlimit beendet die Runde");
  M.backToLobby(); pump();
  check(GM.st === "lobby", "Zurück in den Warteraum (auch beim Gast)");
  M.setCfg({ mode: "tdm", frag: 5, mins: 5 }); M.startRound(); pump();
  check(GM.cfg.mode === "tdm" && Object.keys(GM.teams).length === 2, "TDM: Alle aktiven Spieler (2) haben ein Team");
  const t = M.teams;
  check(t[hid] !== t[g2id] || t[hid] !== t[G.NetSys.peerId], "TDM: beide Teams besetzt");
  const mate = [G.NetSys.peerId, g2id].find(id => t[id] === t[hid]);
  const foe = [G.NetSys.peerId, g2id].find(id => t[id] !== t[hid]);
  check(H.NetSys.standings().some(x => /^\[(R|B)\]/.test(x.name)), "Rangliste zeigt Teamkürzel");
  M.st = "run";
  check(mate === undefined || M.sameTeam(mate), "sameTeam erkennt Teamkameraden");
  check(!M.sameTeam(foe), "Gegner ist kein Teamkamerad");
  if (mate) { const X = mate === g2id ? G2 : G; X.MatchSys.st = "run"; X.NetSys._protectUntil = 0; X.Player.hp = 100; X.Game.state.dead = false;
    X.NetSys._onRemoteShot({ t: "sh", from: hid, wid: "sniper", o: [0, 0, 0], d: [0, 0, 1], ts: 0 });
    check(X.Player.hp === 100, "Kein Friendly Fire gegen Teamkameraden"); }
  // Host-Wechsel: Zeiten werden in die eigene Uhr umgerechnet
  GM.startAt = 5000; GM.endAt = 9000; GM.onPromoted(1000);
  check(GM.startAt === 4000 && GM.endAt === 8000, "Host-Wechsel rechnet Start-/Endzeit um");
}

console.log(failures === 0 ? "NET_OK" : "NET_FAIL (" + failures + ")");
process.exit(failures === 0 ? 0 : 1);
