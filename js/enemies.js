"use strict";

/* Gegner-System: detaillierte humanoide Roboter (Kopf, Torso, Arme mit
   Waffen, Beine mit Lauf-Animation), 3 Typen, KI mit Sichtlinie, Strafing
   und Fernkampf (Tracer + Treffwahrscheinlichkeit), Tod mit Umfall-Animation. */

const ENEMY_TYPES = {
  scout: {
    name: "Späher", hp: 60, speed: 4.4, dmg: 5, fireRate: 1.1, burst: 3, burstGap: .12,
    range: 26, minDist: 5, accuracy: .5, score: 75, scale: .92,
    color: 0x7a8f4a, accent: 0xc9d66a,
  },
  soldier: {
    name: "Söldner", hp: 120, speed: 3.0, dmg: 10, fireRate: 1.5, burst: 1, burstGap: .1,
    range: 34, minDist: 8, accuracy: .62, score: 100, scale: 1,
    color: 0xa63d2f, accent: 0x5a5f68,
  },
  heavy: {
    name: "Schwerer", hp: 320, speed: 1.9, dmg: 14, fireRate: 2.4, burst: 4, burstGap: .16,
    range: 20, minDist: 4, accuracy: .45, score: 250, scale: 1.3,
    color: 0x4a4f58, accent: 0xd97b28,
  },
  infected: {
    name: "Infizierter", hp: 90, speed: 3.2, dmg: 16, fireRate: 1.25, burst: 1, burstGap: .1,
    range: 1.7, minDist: .8, accuracy: 1, score: 90, scale: 1, melee: true,
    color: 0x718365, accent: 0x554b42,
  },
  deer: {
    name: "Reh", hp: 60, speed: 6.4, dmg: 0, fireRate: 9, burst: 0, burstGap: 1,
    range: 0, minDist: 0, accuracy: 0, score: 0, scale: 1, melee: true, passive: true,
    color: 0x9b6b3f, accent: 0xd9c3a0, drops: { rawMeat: 2, hide: 2 },
  },
  boar: {
    name: "Wildschwein", hp: 110, speed: 5.2, dmg: 0, fireRate: 9, burst: 0, burstGap: 1,
    range: 0, minDist: 0, accuracy: 0, score: 0, scale: .8, melee: true, passive: true,
    color: 0x4d4038, accent: 0x2f2723, drops: { rawMeat: 3, hide: 1 },
  },
  runner: {
    name: "Rennender Infizierter", hp: 55, speed: 6.1, dmg: 10, fireRate: .9, burst: 1, burstGap: .1,
    range: 1.6, minDist: .8, accuracy: 1, score: 110, scale: .9, melee: true,
    color: 0x9a8f6a, accent: 0x6b3a34,
  },
  /* Pilzbefallene: eigene Arten mit Fernwurf bzw. platzenden Knollen */
  sporer: {
    name: "Sporenschleuderer", hp: 70, speed: 2.7, dmg: 12, fireRate: 3.4, burst: 1, burstGap: .1,
    range: 15, minDist: 6, accuracy: 1, score: 130, scale: 1, melee: true, lob: true,
    color: 0x5f7a72, accent: 0x33282f,
  },
  tuber: {
    name: "Knollenträger", hp: 150, speed: 2.4, dmg: 14, fireRate: 1.6, burst: 1, burstGap: .1,
    range: 1.8, minDist: .9, accuracy: 1, score: 160, scale: 1.1, melee: true, blast: { r: 4.5, dmg: 35 },
    color: 0x8b8a5e, accent: 0x6a4a3a,
  },
  /* Boss der Vollmondnächte – kommt nur mit einer Horde, nie zufällig */
  giant: {
    name: "Hüne", hp: 1400, speed: 2.4, dmg: 42, fireRate: 2.1, burst: 1, burstGap: .1,
    range: 2.9, minDist: 1.4, accuracy: 1, score: 1000, scale: 1.95, melee: true,
    color: 0x46503f, accent: 0x6a2a22,
  },
  brute: {
    name: "Koloss", hp: 480, speed: 2.1, dmg: 30, fireRate: 1.9, burst: 1, burstGap: .1,
    range: 2.2, minDist: 1, accuracy: 1, score: 300, scale: 1.45, melee: true,
    color: 0x55604a, accent: 0x33302c,
  },
};

