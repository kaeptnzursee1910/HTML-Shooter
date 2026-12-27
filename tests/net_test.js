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
  "js/world.js", "js/island.js", "js/stream.js", "js/arenas.js", "js/weapons.js", "js/enemies.js", "js/vehicles.js", "js/player.js",
  "js/items.js", "js/items3d.js", "js/outfits.js", "js/survival.js", "js/inventory.js", "js/survival_world.js", "js/survival_life.js", "js/ui.js", "js/map.js", "js/chat.js", "js/net.js", "js/rounds.js", "js/match.js"];
let src = files.map(f => fs.readFileSync(f, "utf8")).join("\n;\n");
src += `
;THREE.WebGLRenderer = function () { this.domElement = __makeEl("canvas"); this.shadowMap = {}; };
THREE.WebGLRenderer.prototype.setSize = function(){};
THREE.WebGLRenderer.prototype.setPixelRatio = function(){};
THREE.WebGLRenderer.prototype.render = function(){};
`;
src += "\n;\n" + fs.readFileSync("js/main.js", "utf8");
// top-level const sind nicht am Kontext-Objekt → explizit exportieren
src += "\n;globalThis.__api = { Game, World, Main, NetSys, Player, WeaponSys, UISys, VehicleSys, SurvivalSys, ChatSys, WEAPON_DEFS, MatchSys, RoundSys, InvUI, Effects, AudioSys, EnemySys, TouchSysStub: (globalThis.TouchSys = { enabled: false, mx: 0, mz: 0, update() {}, init() {}, release() {}, engage() {} }) };";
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
const netSim = { now: 0, latencyMs: 0, dropNext: 0, dropped: 0 };
function dcPair() {
  const send = function(s) {
    if (netSim.dropNext > 0) { netSim.dropNext--; netSim.dropped++; return; }
    queue.push([this.peer, s, netSim.now + netSim.latencyMs]);
  };
  const a = { readyState: "open", peer: null, send, close() { this.readyState = "closed"; if (this.onclose) this.onclose(); } };
  const b = { readyState: "open", peer: a, send, close() { this.readyState = "closed"; if (this.onclose) this.onclose(); } };
  a.peer = b;
  return [a, b];
}
function pump(advanceMs) {
  netSim.now += advanceMs || 0;
  let n = 0, at = queue.findIndex(item => item[2] <= netSim.now);
  while (at >= 0 && n++ < 5000) {
    const [dc, s] = queue.splice(at, 1)[0];
    if (dc.readyState === "open" && dc.onmessage) dc.onmessage({ data: s });
    at = queue.findIndex(item => item[2] <= netSim.now);
  }
}

let failures = 0;
const check = (c, msg) => { if (!c) { failures++; console.log("FAIL:", msg); } else console.log("ok:", msg); };

const H = makeInstance("Hosti");
const G = makeInstance("Gasti");
const requestSurvival = action => {
  H.NetSys._lastActionAt[G.NetSys.peerId] = Date.now() - 1000;
  G.SurvivalSys.requestAction(action);
  pump();
};
const fireAtGuest = (wid, ignoreWorld = false) => {
  const actor = H.NetSys._actors[G.NetSys.peerId];
  const origin = new H.Game.camera.position.constructor(
    H.Player.pos.x, H.Player.pos.y + H.Player.EYE, H.Player.pos.z);
  const direction = new H.Game.camera.position.constructor(
    actor.x - origin.x, actor.y + .92 - origin.y, actor.z - origin.z).normalize();
  const targets = H.World.shootTargets;
  if (ignoreWorld) H.World.shootTargets = [];
  try {
    H.NetSys._authoritativeShot(H.NetSys.peerId, {
      wid, origin: [origin.x, origin.y, origin.z],
      direction: [direction.x, direction.y, direction.z],
    });
    pump();
  } finally {
    if (ignoreWorld) H.World.shootTargets = targets;
  }
};
H.Main.selectMap("alps");
check(G.Game.state.mapId === "stadt", "Gast startet auf eigener Karte (stadt)");

H.NetSys.init(); G.NetSys.init();
H.NetSys.isHost = true; G.NetSys.isHost = false;
H.World.newSeed = () => 0x1234abcd;
const [dcH, dcG] = dcPair();
H.NetSys._wireDataChannel(dcH, "guest1");
G.NetSys._wireDataChannel(dcG, "host");
dcH.onopen(); dcG.onopen();
pump();

check(G.Game.state.mapId === "alps", "Map-Sync: Gast lädt die Host-Karte (alps)");

// Warteraum → Countdown → Lauf
check(H.MatchSys.st === "lobby" && G.MatchSys.st === "lobby", "Beide starten im Warteraum");
H.MatchSys.setCfg({ frag: 50, mins: 10 }); pump();
check(G.MatchSys.cfg.frag === 50, "Gast erhält die Host-Einstellungen");
G.MatchSys.startRound();
check(G.MatchSys.st === "lobby", "Gast darf die Runde nicht starten");
H.MatchSys.startRound(); pump();
check(H.MatchSys.st === "count" && G.MatchSys.st === "count" && G.WeaponSys.canFire() === false, "Countdown bei beiden, kein Schießen");
for (const X of [H, G]) { X.MatchSys.startAt = Date.now() - 10; X.MatchSys.update(.01); }
check(H.MatchSys.st === "run" && G.MatchSys.st === "run", "Runde läuft nach dem Countdown");
H.NetSys._protectUntil = 0; for (const id in H.NetSys._actors) H.NetSys._actors[id].protectUntil = 0;
check(Number.isInteger(H.World.generationSeed) && G.World.generationSeed === H.World.generationSeed,
      "Host und Gast übernehmen denselben Welt-Seed");
check(G.NetSys._lastSnapshotSeq > 0 && H.NetSys._actors[G.NetSys.peerId],
      "Join erhält vollständigen versionierten Zustand und Host-Actor");
check(G.NetSys.hostId === H.NetSys.peerId && G.NetSys.worldSeed === H.World.generationSeed,
      "Host-Handshake bindet Version, Karte, Seed und Simulationsrate");
const validHostId = G.NetSys.hostId, validMapId = G.Game.state.mapId;
const sendGuestMessage = G.NetSys._send;
let snapshotRequest = null;
G.NetSys._send = message => { snapshotRequest = message; };
G.NetSys._onCfg({ from: "oldhost", map: "stadt", mode: "ffa", seed: 1,
  pv: 1, wv: 1, rules: 1, simHz: 30 });
