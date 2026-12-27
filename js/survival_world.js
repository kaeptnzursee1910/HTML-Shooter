"use strict";

/* Survival-Welt: Beute in Gebäuden (je nach Gebäudetyp), Zustände (Blutung,
   Beinbruch, Infektion), Tod und Wiederbelebung, Nachthorden.
   Ergänzt SurvivalSys (nach survival.js und inventory.js laden). */

/* [Gegenstand, Gewicht, min, max] */
const BUILDING_TYPES = [
  { id: "home", name: "Wohnhaus", share: 34, loot: [["cloth", 3, 1, 3], ["cannedFood", 2, 1, 2], ["water", 2, 1, 2], ["berries", 1, 1, 3], ["potato", .7, 1, 2], ["wood", 1, 1, 3], ["bandage", 1, 1, 1], ["knife", .5, 1, 1], ["cap", .5, 1, 1], ["jacket", .5, 1, 1], ["cargoPants", .5, 1, 1], ["packSmall", .5, 1, 1]] },
  { id: "grocery", name: "Lebensmittelladen", share: 18, loot: [["cannedFood", 4, 1, 3], ["water", 4, 1, 3], ["berries", 2, 2, 4], ["seeds", 1, 1, 3], ["potato", 1.5, 2, 4]] },
  { id: "clinic", name: "Praxis", share: 12, loot: [["bandage", 4, 1, 3], ["medkit", 1, 1, 1], ["antibiotics", 2, 1, 2], ["splint", 1, 1, 1], ["water", 1, 1, 2]] },
  { id: "industrial", name: "Werkstatt", share: 18, loot: [["scrap", 4, 2, 5], ["wood", 2, 2, 4], ["fuelCan", 1, 1, 1], ["emptyCan", 1, 1, 1], ["axe", .7, 1, 1], ["machete", .5, 1, 1], ["pickaxe", .7, 1, 1], ["cloth", 1, 1, 2]] },
  { id: "police", name: "Polizeiwache", share: 10, loot: [["ammo_light", 3, 8, 24], ["w_pistol", 1.2, 1, 1], ["w_magnum", .6, 1, 1], ["sight", .5, 1, 1], ["extMag", .4, 1, 1], ["ammo_shell", 2, 4, 10], ["w_shotgun", .6, 1, 1], ["vest", .5, 1, 1], ["helmet", .5, 1, 1], ["medkit", .3, 1, 1], ["binoculars", .6, 1, 1]] },
  { id: "military", name: "Militärposten", share: 8, loot: [["ammo_rifle", 3, 10, 30], ["grenade", .7, 1, 2], ["ammo_heavy", 1, 3, 8], ["ammo_light", 1, 10, 30], ["w_smg", .8, 1, 1], ["w_rifle", .8, 1, 1], ["suppressor", .5, 1, 1], ["sight", .6, 1, 1], ["extMag", .5, 1, 1], ["w_sniper", .3, 1, 1], ["w_dmr", .5, 1, 1], ["w_lmg", .3, 1, 1], ["vest", .6, 1, 1], ["helmet", .6, 1, 1], ["packLarge", .4, 1, 1], ["binoculars", .5, 1, 1], ["nightVision", .25, 1, 1], ["beacon", .35, 1, 1]] },
];
const MAX_LOOT_BUILDINGS = 70;

/* Sperrgebiet: verseuchte Zone um den abgelegensten Militärposten mit der besten Beute */
const ZONE_RADIUS = 45, ZONE_DAMAGE = 4, FILTER_SECONDS = 60;
const ZONE_LOOT = [["ammo_rifle", 2, 20, 40], ["ammo_heavy", 2, 6, 14], ["w_lmg", .8, 1, 1], ["w_sniper", .8, 1, 1], ["w_dmr", .8, 1, 1],
  ["vest", .6, 1, 1], ["medkit", 1, 1, 2], ["antibiotics", 1, 1, 3], ["filterCartridge", 2, 1, 3], ["gasMask", .4, 1, 1], ["packLarge", .4, 1, 1]];

