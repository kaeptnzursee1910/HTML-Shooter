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
  "js/world.js", "js/weapons.js", "js/enemies.js", "js/vehicles.js", "js/player.js",
  "js/survival.js", "js/ui.js", "js/net.js"];
let src = files.map(f => fs.readFileSync(f, "utf8")).join("\n;\n");
src += `
;THREE.WebGLRenderer = function () { this.domElement = __makeEl("canvas"); this.shadowMap = {}; };
THREE.WebGLRenderer.prototype.setSize = function(){};
THREE.WebGLRenderer.prototype.setPixelRatio = function(){};
THREE.WebGLRenderer.prototype.render = function(){};
`;
src += "\n;\n" + fs.readFileSync("js/main.js", "utf8");
// top-level const sind nicht am Kontext-Objekt → explizit exportieren
src += "\n;globalThis.__api = { Game, World, Main, NetSys, Player, WeaponSys, UISys, VehicleSys, SurvivalSys };";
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
H.World.newSeed = () => 0x1234abcd;
const [dcH, dcG] = dcPair();
H.NetSys._wireDataChannel(dcH, "guest1");
G.NetSys._wireDataChannel(dcG, "host");
dcH.onopen(); dcG.onopen();
pump();

check(G.Game.state.mapId === "alps", "Map-Sync: Gast lädt die Host-Karte (alps)");
check(Number.isInteger(H.World.generationSeed) && G.World.generationSeed === H.World.generationSeed,
      "Host und Gast übernehmen denselben Welt-Seed");
check(JSON.stringify(H.World.colliders.map(c => [c.minX, c.maxX, c.minZ, c.maxZ]))
      === JSON.stringify(G.World.colliders.map(c => [c.minX, c.maxX, c.minZ, c.maxZ])),
      "Host und Gast generieren identische Kartenkollisionen");
check(H.NetSys.nameOf(G.NetSys.peerId) === "Gasti", "Host kennt den Gastnamen");
check(G.NetSys.nameOf(H.NetSys.peerId) === "Hosti", "Gast kennt den Hostnamen");
check(H.Game.state.mode === "mp" && G.Game.state.mode === "mp", "Beide im MP-Modus");

for (const X of [H, G]) X.Game.state.playing = true;
for (let i = 0; i < 20; i++) { H.Main.frame(); G.Main.frame(); pump(); }
const avH = H.NetSys.peers[G.NetSys.peerId], avG = G.NetSys.peers[H.NetSys.peerId];
check(!!avH && !!avG, "Beide sehen den Avatar des anderen");
check(avH && Math.hypot(avH.group.position.x - G.Player.pos.x, avH.group.position.z - G.Player.pos.z) < .5,
      "Avatar-Position folgt dem Gast");
