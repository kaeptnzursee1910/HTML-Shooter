"use strict";

/* Survival-Welt: Beute in Gebäuden (je nach Gebäudetyp), Zustände (Blutung,
   Beinbruch, Infektion), Tod und Wiederbelebung, Nachthorden.
   Ergänzt SurvivalSys (nach survival.js und inventory.js laden). */

/* [Gegenstand, Gewicht, min, max] */
const BUILDING_TYPES = [
  { id: "home", name: "Wohnhaus", share: 34, loot: [["cloth", 3, 1, 3], ["cannedFood", 2, 1, 2], ["water", 2, 1, 2], ["berries", 1, 1, 3], ["wood", 1, 1, 3], ["bandage", 1, 1, 1], ["knife", .5, 1, 1], ["cap", .5, 1, 1], ["jacket", .5, 1, 1], ["cargoPants", .5, 1, 1], ["packSmall", .5, 1, 1]] },
  { id: "grocery", name: "Lebensmittelladen", share: 18, loot: [["cannedFood", 4, 1, 3], ["water", 4, 1, 3], ["berries", 2, 2, 4], ["seeds", 1, 1, 3]] },
  { id: "clinic", name: "Praxis", share: 12, loot: [["bandage", 4, 1, 3], ["medkit", 1, 1, 1], ["antibiotics", 2, 1, 2], ["splint", 1, 1, 1], ["water", 1, 1, 2]] },
  { id: "industrial", name: "Werkstatt", share: 18, loot: [["scrap", 4, 2, 5], ["wood", 2, 2, 4], ["fuelCan", 1, 1, 1], ["axe", .7, 1, 1], ["pickaxe", .7, 1, 1], ["cloth", 1, 1, 2]] },
  { id: "police", name: "Polizeiwache", share: 10, loot: [["ammo_light", 3, 8, 24], ["w_pistol", 1.2, 1, 1], ["w_magnum", .6, 1, 1], ["ammo_shell", 2, 4, 10], ["w_shotgun", .6, 1, 1], ["vest", .5, 1, 1], ["helmet", .5, 1, 1], ["medkit", .3, 1, 1]] },
  { id: "military", name: "Militärposten", share: 8, loot: [["ammo_rifle", 3, 10, 30], ["ammo_heavy", 1, 3, 8], ["ammo_light", 1, 10, 30], ["w_smg", .8, 1, 1], ["w_rifle", .8, 1, 1], ["w_sniper", .3, 1, 1], ["w_dmr", .5, 1, 1], ["w_lmg", .3, 1, 1], ["vest", .6, 1, 1], ["helmet", .6, 1, 1], ["packLarge", .4, 1, 1]] },
];
const MAX_LOOT_BUILDINGS = 70;

Object.assign(SurvivalSys, {
  _hordeTimer: 45,

  /* Aus Kartenseed: alle Mitspieler erzeugen dieselbe Beute */
  createBuildingLoot() {
    let seed = (World.generationSeed % 2147483646) + 7;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const list = World.buildings, step = Math.max(1, list.length / MAX_LOOT_BUILDINGS);
    const total = BUILDING_TYPES.reduce((a, t) => a + t.share, 0);
    let index = 0;
    for (let f = 0; f < list.length; f += step) {
      const b = list[Math.floor(f)];
      let r = rand() * total;
      const type = BUILDING_TYPES.find(t => (r -= t.share) < 0) || BUILDING_TYPES[0];
      const weight = type.loot.reduce((a, e) => a + e[1], 0);
      for (let n = 0; n < 2; n++) {
        const spot = this._freeSpot(b, rand);
        if (!spot) continue;
        let pick = rand() * weight;
        const [kind, , min, max] = type.loot.find(e => (pick -= e[1]) < 0) || type.loot[0];
        const amount = min + Math.floor(rand() * (max - min + 1));
        const group = this._buildLoot(kind);
        group.position.set(spot.x, spot.y + .2, spot.z);
        group.scale.setScalar(.7);
        this.scene.add(group);
        this.loot.push({ id: "b-" + index++, kind, amount, source: type.name, building: type.id, x: spot.x, y: spot.y, z: spot.z, group, active: true, respawn: 0 });
      }
    }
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
    state.infection = Math.min(100, state.infection + (typeId === "brute" ? 12 : 7) * (1 - armor));
    if (!state.bleeding && Math.random() < (typeId === "brute" ? .45 : .18) * (1 - armor)) {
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

  /* ---------- Tod ---------- */
  onDeath(id, pos) {
    if (!this.enabled() || (NetSys.active && !NetSys.isHost)) return;
    const state = this._ensurePlayer(id);
    const items = {};
    for (const k in state.inventory) if (state.inventory[k] > 0) items[k] = state.inventory[k];
    for (const slot in state.equip) if (state.equip[slot]) items[state.equip[slot]] = (items[state.equip[slot]] || 0) + 1;
    if (pos) this.dropBag(pos.x, pos.z, items);
    for (const k in state.inventory) state.inventory[k] = 0;
    for (const slot in state.equip) state.equip[slot] = null;
    Object.assign(state, { bleeding: false, brokenLeg: false, infection: 0, hunger: 100, thirst: 100, stamina: 100 });
    if (id === this._localId()) state.died = true;
    this._broadcastState();
    this._savePersistentState();
  },
  /* Bett des Spielers, falls er eines gebaut hat */
  bedOf(id) {
    return this.structures.filter(s => s.type === "bed" && s.owner === this._ownerKey(id)).pop() || null;
  },
  _ownerKey(id) {
    if (!NetSys.active || id === NetSys.peerId) return "host";
    const profile = this.profiles[this.guestKeys[id]];
    return profile ? profile.pub : String(id);
  },
  /* Einzelspieler-Neustart nach dem Tod: am Bett, sonst irgendwo auf der Karte */
  applyRespawn() {
    const state = this.localState();
    if (!state.died || (NetSys.active && !NetSys.isHost)) return;
    state.died = false;
    const bed = this.bedOf(this._localId());
    const point = bed || World.randomSpawnFar(Player.pos.x, Player.pos.z, 60);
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

  /* ---------- Zombies ---------- */
  updateHordes(dt) {
    if ((World.nightLevel || 0) < .6 || (NetSys.active && NetSys.matchMode !== "coop")) { this._hordeTimer = 45; return; }
    this._hordeTimer -= dt;
    if (this._hordeTimer > 0) return;
    this._hordeTimer = 100;
    const at = World.randomSpawnFar(Player.pos.x, Player.pos.z, 30);
    if (World.inSafeZone(Player.pos.x, Player.pos.z) || EnemySys.enemies.length > 18) return;
    for (let i = 0; i < 6; i++) {
      const e = EnemySys.spawn(i === 0 ? "brute" : i < 3 ? "runner" : "infected", { x: at.x + (i % 3) * 1.5, z: at.z + Math.floor(i / 3) * 1.5 });
      e.alerted = true;
      e.lastSeen = { x: Player.pos.x, z: Player.pos.z };
    }
    UISys.toast("Eine Horde nähert sich!");
    AudioSys.alert();
  },
});