Object.assign(SurvivalSys, {
  _hordeTimer: 45,

  /* Aus Kartenseed: alle Mitspieler erzeugen dieselbe Beute */
  createBuildingLoot() {
    let seed = (World.generationSeed % 2147483646) + 7;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const list = World.buildings, step = World.places.length ? 1 : Math.max(1, list.length / MAX_LOOT_BUILDINGS);
    const total = BUILDING_TYPES.reduce((a, t) => a + t.share, 0);
    let index = 0;
    for (let f = 0; f < list.length; f += step) {
      const b = list[Math.floor(f)];
      let r = rand() * total;
      let type = BUILDING_TYPES.find(t => (r -= t.share) < 0) || BUILDING_TYPES[0];
      if (b.type) type = BUILDING_TYPES.find(t => t.id === b.type) || type;      // fest entworfene Orte
      const weight = type.loot.reduce((a, e) => a + e[1], 0);
      for (let n = 0; n < 2; n++) {
        const spot = this._freeSpot(b, rand);
        if (!spot) continue;
        let pick = rand() * weight;
        const [kind, , min, max] = type.loot.find(e => (pick -= e[1]) < 0) || type.loot[0];
        const amount = min + Math.floor(rand() * (max - min + 1));
        const group = this._buildLoot(kind);
        group.position.set(spot.x, spot.y, spot.z);
        group.rotation.y = (index * 2.4) % (Math.PI * 2);
        this.scene.add(group);
        this.loot.push({ id: "b-" + index++, kind, amount, source: type.name, building: type.id, x: spot.x, y: spot.y, z: spot.z, group, active: true, respawn: 0 });
      }
    }
  },
  zone: null, _zoneGroup: null,

  /* Lage der Zone und ihre Beute. Nutzt eine eigene Zufallsfolge – die übrige Welt bleibt, wie sie war. */
  createZone() {
    this.clearZone();
    const spawn = World.MAPS[Game.state.mapId].spawn;
    const calm = [spawn, ...World.traders, ...World.safeZones];
    const room = p => Math.min(...calm.map(c => Math.hypot(p.x - c.x, p.z - c.z)));
    let own = this.loot.filter(i => i.building === "military");
    const base = World.places.find(p => p.id === "base");            // entworfene Karte: immer die Sperrbasis
    if (base) own = own.filter(i => Math.hypot(i.x - base.x, i.z - base.z) <= base.r + 6);
    const spot = (own.length ? own : this.loot.filter(i => i.building)).reduce((best, i) => !best || room(i) > room(best) ? i : best, null);
    if (!spot || room(spot) < ZONE_RADIUS + 30) return;
    this.zone = { x: spot.x, z: spot.z, r: ZONE_RADIUS };
    let seed = (World.generationSeed % 2147483646) + 99;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 3; i++) rand();
    const weight = ZONE_LOOT.reduce((a, e) => a + e[1], 0);
    for (const item of this.loot) {
      if (!item.building || !this.inZone(item)) continue;
      let pick = rand() * weight;
      const [kind, , min, max] = ZONE_LOOT.find(e => (pick -= e[1]) < 0) || ZONE_LOOT[0];
      this.scene.remove(item.group); Util.disposeGroup(item.group);
      item.kind = kind; item.amount = min + Math.floor(rand() * (max - min + 1)); item.source = "Sperrgebiet"; item.building = "zone";
      item.group = this._buildLoot(kind);
      item.group.position.set(item.x, item.y, item.z);
      this.scene.add(item.group);
    }
    /* Warnpfosten am Rand (ohne Kollision) */
    this._zoneGroup = new THREE.Group();
    const post = new THREE.BoxGeometry(.16, 1.3, .16), band = new THREE.BoxGeometry(.19, .3, .19);
    const dark = new THREE.MeshStandardMaterial({ color: 0x23241f, roughness: .9 });
    const glow = new THREE.MeshStandardMaterial({ color: 0xb8d820, emissive: 0x5c7000, roughness: .6 });
    for (let i = 0; i < 40; i++) {
      const a = i / 40 * Math.PI * 2, x = this.zone.x + Math.cos(a) * ZONE_RADIUS, z = this.zone.z + Math.sin(a) * ZONE_RADIUS;
      const y = World.heightAt(x, z);
      const stick = new THREE.Mesh(post, dark); stick.position.set(x, y + .65, z);
      const cap = new THREE.Mesh(band, glow); cap.position.set(x, y + 1.2, z);
      this._zoneGroup.add(stick, cap);
    }
    this.scene.add(this._zoneGroup);
  },
  clearZone() {
    if (this._zoneGroup) { this.scene.remove(this._zoneGroup); Util.disposeGroup(this._zoneGroup); this._zoneGroup = null; }
    this.zone = null;
  },
  inZone(p) { return !!this.zone && Math.hypot(p.x - this.zone.x, p.z - this.zone.z) <= this.zone.r; },

  /* Schaden je Sekunde in der Zone; eine Maske mit Filter schützt und verbraucht ihn (nur Host/Solo) */
  zoneDamage(state, pos, dt) {
    if (!this.inZone(pos)) return 0;
    if (state.equip.head !== "gasMask") return ZONE_DAMAGE;
    if (!(state.filter > 0) && state.inventory.filterCartridge > 0) { state.inventory.filterCartridge--; state.filter = FILTER_SECONDS; }
    if (!(state.filter > 0)) return ZONE_DAMAGE;
    state.filter = Math.max(0, state.filter - dt);
    return 0;
  },
  zoneText(state) {
    if (!this.inZone(Player.pos)) return "";
    if (state.equip.head !== "gasMask") return "☣ Sperrgebiet: Atemschutzmaske nötig!";
    if (state.filter > 0 || state.inventory.filterCartridge > 0) return "☣ Sperrgebiet: Filter " + Math.ceil(state.filter || 0) + " s (+" + (state.inventory.filterCartridge || 0) + ")";
    return "☣ Sperrgebiet: kein Filter mehr!";
  },

  /* Freier Platz auf dem Boden innerhalb des Gebäudes (nicht in Möbeln oder Wänden) */
  _freeSpot(b, rand) {
    for (let i = 0; i < 14; i++) {
      const x = b.cx + (rand() - .5) * Math.max(1, b.w - 2.2), z = b.cz + (rand() - .5) * Math.max(1, b.d - 2.2);
      const y = World.heightAt(x, z);
      if (!World.colliders.some(c => x > c.minX - .3 && x < c.maxX + .3 && z > c.minZ - .3 && z < c.maxZ + .3 && c.maxY > y + .25 && c.minY < y + 1.2)) return { x, y, z };
    }
    return null;
  },

  /* ---------- Zustände ---------- */
  onZombieHit(id, typeId) {
    if (!this.enabled()) return;
    const state = this._ensurePlayer(id);
    const armor = this.armorOf(state);
    state.infection = Math.min(100, state.infection + (typeId === "brute" || typeId === "giant" ? 12 : 7) * (1 - armor));
    if (!state.bleeding && Math.random() < (typeId === "brute" || typeId === "giant" ? .45 : .18) * (1 - armor)) {
      state.bleeding = true;
      this._notify(id, "Du blutest – Verband benutzen");
    }
  },
  /* Sturz: ab hohem Aufprall bricht das Bein (ab noch höherem auch Schaden) */
  onFall(id, impact) {
    if (!this.enabled() || impact < 13) return;
    const state = this._ensurePlayer(id);
    if (!state.brokenLeg) { state.brokenLeg = true; this._notify(id, "Bein gebrochen – Schiene benutzen"); }
    const damage = Math.round((impact - 13) * 5);
    if (damage <= 0) return;
    if (id === this._localId()) Player.damage(damage, null, true);
    else NetSys.damagePlayer(id, damage, null);
  },
  _notify(id, text) {
    if (id === this._localId()) UISys.toast(text);
    else if (NetSys.isHost) NetSys._sendToPeer(id, { t: "note", text });
  },
  /* Schaden pro Sekunde durch Hunger, Durst, Blutung und Infektion */
  ailmentDamage(state) {
    return (state.thirst <= 0 ? 3 : 0) + (state.hunger <= 0 ? 1 : 0) + (state.bleeding ? 1 : 0)
      + (state.infection >= 100 ? 3 : state.infection >= 50 ? 1 : 0);
  },

  /* Satt und versorgt heilt man langsam von selbst: am Lagerfeuer oder im eigenen Bett dreimal so schnell */
  recover(id, state, pos, dt) {
    const actor = NetSys.active && id !== NetSys.peerId && NetSys._actors && NetSys._actors[id];
    const hp = id === this._localId() ? Player.hp : actor ? actor.hp : 0;
    if (hp <= 0 || hp >= 100 || state.hunger < 60 || state.thirst < 60 || state.bleeding || state.infection >= 50) { state.healT = 0; return; }
    const bed = this.bedOf(id);
    const resting = this.nearFire(pos) || (bed && Math.hypot(bed.x - pos.x, bed.z - pos.z) < 3);
    state.healT = (state.healT || 0) + dt * (resting ? 3 : 1);
    if (state.healT < 3) return;
    state.healT = 0;
    state.hp = Math.min(100, hp + 1);
    this.setHp(id, state.hp);
    if (id === this._localId()) UISys.updateHud();
  },

  /* ---------- Schwimmen: die Kraft reicht eine Weile, danach ertrinkt man ---------- */
  swimLeft(state, seconds) { return 40 * (1 + .25 * this.skill(state, "endurance")) - seconds; },
  swimDamage(state, pos, dt) {
    state.swimT = World.swimming(pos) ? (state.swimT || 0) + dt : Math.max(0, (state.swimT || 0) - dt * 4);
    return this.swimLeft(state, state.swimT) < 0 ? 6 : 0;
  },

  /* ---------- Tod ---------- */
  onDeath(id, pos) {
    if (!this.enabled() || (NetSys.active && !NetSys.isHost)) return;
    const state = this._ensurePlayer(id);
    const items = {};
    for (const k in state.inventory) if (state.inventory[k] > 0) items[k] = state.inventory[k];
    for (const slot in state.equip) if (state.equip[slot]) items[state.equip[slot]] = (items[state.equip[slot]] || 0) + 1;
    const grave = pos && this.dropBag(pos.x, pos.z, items);
    if (grave) Object.assign(grave, { owner: this._ownerKey(id), ttl: 1800 });   // Karte und Kompass; 30 Minuten Zeit

    for (const k in state.inventory) state.inventory[k] = 0;
    for (const slot in state.equip) state.equip[slot] = null;
    Object.assign(state, { alive: 0, bleeding: false, brokenLeg: false, infection: 0, hunger: 100, thirst: 100, stamina: 100, filter: 0 });
    if (id === this._localId()) state.died = true;
    this._broadcastState();
    this._savePersistentState();
  },
  /* Bett des Spielers, falls er eines gebaut hat */
  bedOf(id) {
    return this.structures.filter(s => s.type === "bed" && s.owner === this._ownerKey(id)).pop() || null;
  },
  /* Bett als Neustartpunkt – nicht, wenn es im Sperrgebiet steht (die Maske bleibt am Todesort) */
  spawnBed(id) {
    const bed = this.bedOf(id);
    return bed && !this.inZone(bed) ? bed : null;
  },
  _ownerKey(id) {
    if (!NetSys.active) return "host";
    if (id === NetSys.peerId) {                    // der Gast erfährt seinen Schlüssel vom Host
      if (NetSys.isHost) return "host";
      const me = this.players[id];
      return (me && me.ownerKey) || "";
    }
    const profile = this.profiles[this.guestKeys[id]];
    return profile ? profile.pub : String(id);
  },
  /* Einzelspieler-Neustart nach dem Tod: am Bett, sonst irgendwo auf der Karte */
  applyRespawn() {
    const state = this.localState();
    if (!state.died || (NetSys.active && !NetSys.isHost)) return;
    state.died = false;
    const bed = this.spawnBed(this._localId());
    const point = bed || World.randomSpawnFar(Player.pos.x, Player.pos.z, 60, true);
    const x = point.x, z = point.z + (bed ? 1.4 : 0);
    Player.pos.set(x, World.heightAt(x, z), z);
    Game.camera.position.set(x, Player.pos.y + Player.EYE, z);
  },

  /* ---------- Versorgungsabwürfe: gut gefüllte Kiste an zufälliger Stelle, weithin sichtbar ---------- */
  _airTimer: 180, _airCount: 0,
  updateAirdrop(dt) {
    if (NetSys.active && NetSys.matchMode !== "coop") return;
    if ((this._airTimer -= dt) > 0) return;
    this._airTimer = 420;
    this.airdrop();
  },
  airSpot() {
    for (let i = 0; i < 40; i++) {
      const p = World.randomSpawnFar(Player.pos.x, Player.pos.z, 60);
      const y = World.heightAt(p.x, p.z);
      if (World.inSafeZone(p.x, p.z) || Math.hypot(p.x - Player.pos.x, p.z - Player.pos.z) > 260) continue;
      if (World.colliders.some(c => p.x > c.minX - .6 && p.x < c.maxX + .6 && p.z > c.minZ - .6 && p.z < c.maxZ + .6 && c.maxY > y + .25 && c.minY < y + 3)) continue;
      return { x: p.x, z: p.z };
    }
    return null;
  },
  airdrop() {
    const at = this.airSpot();
    if (!at) { this._airTimer = 20; return null; }
    for (const old of this.bags.filter(b => b.id.startsWith("air-"))) this._removeBag(old);
    const prizes = ["w_rifle", "w_sniper", "w_smg", "w_dmr", "w_lmg", "vest", "packLarge"];
    const items = { ammo_rifle: 30, ammo_heavy: 8, medkit: 1, antibiotics: 1, cannedFood: 2, water: 2 };
    items[prizes[Math.floor(Math.random() * prizes.length)]] = 1;
    const bag = this.dropBag(at.x, at.z, items, "air-" + (++this._airCount) + "-" + Math.floor(Math.random() * 1e6));
    const text = "Versorgungsabwurf! Gelbes Zeichen auf der Karte";
    for (const id of new Set([this._localId(), ...Object.keys(this.players)])) this._notify(id, text);
    AudioSys.alert();
    this._broadcastState();                       // Gäste sehen Kiste und Rauch sofort
    this._savePersistentState();
    return bag;
  },

  /* ---------- Leuchtsignal: lockt drei Wellen an; wer sie übersteht, findet dort Beute ---------- */
  beacon: null,
  BEACON_WAVES: [["infected", "infected", "infected", "runner"], ["infected", "infected", "runner", "runner", "sporer"], ["brute", "brute", "runner", "runner", "tuber", "infected"]],
  beaconRefusal(pos) {
    if (NetSys.active && NetSys.matchMode !== "coop") return "Hier nicht";
    if (this.beacon) return "Es brennt schon ein Leuchtsignal";
    if (!pos || World.inSafeZone(pos.x, pos.z)) return "Nicht so nah am Lager";
    if (World.swimming(pos)) return "Im Wasser zündet nichts";
    return "";
  },
  lightBeacon(pos) {
    this.beacon = { x: pos.x, z: pos.z, wave: 0, t: 4, age: 0, spawned: [] };
    this.showBeacon(this.beacon);
    this._tellAll("Leuchtsignal gezündet – haltet drei Wellen lang aus!");
    this._broadcastState();
  },
  updateBeacon(dt) {
    const b = this.beacon;
    if (!b) return;
    b.age += dt; b.t -= dt;
    const near = this.hordeTargets().filter(p => Math.hypot(p.x - b.x, p.z - b.z) < 80);
    if (!near.length || b.age > 240) return this._endBeacon(false);
    const alive = b.spawned.filter(e => e.hp > 0 && e.state !== "dying" && EnemySys.enemies.includes(e));
    if (alive.length && b.t > 0) return;
    if (b.wave >= this.BEACON_WAVES.length) { if (!alive.length) this._endBeacon(true); return; }
    if (b.t > 0 && b.wave === 0) return;                  // kurz Zeit, sich aufzustellen
    const from = Math.random() * Math.PI * 2;
    this.BEACON_WAVES[b.wave].forEach((type, i) => {
      const a = from + i * .22, r = 26 + (i % 3) * 3;
      const e = EnemySys.spawn(type, { x: b.x + Math.cos(a) * r, z: b.z + Math.sin(a) * r });
      if (!e) return;
      e.alerted = true; e.lastSeen = { x: b.x, z: b.z };
      b.spawned.push(e);
    });
    b.wave++; b.t = 45;                                   // nächste Welle, wenn alle fallen – spätestens dann
    this._tellAll("Welle " + b.wave + " von " + this.BEACON_WAVES.length);
    AudioSys.alert();
  },
  _endBeacon(won) {
    const b = this.beacon;
    this.beacon = null;
    this.showBeacon(null);
    if (won) {
      const prizes = ["w_rifle", "w_sniper", "w_dmr", "w_lmg", "vest", "nightVision", "packLarge"];
      const items = { ammo_rifle: 30, ammo_heavy: 10, medkit: 2, grenade: 2 };
      items[prizes[Math.floor(Math.random() * prizes.length)]] = 1;
      this.dropBag(b.x, b.z, items, "beacon-" + Math.floor(Math.random() * 1e9));
    }
    this._tellAll(won ? "Überstanden! Die Beute liegt beim Leuchtsignal" : "Das Leuchtsignal ist erloschen");
    this._broadcastState();
    this._savePersistentState();
  },
  _tellAll(text) { for (const id of new Set([this._localId(), ...Object.keys(this.players)])) this._notify(id, text); },
  /* roter Lichtstrahl, von weitem zu sehen (auch beim Gast) */
  showBeacon(at) {
    if (this._beaconMesh && (!at || this._beaconKey !== at.x + ":" + at.z)) {
      if (this._beaconMesh.parent) this._beaconMesh.parent.remove(this._beaconMesh);
      Util.disposeGroup(this._beaconMesh);
      this._beaconMesh = null;
    }
    if (!at || this._beaconMesh || !this.scene) return;
    const group = new THREE.Group();
    const flare = new THREE.Mesh(new THREE.CylinderGeometry(.09, .09, .5, 8), new THREE.MeshBasicMaterial({ color: 0xff3b24 }));
    flare.position.y = .25;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(.35, .9, 45, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff4a30, transparent: true, opacity: .3, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 22.5;
    group.add(flare, beam);
    group.position.set(at.x, World.heightAt(at.x, at.z), at.z);
    this.scene.add(group);
    this._beaconMesh = group; this._beaconKey = at.x + ":" + at.z;
  },

  /* ---------- Zombies ---------- */
  hordeTargets() {
    const list = Game.state.dead ? [] : [Player.pos];
    if (NetSys.active && NetSys.isHost) for (const id in NetSys._actors) if (NetSys._actors[id].hp > 0) list.push(NetSys._actors[id]);
    return list.filter(p => !World.inSafeZone(p.x, p.z));
  },
  updateHordes(dt) {
    if ((World.nightLevel || 0) < .6 || (NetSys.active && NetSys.matchMode !== "coop")) { this._hordeTimer = 45; return; }
    this._hordeTimer -= dt;
    if (this._hordeTimer > 0) return;
    this._hordeTimer = World.fullMoon() ? 40 : 100;
    /* jede Horde sucht sich jemanden aus, der gerade nicht im sicheren Lager ist */
    const targets = this.hordeTargets();
    const prey = targets[Math.floor(Math.random() * targets.length)];
    if (!prey) return;
    /* nur was beim Ziel steht zählt – die Umgebung der anderen Spieler hält keine Horde auf */
    const near = EnemySys.enemies.filter(e => Math.hypot(e.group.position.x - prey.x, e.group.position.z - prey.z) <= 150).length;
    if (near > (World.fullMoon() ? 26 : 18) || EnemySys.enemies.length > 48) return;
    let at = null;                                        // nicht im Flutlicht
    for (let i = 0; i < 8 && !at; i++) {
      const p = World.randomSpawnFar(prey.x, prey.z, 30);
      if (!this.litAt(p)) at = p;
    }
    if (!at) return;
    for (let i = 0; i < 6; i++) {
      const e = EnemySys.spawn(i === 0 ? "brute" : i < 3 ? "runner" : "infected", { x: at.x + (i % 3) * 1.5, z: at.z + Math.floor(i / 3) * 1.5 });
      e.alerted = true;
      e.lastSeen = { x: prey.x, z: prey.z };
    }
    /* bei Vollmond führt einmal je Nacht ein Hüne die Horde an */
    let boss = false;
    if (World.fullMoon() && this._giantDay !== World.day) {
      this._giantDay = World.day;
      const g = EnemySys.spawn("giant", { x: at.x - 2, z: at.z - 2 });
      g.alerted = true; g.lastSeen = { x: prey.x, z: prey.z };
      boss = true;
    }
    const text = boss ? "Ein Hüne führt die Horde an!" : "Eine Horde nähert sich!";
    for (const id of new Set([this._localId(), ...Object.keys(this.players)])) this._notify(id, text);
    AudioSys.alert();
  },
});
