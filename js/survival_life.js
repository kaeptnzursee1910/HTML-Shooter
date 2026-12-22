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
