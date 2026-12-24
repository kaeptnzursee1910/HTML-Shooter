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
const localStore = {};
global.localStorage = {
  getItem(key) { return Object.prototype.hasOwnProperty.call(localStore, key) ? localStore[key] : null; },
  setItem(key, value) { localStore[key] = String(value); },
  removeItem(key) { delete localStore[key]; },
};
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
  "js/world.js", "js/island.js", "js/stream.js", "js/arenas.js", "js/weapons.js", "js/enemies.js", "js/vehicles.js", "js/player.js",
  "js/items.js", "js/items3d.js", "js/outfits.js", "js/survival.js", "js/inventory.js", "js/survival_world.js", "js/survival_life.js", "js/ui.js", "js/map.js", "js/chat.js", "js/net.js", "js/rounds.js"];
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

  // Von innen nach außen muss die Wand ebenfalls blocken (Raycaster trifft Rückseiten).
  bulletRay.set(new THREE.Vector3(-132, 1.5, -84), new THREE.Vector3(0, 0, 1));
  const insideWallHits = bulletRay.intersectObjects(World.shootTargets, false);
  check(insideWallHits.length && Math.abs(insideWallHits[0].point.z + 81.5) < .6,
        "Wand blockiert Schüsse auch von innen nach außen");

  // Eine echte Haustür bleibt eine freie Schuss-/Sichtöffnung.
  const groundDoor = World.house2List[0];
  if (groundDoor) {
    const doorFrom = new THREE.Vector3(groundDoor.cx, 1.5, groundDoor.cz);
    const doorTo = new THREE.Vector3(groundDoor.cx, 1.5, groundDoor.cz + groundDoor.d / 2 + 5);
    check(!World.losBlocked(doorFrom, doorTo), "Sichtlinie durch die Haustür bleibt offen");
    bulletRay.set(doorFrom, new THREE.Vector3(0, 0, 1));
    bulletRay.far = 20;
    const doorHits = bulletRay.intersectObjects(World.shootTargets, false);
    check(!doorHits.length || doorHits[0].distance > groundDoor.d / 2 + 1,
          "Kugel fliegt durch die Haustür");
    bulletRay.far = 60;
  }

  // c) Dach eines eingeschossigen Hauses blockt: Ray von oben (durch eine
  //    freie Stelle) muss am Dach treffen, nicht bis in den Hausboden
  bulletRay.set(new THREE.Vector3(-117, 6.0, -89.2), new THREE.Vector3(0, -1, 0));
  const roofHits = bulletRay.intersectObjects(World.shootTargets, false);
  check(roofHits.length && roofHits[0].point.y > 2.9,
        "Dach stoppt Kugeln (Treffer y=" + (roofHits.length ? roofHits[0].point.y.toFixed(2) : "–") + ")");

  // Untergeschoss-Sicht nach oben darf nicht durch den Obergeschossboden gehen.
  if (h2t) {
    bulletRay.set(new THREE.Vector3(h2t.cx - h2t.w * .3, 2.0, h2t.cz), new THREE.Vector3(0, 1, 0));
    const floorHits = bulletRay.intersectObjects(World.shootTargets, false);
    check(floorHits.length && Math.abs(floorHits[0].point.y - (h2t.lvl2 - .125)) < .15,
          "Obergeschossboden blockiert Schüsse von unten");

    // At the floor transition, the ground-floor side wall must meet the slab
    // at its exterior face rather than leave a horizontal slit behind it.
    const wallX = h2t.cx - h2t.w / 2;
    bulletRay.set(new THREE.Vector3(wallX - 1, h2t.lvl2 - .125, h2t.cz), new THREE.Vector3(1, 0, 0));
    const seamHits = bulletRay.intersectObjects(World.shootTargets, false);
    check(seamHits.length && Math.abs(seamHits[0].point.x - (wallX - .15)) < .05,
          "Geschossübergang hat keine horizontale Sichtlücke (Treffer x="
          + (seamHits.length ? seamHits[0].point.x.toFixed(2) : "–")
          + " Soll≈" + (wallX - .15).toFixed(2) + ")");
  }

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
  for (const id of Object.keys(WeaponSys.models).filter(id => !WEAPON_DEFS[id].melee)) {   // Nahkampfwerkzeuge sind bewusst schlicht
    const m = WeaponSys.models[id];
    check(!!m.userData.muzzle && m.children.length >= 15,
          "Viewmodel '" + id + "' detailliert (" + m.children.length + " Teile, Mündung=" + (!!m.userData.muzzle) + ")");
    vmParts += m.children.length;
  }
  check(vmParts > 75, "Alle Viewmodelle zusammen haben genug Details (" + vmParts + " Teile)");

  // Gegner-Hitscan respektiert dieselben Wand-Blocker wie Spielerschüsse.
  const savedPos = Player.pos.clone(), savedCamera = Game.camera.position.clone(), savedDamage = Player.damage;
  const savedRandom = Math.random;
  let botDamage = 0;
  Player.damage = () => { botDamage++; };
  Player.pos.set(-132, 0, -78);
  Game.camera.position.set(-132, 1.7, -78);
  Math.random = () => 0;
  const wallEnemy = { group: new THREE.Group(), def: ENEMY_TYPES.soldier };
  wallEnemy.group.position.set(-132, 0, -84);
  EnemySys.enemyShoot(wallEnemy, Game.camera.position);
  Math.random = savedRandom;
  Player.damage = savedDamage;
  Player.pos.copy(savedPos); Game.camera.position.copy(savedCamera);
  check(botDamage === 0, "Bot-Schüsse treffen nicht durch eine Hauswand");

  /* ---------- NetSys: P2P-Infrastruktur (headless, ohne echtes WebRTC) ---------- */
  NetSys.init();
  check(/^[0-9]{4}$/.test(NetSys.genCode()), "Raumcode ist vierstellig");

  // PeerJS-Konfiguration plus versioniertes DataChannel-Pong (Latenzmessung)
  check(NetSys._iceServers().some(s => String(s.urls).startsWith("turn:")), "ICE-Liste enthält einen TURN-Rückfall");
  NetSys.latency = 0;
  NetSys._onGameMsg({ t: "pong", from: "testpeer", to: NetSys.peerId,
    ts: Date.now() - 42, v: 27 });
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
  NetSys.isHost = false;
  NetSys._onCfg({ from: "testhost", map: "stadt", mode: "tdm",
    seed: World.generationSeed, pv: 27, wv: 1, rules: 1, simHz: 60 });
  check(NetSys.matchMode === "tdm" && NetSys.hostId === "testhost",
        "Gast übernimmt Teammodus und Host-Kennung aus der Host-Konfiguration");
  NetSys.matchMode = "ffa"; NetSys.hostId = null;

  // Zustandsnachricht erzeugt einen Fernspieler-Avatar
  NetSys._onState({ t: "st", from: "testpeer", x: 12.5, y: 0, z: -8.25, yaw: .5, pitch: 0, hp: 80, w: "rifle" });
  check(!!NetSys.peers.testpeer && NetSys.peers.testpeer.tx === 12.5 && !!NetSys.peers.testpeer.group,
        "Fernspieler-Zustand erzeugt Avatar + Zielposition");

  // Teamzuordnung ist balanciert; Teamtreffer verursachen keinen Schaden.
  NetSys.peerId = "host"; NetSys.isHost = true; NetSys.matchMode = "tdm";
  NetSys.stats = {
    host: { name: "Host", k: 0, d: 0, team: "red" },
    guestA: { name: "Gast A", k: 0, d: 0 },
    guestB: { name: "Gast B", k: 0, d: 0 },
  };
  NetSys._assignTeams();
  check(NetSys.stats.guestA.team === "blue" && NetSys.stats.guestB.team === "red",
        "TDM-Teams werden der Reihe nach ausgeglichen");
  check(NetSys._sameTeam("host", "guestB") && !NetSys._sameTeam("host", "guestA"),
        "TDM erkennt Teamzugehörigkeit");
  NetSys.hostId = "host"; NetSys.isHost = false;
  NetSys._onTeams({ from: "guestA", teams: { host: "blue" } });
  check(NetSys.stats.host.team === "red", "TDM übernimmt Teamzuordnung nur vom Host");
  const oldShotVisuals = NetSys._shotVisuals, oldDamage = Player.damage;
  const oldStarted = Game.state.started, oldDead = Game.state.dead;
  let friendlyDamage = 0;
  NetSys._shotVisuals = () => {};
  Player.damage = () => { friendlyDamage++; };
  Game.state.started = true; Game.state.dead = false;
  NetSys._onRemoteShot({ from: "guestB", wid: "pistol",
    o: [Player.pos.x, Player.pos.y + 1, Player.pos.z - 10], d: [0, 0, 1] });
  check(friendlyDamage === 0, "TDM-Teamtreffer richten keinen Schaden an");
  NetSys._shotVisuals = oldShotVisuals; Player.damage = oldDamage;
  Game.state.started = oldStarted; Game.state.dead = oldDead;
  NetSys.matchMode = "ffa"; NetSys.isHost = false;

  // MP-Modus: keine KI-Gegner werden gespawned
  Game.state.mode = "mp";
  const enemiesBefore = EnemySys.enemies.length;
  for (let i = 0; i < 60; i++) Main.frame();
  check(EnemySys.enemies.length === enemiesBefore,
        "MP-Modus spawnnt keine KI-Gegner (" + enemiesBefore + " bleiben unverändert)");
  Game.state.mode = "single";

  const savedNet = {
    active: NetSys.active, isHost: NetSys.isHost, matchMode: NetSys.matchMode,
    peerId: NetSys.peerId, hostId: NetSys.hostId, stats: NetSys.stats,
  };
  EnemySys.reset();
  NetSys.active = true; NetSys.isHost = true; NetSys.matchMode = "coop"; NetSys.peerId = "host-test";
  NetSys.stats = { "host-test": { name: "Host", k: 0, d: 0 }, "guest-test": { name: "Gast", k: 0, d: 0 } };
  const networkBot = EnemySys.spawn("scout", { x: 8, z: 0 }, 9001);
  networkBot.group.position.set(8, 0, 0);
  const botShot = EnemySys.hitTest(new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(1, 0, 0), 20);
  check(botShot && botShot.enemy === networkBot, "Host kann Roboter-Treffer aus einem Multiplayer-Schuss bestimmen");
  if (botShot) EnemySys.applyHit(networkBot, 200, botShot.point, false, "guest-test");
  check(NetSys.stats["guest-test"].k === 1, "Roboter-Abschuss wird dem Multiplayer-Spieler gutgeschrieben");
  const botSnapshot = EnemySys.networkState();
  EnemySys.reset();
  NetSys.isHost = false; NetSys.peerId = "guest-two"; NetSys.hostId = "host-test";
  NetSys._onBotState({ from: "host-test", enemies: botSnapshot });
  check(EnemySys.enemies.length === 1 && EnemySys.enemies[0].id === 9001,
        "Koop-Gast übernimmt host-synchronisierte Roboter");
  EnemySys.reset();
  Object.assign(NetSys, savedNet);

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
    check((World.buildings.length > 0 || World.stiltHuts.length > 0) && World.colliders.length > 50,
          "Map '" + id + "' hat Strukturen + Kollider (" + World.buildings.length + " Gebäude, " + World.stiltHuts.length + " Hütten, " + World.colliders.length + ")");
    // die große Insel (3200 m) hat mehr Hindernisse; im Browser gemessen: resolve() unter 0,1 ms
    check(World.colliders.length < (map.places ? 14000 : 9000), "Map '" + id + "' bleibt performant (" + World.colliders.length + " Kollider)");
    check(Math.abs(World.heightAt(map.spawn.x, map.spawn.z)) < .01,
          "Spawn von '" + id + "' ist flach");
    check(World.pickupSpots.length >= 8, "Pickups auf '" + id + "' verteilt (" + World.pickupSpots.length + ")");
    check(World.tacticalCover.length >= 3 && World.tacticalCover.every(c => c.userData.tacticalCover),
          "Map '" + id + "' hat taktische Deckung (" + World.tacticalCover.length + ")");
    check(World.tacticalCover.every(c => World.blockers.indexOf(c) >= 0 && World.shootTargets.indexOf(c) >= 0),
          "Deckung auf '" + id + "' blockiert Sicht und Schüsse");
    if (map.teamSpawns) {
      const savedMode = NetSys.matchMode, savedPeerId = NetSys.peerId, savedStats = NetSys.stats, savedPeers = NetSys.peers;
      NetSys.matchMode = "tdm"; NetSys.peerId = "spawn-check"; NetSys.peers = {};
      NetSys.stats = { "spawn-check": { name: "Test", k: 0, d: 0, team: null } };
      for (const team of ["red", "blue"]) {
        NetSys.stats["spawn-check"].team = team;
        const placed = NetSys._placeTeamSpawn();
        const anchor = map.teamSpawns[team];
        check(placed && Math.hypot(Player.pos.x - anchor.x, Player.pos.z - anchor.z) <= 18.1,
              "TDM-Spawn für " + team + " auf '" + id + "' liegt im Teamsektor");
      }
      NetSys.matchMode = savedMode; NetSys.peerId = savedPeerId;
      NetSys.stats = savedStats; NetSys.peers = savedPeers;
    } else if (id === "openworld") {
      check(World.vehicleSpawns.length >= 4,
            "Open World hat Fahrzeug-Spawns im erweiterten Gebiet");
      check(World.house2List.length > 0 && World.stiltHuts.length > 0 && World._helipads.length > 0,
            "Open World vereint Downtown-, Dschungel- und Stadtlandschaft");
    } else if (id === "frontier") {
      check(World.HALF === 600 && World.pickupSpots.some(p => p.source === "farm")
            && World.pickupSpots.some(p => p.source === "port"),
            "Grenzland hat 1.200-m-Ausdehnung sowie Farm- und Hafenloot");
      check(World.openWorldWater.some(mesh => Math.abs(mesh.position.x) > 900
            || Math.abs(mesh.position.z) > 900),
            "Grenzland-Ozean umgibt den erweiterten Kartenrand");
    }
    if (id === "stadt") {
      const start = new THREE.Vector3(-10, 1.7, -75), end = new THREE.Vector3(2, 1.7, -75);
      check(World.losBlocked(start, end), "Stadt-Deckung unterbricht Sichtlinie auf Stehhöhe");
      const routeEnemy = { def: ENEMY_TYPES.scout, hasLOS: false };
      const route = new THREE.Vector3(-9, 0, -75);
      for (let step = 0; step < 100; step++) {
        const next = EnemySys._steerAround(routeEnemy, route, 6, 0, .05, 10, -75);
        route.x = next.x; route.z = next.z; route.y = World.heightAt(route.x, route.z);
      }
      check(route.x > -1, "Bot navigiert um Deckung zum letzten bekannten Ziel");
    }
    Player.reset();
    for (let i = 0; i < 5; i++) Main.frame();
    check(Math.abs(Player.pos.x - map.spawn.x) < 3 && Math.abs(Player.pos.z - map.spawn.z) < 3,
          "Spieler spawnet auf '" + id + "' (" + Player.pos.x.toFixed(1) + "," + Player.pos.z.toFixed(1) + ")");
  }
  World.loadMap(Game.scene, "openworld");
  Game.state.mapId = "openworld";
  SurvivalSys.reset();
  World.loadMap(Game.scene, "frontier", 0x1234);
  Game.state.mapId = "frontier";
  SurvivalSys.reset();
  VehicleSys.loadMap();
  check(SurvivalSys.enabled() && SurvivalSys.loot.length >= 15,
        "Grenzland aktiviert Survival und erzeugt sammelbare Beute");
  check(VehicleSys.vehicles.length >= 4
        && VehicleSys.vehicles.every(v => Number.isFinite(v.fuel) && v.fuel === v.maxFuel),
        "Grenzland-Fahrzeuge spawnen mit vollem Treibstoff");
  const savedSurvival = SurvivalSys.localState();
  savedSurvival.hunger = 42; savedSurvival.inventory.wood = 7;
  SurvivalSys._savePersistentState();
  savedSurvival.hunger = 100; savedSurvival.inventory.wood = 0;
  SurvivalSys.reset();
  check(SurvivalSys.localState().hunger === 42 && SurvivalSys.localState().inventory.wood === 7,
        "Grenzland-Bedarf und Inventar werden lokal wiederhergestellt");
  const frontierVehicle = VehicleSys.vehicles[0];
  Player.pos.set(frontierVehicle.x, World.heightAt(frontierVehicle.x, frontierVehicle.z), frontierVehicle.z);
  check(SurvivalSys.requestAction("vehicleStore")
        && frontierVehicle.cargo.wood === 6 && SurvivalSys.localState().inventory.wood === 1,
        "Fahrzeuglager nimmt einen Inventarstapel hostseitig/ lokal auf");
  check(SurvivalSys.requestAction("vehicleTake")
        && !frontierVehicle.cargo.wood && SurvivalSys.localState().inventory.wood === 7,
        "Fahrzeuglager gibt Gegenstände ins Spielerinventar zurück");
  SurvivalSys.localState().inventory.fuelCan = 1;
  frontierVehicle.fuel = 50;
  check(SurvivalSys.requestAction("vehicleRefuel")
        && frontierVehicle.fuel === 90 && SurvivalSys.localState().inventory.fuelCan === 0,
        "Treibstoffkanister tankt das Fahrzeug auf");
  SurvivalSys.localState().inventory.scrap = 2;
  SurvivalSys.localState().inventory.wood = 1;
  VehicleSys.setNetworkDamage(frontierVehicle.id, 50, false);
  check(SurvivalSys.requestAction("vehicleRepair") && frontierVehicle.hp === 105,
        "Fahrzeugreparatur verbraucht Material und stellt Haltbarkeit her");
  Player.pos.set(World.MAPS.frontier.spawn.x, 0, World.MAPS.frontier.spawn.z);
  const buildState = SurvivalSys.localState();
  buildState.inventory.wood = 30; buildState.inventory.scrap = 10;
  Game.state.yaw = 0;
  check(SurvivalSys.requestAction("buildStation")
        && SurvivalSys.structures.some(s => s.type === "bench"),
        "Werkbank als Craftingstation platzierbar");
  Game.state.yaw = Math.PI / 2;
  check(SurvivalSys.requestAction("buildStorage")
        && SurvivalSys.structures.some(s => s.type === "storage"),
        "Lagerkiste als persistentes Bauobjekt platzierbar");
  Game.state.yaw = Math.PI;
  check(SurvivalSys.requestAction("buildGate")
        && SurvivalSys.structures.some(s => s.type === "gate"),
        "Tor als platzierbares Bauteil verfügbar");
  const storagePiece = SurvivalSys.structures.find(s => s.type === "storage");
  const gatePiece = SurvivalSys.structures.find(s => s.type === "gate");
  Player.pos.set(storagePiece.x, storagePiece.y, storagePiece.z);
  const storedInCrate = SurvivalSys.requestAction("storageStore") && storagePiece.storage.wood === 6;
  buildState.inventory.wood = 0;
  check(storedInCrate && SurvivalSys.requestAction("storageTake") && !storagePiece.storage.wood,
        "Kistenlager überträgt Gegenstände zwischen Kiste und Inventar");
  Player.pos.set(gatePiece.x, gatePiece.y, gatePiece.z);
  check(SurvivalSys.requestAction("toggleGate") && gatePiece.opened
        && !World.colliders.includes(gatePiece.collider)
        && SurvivalSys.requestAction("toggleGate") && !gatePiece.opened,
        "Tor lässt sich öffnen und schließt die Kollision wieder");
  Player.pos.set(storagePiece.x, storagePiece.y, storagePiece.z);
  buildState.inventory.wood = 6;
  SurvivalSys.requestAction("storageStore");
  frontierVehicle.x += 8;
  frontierVehicle.group.position.set(frontierVehicle.x,
    World.heightAt(frontierVehicle.x, frontierVehicle.z), frontierVehicle.z);
  const savedVehicleX = frontierVehicle.x;
  SurvivalSys._savePersistentState();
  SurvivalSys.reset();
  check(SurvivalSys.structures.some(s => s.type === "bench")
        && SurvivalSys.structures.some(s => s.type === "storage" && s.storage.wood === 6),
        "Craftingstation und Kisteninhalt überstehen lokales Neuladen");
  check(SurvivalSys.structures.some(s => s.type === "gate" && !s.opened),
        "Torstatus wird im lokalen Spielstand wiederhergestellt");
  check(VehicleSys.vehicles[frontierVehicle.id].x === savedVehicleX,
        "Fahrzeugposition und Zustand werden lokal wiederhergestellt");
  Player.pos.set(World.MAPS.frontier.spawn.x, 0, World.MAPS.frontier.spawn.z);
  check(World.inSafeZone(Player.pos.x, Player.pos.z)
        && SurvivalSys.requestAction("quest"),
        "Waldlager ist ein erreichbarer, geschützter Missionspunkt");
  const questState = SurvivalSys.localState();
  check(questState.quest && questState.quest.index === 0,
        "Erster Auftrag sind Heilkräuter");
  questState.inventory.herbs = 0;
  const questLoot = SurvivalSys.loot.find(item => item.active);
  questLoot.kind = "herbs"; questLoot.amount = 3;
  questLoot.x = Player.pos.x; questLoot.z = Player.pos.z; questLoot.y = Player.pos.y;
  questLoot.group.position.set(Player.pos.x, Player.pos.y + .55, Player.pos.z);
  check(SurvivalSys.requestAction("loot") && questState.inventory.herbs === 3,
        "Gesammelte Kräuter liegen im Inventar");
  const tokensBeforeQuest = questState.inventory.token || 0;
  check(SurvivalSys.requestAction("quest") && !questState.quest
        && questState.inventory.token === tokensBeforeQuest + 14 && questState.inventory.herbs === 0,
        "Waldlager zahlt Marken für den abgelieferten Auftrag");
  World.dayTime = .25; World.updateEnv(0, Game.camera);
  const dayThreat = EnemySys.targetCount();
  World.dayTime = .75; World.updateEnv(0, Game.camera);
  const nightThreat = EnemySys.targetCount();
  World.dayTime = .25; World.updateEnv(0, Game.camera);
  check(World.nightLevel === 0 && nightThreat > dayThreat,
        "Nachtzyklus erhöht die Infiziertenbedrohung");
  localStorage.removeItem(SurvivalSys._storageKey());
  World.loadMap(Game.scene, "openworld", 0x1234);
  Game.state.mapId = "openworld";
  SurvivalSys.reset();
  VehicleSys.loadMap();
  check(SurvivalSys.loot.length >= 15, "Open World hat sammelbare Survival-Ressourcen");
  check(new Set(SurvivalSys.loot.map(item => item.source)).size >= 3
      && new Set(SurvivalSys.loot.map(item => item.kind)).size >= 6,
      "Loot bietet mehrere nachvollziehbare Quellen und Ressourcentypen");
  const capacityProbe = { wood: 72, scrap: 0, cloth: 0, berries: 0, water: 0, herbs: 0, cannedFood: 0 };
  check(SurvivalSys.inventoryUsage(capacityProbe).slots === 12
      && !SurvivalSys.canCarry(capacityProbe, "wood", 1),
      "Inventar begrenzt Stapelzahl und verhindert Ueberfuellen");
  const staminaProbe = SurvivalSys.localState();
  staminaProbe.stamina = 100;
  SurvivalSys.tickStamina(1, true, true);
  const tiredStamina = staminaProbe.stamina;
  SurvivalSys.tickStamina(1, false, false);
  check(tiredStamina === 75 && staminaProbe.stamina === 93,
      "Ausdauer sinkt beim Sprinten und regeneriert in Ruhe");
  check(ENEMY_TYPES.infected.melee && EnemySys.buildModel("infected").root.children.length > 0,
        "Infizierte besitzen ein eigenes Nahkampfmodell");
  Game.state.started = true; Game.state.playing = true; Game.state.dead = false;
  const survivalState = SurvivalSys.localState();
  const resource = SurvivalSys.loot.find(item => item.active);
  Player.pos.set(resource.x, resource.y, resource.z);
  const resourceCount = SurvivalSys.localState().inventory[resource.kind];
  check(SurvivalSys.requestAction("loot") && !resource.active
      && SurvivalSys.localState().inventory[resource.kind] === resourceCount + resource.amount,
      "Ressourcen werden in das Spielerinventar aufgenommen");
  resource.respawn = .01;
  SurvivalSys.update(.02);
  check(resource.active && resource.group.visible, "Aufgesammelte Beute erscheint nach Ablauf erneut");
  survivalState.inventory[resource.kind] = 72;
  check(!SurvivalSys.requestAction("loot") && resource.active,
        "Inventarkapazitaet verhindert das Einsammeln bei vollen Stapeln");
  survivalState.inventory[resource.kind] = resourceCount + resource.amount;
  survivalState.inventory.cloth = 2; survivalState.hp = 60; Player.hp = 60;
  check(SurvivalSys.requestAction("bandage") && Player.hp === 95 && survivalState.inventory.cloth === 0,
        "Feldverband-Rezept verbraucht Stoff und stellt Gesundheit her");
  survivalState.inventory.cloth = 1; survivalState.inventory.wood = 1; survivalState.thirst = 50;
  check(SurvivalSys.requestAction("filter") && survivalState.thirst === 95
      && survivalState.inventory.cloth === 0 && survivalState.inventory.wood === 0,
      "Filterflaschen-Rezept verbraucht Stoff+Holz und stillt Durst");
  survivalState.inventory.cloth = 1; survivalState.inventory.herbs = 2; survivalState.hp = 40; Player.hp = 40;
  check(SurvivalSys.requestAction("medkit") && Player.hp === 95 && survivalState.inventory.herbs === 0,
      "Kraeuterumschlag-Rezept kombiniert Heilkraeuter und Stoff");
  const mapSpawn = World.MAPS.openworld.spawn;
  Player.pos.set(mapSpawn.x, World.heightAt(mapSpawn.x, mapSpawn.z), mapSpawn.z);
  Game.state.yaw = 0;
  survivalState.inventory.wood = 4; survivalState.inventory.scrap = 2;
  const collidersBeforeBuild = World.colliders.length;
  const built = SurvivalSys.requestAction("build");
  check(built && World.colliders.length === collidersBeforeBuild + 1
      && World.blockers.includes(SurvivalSys.structures[0].mesh),
      "Schutzwand wird als Kollider und Sichtblocker gebaut");
  const builtWall = SurvivalSys.structures[0];
  check(SurvivalSys.damageStructure(builtWall, 110) && SurvivalSys.structures.length === 0,
        "Schutzwand wird durch Waffenschaden zerstört und aus der Welt entfernt");
  EnemySys.reset();
  Player.pos.set(mapSpawn.x + 50, World.heightAt(mapSpawn.x + 50, mapSpawn.z), mapSpawn.z);
  Game.state.dead = false; Game.state.playing = true;
  const infected = EnemySys.spawn("infected", { x: Player.pos.x + 1, z: Player.pos.z });
  Game.camera.position.set(Player.pos.x, Player.pos.y + Player.EYE, Player.pos.z);
  infected.alerted = true; infected.hasLOS = true; infected.losTimer = .01; infected.fireCd = 0;
  const beforeInfectedAttack = Player.hp;
  const originalLOS = World.losBlocked;
  const originalNetActive = NetSys.active;
  NetSys.active = false;
  World.losBlocked = () => false;
  EnemySys.update(.05, Game.camera.position);
  World.losBlocked = originalLOS;
  NetSys.active = originalNetActive;
  check(Player.hp < beforeInfectedAttack, "Infizierter greift im Nahkampf an");
  survivalState.hunger = 0; survivalState.thirst = 100; survivalState.damageTimer = .1;
  const beforeStarvation = Player.hp;
  SurvivalSys.update(.2);
  check(Player.hp < beforeStarvation, "Nahrungsmangel verursacht Gesundheitsschaden");
  Game.state.playing = false;
  check(World.openWorldWater.length >= 12, "Open World hat Ozean, Ufer und Wasserläufe");
  check(World.lighthouses.length >= 2 && World.openWorldBridges.length >= 2,
        "Open World hat Leuchttürme und begehbare Brücken");
  check(World.supportHeight(0, 115, 0, .5) > .1 && World.supportHeight(0, -115, 0, .5) > .1,
        "Brücken bieten eine begehbare Standfläche");
  const savedWorldRandom = Math.random, worldSeedForTest = 0x1234abcd;
  World.loadMap(Game.scene, "openworld", worldSeedForTest);
  const firstColliders = World.colliders.map(c => [c.minX, c.maxX, c.minZ, c.maxZ]);
  const firstLayout = JSON.stringify(firstColliders);
  const randomRestored = Math.random === savedWorldRandom;
  World.loadMap(Game.scene, "openworld", worldSeedForTest);
  const secondColliders = World.colliders.map(c => [c.minX, c.maxX, c.minZ, c.maxZ]);
  const secondLayout = JSON.stringify(secondColliders);
  check(randomRestored && Math.random === savedWorldRandom, "Weltgenerator stellt den Zufallszustand wieder her");
  check(firstLayout === secondLayout, "Weltgeneration ist mit gleichem Seed deterministisch");
  VehicleSys.loadMap();
  check(VehicleSys.vehicles.length >= 4, "Open World erzeugt mehrere Fahrzeuge (" + VehicleSys.vehicles.length + ")");
  if (VehicleSys.vehicles.length) {
    const car = VehicleSys.vehicles[0], startX = car.x;
    check(VehicleSys.enter(car), "Spieler kann ein freies Fahrzeug übernehmen");
    VehicleSys.update(.1, { x: 0, z: 1 }, true);
    check(car.x !== startX || car.speed > 0, "Fahrzeug reagiert auf Fahrereingabe");
    const savedDriveNet = {
      active: NetSys.active, isHost: NetSys.isHost, peerId: NetSys.peerId,
      peers: NetSys.peers, damagePlayer: NetSys.damagePlayer,
    };
    let vehicleHits = 0;
    NetSys.active = true; NetSys.isHost = true; NetSys.peerId = "driver";
    NetSys.peers = { teammate: { hp: 100, group: { position: new THREE.Vector3(car.x, car.group.position.y, car.z) } } };
    NetSys.damagePlayer = () => { vehicleHits++; };
    car.driverId = "driver"; car.speed = 10; car.cooldowns.clear();
    VehicleSys._updateImpacts(.05);
    check(vehicleHits === 1, "Fahrzeuge können auch Mitspieler verletzen");
    Object.assign(NetSys, savedDriveNet);
    VehicleSys.applyDamage(car.id, car.hp, "test");
    check(car.disabled && car.hp === 0, "Fahrzeug kann zerstört werden");
    VehicleSys.exit(true);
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