const yawDiff = Math.abs(((avH.tyaw - G.Game.state.yaw - Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI));
check(yawDiff < 1e-3 || Math.abs(yawDiff - 2 * Math.PI) < 1e-3, "Avatar schaut in Blickrichtung (+π)");

// Treffer: Host positioniert sich vor dem Gast, Scharfschütze → Kill
const sp = G.World.MAPS.alps.spawn;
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

// Pause schützt nicht
G.Player.pos.set(sp.x, G.World.heightAt(sp.x, sp.z), sp.z);
G.Main.frame();
H.NetSys.notifyShot("pistol", H.Game.camera.position.clone(),
  G.Game.camera.position.clone().sub(H.Game.camera.position).normalize());
G.Game.state.playing = false;
const hpBefore = G.Player.hp;
pump();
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

const savedPcs = H.NetSys._pcs, savedPublish = H.NetSys._publish;
let fullNotice = null;
H.NetSys._pcs = { guest1: {}, guest2: {}, guest3: {} };
H.NetSys._publish = message => { fullNotice = message; };
H.NetSys._onSignal({ t: "join", from: "guest4" });
check(fullNotice && fullNotice.t === "full" && fullNotice.to === "guest4",
      "Host weist einen fünften Spieler zuverlässig ab");
H.NetSys._pcs = savedPcs;
H.NetSys._publish = savedPublish;

// Fahrzeuge: Gäste übernehmen den Host-Schadenstand, getrennte Fahrer geben Fahrzeuge frei.
const openSeed = 0x5eed1234;
H.NetSys.worldSeed = openSeed;
H.Main.selectMap("openworld", openSeed);
H.NetSys._sendCfg();
pump();
const hostVehicle = H.VehicleSys.vehicles[0], guestVehicle = G.VehicleSys.vehicles[0];
check(G.Game.state.mapId === "openworld" && G.World.generationSeed === openSeed,
      "Open-World-Fahrzeugkarte übernimmt Host-Seed");
const hostLoot = H.SurvivalSys.loot.find(item => item.active);
const guestLoot = G.SurvivalSys.loot.find(item => item.id === hostLoot.id);
check(!!guestLoot && hostLoot.kind === guestLoot.kind, "Survival-Beute wird mit dem Host-Seed identisch erzeugt");
H.NetSys._onHello({ from: G.NetSys.peerId, name: "Gasti", k: 0, d: 0, re: true });
pump();
H.SurvivalSys.players[G.NetSys.peerId].stamina = 44;
H.SurvivalSys._broadcastState(); pump();
check(G.SurvivalSys.localState().stamina === 44, "Host-Ausdauer wird an den Gast synchronisiert");
const remoteBeforeSprint = H.SurvivalSys.players[G.NetSys.peerId].stamina;
G.Player.pos.x += 1;
G.NetSys._send({
  t: "st", x: G.Player.pos.x, y: G.Player.pos.y, z: G.Player.pos.z,
  yaw: G.Game.state.yaw, pitch: 0, hp: G.Player.hp, w: G.WeaponSys.current, sprinting: true,
});
pump();
H.SurvivalSys.update(1); pump();
check(H.SurvivalSys.players[G.NetSys.peerId].stamina < remoteBeforeSprint,
      "Host simuliert Ausdauerverbrauch aus dem synchronisierten Sprintzustand");
G.Player.pos.set(guestLoot.x, guestLoot.y, guestLoot.z);
G.NetSys._stateTimer = 0;
G.Main.frame(); pump(); H.Main.frame(); pump();
H.SurvivalSys.players[G.NetSys.peerId].inventory[hostLoot.kind] = 72;
G.SurvivalSys.requestAction("loot"); pump();
check(hostLoot.active, "Host weist Beute ab, wenn der Spieler sein Inventarlimit erreicht hat");
H.SurvivalSys.players[G.NetSys.peerId].inventory[hostLoot.kind] = 0;
const guestResourceCount = H.SurvivalSys.players[G.NetSys.peerId].inventory[hostLoot.kind];
G.SurvivalSys.requestAction("loot");
pump();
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
G.Game.state.yaw = 0; G.NetSys._stateTimer = 0;
G.Main.frame(); pump(); H.Main.frame(); pump();
G.SurvivalSys.requestAction("build");
pump();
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
G.NetSys._stateTimer = 0; G.Main.frame(); pump();
G.SurvivalSys.requestAction("buildStorage"); pump();
check(H.SurvivalSys.structures.some(s => s.type === "storage")
      && G.SurvivalSys.structures.some(s => s.type === "storage"),
      "Host verteilt den platzierten Kistenbau an Gäste");
hostGuestState.inventory.wood = 6;
H.SurvivalSys._broadcastState(); pump();
G.SurvivalSys.requestAction("storageStore"); pump();
check(H.SurvivalSys.structures.find(s => s.type === "storage").storage.wood === 6
      && G.SurvivalSys.structures.find(s => s.type === "storage").storage.wood === 6,
      "Host verwaltet Kisteninhalt und synchronisiert Einlagerung");
hostVehicle.hp = 90;
hostVehicle.fuel = 40;
hostVehicle.cargo = { wood: 2 };
H.NetSys._onVehicleState({
  from: G.NetSys.peerId, id: hostVehicle.id, x: hostVehicle.x, z: hostVehicle.z,
  yaw: hostVehicle.yaw, speed: 4, hp: hostVehicle.maxHp, disabled: false,
  driverId: G.NetSys.peerId, fuel: 100, cargo: { wood: 999, scrap: 999 },
});
pump();
check(hostVehicle.hp === 90 && guestVehicle.hp === 90,
      "Gast kann Fahrzeugschaden nicht zurücksetzen; Host-Zustand wird synchronisiert");
check(hostVehicle.fuel === 40 && guestVehicle.fuel === 40
      && hostVehicle.cargo.wood === 2 && guestVehicle.cargo.wood === 2,
      "Host bewahrt Tank und Fahrzeuglager vor manipulierten Gastzuständen");
hostVehicle.driverId = G2.NetSys.peerId;
hostVehicle.speed = 9;
H.NetSys._removePeer(G2.NetSys.peerId, false);
check(hostVehicle.driverId === null && hostVehicle.speed === 0,
      "Fahrzeug wird nach Verbindungsabbruch des Fahrers freigegeben");

// Gast verlässt das Spiel
dcH.onclose();
pump();
check(!H.NetSys.peers[G.NetSys.peerId] && !H.NetSys.stats[G.NetSys.peerId], "Host entfernt den Gast nach Verbindungsende");
check(!G2.NetSys.peers[G.NetSys.peerId], "Andere Gäste entfernen den Avatar ebenfalls");

console.log(failures === 0 ? "NET_OK" : "NET_FAIL (" + failures + ")");
process.exit(failures === 0 ? 0 : 1);