G.NetSys._send = sendGuestMessage;
check(snapshotRequest && snapshotRequest.t === "requestSnapshot"
      && G.NetSys.hostId === validHostId && G.Game.state.mapId === validMapId,
      "Gast fordert bei inkompatibler Protokollversion einen Snapshot an");
const incompatibleStatus = G.els.netStatus.textContent;
G.NetSys._onFullSnapshot({ state: { pv: 1, wv: 1, rules: 1, map: "stadt", seed: 1, players: [] } });
check(G.Game.state.mapId === validMapId && G.els.netStatus.textContent !== incompatibleStatus,
      "Inkompatibler vollständiger Snapshot wird abgewiesen");
check(JSON.stringify(H.World.colliders.map(c => [c.minX, c.maxX, c.minZ, c.maxZ]))
      === JSON.stringify(G.World.colliders.map(c => [c.minX, c.maxX, c.minZ, c.maxZ])),
      "Host und Gast generieren identische Kartenkollisionen");
check(H.NetSys.nameOf(G.NetSys.peerId) === "Gasti", "Host kennt den Gastnamen");
check(G.NetSys.nameOf(H.NetSys.peerId) === "Hosti", "Gast kennt den Hostnamen");
check(H.Game.state.mode === "mp" && G.Game.state.mode === "mp", "Beide im MP-Modus");

// Feste Eingabesequenzen: verspätete und verlorene Eingaben dürfen den Hostzustand nicht zurücksetzen.
const inputActor = H.NetSys._actors[G.NetSys.peerId];
const lastInputBeforeFaults = H.NetSys._lastInputSeq[G.NetSys.peerId] || 0;
const sendInput = (seq, z) => {
  G.NetSys._inputSeq = Math.max(G.NetSys._inputSeq, seq);
  G.NetSys._send({
    t: "input", seq, clientTs: Date.now(), x: 0, z, yaw: G.Game.state.yaw, pitch: 0,
    sprint: false, jump: false, vehicle: null, throttle: z, steer: 0, w: "pistol",
  });
};
netSim.latencyMs = 180;
sendInput(lastInputBeforeFaults + 1, 1);
pump();
check((H.NetSys._lastInputSeq[G.NetSys.peerId] || 0) === lastInputBeforeFaults,
      "Verzögerte Eingabe wartet, statt vorzeitig simuliert zu werden");
pump(180);
check(H.NetSys._lastInputSeq[G.NetSys.peerId] === lastInputBeforeFaults + 1,
      "Verzögerte Eingabe wird bei Ankunft sequenziert verarbeitet");
netSim.latencyMs = 0;
const lastAfterLag = H.NetSys._lastInputSeq[G.NetSys.peerId];
netSim.dropNext = 1;
sendInput(lastAfterLag + 1, -1);
pump();
check(netSim.dropped === 1 && H.NetSys._lastInputSeq[G.NetSys.peerId] === lastAfterLag,
      "Simulierter Paketverlust ändert keinen autoritativen Zustand");
sendInput(lastAfterLag, -1);
pump();
check(H.NetSys._lastInputSeq[G.NetSys.peerId] === lastAfterLag,
      "Host verwirft doppelte und veraltete Eingabesequenzen");

for (const X of [H, G]) X.Game.state.playing = true;
for (let i = 0; i < 20; i++) { H.Main.frame(); G.Main.frame(); pump(); }
const avH = H.NetSys.peers[G.NetSys.peerId], avG = G.NetSys.peers[H.NetSys.peerId];
check(!!avH && !!avG, "Beide sehen den Avatar des anderen");
check(avH && Math.hypot(avH.group.position.x - G.Player.pos.x, avH.group.position.z - G.Player.pos.z) < .5,
      "Avatar-Position folgt dem Gast");
