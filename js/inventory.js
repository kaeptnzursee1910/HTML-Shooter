"use strict";

/* Item-Logik (Tragfähigkeit, Ausrüstung, Benutzen, Craften, Beutesäcke) als Erweiterung von SurvivalSys,
   dazu der Inventar-Bildschirm (InvUI). Alles, was den Stand ändert, läuft beim Host. */
Object.assign(SurvivalSys, {
  bags: [], _bagCounter: 0,

  stackOf(kind) { const d = ITEM_DEFS[kind]; return (d && d.stack) || this.STACK_SIZE; },

  /* Grenzen aus Grundwert + angelegter Kleidung */
  limits(state) {
    let slots = this.INVENTORY_SLOTS, weight = this.WEIGHT_LIMIT;
    if (state && state.equip) for (const slot in EQUIP_SLOTS) {
      const d = ITEM_DEFS[state.equip[slot]];
      if (d) { slots += d.slots || 0; weight += d.kg || 0; }
    }
    weight += 3 * ((state && state.skills && state.skills.strength) || 0);
    return { slots, weight };
  },
  _ownerOf(inventory) {
    for (const id in this.players) if (this.players[id].inventory === inventory) return this.players[id];
    return null;
  },

  inventoryUsage(inventory) {
    let slots = 0, weight = 0;
    for (const kind in inventory) {
      const count = inventory[kind] || 0, d = ITEM_DEFS[kind];
      if (!d || count <= 0) continue;
      slots += Math.ceil(count / this.stackOf(kind));
      weight += count * d.weight;
    }
    return { slots, weight };
  },

  canCarry(inventory, kind, amount, state) {
    const next = Object.assign({}, inventory);
    next[kind] = (next[kind] || 0) + amount;
    const usage = this.inventoryUsage(next), max = this.limits(state || this._ownerOf(inventory));
    return usage.slots <= max.slots && usage.weight <= max.weight + 1e-9;
  },

  nearTrader(pos) { return !!pos && World.traders.some(t => Math.hypot(pos.x - t.x, pos.z - t.z) < 4.5); },
  /* Verkauft bis zu 5 Stück oder kauft ein Angebot; der Host entscheidet */
  trade(state, pos, verb, kind) {
    if (!this.nearTrader(pos)) return "!Hier ist kein Händler";
    if (verb === "sell") {
      if (!Object.prototype.hasOwnProperty.call(TRADE_SELL, kind)) return "!Das kauft der Händler nicht";
      const n = Math.min(5, state.inventory[kind] || 0);
      if (n <= 0) return "!Davon hast du nichts";
      const after = Object.assign({}, state.inventory);
      after[kind] -= n;
      if (!this.canCarry(after, "token", n * TRADE_SELL[kind], state)) return "!Kein Platz für die Marken";
      state.inventory[kind] -= n;
      this.give(state, "token", n * TRADE_SELL[kind]);
      return "Verkauft: " + ITEM_DEFS[kind].name + " x" + n + " für " + n * TRADE_SELL[kind] + " Marken";
    }
    if (!Object.prototype.hasOwnProperty.call(TRADE_BUY, kind)) return "!Das führt der Händler nicht";
    const [amount, price] = TRADE_BUY[kind];
    if ((state.inventory.token || 0) < price) return "!Zu wenig Marken";
    const after = Object.assign({}, state.inventory);
    after.token -= price;
    if (!this.canCarry(after, kind, amount, state)) return "!Kein Platz im Inventar";
    state.inventory.token -= price;
    if (!(state.inventory[kind] > 0) && state.quality) delete state.quality[kind];     // Neuware
    this.give(state, kind, amount);
    return "Gekauft: " + ITEM_DEFS[kind].name + " x" + amount;
  },

  give(state, kind, amount) {
    if (!ITEM_DEFS[kind] || amount <= 0) return false;
    state.inventory[kind] = (state.inventory[kind] || 0) + amount;
    return true;
  },
  take(state, kind, amount) {
    if ((state.inventory[kind] || 0) < amount) return false;
    state.inventory[kind] -= amount;
    return true;
  },

  /* Anteil, um den Kleidung den Schaden senkt */
  armorOf(state) {
    let a = 0;
    if (state && state.equip) for (const slot in EQUIP_SLOTS) {
      const kind = state.equip[slot];
      a += ((ITEM_DEFS[kind] || {}).armor || 0) * this.qualityOf(state, kind) / 100;
    }
    return Math.min(.6, a);
  },

  /* ---------- Zustand in Prozent: Waffen, Werkzeug, Schutzkleidung ---------- */
  wears(kind) {
    const d = ITEM_DEFS[kind];
    return !!d && (!!d.weapon || d.armor > 0 || kind === "fishingRod");
  },
  qualityOf(state, kind) {
    const q = state && state.quality && state.quality[kind];
    return Number.isFinite(q) ? q : 100;
  },
  /* Fundstücke sind gebraucht: je Fundstelle fest zwischen 30 und 100 % */
  lootQuality(item) {
    if (!this.wears(item.kind)) return 100;
    let h = World.generationSeed % 9973;
    for (let i = 0; i < item.id.length; i++) h = (h * 31 + item.id.charCodeAt(i)) % 9973;
    h = Math.imul(h ^ (h << 7), 0x45d9f3b); h ^= h >>> 13;              // Nachbarstellen sollen sich unterscheiden
    return 30 + (h >>> 0) % 71;
  },
  wear(state, kind, amount) {
    if (!state || !this.wears(kind)) return;
    state.quality = state.quality || {};
    state.quality[kind] = Math.max(0, this.qualityOf(state, kind) - amount);
  },
  /* ein Schuss oder Hieb (beim Host bzw. allein) */
  wearWeapon(id, wid) {
    const def = WEAPON_DEFS[wid];
    if (!this.enabled() || !def) return;
    const kind = Object.keys(ITEM_DEFS).find(k => ITEM_DEFS[k].weapon === wid);
    if (kind) this.wear(this._ensurePlayer(id), kind, def.melee ? .4 : def.pellets > 1 || def.rate > .5 ? .35 : .12);
  },
  /* eingesteckter Treffer nutzt die angelegte Schutzkleidung ab */
  wearArmor(state, damage) {
    if (!this.enabled() || !state || !state.equip) return;
    for (const slot in EQUIP_SLOTS) if (state.equip[slot]) this.wear(state, state.equip[slot], Math.min(5, damage * .12));
  },
  repairCost(kind) {
    const d = ITEM_DEFS[kind];
    return d.cat === "gear" ? { cloth: 2 } : kind === "fishingRod" || kind === "w_bow" ? { wood: 2 } : { scrap: d.weight > 2 ? 2 : 1 };
  },
  repairItem(state, kind) {
    if (!this.wears(kind) || !(state.inventory[kind] > 0 || Object.values(state.equip).includes(kind))) return "!Das hast du nicht";
    if (this.qualityOf(state, kind) >= 100) return "!Ist in bestem Zustand";
    const cost = this.repairCost(kind);
    if (Object.keys(cost).some(k => !(state.inventory[k] >= cost[k]))) return "!Zum Reparieren fehlt: "
      + Object.keys(cost).map(k => cost[k] + " " + ITEM_DEFS[k].name).join(", ");
    for (const k in cost) state.inventory[k] -= cost[k];
    delete state.quality[kind];
    return ITEM_DEFS[kind].name + " repariert";
  },

  nearBench(pos) { return !!this._nearestStructure(pos, "bench"); },
  nearFire(pos) { return !!this._nearestStructure(pos, "campfire"); },

  /* „verb:ziel“ – use, equip, unequip, drop, craft, consume */
  itemAction(id, verb, arg) {
    const state = this._ensurePlayer(id), pos = this._positionFor(id);
    if (verb === "repair") return this.repairItem(state, arg);
    if (!pos) return "";
    if (verb === "harvest") return this.harvest(id, arg);
    if (verb === "build") return this.buildPiece(id, arg);
    if (verb === "skill") return this.learnSkill(id, arg);
    if (verb === "buy" || verb === "sell") return this.trade(state, pos, verb, arg);
    const local = id === this._localId();
    if (verb === "craft") {
      const r = RECIPES.find(x => x.id === arg);
      if (!r) return "";
      if (r.bench && !this.nearBench(pos)) return "!Dafür brauchst du eine Werkbank";
      if (r.fire && !this.nearFire(pos)) return "!Dafür brauchst du ein Lagerfeuer";
      if (Object.keys(r.needs).some(k => (state.inventory[k] || 0) < r.needs[k])) return "!Zutaten fehlen";
      const after = Object.assign({}, state.inventory);
      for (const k in r.needs) after[k] -= r.needs[k];
      for (const k in r.gives) if (!this.canCarry(after, k, r.gives[k], state)) return "!Kein Platz im Inventar";
      for (const k in r.needs) state.inventory[k] -= r.needs[k];
      let name = "";
      for (const k in r.gives) { if (!(state.inventory[k] > 0) && state.quality) delete state.quality[k]; this.give(state, k, r.gives[k]); name = ITEM_DEFS[k].name + " x" + r.gives[k]; }
      this.addXp(state, 5);
      return "Hergestellt: " + name;
    }
    if (verb === "unequip") {
      const item = EQUIP_SLOTS[arg] && state.equip[arg];
      if (!item) return "";
      const d = ITEM_DEFS[item], old = state.equip[arg];
      state.equip[arg] = null;
      const usage = this.inventoryUsage(state.inventory), max = this.limits(state);
      if (usage.slots > max.slots || usage.weight > max.weight || !this.canCarry(state.inventory, old, 1, state)) {
        state.equip[arg] = old;
        return "!Erst Platz schaffen";
      }
      this.give(state, old, 1);
      return d.name + " abgelegt";
    }
    const d = ITEM_DEFS[arg];
    if (!d || !(state.inventory[arg] > 0)) return "";
    if (verb === "equip" && d.equip) {
      const old = state.equip[d.equip];
      state.inventory[arg]--;
      state.equip[d.equip] = arg;
      if (old) this.give(state, old, 1);
      return d.name + " angelegt";
    }
    if (verb === "drop") {
      const amount = Math.min(state.inventory[arg], this.stackOf(arg));
      state.inventory[arg] -= amount;
      const yaw = local ? Game.state.yaw : (NetSys._actors[id] && NetSys._actors[id].yaw) || 0;
      this.dropBag(pos.x - Math.sin(yaw) * 1.6, pos.z - Math.cos(yaw) * 1.6, { [arg]: amount });
      return d.name + " x" + amount + " abgelegt";
    }
    if (verb === "use") return this.useItem(id, state, arg);
    return "";
  },

  useItem(id, state, kind) {
    const d = ITEM_DEFS[kind];
    const useful = (d.food && state.hunger < 100) || (d.drink && state.thirst < 100) || (d.heal && state.hp < 100)
      || (d.stopsBleeding && state.bleeding) || (d.fixesLeg && state.brokenLeg) || (d.cures && state.infection > 0) || d.lure > 0 || !!d.blast || !!d.beacon;
    if (!useful) return "!Das brauchst du gerade nicht";
    if (d.beacon) {
      const pos = this._positionFor(id), no = this.beaconRefusal(pos);
      if (no) return "!" + no;
      state.inventory[kind]--;
      this.lightBeacon(pos);
      return "";
    }
    state.inventory[kind]--;
    if (d.lure) { this.throwLure(id, d.lure); return "Böller geworfen – weg hier!"; }
    if (d.blast) { this.throwLure(id, 90, d.blast); return "Granate geworfen – Deckung!"; }
    if (d.food) state.hunger = Math.min(100, state.hunger + d.food);
    if (d.drink) state.thirst = Math.min(100, state.thirst + d.drink);
    if (d.sick) state.infection = Math.min(100, state.infection + 12);
    if (d.stopsBleeding) state.bleeding = false;
    if (d.fixesLeg) state.brokenLeg = false;
    if (d.cures) state.infection = Math.max(0, state.infection - d.cures);
    if (d.heal) { state.hp = Math.min(100, state.hp + d.heal); this.setHp(id, state.hp); }
    return d.name + " benutzt";
  },

  /* Ablenkung: fliegt in Blickrichtung, knallt nach anderthalb Sekunden und lockt Infizierte dorthin */
  crackers: [],
  throwLure(id, radius, blast) {
    const from = this._positionFor(id);
    if (!from) return;
    const actor = NetSys.active && id !== NetSys.peerId && NetSys._actors && NetSys._actors[id];
    const yaw = actor ? (actor.input && actor.input.yaw) || 0 : Game.state.yaw;
    /* 16 m weit, aber nicht durch Wände und Hänge */
    const eye = new THREE.Vector3(from.x, (from.y || 0) + 1.5, from.z), dir = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const wall = new THREE.Raycaster(eye, dir, 0, 16).intersectObjects(VehicleSys.targetsFor(id), false)[0];
    const far = Math.max(0, Math.min(16, wall ? wall.distance - .5 : 16, World.terrainHit(eye, dir, 16) - .5));
    const c = { x: from.x + dir.x * far, z: from.z + dir.z * far, radius, t: blast ? 2 : 1.5, blast, by: id };
    this.crackers.push(c);
    const o = [from.x, eye.y, from.z], p = [c.x, World.heightAt(c.x, c.z) + .12, c.z];
    this.showThrow(o, p, c.t, !!blast);
    if (NetSys.active && NetSys.isHost) NetSys._send({ t: "throwFx", o, p, s: c.t, b: !!blast });
  },
  /* Schnellwurf: zuerst die Granate, sonst ein Lärmköder */
  throwable(state) {
    const inv = (state || this.localState()).inventory;
    const kinds = Object.keys(ITEM_DEFS).filter(k => inv[k] > 0 && (ITEM_DEFS[k].blast || ITEM_DEFS[k].lure));
    return kinds.find(k => ITEM_DEFS[k].blast) || kinds[0] || "";
  },
  quickThrow() {
    const kind = this.throwable();
    if (kind) this.requestAction("use:" + kind);
    else UISys.toast("Nichts zum Werfen im Gepäck");
  },
  /* boom: beim Gast, der die Explosion nicht selbst rechnet */
  showThrow(o, p, seconds, blast, boom) {
    Effects.throwArc(new THREE.Vector3(o[0], o[1], o[2]), new THREE.Vector3(p[0], p[1], p[2]), seconds, blast ? 0x2f3a24 : 0xc0392b, boom);
  },
  tickLures(dt) {
    for (let i = this.crackers.length - 1; i >= 0; i--) {
      const c = this.crackers[i];
      c.t -= dt;
      if (c.t > 0) continue;
      this.crackers.splice(i, 1);
      EnemySys.hear({ x: c.x, z: c.z }, c.radius);
      /* Knall mit Funken nach oben, bei allen */
      const y = World.heightAt(c.x, c.z) + .2;
      const spot = new THREE.Vector3(c.x, y, c.z);
      Effects.spawnBurst(spot, 0xffb347, 18, 6);
      AudioSys.spatial(spot, () => AudioSys.shoot("shotgun"), 220);
      if (NetSys.active && NetSys.isHost) NetSys._send({ t: "shotFx", by: "cracker", wid: "shotgun", o: [c.x, y, c.z], d: [0, 1, 0] });
      if (c.blast) this.explode(c);
    }
  },

  /* Sprengwirkung: Schaden fällt mit der Entfernung, Wände und Hügel schützen.
     Trifft Infizierte, Tiere, Bauten und jeden Spieler – auch den Werfer. */
  explode(c) {
    const origin = new THREE.Vector3(c.x, World.heightAt(c.x, c.z) + .7, c.z), R = c.blast.radius;
    Effects.explosion(origin);
    const reach = (x, y, z) => {
      const to = new THREE.Vector3(x, y, z).sub(origin), d = to.length();
      if (d > R) return 0;
      if (d > .5) {
        to.divideScalar(d);
        if (new THREE.Raycaster(origin, to, 0, d - .4).intersectObjects(VehicleSys.targetsFor(c.by), false).length) return 0;
        if (World.terrainHit(origin, to, d - .4) < d - .4) return 0;
      }
      return Math.round(c.blast.dmg * (1 - d / (R * 1.15)));
    };
    for (const e of EnemySys.enemies.slice()) {
      const p = e.group.position, dmg = reach(p.x, p.y + 1, p.z);
      if (dmg > 0) EnemySys.applyHit(e, dmg, p.clone().setY(p.y + 1.2), false, NetSys.active ? c.by : undefined);
    }
    for (const s of this.structures.slice()) {
      if (Math.hypot(s.x - c.x, s.z - c.z) < R * .7) this.damageStructure(s, 60);
    }
    const hurt = (id, pos) => {
      const dmg = Math.round(reach(pos.x, pos.y + 1, pos.z) * .6);      // Spieler: Weste und Abstand retten
      if (dmg <= 0) return;
      if (id === this._localId()) { Player.damage(dmg, origin); const st = this.players[id]; if (st) st.hp = Player.hp; }
      else NetSys.damagePlayer(id, dmg, origin);
    };
    if (!Game.state.dead) hurt(this._localId(), Player.pos);
    if (NetSys.active && NetSys.isHost) for (const id in NetSys._actors) {
      const a = NetSys._actors[id];
      if (id !== NetSys.peerId && a.hp > 0) hurt(id, a);
    }
    this._broadcastState();
  },

  /* Leben eines Spielers setzen – beim Host auch am Actor, sonst verfällt die Heilung */
  setHp(id, hp) {
    if (id === this._localId()) Player.hp = hp;
    else if (NetSys.isHost && NetSys._actors[id]) NetSys._actors[id].hp = hp;
  },

  addXp(state, amount) { state.xp = Math.min(1e6, (state.xp || 0) + amount); },

  /* ---------- Beutesäcke (abgelegte Gegenstände, Nachlass, Beute von Tieren) ---------- */
  dropBag(x, z, items, id) {
    const clean = {};
    for (const k in items) if (ITEM_DEFS[k] && items[k] > 0) clean[k] = Math.min(999, Math.floor(items[k]));
    if (!Object.keys(clean).length) return null;
    if (this.bags.length >= 40 && !id) this._removeBag(this.bags[0]);
    const y = World.heightAt(x, z);
    const group = new THREE.Group();
    const sack = new THREE.Mesh(new THREE.SphereGeometry(.28, 8, 6), new THREE.MeshStandardMaterial({ color: 0x7a6a48, roughness: 1 }));
    sack.scale.y = .8; sack.position.y = .22;
    const knot = new THREE.Mesh(new THREE.ConeGeometry(.1, .18, 6), new THREE.MeshStandardMaterial({ color: 0xc9a24a }));
    knot.position.y = .5;
    group.add(sack, knot);
    group.position.set(x, y, z);
    if (id && id.startsWith("air-")) {                          // Kiste mit Signalrauch
      const crate = new THREE.Mesh(new THREE.BoxGeometry(.9, .6, .9), new THREE.MeshStandardMaterial({ color: 0x3f5a3a, roughness: 1 }));
      crate.position.y = .3; sack.position.y = .82; knot.position.y = 1.1;
      const smoke = new THREE.Mesh(new THREE.CylinderGeometry(1.1, .35, 40, 8, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffc93c, transparent: true, opacity: .28, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      smoke.position.y = 21;
      group.add(crate, smoke);
    }
    this.scene.add(group);
    const bag = { id: id || "bag-" + (++this._bagCounter) + "-" + Math.floor(Math.random() * 1e6), x, y, z, items: clean, group, ttl: 600 };
    this.bags.push(bag);
    return bag;
  },
  _removeBag(bag) {
    this.scene.remove(bag.group);
    Util.disposeGroup(bag.group);
    const i = this.bags.indexOf(bag);
    if (i >= 0) this.bags.splice(i, 1);
  },
  nearestBag(pos, range) {
    let best = null, bd = (range || 2.2) ** 2;
    for (const b of this.bags) {
      const d = (b.x - pos.x) ** 2 + (b.z - pos.z) ** 2;
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  },
  lootBag(state, bag) {
    const got = [];
    for (const kind of Object.keys(bag.items)) {
      let n = bag.items[kind];
      while (n > 0 && !this.canCarry(state.inventory, kind, n, state)) n--;
      if (n <= 0) continue;
      this.give(state, kind, n);
      bag.items[kind] -= n;
      if (!bag.items[kind]) delete bag.items[kind];
      got.push(ITEM_DEFS[kind].name + " x" + n);
    }
    if (!Object.keys(bag.items).length) this._removeBag(bag);
    return got.join(", ");
  },
  syncBags(list) {
    if (!Array.isArray(list)) return;
    const known = new Set();
    for (const r of list.slice(0, 40)) {
      if (!r || typeof r.id !== "string" || r.id.length > 60 || !Number.isFinite(r.x) || !Number.isFinite(r.z) || !r.items) continue;
      known.add(r.id);
      const have = this.bags.find(b => b.id === r.id);
      if (!have) {
        const bag = this.dropBag(r.x, r.z, r.items, r.id);
        if (bag && typeof r.owner === "string") Object.assign(bag, { owner: r.owner.slice(0, 64), ttl: 1800 });
      } else {
        have.items = {};
        for (const k in r.items) if (ITEM_DEFS[k] && r.items[k] > 0) have.items[k] = Math.floor(r.items[k]);
      }
    }
    for (const b of this.bags.slice()) if (!known.has(b.id)) this._removeBag(b);
  },
  bagState() { return this.bags.map(b => ({ id: b.id, x: b.x, z: b.z, items: b.items, owner: b.owner })); },
  /* Nachlass des Spielers: der jüngste Beutesack von seinem Tod */
  graveOf(id) {
    const key = this._ownerKey(id);
    return this.bags.filter(b => b.owner && b.owner === key).pop() || null;
  },
});

/* ---------- Waffenbesitz und Rohstoffabbau ---------- */
Object.assign(SurvivalSys, {
  nodes: [], _harvestAt: {},

  hasWeapon(id, wid) {
    if (wid === "fists") return true;
    const inv = this._ensurePlayer(id).inventory;
    return Object.keys(inv).some(k => inv[k] > 0 && ITEM_DEFS[k] && ITEM_DEFS[k].weapon === wid);
  },
  /* Aufsätze, die gerade wirklich an der Waffe sitzen: nur so viele, wie im Inventar liegen */
  modsOf(id, wid) {
    const state = this.players[id], mods = state && state.mods;
    if (!mods || !mods[wid]) return [];
    return Object.values(mods[wid]).filter(item => {
      if (!ATTACHMENTS[item] || !ATTACHMENTS[item].guns.includes(wid)) return false;
      let before = 0;                                    // Waffen davor, die dasselbe Teil beanspruchen
      for (const other of Object.keys(mods).sort()) {
        if (other === wid) break;
        if (mods[other][ATTACHMENTS[item].slot] === item) before++;
      }
      return (state.inventory[item] || 0) > before;
    });
  },
  /* Ein Zugriff auf die Waffenwerte für Schütze und Host; WEAPON_DEFS bleibt unverändert */
  weaponDef(id, wid) {
    const base = WEAPON_DEFS[wid];
    if (!base || !this.enabled()) return base;
    const mods = this.modsOf(id, wid);
    const kind = Object.keys(ITEM_DEFS).find(k => ITEM_DEFS[k].weapon === wid);
    const q = this.qualityOf(this.players[id], kind);
    if (!mods.length && q >= 50) return base;
    const def = Object.assign({}, base);
    if (mods.includes("sight")) { def.spread = base.spread * .7; def.aimFov = 55; }
    if (mods.includes("suppressor")) { def.dmg = Math.round(base.dmg * .92); def.quiet = true; }
    if (mods.includes("extMag")) def.mag = Math.ceil(base.mag * 1.5);
    if (q < 50) def.dmg = Math.max(1, Math.round(def.dmg * (.5 + q / 100)));       // unter 50 % lässt die Waffe nach
    return def;
  },
  attach(id, item, wid) {
    const state = this._ensurePlayer(id), a = ATTACHMENTS[item];
    if (!a || !(state.inventory[item] > 0)) return "!Das hast du nicht";
    if (!a.guns.includes(wid) || !this.hasWeapon(id, wid)) return "!Passt nicht an diese Waffe";
    const holders = Object.keys(state.mods).filter(w => w !== wid && state.mods[w][a.slot] === item);
    while (holders.length >= state.inventory[item]) delete state.mods[holders.shift()][a.slot];   // Teil wandert um
    (state.mods[wid] || (state.mods[wid] = {}))[a.slot] = item;
    return ITEM_DEFS[item].name + " an " + WEAPON_DEFS[wid].name;
  },
  detach(id, slot, wid) {
    const state = this._ensurePlayer(id), mods = state.mods[wid];
    if (!mods || !Object.prototype.hasOwnProperty.call(mods, slot)) return "!Da ist nichts montiert";
    const item = mods[slot];
    delete mods[slot];
    return ITEM_DEFS[item].name + " abgenommen";
  },
  /* Nächsten Schritt der Kette abschließen (nur beim Händler oder im Waldlager, der Host entscheidet) */
  turnInMission(id, state) {
    const m = MISSIONS[state.mission];
    if (!m) return "!Die Auftragskette ist abgeschlossen";
    if (m.wear && state.equip.head !== m.wear) return "!" + m.title + ": " + ITEM_DEFS[m.wear].name + " anlegen";
    const after = Object.assign({}, state.inventory);
    for (const kind in m.need || {}) {
      after[kind] = (after[kind] || 0) - m.need[kind];
      if (after[kind] < 0) return "!" + m.title + ": " + ITEM_DEFS[kind].name + " " + (state.inventory[kind] || 0) + "/" + m.need[kind];
    }
    for (const kind in m.reward) after[kind] = (after[kind] || 0) + m.reward[kind];
    const use = this.inventoryUsage(after), max = this.limits(state);
    if (use.slots > max.slots || use.weight > max.weight + 1e-9) return "!Kein Platz für die Belohnung";
    state.inventory = after;
    state.mission++;
    this.addXp(state, 25);
    return MISSIONS[state.mission] ? "Erledigt: " + m.title + " · Weiter: " + MISSIONS[state.mission].title
      : "Auftragskette abgeschlossen: Das Tal hat wieder eine Chance";
  },
  /* Fundstück in der Zonenmitte: wer gerade den Schritt hat und es nicht trägt, hebt es dort auf */
  missionFind(id, state, pos) {
    const m = MISSIONS[state.mission];
    if (!m || !m.find || !this.zone || state.inventory[m.find] > 0 || state.hp <= 0) return false;
    if (Math.hypot(pos.x - this.zone.x, pos.z - this.zone.z) > MISSION_FIND_RADIUS) return false;
    if (!this.canCarry(state.inventory, m.find, 1, state)) {
      if (!(Date.now() - (state.fullNote || 0) < 8000)) {          // höchstens alle 8 s erinnern
        state.fullNote = Date.now();
        const full = "Inventar voll: Platz schaffen für " + ITEM_DEFS[m.find].name;
        if (id === this._localId()) UISys.toast(full); else NetSys._sendToPeer(id, { t: "note", text: full });
      }
      return false;
    }
    this.give(state, m.find, 1);
    const text = "Gefunden: " + ITEM_DEFS[m.find].name + " – zurück zum Händler";
    if (id === this._localId()) UISys.toast(text); else NetSys._sendToPeer(id, { t: "note", text });
    return true;
  },
  spendShot(id, wid) {
    const state = this._ensurePlayer(id), ammo = AMMO_OF[wid];
    if (!this.hasWeapon(id, wid) || !ammo || !(state.inventory[ammo] > 0)) return false;
    state.inventory[ammo]--;
    return true;
  },

  /* Bäume der Karte + eigene Felsbrocken (aus dem Kartenseed, also bei allen gleich) */
  createNodes() {
    this.createNodesClear();
    World.treeSpots.forEach((t, i) => this.nodes.push({ id: "t" + i, kind: "tree", x: t.x, z: t.z, r: .6, hits: 5, respawn: 0, tree: t.rec }));
    let seed = (World.generationSeed % 2147483646) + 1;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const half = World.HALF - 30;
    const want = World.places.length ? 1100 : Math.min(90, Math.round(half / 4));   // Insel: vierfache Fläche, gleiche Dichte
    const rockGeo = new THREE.DodecahedronGeometry(.85, 0);                 // alle Vorkommen teilen Form und Material
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x7d7f7a, roughness: 1, flatShading: true });
    for (let tries = 0, made = 0; tries < want * 12 && made < want; tries++) {
      const x = (rand() * 2 - 1) * half, z = (rand() * 2 - 1) * half, y = World.heightAt(x, z);
      const blocked = World.colliders.some(o => x > o.minX - 2 && x < o.maxX + 2 && z > o.minZ - 2 && z < o.maxZ + 2)
        || World._roads.some(r => UISys.onRoad(r, { x, z }));
      if (blocked || World.inSafeZone(x, z) || World._wet(x, z)) continue;
      const group = new THREE.Group();
      const rock = new THREE.Mesh(rockGeo, rockMat);
      rock.position.y = .45; rock.scale.set(1.15, .8, 1); rock.rotation.y = rand() * 6; rock.castShadow = true;
      group.add(rock); group.position.set(x, y, z); this.scene.add(group);
      const collider = { minX: x - .75, maxX: x + .75, minZ: z - .75, maxZ: z + .75, minY: y, maxY: y + 1.05 };
      World.colliders.push(collider);
      this.nodes.push({ id: "r" + made++, kind: "rock", x, z, r: .9, hits: 6, respawn: 0, group, collider });
    }
    this.scene.updateMatrixWorld(true);
  },
  createNodesClear() {
    for (const n of this.nodes) if (n.group) { this.scene.remove(n.group); Util.disposeGroup(n.group); this._removeCollider(n.collider); }
    this.nodes = [];
  },
  _removeCollider(c) { const i = World.colliders.indexOf(c); if (i >= 0) World.colliders.splice(i, 1); },

  /* Nächstes Vorkommen vor dem Spieler */
  nodeInFront(pos, dir, range) {
    let best = null, bd = 1e9;
    const len = Math.hypot(dir.x, dir.z) || 1, dx = dir.x / len, dz = dir.z / len;
    for (const n of this.nodes) {
      const vx = n.x - pos.x, vz = n.z - pos.z, along = vx * dx + vz * dz;
      if (along < 0 || along > range + n.r || along >= bd) continue;
      if (Math.abs(vx * dz - vz * dx) < n.r) { best = n; bd = along; }
    }
    return best;
  },
  swingHarvest(wid, pos, dir, range) {
    const node = this.nodeInFront(pos, dir, range);
    if (!node) return;
    Effects.spawnBurst(new THREE.Vector3(node.x, pos.y - .4, node.z), node.kind === "tree" ? 0x8a6a42 : 0x9a9c96, 7, 3);
    this.requestAction("harvest:" + node.id);
  },
  /* Host: Ertrag hängt vom Werkzeug ab, das der Spieler wirklich besitzt */
  harvest(id, nodeId) {
    const state = this._ensurePlayer(id), pos = this._positionFor(id), node = this.nodes.find(n => n.id === nodeId);
    if (!pos || !node || node.respawn > 0 || Math.hypot(node.x - pos.x, node.z - pos.z) > 4.2) return "";
    const now = Date.now();
    if (now - (this._harvestAt[id] || 0) < 350) return "";
    this._harvestAt[id] = now;
    let kind, amount;
    const bonus = this.skill(state, "gathering");
    if (node.kind === "tree") { kind = "wood"; amount = (this.hasWeapon(id, "axe") ? 2 : 1) + bonus; }
    else {
      if (!this.hasWeapon(id, "pickaxe")) return "!Dafür brauchst du eine Spitzhacke";
      kind = node.hits % 3 === 0 ? "scrap" : "stone"; amount = (kind === "stone" ? 2 : 1) + bonus;
    }
    if (!this.canCarry(state.inventory, kind, amount, state)) return "!Inventar voll";
    this.give(state, kind, amount);
    this.addXp(state, 2);
    if (--node.hits <= 0) this._deplete(node, node.kind === "tree" ? 150 : 240);
    return ITEM_DEFS[kind].name + " +" + amount;
  },
  _deplete(node, seconds) {
    node.respawn = seconds;
    if (node.group) { node.group.visible = false; this._removeCollider(node.collider); }
    if (node.tree) {
      if (seconds >= 145) World.fellAnimation(node.x, node.z, Player.pos);     // gerade erst gefällt
      World.setTreeGone(node.tree, true);
    }
  },
  _restore(node) {
    node.respawn = 0; node.hits = node.kind === "tree" ? 5 : 6;
    if (node.tree) World.setTreeGone(node.tree, false);
    if (node.group) { node.group.visible = true; if (!World.colliders.includes(node.collider)) World.colliders.push(node.collider); }
  },
  updateNodes(dt) {
    for (const n of this.nodes) if (n.respawn > 0 && (n.respawn -= dt) <= 0) this._restore(n);
  },
  depletedState() { return this.nodes.filter(n => n.respawn > 0).map(n => [n.id, Math.round(n.respawn)]); },
  syncNodes(list) {
    if (!Array.isArray(list)) return;
    const gone = new Map(list.filter(e => Array.isArray(e) && typeof e[0] === "string").map(e => [e[0], Util.clamp(+e[1] || 1, 1, 600)]));
    for (const n of this.nodes) {
      if (gone.has(n.id)) { if (!(n.respawn > 0)) this._deplete(n, gone.get(n.id)); }
      else if (n.respawn > 0) this._restore(n);
    }
  },
});

/* ---------- Inventar-Bildschirm ---------- */
const InvUI = {
  open: false, _key: "",
  $(id) { return document.getElementById(id); },

  toggle() { if (this.open) this.close(); else this.show(); },
  show() {
    if (!SurvivalSys.enabled() || !Game.state.started || Game.state.dead) return false;
    this.open = true; this._key = "";
    const el = this.$("invScreen");
    if (el) el.style.display = "flex";
    if (document.exitPointerLock) document.exitPointerLock();
    this.render();
    return true;
  },
  close() {
    this.open = false;
    const el = this.$("invScreen");
    if (el) el.style.display = "none";
    if (!Game.state.started || Game.state.dead) return;
    if (typeof TouchSys !== "undefined" && TouchSys.enabled) TouchSys.engage();
    else if (Game.renderer.domElement.requestPointerLock) Game.renderer.domElement.requestPointerLock();
  },

  lastBuild: "foundation",
  moveAmount: "stack",
  build(type) {
    this.lastBuild = type;
    this.close();
    SurvivalSys.requestAction("build:" + type);
  },

  _icon(parent, kind) {
    const src = kind && ItemModels.icon(kind);
    if (!src) return;
    const img = document.createElement("img"); img.src = src; img.className = "itemIcon"; img.alt = "";
    parent.appendChild(img);
  },

  _row(parent, label, buttons, kind) {
    const row = document.createElement("div"); row.className = "invRow";
    this._icon(row, kind);
    const name = document.createElement("span"); name.textContent = label; row.appendChild(name);
    for (const [text, action, off] of buttons) {
      const b = document.createElement("button"); b.textContent = text; b.disabled = !!off;
      b.addEventListener("click", () => {
        if (typeof action === "function") return action();
        SurvivalSys.requestAction(action); this._key = ""; this.render();
      });
      row.appendChild(b);
    }
    parent.appendChild(row);
  },

  _quality(state, kind) {
    return SurvivalSys.wears(kind) ? " · " + Math.ceil(SurvivalSys.qualityOf(state, kind)) + " %" : "";
  },

  render() {
    if (!this.open) return;
    const state = SurvivalSys.localState();
    const bench = SurvivalSys.nearBench(Player.pos), fire = SurvivalSys.nearFire(Player.pos);
    const trader = SurvivalSys.nearTrader(Player.pos), camp = trader || World.inSafeZone(Player.pos.x, Player.pos.z);
    const chest = SurvivalSys._nearestStructure(Player.pos, "storage"), car = SurvivalSys._nearVehicle(Player.pos);
    const key = JSON.stringify([state.inventory, state.mods, state.equip, bench, fire, state.xp, state.skills, trader, camp, state.quest, state.orders, state.mission, SurvivalSys.dismantleTargets(Player.pos).map(s => s.id).join(),
      chest && chest.storage, car && car.cargo, this.moveAmount]);
    if (key === this._key) return;
    this._key = key;
    const inv = this.$("invItems"), eq = this.$("invEquip"), craft = this.$("invCraft"), head = this.$("invHead"), skills = this.$("invSkills") || eq;
    if (!inv || !eq || !craft) return;
    for (const el of new Set([inv, eq, craft, skills])) while (el.firstChild) el.removeChild(el.firstChild);
    const use = SurvivalSys.inventoryUsage(state.inventory), max = SurvivalSys.limits(state);
    if (head) head.textContent = use.slots + "/" + max.slots + " Stapel · " + use.weight.toFixed(1) + "/" + max.weight + " kg · Schutz "
      + Math.round(SurvivalSys.armorOf(state) * 100) + " % · Erfahrung " + (state.xp || 0);
    for (const slot in EQUIP_SLOTS) {
      const item = ITEM_DEFS[state.equip[slot]];
      this._row(eq, EQUIP_SLOTS[slot] + ": " + (item ? item.name + this._quality(state, state.equip[slot]) : "–"), item ? [["Ablegen", "unequip:" + slot]] : [], state.equip[slot]);
    }
    for (const skill in SKILLS) {
      const level = SurvivalSys.skill(state, skill), cost = SurvivalSys.skillCost(level);
      this._row(skills, "★ " + SKILLS[skill].name + " " + level + "/" + SKILL_MAX + " — " + SKILLS[skill].text,
        level < SKILL_MAX ? [["Lernen (" + cost + ")", "skill:" + skill, (state.xp || 0) < cost]] : []);
    }
    for (const kind in ITEM_DEFS) {
      const n = state.inventory[kind] || 0, d = ITEM_DEFS[kind];
      if (!n) continue;
      const buttons = [];
      if (ATTACHMENTS[kind]) {
        for (const wid of ATTACHMENTS[kind].guns) {
          if (!SurvivalSys.hasWeapon(SurvivalSys._localId(), wid)) continue;
          const on = SurvivalSys.modsOf(SurvivalSys._localId(), wid).includes(kind);
          buttons.push([(on ? "✓ " : "An ") + WEAPON_DEFS[wid].name, on ? "detach:" + ATTACHMENTS[kind].slot + ":" + wid : "attach:" + kind + ":" + wid]);
        }
      }
      if (d.equip) buttons.push(["Anlegen", "equip:" + kind]);
      if (d.food || d.drink || d.heal || d.stopsBleeding || d.fixesLeg || d.cures || d.lure || d.blast || d.beacon) buttons.push([d.lure || d.blast ? "Werfen" : d.beacon ? "Zünden" : "Benutzen", "use:" + kind]);
      if (chest) buttons.push(["→ Kiste", "chestPut:" + kind + ":" + this.moveAmount]);
      if (car) buttons.push(["→ Auto", "vehiclePut:" + kind + ":" + this.moveAmount]);
      buttons.push(["Ablegen", "drop:" + kind]);
      const q = this._quality(state, kind);
      if (q && SurvivalSys.qualityOf(state, kind) < 100) {
        const cost = SurvivalSys.repairCost(kind);
        buttons.push(["Reparieren (" + Object.keys(cost).map(k => cost[k] + " " + ITEM_DEFS[k].name).join(", ") + ")", "repair:" + kind,
          Object.keys(cost).some(k => !(state.inventory[k] >= cost[k]))]);
      }
      this._row(inv, d.name + q + " × " + n + (ATTACHMENTS[kind] ? " — " + ATTACHMENTS[kind].label : ""), buttons, kind);
    }
    if (!inv.firstChild) this._row(inv, "Nichts dabei", []);
    for (const s of SurvivalSys.dismantleTargets(Player.pos).slice(0, 4)) {
      this._row(craft, "⚒ " + SURVIVAL_STRUCTURE_DEFS[s.type].name + " (" + Math.max(1, Math.round(Math.hypot(s.x - Player.pos.x, s.z - Player.pos.z)))
        + " m) abreißen, halbes Material zurück", [["Abreißen", "dismantle:" + s.id]]);
    }
    if (camp) {
      const order = ORDERS[state.quest ? state.quest.index : (state.orders || 0) % ORDERS.length];
      const have = state.inventory[order.kind] || 0;
      const step = MISSIONS[state.mission];
      this._row(craft, step ? "★ " + (state.mission + 1) + "/" + MISSIONS.length + " " + step.title + ": " + step.text
        + (step.need ? " (" + Object.keys(step.need).map(k => ITEM_DEFS[k].name + " " + (state.inventory[k] || 0) + "/" + step.need[k]).join(", ") + ")" : "")
        : "★ Auftragskette abgeschlossen", step ? [["Melden", "mission"]] : []);
      this._row(craft, "✎ Auftrag: " + order.required + " × " + ITEM_DEFS[order.kind].name + " für " + order.tokens + " Marken"
        + (state.quest ? " (" + Math.min(have, order.required) + "/" + order.required + ")" : ""),
        [[state.quest ? "Abgeben" : "Annehmen", "quest", !!state.quest && have < order.required]]);
    }
    if (trader) {
      const money = state.inventory.token || 0;
      for (const kind in TRADE_SELL) {
        const n = Math.min(5, state.inventory[kind] || 0);
        if (n) this._row(craft, "⚖ " + ITEM_DEFS[kind].name + " × " + n, [["Verkaufen (+" + n * TRADE_SELL[kind] + ")", "sell:" + kind]]);
      }
      for (const kind in TRADE_BUY) {
        const [amount, price] = TRADE_BUY[kind];
        this._row(craft, "⚖ " + ITEM_DEFS[kind].name + (amount > 1 ? " × " + amount : "") + " — " + price + " Marken", [["Kaufen", "buy:" + kind, money < price]]);
      }
    }
    /* Alles, wofür es am Rechner nur eine Taste gibt (Touch) */
    const storage = SurvivalSys._nearestStructure(Player.pos, "storage"), vehicle = SurvivalSys._nearVehicle(Player.pos);
    if (storage || vehicle) {
      const label = { one: "1", stack: "Stapel", all: "Alle" };
      this._row(craft, "Umladen, Menge:", Object.keys(label).map(k => [(this.moveAmount === k ? "✓ " : "") + label[k],
        () => { this.moveAmount = k; this._key = ""; this.render(); }]));
    }
    const contents = (where, items) => {
      for (const kind in items) if (items[kind] > 0 && ITEM_DEFS[kind])
        this._row(craft, "   " + ITEM_DEFS[kind].name + " × " + items[kind], [["Nehmen", where + "Take:" + kind + ":" + this.moveAmount]]);
    };
    if (storage) this._row(craft, "▣ Lagerkiste " + SurvivalSys.storageSlots(storage) + "/" + SURVIVAL_STRUCTURE_DEFS.storage.slots + " Stapel", []);
    if (storage) contents("chest", storage.storage);
    if (vehicle) this._row(craft, "▣ Fahrzeug", [["Tanken", "vehicleRefuel", !(state.inventory.fuelCan > 0)], ["Reparieren", "vehicleRepair"]]);
    if (vehicle) contents("vehicle", vehicle.cargo);
    if (SurvivalSys._nearestStructure(Player.pos, "gate")) this._row(craft, "▣ Tor", [["Öffnen/Schließen", "toggleGate"]]);
    for (const [name, action, cost] of [["Werkbank", "buildStation", { wood: 6, scrap: 2 }], ["Lagerkiste", "buildStorage", { wood: 4, scrap: 1 }],
      ["Tor", "buildGate", { wood: 5, scrap: 2 }], ["Schutzwand", "build", { wood: 4, scrap: 2 }]]) {
      const needs = Object.keys(cost).map(k => ITEM_DEFS[k].name + " " + (state.inventory[k] || 0) + "/" + cost[k]).join(", ");
      const ok = Object.keys(cost).every(k => (state.inventory[k] || 0) >= cost[k]);
      this._row(craft, "⌂ " + name + " — " + needs, [["Setzen", () => { this.close(); SurvivalSys.requestAction(action); }, !ok]]);
    }
    const broken = SurvivalSys.damagedNear(Player.pos);
    if (broken) this._row(craft, "✚ " + (SURVIVAL_STRUCTURE_DEFS[broken.type].name || "Bauteil") + " beschädigt (" + Math.round(broken.hp) + " %) — Holz " + (state.inventory.wood || 0) + "/1",
      [["Reparieren", "repair", !(state.inventory.wood >= 1)]]);
    const plain = !broken && SurvivalSys.reinforceNear(Player.pos);
    if (plain) this._row(craft, "▣ " + SURVIVAL_STRUCTURE_DEFS[plain.type].name + " verstärken — Metallteile " + (state.inventory.scrap || 0) + "/" + SurvivalSys.REINFORCE_COST,
      [["Verstärken", "repair", !(state.inventory.scrap >= SurvivalSys.REINFORCE_COST)]]);
    for (const type in SURVIVAL_STRUCTURE_DEFS) {
      const d = SURVIVAL_STRUCTURE_DEFS[type];
      if (!d.cost) continue;
      const needs = Object.keys(d.cost).map(k => ITEM_DEFS[k].name + " " + (state.inventory[k] || 0) + "/" + d.cost[k]).join(", ");
      const ok = Object.keys(d.cost).every(k => (state.inventory[k] || 0) >= d.cost[k]);
      this._row(craft, "⌂ " + d.name + " — " + needs, [["Setzen", () => this.build(type), !ok]]);
    }
    for (const r of RECIPES) {
      const needs = Object.keys(r.needs).map(k => ITEM_DEFS[k].name + " " + (state.inventory[k] || 0) + "/" + r.needs[k]).join(", ");
      const out = Object.keys(r.gives).map(k => ITEM_DEFS[k].name + (r.gives[k] > 1 ? " ×" + r.gives[k] : "")).join(", ");
      const ok = (!r.bench || bench) && (!r.fire || fire) && Object.keys(r.needs).every(k => (state.inventory[k] || 0) >= r.needs[k]);
      this._row(craft, out + " — " + needs + (r.bench ? " · Werkbank" : "") + (r.fire ? " · Feuer" : ""), [["Bauen", "craft:" + r.id, !ok]]);
    }
  },
};
