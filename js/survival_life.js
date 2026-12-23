"use strict";

/* Survival-Leben: Wild, Lagerfeuer, Beete und Fertigkeiten (nach survival_world.js laden). */

const SKILLS = {
  strength: { name: "Stärke", text: "+15 % Nahkampf, +3 kg" },
  endurance: { name: "Ausdauer", text: "Sprinten kostet 15 % weniger" },
  gathering: { name: "Sammeln", text: "+1 Ertrag beim Abbauen und Ernten" },
};
const SKILL_MAX = 3;
const GROW_SECONDS = 150;

Object.assign(SurvivalSys, {
  _animalTimer: 5,

  /* ---------- Fertigkeiten (mit Erfahrung bezahlt) ---------- */
  skill(state, id) { return (state && state.skills && state.skills[id]) || 0; },
  skillCost(level) { return 30 * (level + 1); },
  learnSkill(id, skill) {
    const state = this._ensurePlayer(id), level = this.skill(state, skill);
    if (!SKILLS[skill]) return "";
    if (level >= SKILL_MAX) return "!Schon voll ausgebildet";
    if ((state.xp || 0) < this.skillCost(level)) return "!Zu wenig Erfahrung";
    state.xp -= this.skillCost(level);
    state.skills = Object.assign({}, state.skills, { [skill]: level + 1 });
    return SKILLS[skill].name + " Stufe " + (level + 1);
  },
  meleeBonus(id) { return this.enabled() ? 1 + .15 * this.skill(this._ensurePlayer(id), "strength") : 1; },

  /* ---------- Beete ---------- */
  usePlot(id, plot) {
    const state = this._ensurePlayer(id);
    if (!plot.plantedAt) {
      if (!(state.inventory.seeds > 0)) return "!Du brauchst Saatgut";
      state.inventory.seeds--;
      plot.plantedAt = Date.now();
      this._growLook(plot);
      return "Gepflanzt";
    }
    if (!this.plotRipe(plot)) return "!Noch nicht reif";
    const amount = 2 + this.skill(state, "gathering");
    if (!this.canCarry(state.inventory, "carrot", amount, state)) return "!Inventar voll";
    this.give(state, "carrot", amount);
    if (this.canCarry(state.inventory, "seeds", 1, state)) this.give(state, "seeds", 1);
    this.addXp(state, 6);
    plot.plantedAt = 0;
    this._growLook(plot);
    return "Geerntet: Möhren +" + amount;
  },
  /* ---------- Erste Schritte: das nächste sinnvolle Ziel ---------- */
  nextGoal(state) {
    const touch = typeof touchOn === "function" && touchOn();        // ohne Tastatur keine Tastennamen
    const text = this._goalText(state);
    return touch ? text.replace(/ \((I|M|J)\)/g, "") : text;
  },
  _goalText(state) {
    const inv = state.inventory, built = type => this.structures.some(s => s.type === type);
    const need = cost => Object.keys(cost).map(k => (ITEM_DEFS[k].name) + " " + Math.min(inv[k] || 0, cost[k]) + "/" + cost[k]).join(", ");
    const recipe = id => RECIPES.find(r => r.id === id).needs;
    if (!state.equip.backpack) return inv.packSmall || inv.packLarge ? "Lege den Rucksack an (I)" : "Baue einen Tagesrucksack (I): " + need(recipe("packSmall"));
    if (!inv.axe) return "Baue eine Axt (I): " + need(recipe("axe"));
    if (!built("campfire")) return "Baue ein Lagerfeuer (I): " + need(SURVIVAL_STRUCTURE_DEFS.campfire.cost);
    if (!built("bench")) return "Baue eine Werkbank (" + (touchOn() ? "TASCHE" : "I") + "): Holz " + Math.min(inv.wood || 0, 6) + "/6, Metallteile " + Math.min(inv.scrap || 0, 2) + "/2";
    if (!built("bed")) return "Baue ein Bett (I), dort startest du neu: " + need(SURVIVAL_STRUCTURE_DEFS.bed.cost);
    if (!state.orders && !state.quest) return "Hol dir beim Händler einen Auftrag (J)";
    return "";
  },

  /* ---------- Angeln: F wirft aus, nach ein paar Sekunden F holt ein ---------- */
  canFish(id, pos) { return (this._ensurePlayer(id).inventory.fishingRod || 0) > 0 && World.nearWater(pos.x, pos.z, 3.5); },
  fish(id, pos) {
    const state = this._ensurePlayer(id), casts = this._casts || (this._casts = {}), now = Date.now(), c = casts[id];
    if (!c || Math.hypot(c.x - pos.x, c.z - pos.z) > 2 || now - c.at > 30000) {
      casts[id] = { x: pos.x, z: pos.z, at: now, wait: 4000 + Math.random() * 5000 };
      return "Angel ausgeworfen … gleich nochmal F";
    }
    if (now - c.at < c.wait) return "Noch zupft nichts";
    delete casts[id];
    if (Math.random() < .25) return "Der Fisch ist entwischt";
    if (!this.canCarry(state.inventory, "rawFish", 1, state)) return "!Inventar voll";
    this.give(state, "rawFish", 1);
    this.addXp(state, 3);
    return "Fisch gefangen";
  },

  /* ---------- Regensammler: alle 90 s eine Ration, höchstens 5 ---------- */
  collected(tank) { return Util.clamp(Math.floor((Date.now() - (tank.plantedAt || Date.now())) / 90000), 0, 5); },
  useCollector(id, tank) {
    const state = this._ensurePlayer(id), full = this.collected(tank);
    if (!full) return "!Noch kein Wasser im Sammler";
    let n = full;
    while (n > 0 && !this.canCarry(state.inventory, "water", n, state)) n--;
    if (!n) return "!Inventar voll";
    this.give(state, "water", n);
    tank.plantedAt = Date.now() - (full - n) * 90000;
    return "Trinkwasser +" + n;
  },

  /* ---------- Basisverteidigung ---------- */
  /* Holz bessert jedes Bauteil aus */
  repairStructure(id) {
    const state = this._ensurePlayer(id), pos = this._positionFor(id);
    const s = pos && this.damagedNear(pos);
    if (!s) return "";
    if (!(state.inventory.wood >= 1)) return "!Zum Reparieren fehlt Holz";
    state.inventory.wood--;
    s.hp = Math.min(100, s.hp + 35);
    this._updateStructureLook(s);
    return (SURVIVAL_STRUCTURE_DEFS[s.type].name || "Bauteil") + " repariert (" + Math.round(s.hp) + " %)";
  },
  damagedNear(pos) {
    let best = null, bd = 16;
    for (const s of this.structures) {
      const d = (s.x - pos.x) ** 2 + (s.z - pos.z) ** 2;
      if (s.hp < 100 && d < bd) { best = s; bd = d; }
    }
    return best;
  },
  /* Ein verfolgender Infizierter schlägt ein, was ihm den Weg versperrt */
  zombieStructure(enemy, goal, dt) {
    enemy.structCd = Math.max(0, (enemy.structCd || 0) - dt);
    if (enemy.structCd > 0 || !this.structures.length || !this.enabled()) return false;
    const p = enemy.group.position, gx = goal.x - p.x, gz = goal.z - p.z, gd = Math.hypot(gx, gz) || 1;
    for (const s of this.structures) {
      if (s.opened || s.type === "foundation" || s.type === "roof" || SURVIVAL_STRUCTURE_DEFS[s.type].walkable
          || Math.abs(s.x - p.x) > 6 || Math.abs(s.z - p.z) > 6) continue;
      for (const c of s.colliders) {
        const dx = Util.clamp(p.x, c.minX, c.maxX) - p.x, dz = Util.clamp(p.z, c.minZ, c.maxZ) - p.z, d = Math.hypot(dx, dz);
        if (d > 1.1 || c.minY > p.y + 1.6 || c.maxY < p.y + .2 || (d > .05 && (dx * gx + dz * gz) / (d * gd) < .3)) continue;
        enemy.structCd = 1.3;
        this.damageStructure(s, enemy.def.dmg);
        return true;
      }
    }
    return false;
  },
  updateTraps(dt) {
    if (NetSys.active && !NetSys.isHost) return;
    const traps = this.structures.filter(s => s.type === "spikes");
    for (const e of EnemySys.enemies) {
      e.spikeCd = Math.max(0, (e.spikeCd || 0) - dt);
      if (e.spikeCd > 0 || e.state === "dying") continue;
      const p = e.group.position, trap = traps.find(t => Math.abs(t.x - p.x) < 1.1 && Math.abs(t.z - p.z) < 1.1 && Math.abs(t.y - p.y) < 1);
      if (!trap) continue;
      e.spikeCd = .8;
      EnemySys.applyHit(e, 25, p.clone().setY(p.y + .4), false);
      this.damageStructure(trap, 4);
      if (!this.structures.includes(trap)) traps.splice(traps.indexOf(trap), 1);
    }
  },

  plotRipe(plot) { return !!plot.plantedAt && Date.now() - plot.plantedAt >= GROW_SECONDS * 1000; },
  _growLook(plot) {
    if (plot.crop) { plot.group.remove(plot.crop); Util.disposeGroup(plot.crop); plot.crop = null; }
    plot.ripeLook = this.plotRipe(plot);
    if (!plot.plantedAt) return;
    const grown = plot.ripeLook;
    plot.crop = new THREE.Group();
    const leaf = new THREE.MeshStandardMaterial({ color: grown ? 0x6fae45 : 0x4f7a3a, roughness: 1 });
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(new THREE.ConeGeometry(.1, grown ? .45 : .18, 5), leaf);
      m.position.set((i % 3 - 1) * .5, .3, (Math.floor(i / 3) - 1) * .5);
      plot.crop.add(m);
    }
    plot.group.add(plot.crop);
  },

  /* ---------- Wild ---------- */
  updateLife(dt) {
    for (const s of this.structures) if (s.type === "plot" && s.plantedAt && this.plotRipe(s) !== s.ripeLook) this._growLook(s);
    if (NetSys.active && NetSys.matchMode !== "coop") return;
    this._animalTimer -= dt;
    if (this._animalTimer > 0) return;
    this._animalTimer = 20;
    if (EnemySys.enemies.filter(e => e.def.passive).length >= 5) return;
    const at = World.randomSpawnFar(Player.pos.x, Player.pos.z, 50);
    if (!World.inSafeZone(at.x, at.z)) EnemySys.spawn(Math.random() < .6 ? "deer" : "boar", at);
  },
  /* Erlegtes Tier hinterlässt Fleisch und Fell; Abschüsse geben Erfahrung */
  onCreatureDeath(enemy, source) {
    if (!this.enabled()) return;
    const id = source === "local" || source === NetSys.peerId ? this._localId() : source;
    this.addXp(this._ensurePlayer(id), enemy.def.passive ? 8 : 10);
    if (enemy.def.passive) this.dropBag(enemy.group.position.x, enemy.group.position.z, enemy.def.drops);
    this._broadcastState();
  },
});