const yawDiff = Math.abs(((avH.tyaw - G.Game.state.yaw - Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI));
check(yawDiff < 1e-3 || Math.abs(yawDiff - 2 * Math.PI) < 1e-3, "Avatar schaut in Blickrichtung (+π)");

// Treffer: Host positioniert sich vor dem Gast, Scharfschütze → Kill
const sp = { x: 0, z: -38 };                       // direkt an einer Deckungsmauer
let placed = false;
for (const radius of [12, 20, 30, 45, 60, 80, 100]) {
  for (let a = 0; a < 32 && !placed; a++) {
    const ang = a / 32 * Math.PI * 2;
    const hx = sp.x + Math.cos(ang) * radius, hz = sp.z + Math.sin(ang) * radius;
    G.Player.pos.set(sp.x, G.World.heightAt(sp.x, sp.z), sp.z);
    H.Player.pos.set(hx, H.World.heightAt(hx, hz), hz);
    const eyeH = new H.Game.camera.position.constructor(hx, H.Player.pos.y + 1.6, hz);
    const eyeG = new H.Game.camera.position.constructor(sp.x, G.Player.pos.y + 1.6, sp.z);
    if (!H.World.losBlocked(eyeH, eyeG)) placed = true;
  }
  if (placed) break;
}
Object.assign(H.NetSys._actors[G.NetSys.peerId], {
  x: G.Player.pos.x, y: G.Player.pos.y, z: G.Player.pos.z, hp: G.Player.hp,
  input: { x: 0, z: 0, yaw: G.Game.state.yaw, pitch: 0, sprint: false,
    jump: false, vehicle: null, throttle: 0, steer: 0, w: "pistol" },
});
G.Main.frame(); H.Main.frame(); pump();
fireAtGuest("sniper");
check(G.Player.hp === 100, "Host verwirft Schüsse, die von Weltgeometrie blockiert werden");
fireAtGuest("sniper", true);
check(G.Player.hp <= 0 && G.Game.state.dead, "Gast wird vom Scharfschützen getroffen und stirbt");
check(/Erledigt von Hosti/.test(G.els.deathWho.textContent) && /Scharfsch/.test(G.els.deathDetail.textContent), "Todesinfo beim Gast: Schütze und Waffe (" + G.els.deathDetail.textContent + ")");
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

// Pause schützt nicht (der 2-s-Spawn-Schutz ist hier vorbei)
check(H.NetSys._protected(G.NetSys.peerId) || H.NetSys._actors[G.NetSys.peerId].protectUntil > 0, "Respawn gibt kurzen Schutz");
H.NetSys._actors[G.NetSys.peerId].protectUntil = 0;
G.Player.pos.set(sp.x, G.World.heightAt(sp.x, sp.z), sp.z);
Object.assign(H.NetSys._actors[G.NetSys.peerId], { x: G.Player.pos.x, y: G.Player.pos.y, z: G.Player.pos.z });
G.Main.frame();
G.Game.state.playing = false;
const hpBefore = G.Player.hp;
fireAtGuest("pistol", true);
check(G.Player.hp < hpBefore, "Schaden auch im Pausenmenü (kein Esc-Schutz)");

G.Game.state.playing = true;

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

/* Mitfahren: Host bestätigt den Sitz, Figur fährt mit, Aussteigen gibt ihn frei */
{
  const gid = G.NetSys.peerId, V = H.VehicleSys, map = H.Game.state.mapId;
  H.Main.selectMap("openworld"); pump();
  const hv = V.vehicles[0], actor = H.NetSys._actors[gid];
  if (G.Game.state.mapId !== "openworld") G.Main.selectMap("openworld");
  const gv = G.VehicleSys.vehicles[0];
  actor.hp = 100; actor.x = hv.x + 2; actor.z = hv.z; hv.driverId = H.NetSys.peerId;
  G.Player.pos.set(gv.x + 2, G.Player.pos.y, gv.z); gv.driverId = H.NetSys.peerId;
  G.VehicleSys.toggle(); pump();
  check(G.VehicleSys.riding === gv && hv.riders.join() === gid && gv.riders.join() === gid, "Gast fährt mit (" + hv.riders + ")");
  hv.x += 3; H.NetSys._stepActor(actor, { vehicle: 0, yaw: 0, pitch: 0, x: 0, z: 0 }, .05, gid);
  const seat = V.seatPos(hv, 0);
  check(Math.abs(actor.x - seat.x) < .01 && Math.abs(actor.z - seat.z) < .01, "Beim Host sitzt die Figur im Fahrzeug");
  H.NetSys.sendVehicleState(hv); pump(); G.VehicleSys.update(.016, { x: 0, z: 0 }, true);
  check(Math.abs(G.Player.pos.x - seat.x) < .3, "Gast bewegt sich mit");
  G.VehicleSys.exit(true); pump();
  check(!G.VehicleSys.riding && !hv.riders.length && hv.driverId === H.NetSys.peerId, "Aussteigen gibt nur den Sitz frei");
  hv.riders.push("a", "b", "c"); actor.x = hv.x + 2; actor.z = hv.z;
  G.NetSys._send({ t: "vehicleIntent", action: "ride", id: 0 }); pump();
  check(hv.riders.length === 3 && !hv.riders.includes(gid), "Volles Fahrzeug nimmt niemanden mehr auf");
  hv.riders.length = 0; hv.driverId = null;
  H.Main.selectMap(map); pump(); if (G.Game.state.mapId !== map) G.Main.selectMap(map);
}

/* Schrot eines Gasts wirkt auf Fahrzeuge wie beim Host (jede Kugel zählt) */
{
  const V = H.VehicleSys, map = H.Game.state.mapId;
  H.Main.selectMap("openworld"); pump();
  const car = V.vehicles[0], V3 = H.Game.camera.position.constructor, y = H.World.heightAt(car.x, car.z) + .66;
  car.group.updateMatrixWorld(true);
  const side = new V3(Math.cos(car.yaw), 0, -Math.sin(car.yaw));
  const origin = new V3(car.x, y, car.z).addScaledVector(side, 4), hp = car.hp;
  H.NetSys._damageWorld(G.NetSys.peerId, origin, side.clone().negate(), H.WEAPON_DEFS.shotgun);
  check(hp - car.hp === 8 * H.WEAPON_DEFS.shotgun.dmg, "Aus der Nähe treffen alle acht Kugeln (" + (hp - car.hp) + ")");
  H.Main.selectMap(map); pump(); if (G.Game.state.mapId !== map) G.Main.selectMap(map);
}

/* Chat: Host bestimmt Absender und Empfänger */
{
  const texts = X => X.ChatSys.lines.map(l => l.text);
  const clear = () => [H, G, G2].forEach(X => X.ChatSys.reset());
  clear();
  G.ChatSys.send("Hallo <b>alle</b>", false); pump();
  check([H, G, G2].every(X => texts(X).join() === "Gasti: Hallo <b>alle</b>"), "Chat an alle kommt bei jedem an (" + texts(G2) + ")");
  { /* Haltung des Gasts muss auch an seiner Figur beim Host ankommen */
    const id = G.NetSys.peerId, actor = H.NetSys._actors[id], was = [actor.crouch, actor.prone];
    actor.crouch = true; actor.prone = true; H.NetSys._setAvatarTarget(id, actor);
    check(H.NetSys.peers[id].crouch && H.NetSys.peers[id].prone, "liegender Gast wird beim Host liegend gezeichnet");
    actor.crouch = false; actor.prone = false; H.NetSys._setAvatarTarget(id, actor);
    check(!H.NetSys.peers[id].crouch && !H.NetSys.peers[id].prone, "aufgestanden wieder aufrecht");
    actor.crouch = was[0]; actor.prone = was[1];
  }
  { /* Kartenmarke teilen: die anderen sehen sie mit Namen, Entfernen nimmt sie weg */
    const mode = H.NetSys.matchMode; H.NetSys.matchMode = "coop";
    G.NetSys.shareMark({ x: 120.4, z: -30 }); pump();
    const id = G.NetSys.peerId, seen = X => X.NetSys.marks[id];
    check(seen(H) && seen(H).x === 120 && seen(H).name === "Gasti" && seen(G2) && !seen(G), "Kartenmarke erreicht die anderen");
    H.NetSys._markAt = {}; G.NetSys.shareMark(null); pump();
    check(!seen(H) && !seen(G2), "entfernte Marke verschwindet");
    H.NetSys.matchMode = mode;
  }
  G.ChatSys.send("Zu schnell", false); pump();
  check(texts(H).length === 1, "Zu schnelle Folgenachricht wird verworfen");
  clear();
  G.NetSys._send({ t: "chatMsg", name: "Falsch", text: "gefälscht" }); pump();
  check(!texts(H).length && !texts(G2).length, "Gäste können keine fremden Absender vortäuschen");
  const mode = H.NetSys.matchMode, teams = {};
  H.NetSys.matchMode = "tdm";
  for (const [X, team] of [[H, "red"], [G, "blue"], [G2, "blue"]]) {
    const id = X.NetSys.peerId; teams[id] = H.NetSys.stats[id].team; H.NetSys.stats[id].team = team;
  }
  G.ChatSys.send("x".repeat(500), true); pump();
  check(!texts(H).length && texts(G2).length === 1 && texts(G).length === 1, "Teamnachricht bleibt im Team");
  check(texts(G2)[0] === "[Team] Gasti: " + "x".repeat(100), "Überlänge wird gekürzt");
  H.NetSys.matchMode = mode;
  for (const id in teams) H.NetSys.stats[id].team = teams[id];
  clear();
  G2.ChatSys.radio = true;
  check(G2.ChatSys.key("Digit2"), "Funkbefehl per Ziffer"); pump();
  check(texts(H).join().includes("Brauche Hilfe!"), "Funkbefehl kommt an");
  clear();
}

{
  const saved = H.NetSys._guests;
  H.NetSys._guests = saved.concat([{ pid: "g3", dc: { readyState: "closed" } }]);
  let fullNotice = null;
  const dc = { readyState: "open", send: x => { const m = JSON.parse(x); if (m.t === "full") fullNotice = m; }, close() {} };
  H.NetSys._wireDataChannel(dc, "guest4"); dc.onopen();
  dc.onmessage({ data: JSON.stringify({ t: "hello", from: "gast4", name: "Vier", v: 45 }) });
  check(fullNotice && !H.NetSys.stats.gast4, "Host weist einen fünften Spieler zuverlässig ab");
  H.NetSys._guests = saved;
}

// Fahrzeuge: Gäste übernehmen den Host-Schadenstand, getrennte Fahrer geben Fahrzeuge frei.
const openSeed = 0x5eed1234;
H.NetSys.worldSeed = openSeed;
H.Main.selectMap("openworld", openSeed);
H.NetSys._sendCfg();
H.NetSys._sendFullSnapshot();
pump();
const hostVehicle = H.VehicleSys.vehicles[0], guestVehicle = G.VehicleSys.vehicles[0];
check(G.Game.state.mapId === "openworld" && G.World.generationSeed === openSeed,
      "Open-World-Fahrzeugkarte übernimmt Host-Seed");
hostVehicle.hp = 74; hostVehicle.fuel = 38; hostVehicle.cargo = { wood: 3 };
H.NetSys._sendFullSnapshot(); pump();
check(guestVehicle.hp === 74 && guestVehicle.fuel === 38 && guestVehicle.cargo.wood === 3,
      "Vollständiger Join-Snapshot enthält den autoritativen Fahrzeugzustand");
const hostLoot = H.SurvivalSys.loot.find(item => item.active);
const guestLoot = G.SurvivalSys.loot.find(item => item.id === hostLoot.id);
check(!!guestLoot && hostLoot.kind === guestLoot.kind, "Survival-Beute wird mit dem Host-Seed identisch erzeugt");
H.NetSys._onHello({ from: G.NetSys.peerId, name: "Gasti", k: 0, d: 0, re: true });
pump();
H.SurvivalSys.players[G.NetSys.peerId].stamina = 44;
H.SurvivalSys._broadcastState(); pump();
check(G.SurvivalSys.localState().stamina === 44, "Host-Ausdauer wird an den Gast synchronisiert");
const remoteBeforeSprint = H.SurvivalSys.players[G.NetSys.peerId].stamina;
G.NetSys._inputSeq = Math.max(G.NetSys._inputSeq, H.NetSys._lastInputSeq[G.NetSys.peerId] || 0) + 1;
G.NetSys._send({
  t: "input", seq: G.NetSys._inputSeq, clientTs: Date.now(), x: 0, z: 1,
  yaw: G.Game.state.yaw, pitch: 0, sprint: true, jump: false, vehicle: null,
  throttle: 1, steer: 0, w: "pistol",
});
pump();
H.NetSys._setAvatarTarget(G.NetSys.peerId, H.NetSys._actors[G.NetSys.peerId]);
H.SurvivalSys.update(.2); pump();
check(H.SurvivalSys.players[G.NetSys.peerId].stamina < remoteBeforeSprint,
      "Host simuliert Ausdauerverbrauch aus der validierten Eingabe");
G.Player.pos.set(guestLoot.x, guestLoot.y, guestLoot.z);
Object.assign(H.NetSys._actors[G.NetSys.peerId], { x: guestLoot.x, y: guestLoot.y, z: guestLoot.z });
H.SurvivalSys.players[G.NetSys.peerId].inventory[hostLoot.kind] = 72;
requestSurvival("loot");
check(hostLoot.active, "Host weist Beute ab, wenn der Spieler sein Inventarlimit erreicht hat");
H.SurvivalSys.players[G.NetSys.peerId].inventory[hostLoot.kind] = 0;
const guestResourceCount = H.SurvivalSys.players[G.NetSys.peerId].inventory[hostLoot.kind];
requestSurvival("loot");
check(!hostLoot.active && !guestLoot.active, "Host vergibt eine geteilte Beute nur einmal");
check(H.SurvivalSys.players[G.NetSys.peerId].inventory[hostLoot.kind] === guestResourceCount + hostLoot.amount
      && G.SurvivalSys.players[G.NetSys.peerId].inventory[hostLoot.kind] === guestResourceCount + hostLoot.amount,
      "Hostautoritativer Beutegewinn wird an den Gast synchronisiert");
hostLoot.respawn = .01;
H.SurvivalSys._syncTimer = 0;
H.SurvivalSys.update(.02); pump();
check(hostLoot.active && guestLoot.active, "Hostgesteuerter Loot-Respawn wird synchronisiert");
const hostGuestState = H.SurvivalSys.players[G.NetSys.peerId];
hostGuestState.inventory.wood = 4; hostGuestState.inventory.scrap = 2;
const openSpawn = G.World.MAPS.openworld.spawn;
G.Player.pos.set(openSpawn.x, G.World.heightAt(openSpawn.x, openSpawn.z), openSpawn.z);
Object.assign(H.NetSys._actors[G.NetSys.peerId], { x: openSpawn.x, y: G.Player.pos.y, z: openSpawn.z });
G.Game.state.yaw = 0;
requestSurvival("build");
check(H.SurvivalSys.structures.length === 1 && G.SurvivalSys.structures.length === 1,
      "Host platzierte Schutzwand wird bei allen Spielern synchronisiert");
check(G.SurvivalSys.players[G.NetSys.peerId].inventory.wood === 0
      && G.SurvivalSys.players[G.NetSys.peerId].inventory.scrap === 0,
      "Host validiert und verbraucht Baumaterial beim Gast");
const hostWall = H.SurvivalSys.structures[0];
check(H.SurvivalSys.damageStructure(hostWall, 110), "Host wendet Basisschaden an");
pump();
check(H.SurvivalSys.structures.length === 0 && G.SurvivalSys.structures.length === 0,
      "Zerstörte Basisbauteile verschwinden bei allen Teilnehmern");
hostGuestState.inventory.wood = 4; hostGuestState.inventory.scrap = 1;
H.NetSys._lastActionAt[G.NetSys.peerId] = Date.now() - 1000;
requestSurvival("buildStorage");
check(H.SurvivalSys.structures.some(s => s.type === "storage")
      && G.SurvivalSys.structures.some(s => s.type === "storage"),
      "Host verteilt den platzierten Kistenbau an Gäste");
hostGuestState.inventory.wood = 6;
H.SurvivalSys._broadcastState(); pump();
requestSurvival("storageStore");
check(H.SurvivalSys.structures.find(s => s.type === "storage").storage.wood === 6
      && G.SurvivalSys.structures.find(s => s.type === "storage").storage.wood === 6,
      "Host verwaltet Kisteninhalt und synchronisiert Einlagerung");
hostVehicle.hp = 90;
hostVehicle.fuel = 40;
hostVehicle.cargo = { wood: 2 };
H.NetSys._sendSnapshot(); pump();
G.NetSys._send({
  t: "vehicle", id: hostVehicle.id, x: hostVehicle.x, z: hostVehicle.z,
  yaw: hostVehicle.yaw, speed: 4, hp: hostVehicle.maxHp, disabled: false,
  driverId: G.NetSys.peerId, fuel: 100, cargo: { wood: 999, scrap: 999 },
});
pump();
check(hostVehicle.hp === 90 && guestVehicle.hp === 90,
      "Host-Snapshot synchronisiert Fahrzeugschaden; Gastzustand wird verworfen");
check(hostVehicle.fuel === 40 && guestVehicle.fuel === 40
      && hostVehicle.cargo.wood === 2 && guestVehicle.cargo.wood === 2,
      "Host bewahrt Tank und Fahrzeuglager vor manipulierten Gastzuständen");
hostVehicle.driverId = G2.NetSys.peerId;
hostVehicle.speed = 9;
H.NetSys._removePeer(G2.NetSys.peerId, false);
check(hostVehicle.driverId === null && hostVehicle.speed === 0,
      "Fahrzeug wird nach Verbindungsabbruch des Fahrers freigegeben");

// Gast verlässt das Spiel
G.NetSys._lastPongAt = 0;
G.NetSys._send({ t: "ping", ts: Date.now() });
pump();
check(G.NetSys._lastPongAt > 0 && H.NetSys._lastSeenAt[G.NetSys.peerId] > 0,
      "Heartbeat aktualisiert Host-Liveness und erhält Pong");
H.NetSys._lastSeenAt[G.NetSys.peerId] = Date.now() - 16000;
H.NetSys.update(.05);
pump();
dcG.close();
check(!H.NetSys.peers[G.NetSys.peerId] && H.NetSys._actors[G.NetSys.peerId].disconnectedAt,
      "Heartbeat-Timeout entfernt den Avatar, hält aber Rejoin-Zustand vor");
check(!G2.NetSys.peers[G.NetSys.peerId], "Andere Gäste entfernen den Avatar ebenfalls");

const retainedWood = H.SurvivalSys.players[G.NetSys.peerId].inventory.wood;
const [reDcH, reDcG] = dcPair();
H.NetSys._wireDataChannel(reDcH, "guest1");
G.NetSys._wireDataChannel(reDcG, "host");
reDcH.onopen(); reDcG.onopen(); pump();
check(!H.NetSys._actors[G.NetSys.peerId].disconnectedAt
      && H.SurvivalSys.players[G.NetSys.peerId].inventory.wood === retainedWood,
      "Rejoin innerhalb des Grace-Fensters stellt den autoritativen Spielerzustand wieder her");
check(G.NetSys._lastSnapshotSeq > 0 && G.Game.state.mapId === H.Game.state.mapId,
      "Rejoin synchronisiert erneut vollständigen Welt- und Spielstand");
const snapshotSeq = G.NetSys._lastSnapshotSeq;
G.Player.pos.set(2, G.World.heightAt(2, 4), 4);
const correctedPosition = G.Player.pos.z * .35 + 3 * .65;
G.NetSys._onSnapshot({ seq: snapshotSeq + 1, players: [{
  id: G.NetSys.peerId, x: 2, y: G.World.heightAt(2, 3), z: 3,
  yaw: 0, pitch: 0, hp: 100, ack: G.NetSys._inputSeq,
}] });
check(Math.abs(G.Player.pos.z - correctedPosition) < .001,
      "Sequenzierter Host-Snapshot reconciliert lokale Position weich");
G.NetSys._onSnapshot({ seq: snapshotSeq, players: [{
  id: G.NetSys.peerId, x: 100, y: 0, z: 100, yaw: 0, pitch: 0, hp: 100,
}] });
check(G.NetSys._lastSnapshotSeq === snapshotSeq + 1
      && Math.abs(G.Player.pos.z - correctedPosition) < .001,
      "Doppelte und veraltete Host-Snapshots werden verworfen");
reDcH.close();
reDcG.close();
H.NetSys._actors[G.NetSys.peerId].disconnectedAt = Date.now() - 31000;
H.NetSys._simulateRemoteActors(1 / 30);
pump();
check(!H.NetSys._actors[G.NetSys.peerId] && !H.SurvivalSys.players[G.NetSys.peerId],
      "Abgelaufene Rejoin-Frist entfernt den reservierten autoritativen Spieler");
check(!G2.NetSys.peers[G.NetSys.peerId], "Ablauf wird als Peer-Entfernung an übrige Gäste verteilt");

// Gelände als Schussblocker + Touch-Joystick erreicht den Host
{
  const V = H.Game.camera.position.constructor;
  H.Main.selectMap("alps");
  const sp = H.World.MAPS.alps.spawn, o = new V(sp.x, H.World.heightAt(sp.x, sp.z) + 1.6, sp.z);
  check(Math.abs(H.World.terrainHit(o, new V(0, -1, 0), 50) - 1.6) < .2 && H.World.terrainHit(o, new V(0, 1, 0), 100) === Infinity,
        "terrainHit: Boden wird getroffen, Himmel nicht");
  G.TouchSysStub.enabled = true; G.TouchSysStub.mx = .5; G.TouchSysStub.mz = 1;
  const inp = G.NetSys._captureInput();
  check(inp.x === .5 && inp.z === 1 && inp.throttle === 1 && inp.steer === -.5, "Joystick steht in der Eingabe an den Host");
  G.TouchSysStub.enabled = false;
}

// Pickups: Host vergibt, Heilung eines Gasts bleibt erhalten
{
  H.Main.selectMap("alps"); G2.Main.selectMap("alps");
  const hp = H.WeaponSys.pickups, gp = G2.WeaponSys.pickups;
  check(hp.length > 0 && hp.length === gp.length && hp.every((p, i) => p.kind === gp[i].kind), "Gleiche Pickups bei Host und Gast (" + hp.length + ")");
  const i = hp.findIndex(p => p.kind === "health"), actor = H.NetSys._actors[G2.NetSys.peerId], at = hp[i].group.position;
  hp[i].active = gp[i].active = true; H.MatchSys.st = "run";
  actor.hp = 40; G2.Player.hp = 40; actor.x = at.x + 30; actor.z = at.z;
  H.NetSys._grantPickup(i, G2.NetSys.peerId); check(hp[i].active, "Host lehnt Pickup aus 30 m Entfernung ab");
  actor.x = at.x; G2.NetSys.requestPickup(i, gp[i]); pump();
  check(!hp[i].active && !gp[i].active && actor.hp === 75 && G2.Player.hp === 75, "Gast heilt auf 75, auch beim Host");
  H.MatchSys.st = "lobby";
}

// Lag-Kompensation: der Host prüft gegen die Position, die der Schütze gesehen hat
{
  const N = H.NetSys, me = N.peerId, gid = G2.NetSys.peerId;
  const V = H.Game.camera.position.constructor, targets = H.World.shootTargets;
  H.World.shootTargets = []; H.MatchSys.st = "run"; N._protectUntil = 0;
  H.Main.selectMap("alps");
  const sp = H.World.MAPS.alps.spawn, y = H.World.heightAt(sp.x, sp.z) + 40;   // hoch genug: kein Gelände dazwischen
  const shot = () => ({ wid: "pistol", origin: [sp.x - 10, y + .9, sp.z], direction: [1, 0, 0] });
  N._hist = [{ t: Date.now() - 200, pos: { [me]: { x: sp.x, y, z: sp.z } } }];
  H.Player.pos.set(sp.x, y, sp.z + 5); H.Player.hp = 100; H.Game.state.dead = false;
  delete N._rtt[gid]; N._authoritativeShot(gid, shot());
  check(H.Player.hp === 100, "Ohne Laufzeit: Schuss auf den alten Ort geht daneben");
  N._rtt[gid] = 100; N._authoritativeShot(gid, shot()); pump();
  check(H.Player.hp < 100, "Mit Lag-Kompensation trifft er die gesehene Position");
  check(N._rewound(me, gid, { x: sp.x + 50, y, z: sp.z }).x === sp.x + 50, "Kein Zurückspulen über einen Respawn hinweg");
  H.Player.pos.set(sp.x, y, sp.z); H.Player.hp = 100; N._hist = []; delete N._rtt[gid];
  N._authoritativeShot(gid, { wid: "shotgun", origin: [sp.x - 3, y + .9, sp.z], direction: [1, 0, 0] }); pump();
  check(H.Player.hp <= 100 - 5 * 11, "Schrotflinte trifft aus 3 m mit mehreren Kugeln (" + (100 - H.Player.hp) + " Schaden)");
  H.World.shootTargets = targets; H.Player.hp = 100; H.MatchSys.st = "lobby";
}

// Verspätete Positionspakete dürfen Respawn und Heilung nicht rückgängig machen
{
  const gid = G2.NetSys.peerId, seq = H.NetSys._fastSeq + 1;
  H.NetSys._fastSeq = seq;                                   // „alt“: vor dem Respawn abgeschickt, noch unterwegs
  const stale = { t: "snap", seq, players: [{ id: gid, x: 1, y: 0, z: 1, yaw: 0, pitch: 0, hp: 0, w: "pistol" }] };
  G2.NetSys._onRespawn({ t: "respawn", to: gid, fseq: seq, state: { x: 20, y: 0, z: 30, hp: 100 } });
  G2.NetSys._onPositions(stale);
  check(!G2.Game.state.dead && G2.Player.hp === 100 && G2.Player.pos.x === 20, "Altes Paket nach Respawn wird verworfen");
}

// Waffen: Streuung, Rückstoß, Nachladen, Hülsen, Blickrichtung
{
  const W = H.WeaponSys;
  check(W.spreadFactor(0, true) === 1 && W.spreadFactor(1, true) > 1 && W.spreadFactor(1, false) > W.spreadFactor(1, true, true), "Streuung: stehen < laufen < springen");
  W.switchTo("pistol"); W.shotIndex = 0; H.Game.state.pitch = 0;
  W._kick(W.def()); W._kick(W.def());
  check(H.Game.state.pitch > .015 && W.shotIndex === 2, "Rückstoß hebt den Blick");
  W.lastShotTime -= 5000; W._kick(W.def());
  check(W.shotIndex === 1, "Muster beginnt nach Feuerpause neu");
  const model = W.models.pistol, mag = model.userData.mag[0], hand = model.userData.leftHand;
  W._animateReload(model, .42);
  check(mag.position.y < mag.userData.base.y - .2 && hand.position.distanceTo(hand.userData.base) > .05, "Nachladen: Magazin raus, Hand geht mit");
  W._animateReload(model, 0);
  check(mag.visible && mag.position.distanceTo(mag.userData.base) < 1e-9 && hand.position.distanceTo(hand.userData.base) < 1e-9, "Abbruch stellt die Ruhelage her");
  for (let i = 0; i < 100; i++) H.Effects.ejectShell(model.position, model.position, false);
  check(H.Effects.shells.length === 30, "Hülsen kommen aus festem Vorrat");
  G2.Game.state.yaw = 1.234; const yaw = G2.Game.state.yaw;
  G2.NetSys._applyPlayers([{ id: G2.NetSys.peerId, x: G2.Player.pos.x, y: G2.Player.pos.y, z: G2.Player.pos.z, yaw: 0, pitch: 0, hp: G2.Player.hp }]);
  check(G2.Game.state.yaw === yaw, "Snapshot dreht die Sicht des Gasts nicht zurück");
}

// Klang: Richtung, Entfernung, Innenraum
{
  const A = H.AudioSys, me = { x: 0, z: 0 };                  // Blick nach -z, +x ist rechts
  const near = A.spatialParams({ x: 5, z: 0 }, me, 0), far = A.spatialParams({ x: -60, z: 0 }, me, 0);
  check(near.pan > .9 && far.pan < -.9 && near.gain > far.gain && near.cutoff > far.cutoff, "Räumlicher Klang: Seite, Lautstärke, Dumpfheit");
  check(A.spatialParams({ x: 500, z: 0 }, me, 0) === null, "Außer Hörweite: stumm");
  const b = H.World.buildings[0];
  check(b && A.isIndoor({ x: b.cx, z: b.cz }) && !A.isIndoor({ x: b.cx + b.w, z: b.cz }), "Innenraum erkannt");
}

// Ducken: kleineres Ziel, langsamer, beim Gast auch auf dem Host
{
  const N = H.NetSys, a = N._actors[G2.NetSys.peerId], V = H.Game.camera.position.constructor;
  const o = new V(a.x - 5, a.y + 1.6, a.z), d = new V(1, 0, 0);
  a.crouch = false; const standing = N._rayActor(o, d, a);
  a.crouch = true; const ducked = N._rayActor(o, d, a);
  check(standing !== null && ducked === null, "Schuss in Kopfhöhe geht über Geduckte hinweg");
  G2.Player.crouching = true; G2.NetSys._sendInput(); pump(); N._stepActor(a, a.input, 1 / 60, G2.NetSys.peerId);
  check(a.crouch === true, "Host übernimmt das Ducken des Gasts");
  H.Player.canStand = () => true;                              // Zufallswelt: hier ist sicher Platz
  G2.Player.crouching = false; G2.NetSys._sendInput(); pump(); N._stepActor(a, a.input, 1 / 60, G2.NetSys.peerId);
  check(a.crouch === false, "… und das Aufstehen");
  check(H.WeaponSys.spreadFactor(0, true, false, true) < 1, "Geduckt ist die Streuung kleiner");
}

// Gegner-KI: Deckung liegt außer Sicht
{
  H.Main.selectMap("stadt");
  const b = H.World.buildings[0], at = { x: b.cx - b.w / 2 - 3, z: b.cz };
  const bot = { group: { position: { x: at.x, y: H.World.heightAt(at.x, at.z), z: at.z } }, def: { scale: 1 } };
  const target = new (H.Game.camera.position.constructor)(at.x - 25, H.World.heightAt(at.x, at.z) + 1.7, at.z);
  let c = null;
  for (let i = 0; i < 20 && !c; i++) c = H.EnemySys.findCover(bot, target);
  const eye = c && target.clone().set(c.x, H.World.heightAt(c.x, c.z) + 1.2, c.z);
  check(c && H.World.losBlocked(eye, target), "Gegner findet Deckung ohne Sichtlinie");
}

// Gestreute Schüsse eines Gasts: Host und Gast müssen dieselbe Richtung rechnen
{
  const N = H.NetSys, gid = G2.NetSys.peerId, a = N._actors[gid], V = H.Game.camera.position.constructor;
  H.Main.selectMap("alps"); H.World.shootTargets = []; H.MatchSys.st = "run"; N._protectUntil = 0; N._hist = []; delete N._rtt[gid];
  const sp = H.World.MAPS.alps.spawn, y = H.World.heightAt(sp.x, sp.z) + 40;
  Object.assign(a, { x: sp.x - 30, y, z: sp.z, hp: 100, crouch: false, onGround: true, input: { x: 0, z: 0 } });
  H.Player.pos.set(sp.x, y, sp.z); H.Game.state.dead = false;
  const shoot = spread => {
    H.Player.hp = 100; a.lastShotAt = 0;
    N._onShotRequest({ from: gid, wid: "smg", seq: a.lastShotSeq + 1, yaw: -Math.PI / 2, pitch: Math.atan2(-.8, 30), sp: spread },
      N._guests.find(g => g.pid === gid).id);
    return H.Player.hp < 100;
  };
  check(shoot([0, 0]) === true, "Schuss ohne Streuung trifft aus 30 m");
  check(shoot([4, 0]) === false && shoot([99, 0]) === false, "Gestreuter Schuss (auch überhöht) geht vorbei");
  H.Player.hp = 100; H.MatchSys.st = "lobby";
}

// Match: Fraglimit, Ergebnis, Nochmal, Zeitlimit, Koop außen vor
{
  const M = H.MatchSys, GM = G2.MatchSys, hid = H.NetSys.peerId;
  M.st = "run"; M.cfg.frag = 3; M.endAt = Date.now() + 60000;
  H.NetSys.stats[hid].k = 3; M.onKill(); pump();
  check(M.st === "end" && GM.st === "end" && GM.reason === "frag" && GM.results[0].id === hid, "Fraglimit beendet die Runde bei allen („" + GM.winner + "“)");
  GM.startRound(); check(GM.st === "end", "Gast kann „Nochmal“ nicht auslösen");
  M.startRound(); pump();
  check(M.st === "count" && GM.st === "count" && H.NetSys.stats[hid].k === 0, "„Nochmal“ startet den Countdown und setzt die Kills zurück");
  M.st = "run"; M.endAt = Date.now() - 1; M.update(.01); pump();
  check(M.st === "end" && GM.reason === "time", "Zeitlimit beendet die Runde");
  M.backToLobby(); pump();
  check(GM.st === "lobby", "Zurück in den Warteraum (auch beim Gast)");
}

/* Survival: ein erschossener Gast hinterlässt seinen Beutesack */
{
  const hid = H.NetSys.peerId, gid = G.NetSys.peerId, S = H.SurvivalSys;
  H.MatchSys.reset(); H.NetSys.matchMode = "ffa";
  H.Main.selectMap("openworld"); H.NetSys.matchMode = "ffa";
  H.NetSys._ensureActor(gid);
  const actor = H.NetSys._actors[gid];
  delete actor.disconnectedAt;
  H.NetSys.stats[gid] = H.NetSys.stats[gid] || { name: "Gasti", k: 0, d: 0 };
  H.Player.pos.set(0, H.World.heightAt(0, 0), 0);
  Object.assign(actor, { x: 6, y: H.World.heightAt(6, 0), z: 0, hp: 1, protectUntil: 0, crouch: false });
  const st = S._ensurePlayer(gid); st.hp = 1; st.inventory.wood = 3;
  const bags = S.bags.length;
  fireAtGuest("sniper", true);
  check(actor.hp === 0 && S.bags.length === bags + 1 && S.bags[S.bags.length - 1].items.wood === 3
    && st.inventory.wood === 0, "Survival: erschossener Gast lässt seinen Beutesack liegen");
}

/* Händler über das Netz: der Host prüft und bucht (frisches Paar) */
{
  const H2 = makeInstance("Wirt"), G2 = makeInstance("Kunde");
  H2.NetSys.init(); G2.NetSys.init(); H2.NetSys.isHost = true; G2.NetSys.isHost = false;
  H2.Main.selectMap("openworld");
  const [a, b] = dcPair();
  H2.NetSys._wireDataChannel(a, "kunde"); G2.NetSys._wireDataChannel(b, "host"); a.onopen(); b.onopen(); pump();
  H2.MatchSys.reset(); H2.NetSys.matchMode = G2.NetSys.matchMode = "ffa";
  const gid = G2.NetSys.peerId, S = H2.SurvivalSys, t = H2.World.traders[0], actor = H2.NetSys._ensureActor(gid);
  const st = S._ensurePlayer(gid); st.inventory = { wood: 8 };
  G2.Game.state.dead = false; G2.Game.state.started = true;
  const ask = action => { H2.NetSys._lastActionAt[gid] = 0; G2.SurvivalSys.requestAction(action); pump(); };
  Object.assign(actor, { x: t.x + 40, z: t.z });
  ask("sell:wood");
  check(st.inventory.wood === 8 && !st.inventory.token, "Händler: fern vom Stand lehnt der Host ab");
  Object.assign(actor, { x: t.x, y: H2.World.heightAt(t.x, t.z + 1.5), z: t.z + 1.5 });
  ask("sell:wood"); ask("sell:wood"); ask("buy:bandage");
  const mine = G2.SurvivalSys.localState().inventory;
  check(st.inventory.token === 2 && st.inventory.bandage === 1 && mine.token === 2 && mine.bandage === 1 && !mine.wood,
    "Händler: Host bucht, Gast erhält sein Inventar (" + st.inventory.token + "/" + mine.token + ")");

  /* Verbindung weg ohne Abschied: Menü, Sitzung bleibt; danach Abschied des Hosts */
  G2.Game.state.playing = true; G2.InvUI.open = true;
  G2.NetSys._lostHost("weg");
  check(G2.NetSys.active && !G2.Game.state.playing && !G2.InvUI.open && G2.UISys.screen === "overlayNet", "Abbruch: Gast im Menü, Sitzung bleibt");
  G2.NetSys._resumeAfterLoss();
  check(G2.Game.state.playing && !G2.UISys.screen, "Wiederverbunden: zurück ins Spiel");
  let locks = 0; G2.Game.renderer.domElement.requestPointerLock = () => locks++;
  G2.InvUI.open = true; G2.Game.state.started = true;
  H2.NetSys.endSession(); pump();
  check(!G2.NetSys.active && !G2.Game.state.playing && !G2.InvUI.open && G2.UISys.screen === "overlayNet" && locks === 0,
    "Abschied des Hosts bei offenem Inventar: Menü, keine Maussperre");

  /* Neu geladener Browser bei noch offener Altverbindung */
  const N = H2.NetSys, S2 = H2.SurvivalSys, key = "0123456789abcdefghij";
  N.isHost = true; N.active = true; N.peerId = N.hostId = "host";      // vorher hat der Host beendet
  N.matchMode = "coop"; N._guests = []; N._keyOf = {};
  const version = +(require("fs").readFileSync("js/net.js", "utf8").match(/NET_PROTOCOL_VERSION = (\d+)/) || [])[1];
  const connect = pid => { const [h] = dcPair(); N._wireDataChannel(h, "c-" + pid); h.onopen();
    h.onmessage({ data: JSON.stringify({ t: "hello", from: pid, v: version, name: "Zwei", key }) }); };
  const ids = () => N._guests.map(g => g.pid).join();
  connect("alt111"); S2._ensurePlayer("alt111").inventory.wood = 6; N._lastSeenAt.alt111 = Date.now();
  connect("tab333");
  check(ids() === "alt111,tab333" && !S2._ensurePlayer("tab333").inventory.wood, "Zweiter Tab neben lebender Verbindung bleibt getrennt (" + ids() + ")");
  N._guests = N._guests.filter(g => g.pid === "alt111"); N._lastSeenAt.alt111 = Date.now() - 5000;
  connect("neu222");
  check(ids() === "neu222" && S2.players.neu222.inventory.wood === 6 && !S2.players.alt111 && !N.stats.alt111,
    "Stumme Altverbindung weicht, Stand zieht mit um, kein Geistereintrag (" + ids() + ")");
}

{ /* Namensschilder: Gegner nur im Fadenkreuz mit freier Sicht */
  const A = makeInstance("Schild"), N = A.NetSys, THREE_ = A.Game.camera.position.constructor;
  A.Game.camera.position.set(0, 1.6, 0); A.Game.camera.rotation.set(0, 0, 0); A.Game.camera.updateMatrixWorld(true);
  const p = { group: { position: new THREE_(0, .4, -20) }, tag: { scale: new THREE_(), material: {}, visible: true } };
  let wall = false; A.World.losBlocked = () => wall;
  N.peerId = "ich"; N.matchMode = "tdm"; N.stats = { ich: { team: "red" }, er: { team: "blue" }, kumpel: { team: "red" } };
  N._updateTag("er", p); const aimed = p.tag.visible;
  wall = true; N._updateTag("er", p); const hidden = p.tag.visible;
  wall = false; p.group.position.set(8, .4, -20); N._updateTag("er", p); const aside = p.tag.visible;
  wall = true; N._updateTag("kumpel", p); const friend = p.tag.visible && p.tag.material.depthTest === false;
  p.group.position.set(0, .4, -2); N._updateTag("kumpel", p);
  check(aimed && !hidden && !aside && friend && p.tag.scale.x < .6, "Gegnerschild nur im Fadenkreuz und ohne Wand, nah verkleinert");
}

{ /* Todesanzeige nennt Entfernung und Restleben des Gegners */
  const A = makeInstance("Tod"), N = A.NetSys, V = A.Game.camera.position.constructor;
  N.peerId = "ich"; N.matchMode = "tdm"; N.isHost = false; A.Player.pos.set(0, 0, 0);
  N.peers = { er: { group: { position: new V(0, 0, -12) }, hp: 37 } };
  let text = ""; A.UISys.showDeath = (who, detail) => { text = detail; };
  N._showDeathInfo({ id: "er", wid: "rifle", head: true });
  check(/Kopfschuss · 12 m · hat noch 37 Leben/.test(text), "Todesanzeige mit Entfernung und Restleben (" + text + ")");
  N.peers = {};
}

console.log(failures === 0 ? "NET_OK" : "NET_FAIL (" + failures + ")");
process.exit(failures === 0 ? 0 : 1);
