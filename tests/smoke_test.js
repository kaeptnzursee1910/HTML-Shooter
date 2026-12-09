/* Headless-Smoke-Test: lädt three.min.js + alle Spielmodule mit DOM-Stubs
   und simuliert Gameplay. Nur temporär zum Prüfen, wird danach gelöscht. */
"use strict";
const fs = require("fs");

/* ---------- DOM-Stubs ---------- */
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
  const el = {
    id, style: {}, textContent: "", innerHTML: "", value: "1",
    width: 170, height: 170, offsetWidth: 0, children: [], firstChild: null, parentNode: null,
    addEventListener() {}, removeEventListener() {}, focus() {},
    appendChild(c) { this.children.push(c); c.parentNode = this; this.firstChild = this.children[0]; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); this.firstChild = this.children[0] || null; c.parentNode = null; },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    classList: { add() {}, remove() {}, toggle() {} },
    getContext() { return ctxStub(); },
    requestPointerLock() { return undefined; },
  };
  return el;
}
function makeCanvas() { const el = makeEl("canvas"); el.width = 256; el.height = 256; return el; }

const els = {};
global.document = {
  getElementById(id) { return els[id] || (els[id] = makeEl(id)); },
  createElement(tag) { return tag === "canvas" ? makeCanvas() : makeEl("dyn"); },
  addEventListener() {}, removeEventListener() {},
  exitPointerLock() {},
  body: { appendChild() {} },
};
global.window = global;
global.innerWidth = 1280; global.innerHeight = 720; global.devicePixelRatio = 1;
global.addEventListener = () => {};
global.requestAnimationFrame = () => 0;

/* ---------- Module laden (eine Eval-Scope-Kette, damit top-level const geteilt werden) ---------- */
const files = ["vendor/three.min.js", "js/core.js", "js/audio.js", "js/effects.js",
  "js/world.js", "js/weapons.js", "js/enemies.js", "js/player.js", "js/ui.js", "js/net.js"];
let src = files.map(f => fs.readFileSync(f, "utf8")).join("\n;\n");

// WebGLRenderer stubben (kein GL in Node) – vor main.js
src += `
;THREE.WebGLRenderer = function () { this.domElement = __makeCanvas(); this.shadowMap = {}; };
THREE.WebGLRenderer.prototype.setSize = function(){};
THREE.WebGLRenderer.prototype.setPixelRatio = function(){};
THREE.WebGLRenderer.prototype.render = function(){};
`;
src += "\n;\n" + fs.readFileSync("js/main.js", "utf8");

