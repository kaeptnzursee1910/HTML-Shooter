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
    if (state && state.equip) for (const slot in EQUIP_SLOTS) a += (ITEM_DEFS[state.equip[slot]] || {}).armor || 0;
    return Math.min(.6, a);
  },

  nearBench(pos) { return !!this._nearestStructure(pos, "bench"); },
  nearFire(pos) { return !!this._nearestStructure(pos, "campfire"); },

  /* „verb:ziel“ – use, equip, unequip, drop, craft, consume */
  itemAction(id, verb, arg) {
    const state = this._ensurePlayer(id), pos = this._positionFor(id);
    if (!pos) return "";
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
      for (const k in r.gives) { this.give(state, k, r.gives[k]); name = ITEM_DEFS[k].name + " x" + r.gives[k]; }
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
      const yaw = local ? Game.state.yaw : 0;
      this.dropBag(pos.x - Math.sin(yaw) * 1.6, pos.z - Math.cos(yaw) * 1.6, { [arg]: amount });
      return d.name + " x" + amount + " abgelegt";
    }
    if (verb === "use") return this.useItem(id, state, arg);
    return "";
  },

  useItem(id, state, kind) {
    const d = ITEM_DEFS[kind];
    const useful = (d.food && state.hunger < 100) || (d.drink && state.thirst < 100) || (d.heal && state.hp < 100)
      || (d.stopsBleeding && state.bleeding) || (d.fixesLeg && state.brokenLeg) || (d.cures && state.infection > 0);
    if (!useful) return "!Das brauchst du gerade nicht";
    state.inventory[kind]--;
    if (d.food) state.hunger = Math.min(100, state.hunger + d.food);
    if (d.drink) state.thirst = Math.min(100, state.thirst + d.drink);
    if (d.sick) state.infection = Math.min(100, state.infection + 12);
    if (d.stopsBleeding) state.bleeding = false;
    if (d.fixesLeg) state.brokenLeg = false;
    if (d.cures) state.infection = Math.max(0, state.infection - d.cures);
    if (d.heal) { state.hp = Math.min(100, state.hp + d.heal); this.setHp(id, state.hp); }
    return d.name + " benutzt";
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
      if (!have) this.dropBag(r.x, r.z, r.items, r.id);
      else {
        have.items = {};
        for (const k in r.items) if (ITEM_DEFS[k] && r.items[k] > 0) have.items[k] = Math.floor(r.items[k]);
      }
    }
    for (const b of this.bags.slice()) if (!known.has(b.id)) this._removeBag(b);
  },
  bagState() { return this.bags.map(b => ({ id: b.id, x: b.x, z: b.z, items: b.items })); },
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

  _row(parent, label, buttons) {
    const row = document.createElement("div"); row.className = "invRow";
    const name = document.createElement("span"); name.textContent = label; row.appendChild(name);
    for (const [text, action, off] of buttons) {
      const b = document.createElement("button"); b.textContent = text; b.disabled = !!off;
      b.addEventListener("click", () => { SurvivalSys.requestAction(action); this._key = ""; this.render(); });
      row.appendChild(b);
    }
    parent.appendChild(row);
  },

  render() {
    if (!this.open) return;
    const state = SurvivalSys.localState();
    const bench = SurvivalSys.nearBench(Player.pos), fire = SurvivalSys.nearFire(Player.pos);
    const key = JSON.stringify([state.inventory, state.equip, bench, fire, state.xp]);
    if (key === this._key) return;
    this._key = key;
    const inv = this.$("invItems"), eq = this.$("invEquip"), craft = this.$("invCraft"), head = this.$("invHead");
    if (!inv || !eq || !craft) return;
    for (const el of [inv, eq, craft]) while (el.firstChild) el.removeChild(el.firstChild);
    const use = SurvivalSys.inventoryUsage(state.inventory), max = SurvivalSys.limits(state);
    if (head) head.textContent = use.slots + "/" + max.slots + " Stapel · " + use.weight.toFixed(1) + "/" + max.weight + " kg · Schutz "
      + Math.round(SurvivalSys.armorOf(state) * 100) + " % · Erfahrung " + (state.xp || 0);
    for (const slot in EQUIP_SLOTS) {
      const item = ITEM_DEFS[state.equip[slot]];
      this._row(eq, EQUIP_SLOTS[slot] + ": " + (item ? item.name : "–"), item ? [["Ablegen", "unequip:" + slot]] : []);
    }
    for (const kind in ITEM_DEFS) {
      const n = state.inventory[kind] || 0, d = ITEM_DEFS[kind];
      if (!n) continue;
      const buttons = [];
      if (d.equip) buttons.push(["Anlegen", "equip:" + kind]);
      if (d.food || d.drink || d.heal || d.stopsBleeding || d.fixesLeg || d.cures) buttons.push(["Benutzen", "use:" + kind]);
      buttons.push(["Ablegen", "drop:" + kind]);
      this._row(inv, d.name + " × " + n, buttons);
    }
    if (!inv.firstChild) this._row(inv, "Nichts dabei", []);
    for (const r of RECIPES) {
      const needs = Object.keys(r.needs).map(k => ITEM_DEFS[k].name + " " + (state.inventory[k] || 0) + "/" + r.needs[k]).join(", ");
      const out = Object.keys(r.gives).map(k => ITEM_DEFS[k].name + (r.gives[k] > 1 ? " ×" + r.gives[k] : "")).join(", ");
      const ok = (!r.bench || bench) && (!r.fire || fire) && Object.keys(r.needs).every(k => (state.inventory[k] || 0) >= r.needs[k]);
      this._row(craft, out + " — " + needs + (r.bench ? " · Werkbank" : "") + (r.fire ? " · Feuer" : ""), [["Bauen", "craft:" + r.id, !ok]]);
    }
  },
};