const BURST_FUSE = 1.2;     // Sekunden zwischen Tod und Platzen eines Knollenträgers
const EnemySys = {
  scene: null, groups: [], enemies: [], corpses: [],
  spawnTimer: 2, _idCounter: 0, _shotRay: null,

  init(scene) { this.scene = scene; this._shotRay = new THREE.Raycaster(); },

  reset() {
    for (const e of this.enemies) { this.scene.remove(e.group); Util.disposeGroup(e.group); }
    for (const c of this.corpses) { this.scene.remove(c.group); Util.disposeGroup(c.group); }
    this.enemies = []; this.corpses = []; this.groups = [];
    for (const pod of this.pods.slice()) this._removePod(pod);
    for (const fuse of this.fuses.slice()) this._removeFuse(fuse);
    this.spawnTimer = 1.5;
  },

  enemyMelee(enemy, targetId) {
    const target = this._targetFor(enemy, Game.camera.position);
    const source = enemy.group.position.clone();
    source.y += 1.1 * enemy.def.scale;
    if (World.losBlocked(source, target.position)) return;
    NetSys.damagePlayer(targetId || NetSys.peerId, enemy.def.dmg, source);
    SurvivalSys.onZombieHit(targetId && targetId !== NetSys.peerId ? targetId : SurvivalSys._localId(), enemy.typeId);
  },

  /* Lärm (Schuss, Hieb): Infizierte im Umkreis laufen zur Quelle */
  hear(pos, radius) {
    for (const e of this.enemies) {
      if (e.state !== "alive" || !e.def.melee || e.def.passive) continue;
      if (Math.hypot(e.group.position.x - pos.x, e.group.position.z - pos.z) > radius) continue;
      e.alerted = true;
      e.lastSeen = { x: pos.x, z: pos.z };
      e.searchTimer = 0;
    }
  },

  /* Wie weit ein Infizierter das Ziel bemerkt: nachts weiter, geduckt viel kürzer, sprintend weiter */
  sightRange(target) {
    const actor = NetSys.active && target.id !== NetSys.peerId && NetSys._actors && NetSys._actors[target.id];
    const crouch = actor ? actor.crouch : Player.crouching, sprint = actor ? actor.sprinting : Game.state.sprinting;
    const prone = actor ? actor.prone : Player.prone;
    return (20 + (World.nightLevel || 0) * 10) * (prone ? .2 : crouch ? .4 : sprint ? 1.5 : 1);
  },

  /* Vierbeiner: Vorderläufe heißen „Arme“, damit die Laufanimation sie bewegt */
  buildAnimal(T) {
    const s = T.scale, root = new THREE.Group();
    const hide = new THREE.MeshStandardMaterial({ color: T.color, roughness: .95 });
    const light = new THREE.MeshStandardMaterial({ color: T.accent, roughness: 1 });
    root.userData.mats = [hide, light];
    const box = (parent, w, h, d, x, y, z, m) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w * s, h * s, d * s), m);
      mesh.position.set(x * s, y * s, z * s); mesh.castShadow = true; parent.add(mesh); return mesh;
    };
    box(root, .46, .46, 1.05, 0, .86, 0, hide);
    box(root, .24, .42, .24, 0, 1.12, .52, hide);
    const head = box(root, .28, .26, .42, 0, 1.36, .66, hide);
    head.name = "head";
    box(root, .14, .14, .06, 0, 1.0, -.55, light);
    const leg = (x, z) => {
      const hip = new THREE.Group(); hip.position.set(x * s, .66 * s, z * s); root.add(hip);
      box(hip, .11, .34, .13, 0, -.17, 0, hide);
      const knee = new THREE.Group(); knee.position.y = -.34 * s; hip.add(knee);
      box(knee, .08, .32, .09, 0, -.16, 0, light);
      return { hip, knee, shoulder: hip, elbow: knee };
    };
    return { root, legL: leg(-.16, -.4), legR: leg(.16, -.4), armL: leg(.16, .4), armR: leg(-.16, .4), head };
  },

  /* ---------- Modell: humanoide Roboter aus Primitiven ---------- */
  buildModel(typeId) {
    const T = ENEMY_TYPES[typeId];
    const s = T.scale;
    const root = new THREE.Group();

    if (T.passive) return this.buildAnimal(T);
    if (T.melee) {
      const skin = new THREE.MeshStandardMaterial({ color: T.color, roughness: .95 });
      const cloth = new THREE.MeshStandardMaterial({ color: T.accent, roughness: 1 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x302d2b, roughness: 1 });
      const eyeMat = new THREE.MeshStandardMaterial({ color: 0x9b4838, emissive: 0x43130e, emissiveIntensity: .45 });
      root.userData.mats = [skin, cloth];
      const addBox = (parent, w, h, d, x, y, z, material) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w * s, h * s, d * s), material);
        mesh.position.set(x * s, y * s, z * s);
        mesh.castShadow = true;
        parent.add(mesh);
        return mesh;
      };
      addBox(root, .58, .7, .34, 0, 1.25, 0, cloth);
      addBox(root, .48, .2, .37, 0, .86, 0, dark);
      const head = new THREE.Mesh(new THREE.SphereGeometry(.23 * s, 10, 8), skin);
      head.position.set(0, 1.8 * s, 0);
      head.name = "head";
      head.castShadow = true;
      root.add(head);
      addBox(root, .25, .08, .045, 0, 1.81, .2, eyeMat);
      addBox(root, .16, .08, .06, -.22, 1.47, .2, dark);

      const makeLeg = side => {
        const hip = new THREE.Group();
        hip.position.set(side * .16 * s, .92 * s, 0);
        root.add(hip);
        addBox(hip, .2, .48, .21, 0, -.24, 0, cloth);
        const knee = new THREE.Group();
        knee.position.y = -.48 * s;
        hip.add(knee);
        addBox(knee, .17, .45, .19, 0, -.22, 0, skin);
        addBox(knee, .22, .1, .3, 0, -.46, .06, dark);
        return { hip, knee };
      };
      const makeArm = side => {
        const shoulder = new THREE.Group();
        shoulder.position.set(side * .39 * s, 1.48 * s, 0);
        root.add(shoulder);
        addBox(shoulder, .2, .42, .2, 0, -.2, 0, skin);
        const elbow = new THREE.Group();
        elbow.position.y = -.4 * s;
        shoulder.add(elbow);
        addBox(elbow, .17, .4, .18, 0, -.2, 0, cloth);
        return { shoulder, elbow };
      };
      if (T.lob || T.blast) {                              // Pilzbewuchs macht die Art von weitem erkennbar
        const fungus = new THREE.MeshStandardMaterial({ color: T.lob ? 0x4f2a63 : 0x8f7a2c, roughness: .7 });
        root.userData.mats.push(fungus);
        const bulb = (r, x, y, z, flat) => {
          const m = new THREE.Mesh(new THREE.SphereGeometry(r * s, 8, 6), fungus);
          m.position.set(x * s, y * s, z * s); m.scale.y = flat || 1; m.castShadow = true; root.add(m);
        };
        if (T.lob) {                                       // Sporensack auf der linken Schulter, schiefe Fruchtstängel
          bulb(.27, -.34, 1.72, -.14, 1.25);
          for (const [x, y, z, h, lean] of [[-.5, 2.02, -.1, .5, .45], [-.24, 2.08, -.22, .62, .15], [.1, 1.72, -.24, .42, -.3]]) {
            const stalk = new THREE.Mesh(new THREE.ConeGeometry(.05 * s, h * s, 5), fungus);
            stalk.position.set(x * s, y * s, z * s); stalk.rotation.z = lean; stalk.castShadow = true; root.add(stalk);
            bulb(.07, x - Math.sin(lean) * h / 2, y + h / 2, z);
          }
        }
        else { bulb(.3, 0, 1.36, -.3); bulb(.22, -.26, 1.12, -.24); bulb(.2, .25, 1.56, -.22); bulb(.13, .2, 1.0, .2); }
      }
      return { root, legL: makeLeg(-1), legR: makeLeg(1), armL: makeArm(-1), armR: makeArm(1), head };
    }

    // Materialien pro Gegner klonen → unabhängiges Blitzen bei Treffern
    const matBody = new THREE.MeshStandardMaterial({ color: T.color, roughness: .65 });
    const matAccent = new THREE.MeshStandardMaterial({ color: T.accent, roughness: .55, metalness: .25 });
    const matDark = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: .6 });
    const matEye = new THREE.MeshStandardMaterial({ color: 0xffee00, emissive: 0xffcc00, emissiveIntensity: 1.6 });
    root.userData.mats = [matBody, matAccent];

    const box = (w, h, d, x, y, z, mat, parent) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w * s, h * s, d * s), mat);
      m.position.set(x * s, y * s, z * s);
      m.castShadow = true;
      (parent || root).add(m);
      return m;
    };

    // --- Beine (Hüftgelenk → Oberschenkel → Knie → Unterschenkel → Fuß)
    const mkLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * .17 * s, .95 * s, 0);
      root.add(hip);
      box(.2, .48, .22, 0, -.24, 0, matDark, hip);                    // Oberschenkel
      const knee = new THREE.Group();
      knee.position.set(0, -.48 * s, 0);
      hip.add(knee);
      box(.17, .44, .19, 0, -.22, 0, matBody, knee);                  // Unterschenkel
      box(.2, .1, .32, 0, -.46, .05 * s, matDark, knee);              // Fuß
      return { hip, knee };
    };
    const legL = mkLeg(-1), legR = mkLeg(1);

    // --- Torso + Kopf
    box(.62, .62, .34, 0, 1.28, 0, matBody);                          // Brust
    box(.5, .2, .36, 0, 1.02, 0, matDark);                            // Hüftgurt
    box(.3, .26, .1, 0, 1.34, .2 * s, matAccent);                     // Brustplatte
    const head = new THREE.Mesh(new THREE.BoxGeometry(.34 * s, .34 * s, .32 * s), matDark);
    head.position.set(0, 1.78 * s, 0);
    head.name = "head";
    head.castShadow = true;
    root.add(head);
    box(.26, .07, .04, 0, 1.8 * s, .17 * s, matEye);                  // Visier (leuchtet)

    // --- Arme (Schulter → Oberarm → Ellenbogen → Unterarm → Hand + Waffe)
    const mkArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * .4 * s, 1.5 * s, 0);
      root.add(shoulder);
      box(.24, .16, .28, side * .04 * s, .04 * s, 0, matAccent, shoulder); // Schulterpolster
      box(.17, .36, .19, 0, -.2 * s, 0, matBody, shoulder);           // Oberarm
      const elbow = new THREE.Group();
      elbow.position.set(0, -.4 * s, 0);
      shoulder.add(elbow);
      box(.15, .34, .17, 0, -.18 * s, 0, matDark, elbow);             // Unterarm
      box(.12, .12, .14, 0, -.38 * s, 0, matAccent, elbow);           // Hand
      return { shoulder, elbow };
    };
    const armL = mkArm(-1), armR = mkArm(1);

    // Waffe in der rechten Hand
    const gun = new THREE.Group();
    gun.position.set(0, -.42 * s, .1 * s);
    armR.elbow.add(gun);
    box(.09, .12, .5, 0, 0, .18 * s, matDark, gun);                   // Gehäuse
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.03 * s, .03 * s, .34 * s, 8), matDark);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, .02 * s, .5 * s);
    gun.add(barrel);

    return { root, legL, legR, armL, armR, head };
  },

  /* ---------- Spawn & Wellen ---------- */
  targetCount(at) {
    const k = Game.state.kills;
    const nightPressure = World.isSurvivalMap(Game.state.mapId)
      ? Math.round((World.nightLevel || 0) * 4) : 0;
    let n = Util.clamp(3 + Math.floor(k / 3) + nightPressure, 3, 13);
    if (World.isSurvivalMap(Game.state.mapId) && World.fullMoon()) n = Math.round(n * 1.6);
    /* Orte ziehen Infizierte an: draußen in der Wildnis ist es ruhiger */
    const c = at || Game.camera.position;
    return World.places.length && !World.places.some(p => Math.hypot(c.x - p.x, c.z - p.z) < p.r + 60) ? Math.ceil(n / 2) : n;
  },

  pickType() {
    const k = Game.state.kills;
    const r = Math.random();
    // Survival-Karten: nur Infizierte (normal, schnell, selten ein Koloss)
    if (World.isSurvivalMap(Game.state.mapId)) {
      const night = World.nightLevel || 0;
      const brute = .04 + night * .06, tuber = brute + .07, sporer = tuber + .09;
      return r < brute ? "brute" : r < tuber ? "tuber" : r < sporer ? "sporer" : r < sporer + .18 + night * .2 ? "runner" : "infected";
    }
    if (k >= 12 && r < .2) return "heavy";
    if (k >= 5 && r < .45) return "scout";
    return "soldier";
  },

  spawn(typeId, position, forcedId) {
    typeId = typeId || this.pickType();
    const T = ENEMY_TYPES[typeId];
    const parts = this.buildModel(typeId);
    const camPos = Game.camera.position;
    const sp = position || World.randomSpawnFar(camPos.x, camPos.z, 45);
    if (!position && SurvivalSys.enabled() && SurvivalSys.litAt(sp)) { Util.disposeGroup(parts.root); return null; }   // Flutlicht hält fern

    parts.root.position.set(sp.x, World.heightAt(sp.x, sp.z), sp.z);
    const enemy = {
      id: forcedId || ++this._idCounter, typeId, def: T, parts,
      group: parts.root, hp: T.hp, maxHp: T.hp,
      state: "alive", deathTimer: 0, fallDir: Math.random() < .5 ? 1 : -1,
      alerted: false, hasLOS: false, losTimer: Util.rand(0, .25),
      lastSeen: null, searchTimer: 0, searchDir: Math.random() < .5 ? 1 : -1,
      strafeDir: Math.random() < .5 ? 1 : -1, strafeTimer: Util.rand(1, 3),
      fireCd: Util.rand(.5, 1.5), burstLeft: 0, burstTimer: 0, attackAnim: 0,
      walkPhase: Math.random() * Math.PI * 2, moving: false,
      flashTimer: 0, speedVar: Util.rand(.9, 1.1),
      stuckTime: 0, wanderT: 0, wanderA: 0,
      coverPoint: null, coverT: 0, coverCd: Util.rand(1, 3), lastHp: T.hp,
      flank: (Math.random() < .5 ? -1 : 1) * Util.rand(.35, .9),
    };
    if (SurvivalSys.enabled()) Outfits.dressZombie(enemy);
    parts.root.userData.enemy = enemy;
    this.scene.add(parts.root);
    this.enemies.push(enemy);
    this.groups.push(parts.root);
    this._idCounter = Math.max(this._idCounter, enemy.id);
    return enemy;
  },

  networkState() {
    return this.enemies.map(e => ({
      id: e.id, typeId: e.typeId, x: e.group.position.x, y: e.group.position.y,
      z: e.group.position.z, yaw: e.group.rotation.y, hp: e.hp, state: e.state,
      deathTimer: e.deathTimer, fallDir: e.fallDir,
    }));
  },

  applyNetworkState(states) {
    const received = new Set();
    for (const state of states) {
      if (!state || !Number.isInteger(state.id) || !ENEMY_TYPES[state.typeId]
          || ![state.x, state.y, state.z, state.yaw, state.hp].every(Number.isFinite)
          || (state.state !== "alive" && state.state !== "dying")) continue;
      received.add(state.id);
      let enemy = this.enemies.find(e => e.id === state.id);
      if (!enemy) enemy = this.spawn(state.typeId, { x: state.x, z: state.z }, state.id);
      enemy.group.position.set(state.x, state.y, state.z);
      enemy.group.rotation.y = state.yaw;
      enemy.hp = Math.max(0, Math.min(enemy.maxHp, state.hp));
      enemy.state = state.state;
      enemy.deathTimer = Number.isFinite(state.deathTimer) ? state.deathTimer : 0;
      enemy.fallDir = state.fallDir === -1 ? -1 : 1;
      if (enemy.state === "dying" && !this.groups.includes(enemy.group)) this.groups.push(enemy.group);
    }
    for (const enemy of this.enemies.slice()) {
      if (!received.has(enemy.id)) this.removeEnemy(enemy);
    }
  },

  hitTest(origin, direction, range) {
    let best = null;
    for (const enemy of this.enemies) {
      if (enemy.state !== "alive") continue;
      const p = enemy.group.position;
      const t = (p.x - origin.x) * direction.x + (p.z - origin.z) * direction.z;
      if (t <= 0 || t > range || (best && t >= best.distance)) continue;
      const point = origin.clone().addScaledVector(direction, t);
      const scale = enemy.def.scale;
      const dxz = Math.hypot(point.x - p.x, point.z - p.z);
      const head = point.y >= p.y + 1.55 * scale && point.y <= p.y + 1.95 * scale && dxz < .28 * scale;
      const body = point.y >= p.y + .62 * scale && point.y < p.y + 1.58 * scale && dxz < .48 * scale;
      if (head || body) best = { enemy, distance: t, head, point };
    }
    return best;
  },

  _targetFor(enemy, fallback) {
    let best = { id: NetSys.peerId, position: fallback, distance: Infinity };
    if (!NetSys.active || !NetSys.isHost || NetSys.matchMode !== "coop") return best;
    if (!Game.state.dead && Player.hp > 0) {
      const position = Game.camera.position.clone();
      best = { id: NetSys.peerId, position, distance: enemy.group.position.distanceTo(position) };
    }
    for (const [id, peer] of Object.entries(NetSys.peers)) {
      if (peer.hp <= 0 || performance.now() - peer.lastSeen > 3000) continue;
      const position = peer.group.position.clone();
      position.y += 1.6;
      const distance = enemy.group.position.distanceTo(position);
      if (distance < best.distance) best = { id, position, distance };
    }
    return best;
  },

  /* ---------- Treffer verarbeiten (wird von WeaponSys aufgerufen) ---------- */
  applyHit(enemy, dmg, point, headshot, attacker) {
    if (enemy.state !== "alive") return;
    const source = attacker || (NetSys.active ? NetSys.peerId : "local");
    enemy.hp -= dmg;
    enemy.flashTimer = .09;
    for (const m of enemy.parts.root.userData.mats) m.emissive.setHex(0xffffff);

    Effects.spawnBurst(point, headshot ? 0xffcc33 : 0xff5533, headshot ? 12 : 7, 6);
    if (source !== "turret" && (!NetSys.active || source === NetSys.peerId)) {
      UISys.damageNumber(point, dmg, headshot, enemy.hp <= 0);
      UISys.showHitmarker(headshot);
      AudioSys.hitmarker(false);
    }

    if (enemy.hp <= 0) {
      enemy.state = "dying";
      enemy.deathTimer = 0;
      this.groups = this.groups.filter(g => g !== enemy.group);
      SurvivalSys.onCreatureDeath(enemy, source);
      if (enemy.def.blast) this.armBurst(enemy);
      if (enemy.def.passive || source === "turret") { /* Wild und Abschüsse der Anlage zählen für niemanden */ }
      else if (NetSys.active && NetSys.matchMode === "coop") {
        NetSys.awardBotKill(source, enemy.def.name, enemy.def.score);
      } else {
        Game.state.kills++;
        Game.state.score += enemy.def.score;
        UISys.killFeed(enemy.def.name + " abgeschossen  +" + enemy.def.score + (headshot ? "  (Kopfschuss!)" : ""));
        UISys.showHitmarker(true);
        AudioSys.hitmarker(true);
      }
      Effects.spawnBurst(point, 0xff8844, 16, 8);
    }
  },

  /* ---------- Gegner schießen (Hitscan + Treffwahrscheinlichkeit) ---------- */
  enemyShoot(enemy, camPos, targetId) {
    const T = enemy.def;
    const from = new THREE.Vector3();
    enemy.group.getWorldPosition(from);
    from.y += 1.5 * T.scale;

    // Mündungspunkt: ca. 0.7m vor der Brust in Blickrichtung
    const dirH = new THREE.Vector3(camPos.x - from.x, 0, camPos.z - from.z).normalize();
    const muzzle = from.clone().addScaledVector(dirH, .8 * T.scale);

    // Trefferwurf mit Distanz-Falloff
    const dist = from.distanceTo(camPos);
    const chance = Util.clamp(T.accuracy * (1.25 - dist / (T.range * 1.6)), .08, .9);
    const hit = !World.losBlocked(from, camPos) && Math.random() < chance;

    let target = camPos.clone();
    if (!hit) {
      // daneben: seitlicher Versatz → Tracer zieht sichtbar vorbei
      const side = new THREE.Vector3(-dirH.z, 0, dirH.x).multiplyScalar((Math.random() < .5 ? -1 : 1) * Util.rand(.6, 1.8));
      target.add(side);
      target.y += Util.rand(-.4, .6);
    }

    const shotDir = target.clone().sub(muzzle).normalize();
    this._shotRay.set(muzzle, shotDir);
    this._shotRay.far = muzzle.distanceTo(target);
    const obstruction = this._shotRay.intersectObjects(World.shootTargets, false)[0];
    if (obstruction) target = obstruction.point;
    Effects.tracer(muzzle, target, 0xff7744);
    AudioSys.spatial(enemy.group.position, () => AudioSys.enemyShoot(), 180);
    if (hit) NetSys.damagePlayer(targetId || NetSys.peerId, T.dmg * Util.rand(.85, 1.15), enemy.group.position);
  },

  /* Punkt in der Nähe suchen, von dem aus das Ziel nicht zu sehen ist */
  findCover(enemy, targetPos) {
    const p = enemy.group.position, eye = new THREE.Vector3();
    let best = null, bestD = Infinity;
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2 + Math.random() * .4, r = Util.rand(3, 12);
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (r >= bestD || World.slopeBlocks(p.x, p.z, x, z)) continue;
      const free = { x, y: World.heightAt(x, z), z };
      World.resolve(free, .5);
      if (Math.hypot(free.x - x, free.z - z) > .6) continue;          // steht in einer Wand
      eye.set(x, free.y + 1.2 * enemy.def.scale, z);
      if (World.losBlocked(eye, targetPos)) { best = { x, z }; bestD = r; }
    }
    return best;
  },

  /* Skill wächst mit den Abschüssen: schnellere Feuerfolge */
  skill() { return Util.clamp(Game.state.kills / 30, 0, 1); },

  _steerAround(enemy, pos, moveX, moveZ, dt, goalX, goalZ) {
    const speed = Math.hypot(moveX, moveZ);
    if (speed < .01) return { x: pos.x, z: pos.z };
    const baseAngle = Math.atan2(moveX, moveZ);
    const offsets = [0, .55, -.55, 1.1, -1.1, 1.7, -1.7, Math.PI];
    const goalDist = Math.hypot(goalX - pos.x, goalZ - pos.z);
    let best = null, bestScore = -Infinity;
    for (const offset of offsets) {
      const angle = baseAngle + offset;
      const sx = Math.sin(angle) * speed * dt, sz = Math.cos(angle) * speed * dt;
      if (World.slopeBlocks(pos.x, pos.z, pos.x + sx, pos.z + sz)) continue;
      const candidate = pos.clone();
      candidate.x += sx; candidate.z += sz;
      World.resolve(candidate, .5 * enemy.def.scale, 1.6 * enemy.def.scale);
      const dx = candidate.x - pos.x, dz = candidate.z - pos.z;
      const travel = Math.hypot(dx, dz);
      if (travel < speed * dt * .2) continue;
      const progress = goalDist - Math.hypot(goalX - candidate.x, goalZ - candidate.z);
      const alignment = (dx * moveX + dz * moveZ) / (travel * speed);
      const score = progress * (enemy.hasLOS ? .35 : 1) + alignment * (enemy.hasLOS ? .8 : .25) + travel * .05;
      if (score > bestScore) {
        bestScore = score;
        best = { x: candidate.x, z: candidate.z };
      }
    }
    return best || { x: pos.x, z: pos.z };
  },

  /* ---------- Bevölkerung auf Survival-Karten ----------
     Jeder Spieler hat seine eigene Umgebung; was von allen weit weg ist, verschwindet. */
  anchors(camPos) {
    if (!NetSys.active || !NetSys.isHost || NetSys.matchMode !== "coop") return [camPos];
    const list = !Game.state.dead && Player.hp > 0 ? [Game.camera.position] : [];
    for (const peer of Object.values(NetSys.peers)) if (peer.hp > 0 && performance.now() - peer.lastSeen <= 3000) list.push(peer.group.position);
    return list.length ? list : [camPos];
  },
  _cullTimer: 0,
  updatePopulation(dt, camPos) {
    const anchors = this.anchors(camPos);
    const gap = (a, p) => Math.hypot(a.x - p.x, a.z - p.z);
    this._cullTimer -= dt;
    if (this._cullTimer <= 0) {
      this._cullTimer = 2;
      for (const e of this.enemies.slice()) {
        if (e.state === "alive" && e.typeId !== "giant" && anchors.every(a => gap(a, e.group.position) > 260)) this.removeEnemy(e);
      }
    }
    const hostile = this.enemies.filter(e => !e.def.passive);
    if (hostile.length >= 32) return;                       // Obergrenze für alle zusammen
    let at = null, missing = 0;
    for (const a of anchors) {
      const short = this.targetCount(a) - hostile.filter(e => gap(a, e.group.position) <= 150).length;
      if (short > missing) { missing = short; at = a; }
    }
    if (!at) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = Util.rand(1.8, 3.5) * (1 - (World.nightLevel || 0) * .35);
    const sp = World.randomSpawnFar(at.x, at.z, 45);
    if (!SurvivalSys.litAt(sp) && anchors.every(a => gap(a, sp) > 35)) this.spawn(undefined, sp);
  },

  /* ---------- KI-Update ---------- */
  update(dt, camPos) {
    // Nachschub
    if (SurvivalSys.enabled()) this.updatePopulation(dt, camPos);
    else if (this.enemies.filter(x => !x.def.passive).length < this.targetCount()) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawn();
        const nightPressure = World.isSurvivalMap(Game.state.mapId)
          ? (World.nightLevel || 0) : 0;
        this.spawnTimer = Util.rand(1.8, 3.5) * (1 - nightPressure * .35);
      }
    }

    for (const e of this.enemies.slice()) {
      const p = e.group.position;
      const T = e.def;
      if (T.passive && e.state !== "dying") { this.updateAnimal(e, dt, camPos); continue; }

      if (e.state === "dying") {
        // Umfallen + Versinken, dann entfernen
        e.deathTimer += dt;
        const fallT = Math.min(1, e.deathTimer / .55);
        e.group.rotation.x = -Math.PI / 2 * fallT * e.fallDir;
        if (e.deathTimer > 4) {
          p.y -= dt * .8;
          if (e.deathTimer > 6) this.removeEnemy(e);
        }
        continue;
      }

      const target = this._targetFor(e, camPos);
      const targetPos = target.position;
      if (T.melee && World.inSafeZone(targetPos.x, targetPos.z)) {
        e.alerted = false;
        e.lastSeen = null;
        continue;
      }
      const dx = targetPos.x - p.x, dz = targetPos.z - p.z;
      const dist = Math.hypot(dx, dz);
      const dirX = dx / (dist || 1), dirZ = dz / (dist || 1);

      // Sichtlinie (gedrosselt prüfen)
      e.losTimer -= dt;
      if (e.losTimer <= 0) {
        e.losTimer = .25 + Math.random() * .1;
        const eye = new THREE.Vector3(p.x, p.y + 1.6 * T.scale, p.z);
        e.hasLOS = !World.losBlocked(eye, targetPos);
        if (e.hasLOS) {
          if (!T.melee || e.alerted || dist < this.sightRange(target)) {
            e.lastSeen = { x: targetPos.x, z: targetPos.z };
            e.searchTimer = 0;
          }
        }
        if (!e.alerted && e.hasLOS && dist < (T.melee ? this.sightRange(target) : T.range * 1.4)) {
          e.alerted = true;
          AudioSys.alert();
        }
      }

      // Blick zum Spieler
      e.group.rotation.y = Math.atan2(dirX, dirZ);

      // Getroffen? Dann Deckung suchen (Nahkämpfer stürmen weiter)
      e.coverCd -= dt;
      const hurt = e.hp < e.lastHp;
      e.lastHp = e.hp;
      if (hurt && !T.melee && !e.coverPoint && e.coverCd <= 0) {
        e.coverCd = 6;
        e.coverPoint = this.findCover(e, targetPos);
        e.coverT = 3.5;
      }

      if (T.melee && e.alerted && (!e.hasLOS || dist > T.range)) SurvivalSys.zombieStructure(e, e.lastSeen || targetPos, dt);

      let moveX = 0, moveZ = 0;
      if (e.coverPoint) {
        const gx = e.coverPoint.x - p.x, gz = e.coverPoint.z - p.z, gd = Math.hypot(gx, gz);
        e.coverT -= dt;
        if (gd > .8) { const v = T.speed * 1.2 * e.speedVar; moveX = gx / gd * v; moveZ = gz / gd * v; }
        if (e.coverT <= 0) e.coverPoint = null;
      } else if (e.alerted) {
        const sp = T.speed * e.speedVar;
        if (T.lob && e.hasLOS && dist < T.range && dist > 2.5) {     // stehen bleiben und werfen
          e.lastSeen = { x: targetPos.x, z: targetPos.z };
          e.fireCd -= dt;
          if (e.fireCd <= 0) { e.fireCd = T.fireRate; e.attackAnim = .45; this.lobSpore(e, targetPos); }
        } else if (T.melee) {
          if (e.hasLOS && dist < T.range * 8) e.lastSeen = { x: dx + p.x, z: dz + p.z };
          const reach = T.lob ? 1.7 : T.range;                    // Werfer schlagen nur aus der Nähe
          if (e.hasLOS && dist > reach * .8) {
            moveX = dirX * sp;
            moveZ = dirZ * sp;
          } else if (e.hasLOS) {
            e.fireCd -= dt;
            if (e.fireCd <= 0) {
              e.fireCd = T.fireRate;
              e.attackAnim = .35;
              this.enemyMelee(e, target.id);
            }
          } else if (e.lastSeen) {
            const gx = e.lastSeen.x - p.x, gz = e.lastSeen.z - p.z;
            const gd = Math.hypot(gx, gz) || 1;
            moveX = gx / gd * sp;
            moveZ = gz / gd * sp;
            if (gd < 1.5) { e.alerted = false; e.lastSeen = null; }     // Spur verloren
          }
        } else if (e.hasLOS) {
          // Sichtkontakt: Abstand halten und seitlich bewegen statt stehenzubleiben.
          const wantDist = (T.minDist + T.range * .55) / 2;
          let radial = 0;
          if (dist > wantDist + 1.5) radial = 1;
          else if (dist < T.minDist) radial = -1;

          e.strafeTimer -= dt;
          if (e.strafeTimer <= 0) { e.strafeDir *= -1; e.strafeTimer = Util.rand(1.2, 2.8); }
          const strafeX = -dirZ * e.strafeDir, strafeZ = dirX * e.strafeDir;
          // beim Vorrücken im Bogen: jeder Gegner kommt von einer anderen Seite
          const bend = radial > 0 && dist > 14 ? e.flank : 0;
          const ax = dirX * Math.cos(bend) - dirZ * Math.sin(bend), az = dirX * Math.sin(bend) + dirZ * Math.cos(bend);
          moveX = (ax * radial + strafeX * .7) * sp;
          moveZ = (az * radial + strafeZ * .7) * sp;

          e.fireCd -= dt;
          if (dist < T.range && e.fireCd <= 0 && e.burstLeft <= 0) {
            e.burstLeft = T.burst;
            e.fireCd = (T.fireRate + Util.rand(-.2, .4)) * (1 - .3 * this.skill());
          }
          if (e.burstLeft > 0) {
            e.burstTimer -= dt;
            if (e.burstTimer <= 0) {
              e.burstTimer = T.burstGap;
              e.burstLeft--;
              e.attackAnim = .35;
              this.enemyShoot(e, targetPos, target.id);
            }
          }
        } else if (e.lastSeen) {
          // Verlorene Sicht: zum letzten bekannten Ort flankieren und kurz suchen.
          const gx = e.lastSeen.x - p.x, gz = e.lastSeen.z - p.z;
          const gd = Math.hypot(gx, gz);
          if (gd > 3) {
            moveX = gx / gd * sp * 1.1; moveZ = gz / gd * sp * 1.1;
          } else {
            e.searchTimer += dt;
            const a = e.searchTimer * 1.8 * e.searchDir;
            const radius = 2.5 + (e.searchTimer % 2) * 1.5;
            const sx = e.lastSeen.x + Math.cos(a) * radius - p.x;
            const sz = e.lastSeen.z + Math.sin(a) * radius - p.z;
            const sd = Math.hypot(sx, sz) || 1;
            moveX = sx / sd * sp * .65; moveZ = sz / sd * sp * .65;
            if (e.searchTimer > 5) { e.alerted = false; e.lastSeen = null; }
          }
        }
      } else {
        // unwissend: langsam zum Spieler-Geräusch hin tappen (vereinfacht)
        const sp = T.speed * .4;
        if (T.melee) {                                   // Infizierte streunen ziellos
          e.roamT = (e.roamT || 0) - dt;
          if (e.roamT <= 0) { e.roamT = Util.rand(3, 8); e.roamA = Math.random() * Math.PI * 2; }
          moveX = Math.sin(e.roamA) * sp * .6; moveZ = Math.cos(e.roamA) * sp * .6;
          e.group.rotation.y = e.roamA;
        } else { moveX = dirX * sp; moveZ = dirZ * sp; }
      }

      // Unstuck: wenn lange blockiert (Felswand), kurz in eine Zufallsrichtung ausweichen
      if (e.wanderT > 0) {
        e.wanderT -= dt;
        moveX = Math.sin(e.wanderA) * T.speed;
        moveZ = Math.cos(e.wanderA) * T.speed;
      }

      // Bewegung + Kollision; Steigungen über ~45° blockieren bergauf
      e.moving = Math.abs(moveX) + Math.abs(moveZ) > .01;
      if (e.moving) {
        const px0 = p.x, pz0 = p.z;
        const intended = Math.hypot(moveX, moveZ);
        const goal = e.alerted && !e.hasLOS && e.lastSeen ? e.lastSeen : targetPos;
        const next = this._steerAround(e, p, moveX, moveZ, dt, goal.x, goal.z);
        p.x = next.x; p.z = next.z;
        e.walkPhase += dt * 7.5 * e.speedVar;

        // Festgefahren-Erkennung: tatsächliche vs. gewollte Bewegung
        const actual = Math.hypot(p.x - px0, p.z - pz0) / (dt || .016);
        if (intended > 1 && actual < intended * .35) e.stuckTime += dt;
        else e.stuckTime = Math.max(0, e.stuckTime - dt * 2);
        if (e.stuckTime > 1.2) {
          e.wanderT = 1.2;
          e.wanderA = Math.random() * Math.PI * 2;
          e.stuckTime = 0;
        }
      }

      // Auf dem Gelände bleiben (Hügel folgen)
      e.groundY = World.heightAt(p.x, p.z);

      // Animationen
      this.animate(e, dt);
    }
  },

  /* ---------- Sporen (Wurf und Platzen) ---------- */
  pods: [],
  lobSpore(enemy, targetPos) {
    const p = enemy.group.position;
    const from = { x: p.x, y: p.y + 1.9 * enemy.def.scale, z: p.z };
    // auf die Höhe des Ziels (Obergeschoss, Dach), nicht nur auf den Boden
    const to = { x: targetPos.x, y: Math.max(World.heightAt(targetPos.x, targetPos.z) + .15, targetPos.y - 1.5), z: targetPos.z };
    const dur = .8 + Math.hypot(to.x - from.x, to.z - from.z) * .035;
    this.addPod(from, to, dur, enemy.def.dmg);
    if (NetSys.active && NetSys.isHost) NetSys._send({ t: "spore", o: [from.x, from.y, from.z], d: [to.x, to.y, to.z], dur });
  },
  addPod(from, to, dur, dmg) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(.22, 8, 6), new THREE.MeshStandardMaterial({ color: 0x9a5fb0, emissive: 0x3a1750 }));
    mesh.position.set(from.x, from.y, from.z);
    this.scene.add(mesh);
    this.pods.push({ mesh, from, to, dur, t: 0, dmg });
    AudioSys.spatial(mesh.position, () => AudioSys.sporeThrow(), 60);
  },
  _removePod(pod) { this.scene.remove(pod.mesh); Util.disposeGroup(pod.mesh); this.pods.splice(this.pods.indexOf(pod), 1); },
  updatePods(dt) {
    this.updateFuses(dt);
    for (const pod of this.pods.slice()) {
      pod.t += dt / pod.dur;
      const t = Math.min(1, pod.t), a = pod.from, b = pod.to;
      const next = new THREE.Vector3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + Math.sin(t * Math.PI) * 2.6, a.z + (b.z - a.z) * t);
      const blocked = World.losBlocked(pod.mesh.position.clone(), next);      // Wand oder Decke im Weg
      if (!blocked) pod.mesh.position.copy(next);
      if (blocked || t >= 1) {
        const at = pod.mesh.position.clone();
        this.cloud(at);
        if (pod.dmg) this.blast(at, 2.2, pod.dmg);                           // nur beim Host gesetzt
        this._removePod(pod);
      }
    }
  },
  cloud(at) {
    Effects.spawnBurst(at, 0x9a5fb0, 18, 5);
    AudioSys.spatial(at, () => AudioSys.sporeBurst(), 70);
  },
  /* Schaden im Umkreis – Wände schützen. Nur Host bzw. Solo. */
  blast(at, radius, dmg) {
    if (NetSys.active && !NetSys.isHost) return;
    const targets = [];
    if (Player.hp > 0 && !Game.state.dead) targets.push([NetSys.peerId, Player.pos]);
    if (NetSys.active) for (const [id, peer] of Object.entries(NetSys.peers)) if (peer.hp > 0) targets.push([id, peer.group.position]);
    const from = new THREE.Vector3(at.x, at.y + .5, at.z);
    for (const [id, pos] of targets) {
      if (Math.hypot(pos.x - at.x, pos.z - at.z) > radius || Math.abs(pos.y - at.y) > 3 || World.inSafeZone(pos.x, pos.z)) continue;
      if (World.losBlocked(from, new THREE.Vector3(pos.x, pos.y + 1.2, pos.z))) continue;
      NetSys.damagePlayer(id, dmg, from);
    }
  },
  /* Knollenträger: erst zischen und anschwellen, dann platzen – Zeit zum Wegrennen */
  fuses: [],
  armBurst(enemy) {
    if (NetSys.active && !NetSys.isHost) return;
    const p = enemy.group.position, at = new THREE.Vector3(p.x, p.y + .8, p.z), dur = BURST_FUSE;
    this.addFuse(at, dur, enemy.def.blast);
    if (NetSys.active) NetSys._send({ t: "spore", fuse: [at.x, at.y, at.z], dur });
  },
  addFuse(at, dur, blast) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(.35, 10, 8), new THREE.MeshStandardMaterial(
      { color: 0xc9d26a, emissive: 0x6b7a10, transparent: true, opacity: .85 }));
    mesh.position.set(at.x, at.y, at.z);
    this.scene.add(mesh);
    this.fuses.push({ mesh, dur, t: 0, blast });
    AudioSys.spatial(mesh.position, () => AudioSys.sporeFuse(), 60);
  },
  _removeFuse(fuse) { this.scene.remove(fuse.mesh); Util.disposeGroup(fuse.mesh); this.fuses.splice(this.fuses.indexOf(fuse), 1); },
  updateFuses(dt) {
    for (const fuse of this.fuses.slice()) {
      fuse.t += dt;
      const k = Math.min(1, fuse.t / fuse.dur);
      fuse.mesh.scale.setScalar(1 + k * 1.6 + Math.sin(fuse.t * (14 + k * 30)) * .12);
      if (k < 1) continue;
      const at = fuse.mesh.position.clone();
      this._removeFuse(fuse);
      this.cloud(at);
      if (fuse.blast) this.blast(at, fuse.blast.r, fuse.blast.dmg);             // nur beim Host gesetzt
    }
  },
  /* Gast: nur Bild und Ton, den Schaden rechnet der Host */
  onSpore(m) {
    const v = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? { x: a[0], y: a[1], z: a[2] } : null;
    const fuse = v(m.fuse), o = v(m.o), d = v(m.d);
    if (fuse) { if (this.fuses.length < 24) this.addFuse(fuse, Util.clamp(+m.dur || BURST_FUSE, .3, 3), null); }
    else if (o && d && this.pods.length < 24) this.addPod(o, d, Util.clamp(+m.dur || 1, .3, 3), 0);
  },

  /* Wild: äst, streunt und flieht vor Menschen und nach Treffern */
  updateAnimal(e, dt, camPos) {
    const p = e.group.position, target = this._targetFor(e, camPos).position;
    const dx = p.x - target.x, dz = p.z - target.z, dist = Math.hypot(dx, dz);
    if (e.hp < e.lastHp || dist < (Player.prone ? 3 : Player.crouching ? 6 : 14)) e.fleeT = 4;
    e.lastHp = e.hp;
    e.fleeT = (e.fleeT || 0) - dt;
    e.roamT = (e.roamT || 0) - dt;
    if (e.roamT <= 0) { e.roamT = Util.rand(2, 7); e.roamA = Math.random() * Math.PI * 2; e.grazing = Math.random() < .45; }
    let yaw = e.roamA, speed = e.grazing ? 0 : e.def.speed * .22;
    if (e.fleeT > 0) { yaw = Math.atan2(dx, dz) + (e.flank || 0) * .4; speed = e.def.speed; }
    e.group.rotation.y = yaw;
    e.moving = speed > .01;
    if (e.moving) {
      const next = this._steerAround(e, p, Math.sin(yaw) * speed, Math.cos(yaw) * speed, dt, p.x + Math.sin(yaw) * 8, p.z + Math.cos(yaw) * 8);
      p.x = next.x; p.z = next.z;
      e.walkPhase += dt * (e.fleeT > 0 ? 11 : 4);
    }
    e.groundY = World.heightAt(p.x, p.z);
    this.animate(e, dt);
  },

  animate(e, dt) {
    const parts = e.parts;
    const amp = e.moving ? .55 : .06;
    const ph = e.walkPhase;

    if (e.state === "dying") return;

    /* Infizierte hört man: ruhige alle paar Sekunden, aufgescheuchte öfter (auch bei Gästen) */
    if (e.def && e.def.melee && !e.def.passive) {
      if (e.groanT === undefined) e.groanT = Util.rand(1, 8);
      e.groanT -= dt;
      if (e.groanT <= 0) {
        const roused = e.alerted || e.moving;
        e.groanT = roused ? Util.rand(2, 5) : Util.rand(5, 11);
        AudioSys.spatial(e.group.position, () => AudioSys.groan(e.typeId === "brute" || e.typeId === "giant"), 40);
      }
    }

    const step = Math.floor(ph / Math.PI);                 // ein Schritt je halbem Laufzyklus
    if (e.moving && step !== e.lastStep) { e.lastStep = step; AudioSys.spatial(e.group.position, () => AudioSys.otherStep(), 35); }

    // Beine schwingen, Knie beugen beim Zurückschwung
    parts.legL.hip.rotation.x = Math.sin(ph) * amp;
    parts.legR.hip.rotation.x = Math.sin(ph + Math.PI) * amp;
    parts.legL.knee.rotation.x = Math.max(0, -Math.sin(ph + .6)) * amp * 1.3;
    parts.legR.knee.rotation.x = Math.max(0, -Math.sin(ph + Math.PI + .6)) * amp * 1.3;

    // Arme: entspannt schwingen ODER anlegen (Angriffsanimation)
    e.attackAnim = Math.max(0, e.attackAnim - dt);
    const w = Util.clamp(e.attackAnim / .25, 0, 1);   // 0 = laufen, 1 = zielen
    const swingL = Math.sin(ph + Math.PI) * amp * (1 - w);
    const swingR = Math.sin(ph) * amp * (1 - w);

    parts.armL.shoulder.rotation.x = Util.lerp(swingL, -1.45, w);
    parts.armR.shoulder.rotation.x = Util.lerp(swingR, -1.5, w);
    parts.armL.elbow.rotation.x = Util.lerp(-.25, -.15, w);
    parts.armR.elbow.rotation.x = Util.lerp(-.35, -.1, w);

    // Treffer-Blitz zurücknehmen
    if (e.flashTimer > 0) {
      e.flashTimer -= dt;
      if (e.flashTimer <= 0) for (const m of parts.root.userData.mats) m.emissive.setHex(0x000000);
    }

    // leichter Auf-und-ab beim Laufen (auf Geländehöhe)
    const gy = e.groundY !== undefined ? e.groundY : 0;
    e.group.position.y = gy + (e.moving ? Math.abs(Math.sin(ph)) * .05 : 0);
  },

  removeEnemy(e) {
    this.scene.remove(e.group);
    Util.disposeGroup(e.group);          // GPU-Speicher freigeben
    this.enemies = this.enemies.filter(x => x !== e);
    this.groups = this.groups.filter(g => g !== e.group);
  },

  aliveCount() { return this.enemies.length; },
};