/* ---------- Test-Treiber (läuft im selben Scope) ---------- */
src += `
;(function smokeTest() {
  const log = (...a) => console.log(...a);
  let failures = 0;
  const check = (cond, msg) => { if (!cond) { failures++; log("FAIL:", msg); } else { log("ok:", msg); } };

  check(World.colliders.length > 50, "Kollider vorhanden (" + World.colliders.length + ")");
  check(World.blockers.length > 50, "LOS-Blocker vorhanden (" + World.blockers.length + ")");
  check(World.shootTargets.length > 100, "Schussziele vorhanden (" + World.shootTargets.length + ")");
  check(World.minimapRects.length > 10, "Minimap-Rechtecke vorhanden (" + World.minimapRects.length + ")");
  check(World.pickupSpots.length >= 15, "Pickup-Positionen vorhanden (" + World.pickupSpots.length + ")");

  Main.startGame();
  Game.state.playing = true;
  Game.clock.getDelta = () => 0.05;   // feste Zeitschritte simulieren

  // 120 Frames laufen mit Bewegung + Sprint
  Game.keys["KeyW"] = true; Game.keys["ShiftLeft"] = true;
  for (let i = 0; i < 120; i++) Main.frame();
  check(Number.isFinite(Player.pos.x) && Number.isFinite(Player.pos.z), "Spielerposition finite nach Lauf");
  log("   Position nach 6s:", Player.pos.x.toFixed(1), Player.pos.z.toFixed(1));

  // Alle Gegnertypen spawnen + KI laufen lassen (15s Spielzeit)
  // Spieler überlebt hier artificial (unbewegliche Zielscheibe würde sterben)
  EnemySys.spawn("scout"); EnemySys.spawn("soldier"); EnemySys.spawn("heavy");
  for (let i = 0; i < 300; i++) { Player.hp = 100; Game.state.dead = false; Main.frame(); }
  Game.state.playing = true;
  check(EnemySys.aliveCount() >= 3, "Gegner am Leben (" + EnemySys.aliveCount() + ")");
  log("   Gegner:", EnemySys.enemies.map(e => e.typeId + ":" + Math.round(e.hp)).join(", "), "| HP Spieler:", Player.hp);

  // Alle Waffen feuern
  for (const id of ["pistol", "smg", "rifle", "shotgun", "sniper"]) {
    WeaponSys.owned[id] = true;
    WeaponSys.reserve[id] = Math.min(WEAPON_DEFS[id].reserveMax, WEAPON_DEFS[id].mag * 3);   // wie durch Pickup
    WeaponSys.switchTo(id);
    for (let i = 0; i < 12; i++) Main.frame();   // Switch-Animation abwarten
    const before = WeaponSys.ammo[id];
    for (let i = 0; i < 6; i++) { WeaponSys.fire(); Main.frame(); }
    check(WeaponSys.ammo[id] < before, id + " feuert (Munition sinkt)");
  }

  // Nachladen
  WeaponSys.switchTo("rifle");
  WeaponSys.startReload();
  for (let i = 0; i < 60; i++) Main.frame();
  check(WeaponSys.ammo.rifle === WEAPON_DEFS.rifle.mag, "Nachladen füllt Magazin (" + WeaponSys.ammo.rifle + ")");

  // Pickup einsammeln
  const wp = WeaponSys.pickups.find(p => p.kind === "weapon" && p.active);
  Player.pos.set(wp.group.position.x, 0, wp.group.position.z);
  Main.frame();
  check(!wp.active, "Waffen-Pickup eingesammelt");

  // Gegner töten (Score/Kill-Feed)
  const victim = EnemySys.enemies.find(e => e.state === "alive");
  if (victim) {
    const scoreBefore = Game.state.score;
    EnemySys.applyHit(victim, 9999, victim.group.position.clone(), true);
    check(Game.state.kills > 0 && Game.state.score > scoreBefore, "Abschuss zählt (Score+" + (Game.state.score - scoreBefore) + ")");
  }

  // Tod + Neustart
  Player.damage(500, new THREE.Vector3(Player.pos.x + 5, 1.6, Player.pos.z));
  check(Game.state.dead && Player.hp === 0, "Spieler stirbt bei 0 HP");
  Main.startGame();
  Game.state.playing = true;
  for (let i = 0; i < 30; i++) Main.frame();
  check(!Game.state.dead && Player.hp === 100 && Game.state.score === 0, "Neustart setzt Zustand zurück");

  // Minimap + HUD zeichnen ohne Fehler
  UISys.minimapUpdate(Player.pos, 0.7);
  UISys.updateHud(); UISys.updateWeaponHud(); UISys.killFeed("Test"); UISys.toast("Test");
  check(true, "UI-Funktionen laufen durch");

  /* ---------- Terrain (Option A: sanfte Hügel) ---------- */
  for (const k in Game.keys) delete Game.keys[k];   // keine Rest-Eingaben

  check(Math.abs(World.heightAt(-75, -35)) < .01, "Spawn-Bereich flach");
  check(Math.abs(World.heightAt(-133, -86)) < .01 && Math.abs(World.heightAt(150, -95)) < .01
        && Math.abs(World.heightAt(-30, 80)) < .01 && Math.abs(World.heightAt(-70, 55)) < .01,
        "Gebäudestandorte geebnet");
  check(Math.abs(World.heightAt(-100, -100)) < .01 && Math.abs(World.heightAt(150, -60)) < .01
        && Math.abs(World.heightAt(34, -86)) < .01,
        "Stadt-/Industrie-Terrassen flach");

  let maxH = 0;
  for (let x = -110; x <= 110; x += 5) for (let z = -110; z <= 110; z += 5) {
    const h = Math.abs(World.heightAt(x, z));
    if (h > maxH) maxH = h;
  }
  check(maxH > 8 && maxH < 30, "Bergkamm vorhanden und begrenzt (max |h|=" + maxH.toFixed(2) + " m)");

  // Kontinuität: keine Sprünge > 3 m zwischen benachbarten Abtastpunkten (2 m)
  let maxJump = 0;
  for (let i = 0; i < 400; i++) {
    const x = Util.rand(-115, 115), z = Util.rand(-115, 115);
    const j = Math.abs(World.heightAt(x + 2, z) - World.heightAt(x, z));
    if (j > maxJump) maxJump = j;
  }
  check(maxJump < 3.0, "Gelände kontinuierlich (max. Sprung/2 m = " + maxJump.toFixed(2) + " m)");

  // Steilhänge: im Berggürtel muss min. eine blockierte Steigung existieren
  let foundSteep = false;
  for (let i = 0; i < 600 && !foundSteep; i++) {
    const ang = Math.random() * Math.PI * 2, rad = Util.rand(World.HALF * .46, World.HALF * .95);
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    if (World.slopeBlocks(x, z, x + 2, z) || World.slopeBlocks(x, z, x, z + 2)
        || World.slopeBlocks(x, z, x + 1.4, z + 1.4)) foundSteep = true;
  }
  check(foundSteep, "Unpassierbare Steigungen im Berggürtel vorhanden");

  // Sichtlinie: Segment über deutlich höherem Gelände muss blockiert sein
  let losTested = false;
  for (let i = 0; i < 400 && !losTested; i++) {
    const ax = Util.rand(-110, 110), az = Util.rand(-110, 110);
    const bx = Util.rand(-110, 110), bz = Util.rand(-110, 110);
    if (Math.hypot(bx - ax, bz - az) < 70) continue;
    const ay = World.heightAt(ax, az) + 1.7, by = World.heightAt(bx, bz) + 1.7;
    const mh = World.heightAt((ax + bx) / 2, (az + bz) / 2);
    if (mh > (ay + by) / 2 + 1.5) {
      check(World.terrainRayBlocked(new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz)),
            "Berg blockiert Sichtlinie (terrainRayBlocked)");
      losTested = true;
    }
  }
  if (!losTested) check(true, "Kein Berg-crossing-Fall gefunden (übersprungen)");

  // Höchsten Punkt suchen: Spieler dort hinsetzen → steht er auf dem Gelände?
  let hx = 0, hz = 0, hh = -Infinity;
  for (let x = -110; x <= 110; x += 7) for (let z = -110; z <= 110; z += 7) {
    const h = World.heightAt(x, z);
    if (h > hh) { hh = h; hx = x; hz = z; }
  }
  Player.pos.set(hx, World.heightAt(hx, hz), hz);
  for (let i = 0; i < 10; i++) Main.frame();
  check(Math.abs(Player.pos.y - World.heightAt(Player.pos.x, Player.pos.z)) < .02,
        "Spieler folgt dem Gelände (y=" + Player.pos.y.toFixed(2) + ")");

  // Gegner steht auf dem Gelände?
  const en = EnemySys.enemies.find(e => e.state === "alive");
  if (en) {
    Main.frame();
    const dy = Math.abs(en.group.position.y - World.heightAt(en.group.position.x, en.group.position.z));
    check(dy < .12, "Gegner folgt dem Gelände (Δy=" + dy.toFixed(3) + ")");
  }

  // Terrain-Mesh vorhanden, verschoben und eingefärbt?
  const terrain = World.ground;
  check(terrain && terrain.geometry.attributes.position.count > 10000,
        "Terrain-Mesh mit Auflösung (" + (terrain ? terrain.geometry.attributes.position.count : 0) + " Vertices)");
  check(terrain && terrain.material.vertexColors === true, "Terrain mit Vertex-Farben (Gras/Fels/Höhe)");

  /* ---------- Kugeln blocken: keine Schüsse durch Wände/Decken ---------- */
  const bulletRay = new THREE.Raycaster();
  bulletRay.far = 60;

  // a) Decke/Boden unter dem Obergeschoss: Ray von innen nach unten muss auf
  //    die Deckenplatte (~lvl2) treffen – nicht durchschlagen bis ans Gelände
  const h2t = World.house2List[0];
  if (h2t) {
    bulletRay.set(new THREE.Vector3(h2t.cx - h2t.w * .3, 4.0, h2t.cz), new THREE.Vector3(0, -1, 0));
    const hits = bulletRay.intersectObjects(World.shootTargets, false);
    check(hits.length && Math.abs(hits[0].point.y - h2t.lvl2) < .1,
          "Decke stoppt Kugeln (Treffer y=" + (hits.length ? hits[0].point.y.toFixed(2) : "–")
          + " Soll≈" + h2t.lvl2 + ")");
  }

  // b) Horizontalstrahl gegen einen geschlossenen Wandabschnitt (zwischen Tür
  //    und Fenster von Haus (-117,-86)): muss an der Außenwand stoppen
  bulletRay.set(new THREE.Vector3(-119.5, 1.5, -79), new THREE.Vector3(0, 0, -1));
  const wallHits = bulletRay.intersectObjects(World.shootTargets, false);
  check(wallHits.length && Math.abs(wallHits[0].point.z + 82) < .6,
        "Wand stoppt Kugeln (Treffer z=" + (wallHits.length ? wallHits[0].point.z.toFixed(2) : "–")
        + " Soll≈-82)");

  // c) Dach eines eingeschossigen Hauses blockt: Ray von oben (durch eine
  //    freie Stelle) muss am Dach treffen, nicht bis in den Hausboden
  bulletRay.set(new THREE.Vector3(-117, 6.0, -89.2), new THREE.Vector3(0, -1, 0));
  const roofHits = bulletRay.intersectObjects(World.shootTargets, false);
  check(roofHits.length && roofHits[0].point.y > 2.9,
        "Dach stoppt Kugeln (Treffer y=" + (roofHits.length ? roofHits[0].point.y.toFixed(2) : "–") + ")");

  // d) Schuss aus dem Obergeschoss durch die Balkontür nach außen: muss frei
  //    sein (Öffnung ohne Glas → weder Kugel noch Sichtlinie blockiert)
  const h2b = World.house2List[0];
  if (h2b) {
    const from = new THREE.Vector3(h2b.cx, h2b.lvl2 + 1.55, h2b.cz);               // OG-Augenhöhe
    const to = new THREE.Vector3(h2b.cx, h2b.lvl2 + 1.55, h2b.cz + h2b.d / 2 + 6); // waagerecht über Brüstung hinaus
    check(!World.losBlocked(from, to), "Sichtlinie vom OG durch Balkontür frei");
    bulletRay.set(from, new THREE.Vector3(0, 0, 1));
    bulletRay.far = 20;
    const outHits = bulletRay.intersectObjects(World.shootTargets, false);
    check(!outHits.length || outHits[0].distance > h2b.d / 2 + 1,
          "Kugel fliegt aus der Balkontür (erster Treffer "
          + (outHits.length ? outHits[0].distance.toFixed(1) + " m" : "far away") + ")");
    bulletRay.far = 60;
  }

  /* ---------- Viewmodel: Kamera in Szene, detaillierte Modelle mit Händen ---------- */
  check(Game.scene.children.indexOf(Game.camera) >= 0,
        "Kamera ist Teil der Szene (Viewmodel wird gerendert)");
  let vmParts = 0;
  for (const id of Object.keys(WeaponSys.models)) {
    const m = WeaponSys.models[id];
    check(!!m.userData.muzzle && m.children.length >= 15,
          "Viewmodel '" + id + "' detailliert (" + m.children.length + " Teile, Mündung=" + (!!m.userData.muzzle) + ")");
    vmParts += m.children.length;
  }
  check(vmParts > 75, "Alle Viewmodelle zusammen haben genug Details (" + vmParts + " Teile)");

  /* ---------- NetSys: P2P-Infrastruktur (headless, ohne echtes WebRTC) ---------- */
  NetSys.init();
  check(/^[0-9]{4}$/.test(NetSys.genCode()), "Raumcode ist vierstellig");

  // MQTT-Paket-Encoding/Decoding: PUBLISH-Rundlauf (pong → Latenzmessung)
  const pubFrame = NetSys._encPublish("htmlshooter/mp/1234/sig",
    JSON.stringify({ t: "pong", to: NetSys.peerId, ts: Date.now() - 42 }));
  check(pubFrame[0] === 0x30, "PUBLISH-Paket hat korrekten Header (0x30)");
  NetSys.latency = 0;
  NetSys._onMqttFrame(pubFrame);
  check(NetSys.latency >= 35 && NetSys.latency <= 60,
        "Ping/Pong misst Latenz (" + NetSys.latency + " ms)");

  // Direktverbindung ohne Broker: Base64-Code-Rundlauf + Robustheit
  const testCode = NetSys._encB64(JSON.stringify({ k: "offer", sdp: "v=0 örn-test" }));
  check(NetSys._decB64(testCode).indexOf("offer") >= 0 && NetSys._decB64(testCode).indexOf("örn") >= 0,
        "Verbindungs-Code Base64-Rundlauf (inkl. Unicode)");
  const statusBefore = document.getElementById("netStatus").textContent;
  document.getElementById("manualIn").value = "!!!kaputt!!!";
  NetSys.manualAccept();
  check(document.getElementById("netStatus").textContent !== statusBefore,
        "manualAccept meldet sich bei ungültigem Code (kein Crash)");

  // Zustandsnachricht erzeugt einen Fernspieler-Avatar
  NetSys._onState({ t: "st", from: "testpeer", x: 12.5, y: 0, z: -8.25, yaw: .5, pitch: 0, hp: 80, w: "rifle" });
  check(!!NetSys.peers.testpeer && NetSys.peers.testpeer.tx === 12.5 && !!NetSys.peers.testpeer.group,
        "Fernspieler-Zustand erzeugt Avatar + Zielposition");

  // MP-Modus: keine KI-Gegner werden gespawned
  Game.state.mode = "mp";
  const enemiesBefore = EnemySys.enemies.length;
  for (let i = 0; i < 60; i++) Main.frame();
  check(EnemySys.enemies.length === enemiesBefore,
        "MP-Modus spawnnt keine KI-Gegner (" + enemiesBefore + " bleiben unverändert)");
  Game.state.mode = "single";

  /* ---------- Möbel: alles geerdet (keine schwebenden Objekte) ---------- */
  check(World.furniture.length >= 20, "Möbel registriert (" + World.furniture.length + ")");
  let floating = 0;
  for (const f of World.furniture) {
    // EG (0), OG-Boden (3.25) oder Stelzenhütte-Plattform (1.3)
    const grounded = Math.abs(f.y0) < .01 || Math.abs(f.y0 - 3.25) < .01 || Math.abs(f.y0 - 1.3) < .01;
    if (!grounded) floating++;
  }
  check(floating === 0, "Alle Möbel geerdet (y0 = 0 / 1.3 / 3.25); schwebend: " + floating);

  /* ---------- Map-System: alle Spielfelder laden ---------- */
  const mapIds = Object.keys(World.MAPS);
  check(mapIds.length >= 4, "Mindestens 4 Spielfelder registriert (" + mapIds.join(", ") + ")");
  for (const id of mapIds) {
    World.loadMap(Game.scene, id);
    const map = World.MAPS[id];
    check(World.buildings.length > 0 && World.colliders.length > 50,
          "Map '" + id + "' hat Gebäude + Kollider (" + World.buildings.length + "Gebäude, " + World.colliders.length + ")");
    check(World.colliders.length < 9000, "Map '" + id + "' bleibt performant (" + World.colliders.length + " Kollider)");
    check(Math.abs(World.heightAt(map.spawn.x, map.spawn.z)) < .01,
          "Spawn von '" + id + "' ist flach");
    check(World.pickupSpots.length >= 8, "Pickups auf '" + id + "' verteilt (" + World.pickupSpots.length + ")");
    Player.reset();
    for (let i = 0; i < 5; i++) Main.frame();
    check(Math.abs(Player.pos.x - map.spawn.x) < 3 && Math.abs(Player.pos.z - map.spawn.z) < 3,
          "Spieler spawnet auf '" + id + "' (" + Player.pos.x.toFixed(1) + "," + Player.pos.z.toFixed(1) + ")");
  }

  // Downtown: Wolkenkratzer mit Treppenhäusern + neue Details
  World.loadMap(Game.scene, "downtown");
  check(World.house2List.length >= 10,
        "Downtown hat Wolkenkratzer-Treppen (" + World.house2List.length + ")");
  check(World._helipads.length >= 1, "Downtown hat einen Hubschrauberlandeplatz");
  check(!!World.MAT.glass && !!World.MAT.water, "Neue Materialien (Glas/Wasser) registriert");

  // Dschungel: Stelzenhütten + Wasserflächen
  World.loadMap(Game.scene, "jungle");
  check(World.stiltHuts.length >= 2, "Dschungel hat Stelzenhütten (" + World.stiltHuts.length + ")");
  let waterMeshes = 0;
  Game.scene.traverse(o => { if (o.isMesh && o.material === World.MAT.water) waterMeshes++; });
  check(waterMeshes >= 2, "Dschungel hat Wasserflächen (Teich/Reisfelder: " + waterMeshes + ")");

  // Alpen: Kapelle im Dorf
  World.loadMap(Game.scene, "alps");
  check(World.buildings.some(b => Math.abs(b.cx - 24) < .01 && Math.abs(b.cz + 92) < .01),
        "Alpen haben eine Kapelle am Wegkreuz");

  // Zurück zur Stadt (Standardzustand)
  World.loadMap(Game.scene, "stadt");
  Game.state.mapId = "stadt";
  Player.reset();

  log(failures === 0 ? "SMOKE_OK" : "SMOKE_FAIL (" + failures + ")");
  process.exit(failures === 0 ? 0 : 1);
})();
`;

global.__makeCanvas = makeCanvas;
(0, eval)(src);