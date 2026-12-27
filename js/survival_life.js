"use strict";

const POWER_RADIUS = 14, LIGHT_RADIUS = 40, FUEL_SECONDS = 240, TURRET_RANGE = 16, TURRET_DAMAGE = 16, TURRET_MAX = 120;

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
      /* geduckt kommt die Kartoffel in die Erde, sonst Möhrensaat; fehlt das eine, nimmt man das andere */
      const actor = NetSys.active && id !== NetSys.peerId && NetSys._actors && NetSys._actors[id];
      const potato = state.inventory.potato > 0 && ((actor ? actor.crouch : Player.crouching) || !(state.inventory.seeds > 0));
      if (!potato && !(state.inventory.seeds > 0)) return "!Du brauchst Saatgut oder eine Kartoffel";
      state.inventory[potato ? "potato" : "seeds"]--;
      plot.veg = potato ? "potato" : "";
      plot.plantedAt = Date.now();
      this._growLook(plot);
      return potato ? "Kartoffel gepflanzt" : "Möhren gepflanzt";
    }
    if (!this.plotRipe(plot)) return "!Noch nicht reif";
    const potato = plot.veg === "potato", crop = potato ? "potato" : "carrot";
    const amount = (potato ? 3 : 2) + this.skill(state, "gathering");     // eine Kartoffel dient gleich wieder als Saat
    if (!this.canCarry(state.inventory, crop, amount, state)) return "!Inventar voll";
    this.give(state, crop, amount);
    if (!potato && this.canCarry(state.inventory, "seeds", 1, state)) this.give(state, "seeds", 1);
    this.addXp(state, 6);
    plot.plantedAt = 0;
    this._growLook(plot);
    return "Geerntet: " + (potato ? "Kartoffeln +" : "Möhren +") + amount;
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

  /* Fluss, Teich oder Meer: eine Flasche trübes Wasser – roh macht es krank, am Lagerfeuer abkochen */
  scoopWater(id) {
    const state = this._ensurePlayer(id);
    if (!this.canCarry(state.inventory, "riverWater", 1, state)) return "!Inventar voll";
    this.give(state, "riverWater", 1);
    return "Trübes Wasser geschöpft – am Lagerfeuer abkochen";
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

  /* ---------- Basistechnik: Erzeuger mit Treibstoff speist Lampe und Selbstschussanlage in der Nähe ---------- */
  powered(s) {
    return this.structures.some(g => g.type === "generator" && g.storage.fuelCan > 0 && Math.hypot(g.x - s.x, g.z - s.z) <= POWER_RADIUS);
  },
  /* Ein echtes Licht wandert zum nächsten brennenden Flutlicht (feste Anzahl Lichter, sonst neue Shader) */
  /* Scheinwerfer: nachts leuchtet das nächste besetzte Fahrzeug (ein festes Licht, wie beim Flutlicht) */
  updateHeadlights() {
    if (!this._headlight) {
      this._headlight = new THREE.SpotLight(0xfff0c8, 0, 55, .55, .5, 1.1);
      this._headTarget = this._headlight.target;
    }
    if (this._headlight.parent !== this.scene) this.scene.add(this._headlight, this._headTarget);
    let best = null, bd = 120 * 120;
    if (this.enabled() && (World.nightLevel || 0) > .4) for (const v of VehicleSys.vehicles) {
      if (!v.driverId && VehicleSys.driving !== v || v.disabled) continue;
      const d = (v.x - Player.pos.x) ** 2 + (v.z - Player.pos.z) ** 2;
      if (d < bd) { bd = d; best = v; }
    }
    this._headlight.intensity = best ? 3.2 * World.nightLevel : 0;
    if (!best) return;
    const fx = -Math.sin(best.yaw), fz = -Math.cos(best.yaw), y = best.group.position.y;
    this._headlight.position.set(best.x + fx * 2, y + 1.1, best.z + fz * 2);
    this._headTarget.position.set(best.x + fx * 20, y, best.z + fz * 20);
  },
  /* Hupe: nur der Fahrer; alle hören sie, Infizierte auch – und kommen */
  honk(id) {
    const own = id === this._localId();
    const v = own && VehicleSys.driving || VehicleSys.vehicles.find(v => v.driverId === id);
    if (!v || v.disabled) return false;
    const now = performance.now();
    this._honkAt = this._honkAt || {};
    if (now - (this._honkAt[id] || -1e9) < 1500) return false;
    this._honkAt[id] = now;
    const at = { x: v.x, y: 1, z: v.z };
    EnemySys.hear(at, 90);
    AudioSys.horn(at);
    if (NetSys.active && NetSys.isHost) for (const g of NetSys._guests) if (g.pid) NetSys._sendToPeer(g.pid, { t: "horn", x: v.x, z: v.z });
    return true;
  },
  /* Zapfsäulen am Rasthof: dort füllt man leere Kanister wieder auf */
  nearPump(pos) {
    const p = World.places.find(q => q.id === "fuel");
    return !!p && Math.hypot(pos.x - p.x, pos.z - (p.z + 6)) < 7;
  },
  fillCan(id) {
    const inv = this._ensurePlayer(id).inventory;
    if (!(inv.emptyCan > 0)) return "!Du hast keinen leeren Kanister";
    inv.emptyCan--;
    inv.fuelCan = (inv.fuelCan || 0) + 1;
    return "Kanister an der Zapfsäule gefüllt";
  },
  updateLamp() {
    if (!this.scene) return;
    /* auch unsichtbare Lichter kosten in jedem Bild: auf Karten ohne Survival gehören sie nicht in die Szene */
    if (!this.enabled()) {
      for (const light of [this._lampLight, this._headlight, this._headTarget]) if (light && light.parent) light.parent.remove(light);
      return;
    }
    this.updateHeadlights();
    if (!this._lampLight) this._lampLight = new THREE.PointLight(0xfff1b0, 0, 26, 1.2);
    if (this._lampLight.parent !== this.scene) this.scene.add(this._lampLight);
    let best = null, bd = 90 * 90;
    if (this.enabled()) for (const s of this.structures) {
      if (s.type !== "lamp" || !this.powered(s)) continue;
      const d = (s.x - Player.pos.x) ** 2 + (s.z - Player.pos.z) ** 2;
      if (d < bd) { bd = d; best = s; }
    }
    this._lampLight.intensity = best ? 2.4 * (.25 + .75 * (World.nightLevel || 0)) : 0;
    if (best) this._lampLight.position.set(best.x, best.y + 3, best.z);
  },
  /* Im Umkreis eines brennenden Flutlichts erscheinen keine Infizierten und formieren sich keine Horden */
  litAt(pos) {
    return this.structures.some(s => s.type === "lamp" && Math.hypot(s.x - pos.x, s.z - pos.z) <= LIGHT_RADIUS && this.powered(s));
  },
  useGenerator(id, gen) {
    const state = this._ensurePlayer(id), have = gen.storage.fuelCan || 0;
    if (have >= 5) return "!Der Tank ist voll (5 Kanister)";
    if (!(state.inventory.fuelCan > 0)) return "!Du hast keinen Treibstoff (" + have + "/5 im Tank)";
    state.inventory.fuelCan--;
    state.inventory.emptyCan = (state.inventory.emptyCan || 0) + 1;
    gen.storage.fuelCan = have + 1;
    this._baseLook(gen);
    return "Treibstoff im Erzeuger: " + gen.storage.fuelCan + "/5";
  },
  useTurret(id, turret) {
    const state = this._ensurePlayer(id), have = turret.storage.ammo_rifle || 0;
    const n = Math.min(30, state.inventory.ammo_rifle || 0, TURRET_MAX - have);
    if (n <= 0) return have >= TURRET_MAX ? "!Die Anlage ist voll" : "!Du hast keine Sturmgewehrmunition (" + have + " geladen)";
    state.inventory.ammo_rifle -= n;
    turret.storage.ammo_rifle = have + n;
    return "Geladen: " + turret.storage.ammo_rifle + "/" + TURRET_MAX + (this.powered(turret) ? "" : " – kein Strom");
  },
  updateBase(dt) {
    let changed = false;
    for (const s of this.structures) {
      if (s.type === "generator") {                       // verbraucht nur, wenn etwas angeschlossen ist
        if (!(s.storage.fuelCan > 0) || !this.structures.some(o => (o.type === "lamp" || o.type === "turret") && Math.hypot(o.x - s.x, o.z - s.z) <= POWER_RADIUS)) continue;
        s.burn = (s.burn || 0) + dt;
        if (s.burn >= FUEL_SECONDS) { s.burn = 0; s.storage.fuelCan--; this._baseLook(s); changed = true; }
      } else if (s.type === "turret") {
        s.cool = Math.max(0, (s.cool || 0) - dt);
        if (s.cool > 0 || !(s.storage.ammo_rifle > 0) || !this.powered(s)) continue;
        const muzzle = new THREE.Vector3(s.x, s.y + 1.1, s.z), target = this._turretTarget(s, muzzle);
        if (!target) { s.cool = .25; continue; }
        s.cool = .6;
        s.storage.ammo_rifle--;
        const dir = target.clone().sub(muzzle).normalize();
        s.head && (s.head.rotation.y = Math.atan2(-dir.x, -dir.z) - s.yaw);
        const enemy = s.aim;
        EnemySys.applyHit(enemy, TURRET_DAMAGE, target, false, "turret");
        Effects.tracer(muzzle.clone().addScaledVector(dir, .5), target, 0xffd27a);
        AudioSys.spatial(muzzle, () => AudioSys.shoot("rifle"), 140);
        EnemySys.hear(muzzle, 40);                          // Lärm lockt an
        if (NetSys.active && NetSys.isHost) NetSys._send({ t: "shotFx", by: "turret", wid: "rifle", o: [muzzle.x, muzzle.y, muzzle.z], d: [dir.x, dir.y, dir.z] });
        if (!(s.storage.ammo_rifle > 0)) changed = true;
      }
    }
    if (changed) { this._broadcastState(); this._savePersistentState(); }
  },
  _turretTarget(s, muzzle) {
    let best = null, bd = TURRET_RANGE;
    for (const e of EnemySys.enemies) {
      if (e.state !== "alive" || e.def.passive) continue;
      const at = e.group.position.clone(); at.y += 1.1 * (e.def.scale || 1);
      const d = at.distanceTo(muzzle);
      if (d >= bd) continue;
      const dir = at.clone().sub(muzzle).normalize();
      if (World.terrainHit(muzzle, dir, d) < d) continue;
      this._turretRay.set(muzzle, dir); this._turretRay.far = d;
      if (this._turretRay.intersectObjects(World.blockers, false).some(h => h.object.userData.structure !== s)) continue;
      best = at; bd = d; s.aim = e;
    }
    return best;
  },
  _turretRay: new THREE.Raycaster(),
  /* Sichtbarer Zustand: leuchtende Kontrolle am Erzeuger und an der Anlage, Lampenkopf mit Lichtkreis */
  _baseLook(s) {
    if (!s.head) {
      s.head = new THREE.Group();
      s.glow = new THREE.MeshBasicMaterial({ color: 0x333333 });
      if (s.type === "lamp") {
        const bulb = new THREE.Mesh(new THREE.BoxGeometry(.7, .28, .3), s.glow); s.head.position.y = 2.65; s.head.add(bulb);
        s.pool = new THREE.Mesh(new THREE.CircleGeometry(5, 24), new THREE.MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: .16, depthWrite: false }));
        s.pool.rotation.x = -Math.PI / 2; s.pool.position.y = .06; s.group.add(s.pool);
      } else if (s.type === "turret") {
        const body = new THREE.Mesh(new THREE.BoxGeometry(.34, .26, .5), new THREE.MeshStandardMaterial({ color: 0x3a4030, roughness: .8 }));
        const barrel = new THREE.Mesh(new THREE.BoxGeometry(.08, .08, .55), new THREE.MeshStandardMaterial({ color: 0x1c1e1c, roughness: .6 }));
        barrel.position.z = -.45;
        const eye = new THREE.Mesh(new THREE.BoxGeometry(.07, .07, .03), s.glow); eye.position.set(.1, .1, -.26);
        s.head.position.y = 1.05; s.head.add(body, barrel, eye);
      } else {
        const led = new THREE.Mesh(new THREE.BoxGeometry(.14, .14, .05), s.glow); led.position.set(.4, .7, .43); s.head.add(led);
      }
      s.group.add(s.head);
    }
    this._lightBase();
  },
  _lightBase() {
    for (const s of this.structures) {
      if (!s.head) continue;
      const on = s.type === "generator" ? s.storage.fuelCan > 0 : this.powered(s);
      s.glow.color.setHex(!on ? 0x333333 : s.type === "lamp" ? 0xfff6c8 : 0x7cff6a);
      if (s.pool) s.pool.visible = on;
    }
  },

  /* ---------- Basisverteidigung ---------- */
  /* Holz bessert jedes Bauteil aus */
  repairStructure(id) {
    const state = this._ensurePlayer(id), pos = this._positionFor(id);
    const s = pos && this.damagedNear(pos);
    if (!s) return pos ? this.reinforceStructure(state, pos) : "";
    if (!(state.inventory.wood >= 1)) return "!Zum Reparieren fehlt Holz";
    state.inventory.wood--;
    s.hp = Math.min(100, s.hp + 35);
    this._updateStructureLook(s);
    return (SURVIVAL_STRUCTURE_DEFS[s.type].name || "Bauteil") + " repariert (" + Math.round(s.hp) + " %)";
  },
  /* Heile Holzbauten lassen sich mit Metall verstärken: danach halten sie zweieinhalbmal so viel aus */
  WOODEN: ["wall", "foundation", "housewall", "doorframe", "windowwall", "door", "roof", "stairs", "gate"],
  REINFORCE_COST: 3,
  reinforceNear(pos) {
    let best = null, bd = 16;
    for (const s of this.structures) {
      const d = (s.x - pos.x) ** 2 + (s.z - pos.z) ** 2;
      if (!s.metal && s.hp >= 100 && this.WOODEN.includes(s.type) && d < bd) { best = s; bd = d; }
    }
    return best;
  },
  reinforceStructure(state, pos) {
    const s = this.reinforceNear(pos);
    if (!s) return "";
    if (!(state.inventory.scrap >= this.REINFORCE_COST)) return "!Zum Verstärken fehlen Metallteile (" + this.REINFORCE_COST + ")";
    state.inventory.scrap -= this.REINFORCE_COST;
    s.metal = true;
    this._updateStructureLook(s);
    return SURVIVAL_STRUCTURE_DEFS[s.type].name + " mit Metall verstärkt";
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
      /* Möhren stehen spitz, Kartoffeln wachsen als niedrige Büsche */
      const m = new THREE.Mesh(plot.veg === "potato" ? new THREE.DodecahedronGeometry(grown ? .2 : .09) : new THREE.ConeGeometry(.1, grown ? .45 : .18, 5), leaf);
      m.position.set((i % 3 - 1) * .5, .3, (Math.floor(i / 3) - 1) * .5);
      plot.crop.add(m);
    }
    plot.group.add(plot.crop);
  },

  /* ---------- Wild ---------- */
  /* Motorenlärm lockt Infizierte an: je schneller, desto weiter */
  engineNoise(dt) {
    this._engineT = (this._engineT || 0) - dt;
    if (this._engineT > 0) return;
    this._engineT = 1.5;
    for (const v of VehicleSys.vehicles) {
      const speed = Math.abs(v.speed || 0);
      if (v.driverId && !v.disabled && speed > 1.5) EnemySys.hear({ x: v.x, z: v.z }, Math.min(70, 25 + speed * 2));
    }
  },

  updateLife(dt) {
    this.engineNoise(dt);
    this.tickLures(dt);
    for (const s of this.structures) if (s.type === "plot" && s.plantedAt && this.plotRipe(s) !== s.ripeLook) this._growLook(s);
    if (NetSys.active && NetSys.matchMode !== "coop") return;
    if (World.raining) for (const s of this.structures) if (s.type === "collector") s.plantedAt -= dt * 3000;   // Regen: viermal so schnell voll
    this._animalTimer -= dt;
    if (this._animalTimer > 0) return;
    this._animalTimer = 20;
    const anchors = EnemySys.anchors(Player.pos);
    const a = anchors[Math.floor(Math.random() * anchors.length)];
    if (EnemySys.enemies.filter(e => e.def.passive && Math.hypot(e.group.position.x - a.x, e.group.position.z - a.z) <= 200).length >= 5) return;
    const at = World.randomSpawnFar(a.x, a.z, 50);
    if (!World.inSafeZone(at.x, at.z)) EnemySys.spawn(Math.random() < .6 ? "deer" : "boar", at);
  },
  /* Erlegtes Tier hinterlässt Fleisch und Fell; Abschüsse geben Erfahrung */
  onCreatureDeath(enemy, source) {
    if (!this.enabled() || source === "turret") return;   // die Anlage sammelt keine Erfahrung
    const id = source === "local" || source === NetSys.peerId ? this._localId() : source;
    this.addXp(this._ensurePlayer(id), enemy.def.passive ? 8 : World.fullMoon() ? 20 : 10);
    /* der Hüne lässt immer Seltenes fallen */
    if (enemy.typeId === "giant") {
      this.addXp(this._ensurePlayer(id), 80);
      this.dropBag(enemy.group.position.x, enemy.group.position.z, { grenade: 2, ammo_heavy: 10, medkit: 1, [Math.random() < .5 ? "nightVision" : "suppressor"]: 1 });
      return;
    }
    const items = enemy.def.passive ? enemy.def.drops : Outfits.drop(enemy);
    if (items) this.dropBag(enemy.group.position.x, enemy.group.position.z, items);
    this._broadcastState();
  },
});
