"use strict";

/* Survival layer for Open World: shared loot, needs, recipes and defenses. */
/* Namen aus dem Item-Register (items.js) */
const SURVIVAL_ITEMS = Object.fromEntries(Object.keys(ITEM_DEFS).map(k => [k, ITEM_DEFS[k].name]));

const SURVIVAL_SOURCES = {
  supplyYard: { name: "Versorgungshof", items: ["scrap", "cloth", "cannedFood", "water", "fuelCan"] },
  depot: { name: "Lagerdepot", items: ["scrap", "cannedFood", "cloth", "water", "fuelCan"] },
  woodland: { name: "Waldsaum", items: ["wood", "berries", "herbs", "water", "cloth"] },
  trail: { name: "Gebirgspfad", items: ["wood", "herbs", "water", "cloth", "cannedFood"] },
};

const SURVIVAL_STRUCTURE_DEFS = {
  wall: { name: "Schutzwand", width: 3.2, height: 1.8, depth: .28, color: 0x71624d, slots: 0, refund: { wood: 4, scrap: 2 } },
  bench: { name: "Werkbank", width: 2.2, height: .9, depth: 1.2, color: 0x8c6842, slots: 0, refund: { wood: 6, scrap: 2 } },
  storage: { name: "Lagerkiste", width: 1.25, height: 1.2, depth: 1.25, color: 0x987044, slots: 12, refund: { wood: 4, scrap: 1 } },
  gate: { name: "Tor", width: 3.8, height: 2.1, depth: .3, color: 0x656d6a, slots: 0, refund: { wood: 5, scrap: 2 } },
  /* Rasterbau (4 m). parts: [Breite, Höhe, Tiefe, x, y] relativ zum Bauteil */
  foundation: { name: "Fundament", width: 4, height: .3, depth: 4, color: 0x8a8578, hp: 300, grid: "cell", cost: { wood: 4, stone: 2 } },
  housewall: { name: "Hauswand", width: 4, height: 2.7, depth: .22, color: 0x9a7346, hp: 200, grid: "edge", cost: { wood: 4 } },
  doorframe: { name: "Türrahmen", width: 4, height: 2.7, depth: .22, color: 0x8a6840, hp: 200, grid: "edge", cost: { wood: 4 },
    parts: [[1.3, 2.7, .22, -1.35, 0], [1.3, 2.7, .22, 1.35, 0], [1.4, .5, .22, 0, 2.2]] },
  windowwall: { name: "Fensterwand", width: 4, height: 2.7, depth: .22, color: 0x94704a, hp: 190, grid: "edge", cost: { wood: 4 },
    parts: [[1.2, 2.7, .22, -1.4, 0], [1.2, 2.7, .22, 1.4, 0], [1.6, .9, .22, 0, 0], [1.6, .8, .22, 0, 1.9]] },
  door: { name: "Tür", width: 1.38, height: 2.18, depth: .12, color: 0x6a4424, hp: 150, grid: "edge", cost: { wood: 3, scrap: 2 } },
  roof: { name: "Dach", width: 4, height: .22, depth: 4, color: 0x6e4a3a, hp: 200, grid: "cell", raise: 2.7, cost: { wood: 4 } },
  /* parts mit sechstem Wert: Versatz nach hinten/vorn; neun Stufen bis auf die Höhe eines Dachs */
  stairs: { name: "Treppe", width: 1.6, height: 2.92, depth: 3.78, color: 0x8a6a42, hp: 200, grid: "climb", cost: { wood: 6 },
    parts: Array.from({ length: 9 }, (_, i) => [1.6, (i + 1) * 2.92 / 9, .42, 0, 0, 1.68 - i * .42]) },
  campfire: { name: "Lagerfeuer", width: .9, height: .3, depth: .9, color: 0x5a4636, hp: 60, cost: { wood: 3, stone: 2 } },
  plot: { name: "Beet", width: 1.8, height: .2, depth: 1.8, color: 0x5b4028, hp: 60, cost: { wood: 2 } },
  spikes: { name: "Stachelfalle", width: 1.8, height: .25, depth: 1.8, color: 0x8b8f94, hp: 80, walkable: true, cost: { wood: 4, scrap: 2 },
    parts: [[1.8, .08, 1.8, 0, 0], [.12, .3, 1.6, -.55, 0], [.12, .3, 1.6, 0, 0], [.12, .3, 1.6, .55, 0]] },
  collector: { name: "Regensammler", width: 1.2, height: 1.1, depth: 1.2, color: 0x4f6f7a, hp: 80, cost: { wood: 4, cloth: 2 } },
  bed: { name: "Bett", width: 1.1, height: .5, depth: 2.1, color: 0x7b3f46, hp: 100, cost: { wood: 3, cloth: 3 } },
  generator: { name: "Stromerzeuger", width: 1.3, height: .9, depth: .8, color: 0xb5622e, hp: 100, cost: { scrap: 6, stone: 2 } },
  lamp: { name: "Flutlicht", width: .3, height: 2.6, depth: .3, color: 0x4a4e52, hp: 60, cost: { wood: 2, scrap: 2 } },
  turret: { name: "Selbstschussanlage", width: .8, height: 1.15, depth: .8, color: 0x586048, hp: 90, cost: { scrap: 8, wood: 2 },
    parts: [[.8, .2, .8, 0, 0], [.16, .92, .16, 0, 0]] },
};
const GRID = 4;

const SurvivalSys = {
  scene: null,
  loot: [],
  players: {},
  structures: [],
  _syncTimer: 0,
  _damageTimer: 0,
  _saveTimer: 0,
  _structureCounter: 0,
  STACK_SIZE: 6,
  INVENTORY_SLOTS: 12,
  WEIGHT_LIMIT: 30,

  init(scene) {
    this.scene = scene;
  },

  enabled() {
    return World.isSurvivalMap(Game.state.mapId)
      && !(NetSys.active && NetSys.matchMode === "tdm");
  },

  _localId() {
    return NetSys.active ? NetSys.peerId : "local";
  },

  _newPlayer() {
    return {
      hunger: 100,
      thirst: 100,
      stamina: 100,
      hp: 100,
      inventory: { wood: 0, scrap: 0, cloth: 0, berries: 0, water: 0, herbs: 0, cannedFood: 0, fuelCan: 0 },
      quest: null,
      equip: { head: null, body: null, legs: null, backpack: null },
      bleeding: false, brokenLeg: false, infection: 0, xp: 0, filter: 0, mods: {}, mission: 0, quality: {}, alive: 0,
      damageTimer: 1,
    };
  },

  _ensurePlayer(id) {
    if (!this.players[id]) {
      const saved = this.profiles[this.guestKeys[id]];       // bekannter Gast: alter Stand
      this.players[id] = saved && saved.state ? this._sanitizePlayer(saved.state) : this._newPlayer();
      if (this.players[id].hp <= 0) this.players[id].hp = 100;
    }
    return this.players[id];
  },

  /* ----- Gast-Profile: Inventar und Besitz bleiben über Sitzungen hinweg (nur beim Host) ----- */
  profiles: {},                 // geheime Gast-Kennung → {pub, state}
  guestKeys: {},                // Netz-ID dieser Sitzung → Gast-Kennung
  bindGuest(id, key) {
    if (typeof key !== "string" || !/^[a-z0-9]{16,40}$/.test(key)) return;
    if (this.guestKeys[id] === key && this.profiles[key]) return;     // nach Weltwechsel fehlt das Profil
    for (const other in this.guestKeys) {
      if (other === id || this.guestKeys[other] !== key) continue;
      if (NetSys._guests.some(g => g.pid === other)) return;  // zweiter Tab desselben Browsers
      if (this.players[other]) this.players[id] = this.players[other];
      delete this.players[other]; delete this.guestKeys[other];
    }
    this.guestKeys[id] = key;
    if (!this.profiles[key]) {
      const keys = Object.keys(this.profiles);
      if (keys.length >= 16) delete this.profiles[keys[0]];
      this.profiles[key] = { pub: "g" + Math.random().toString(36).slice(2, 10), state: null };
    }
  },
  _storeProfiles() {
    for (const id in this.guestKeys) {
      const profile = this.profiles[this.guestKeys[id]], p = this.players[id];
      if (profile && p) profile.state = JSON.parse(JSON.stringify(p));
    }
    return this.profiles;
  },

  localState() {
    return this._ensurePlayer(this._localId());
  },

  reset() {
    this.beacon = null;
    if (this.showBeacon) this.showBeacon(null);
    for (const item of this.loot) {
      this.scene.remove(item.group);
      Util.disposeGroup(item.group);
    }
    this.loot = [];
    for (const structure of this.structures.slice()) this._removeStructure(structure);
    this.structures = [];
    this.players = {};
    this.profiles = {};
    this._saveBlocked = false;
    for (const bag of this.bags.slice()) this._removeBag(bag);
    this._syncTimer = 0;
    this._damageTimer = 0;
    this._saveTimer = 0;
    this._structureCounter = 0;
    this._ensurePlayer(this._localId());
    this._harvestAt = {};
    if (this.enabled()) { this.createNodes(); this._createLoot(); this.createBuildingLoot(); this.createZone(); } else { this.createNodesClear(); this.clearZone(); }
    this._hordeTimer = 45;
    World.day = 1; this._moon = false; this._giantDay = 0;
    this._loadPersistentState();
    this.applyRespawn();
    this.updateHud();
  },

  _storageKey() {
    return "htmlshooter_survival_v1_" + Game.state.mapId + "_" + World.generationSeed;
  },

  /* Gespeicherten Stand dieser Karte verwerfen; der Aufrufer startet danach neu */
  wipeSave() {
    this._saveBlocked = false;
    if (typeof localStorage !== "undefined") localStorage.removeItem(this._storageKey());
  },

  _loadPersistentState() {
    if (!this.enabled() || (NetSys.active && !NetSys.isHost) || typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(this._storageKey());
      if (!raw) return;
      this._saveBlocked = true;            // erst freigeben, wenn der Stand wirklich geladen ist
      if (raw.length > 2000000) return;
      const saved = JSON.parse(raw);
      if (saved && (saved.version === 1 || saved.version === 2) && saved.state) {      // v1: nur Rohstoffe, Rest = leer
        const state = saved.state;
        if (state.players && state.players.local) {
          state.players = { [this._localId()]: state.players.local };
          if (state.players[this._localId()].hp <= 0) state.players[this._localId()].hp = 100;
        }
        // Fahrer aus der alten Sitzung gibt es nicht mehr, das Auto wäre sonst für immer besetzt
        if (Array.isArray(state.vehicles)) state.vehicles = state.vehicles.map(v => v && Object.assign({}, v, { driverId: null, speed: 0 }));
        if (saved.terrain !== 4) this._settleStructures(state.structures, saved.terrain);
        if (Game.state.mapId === "island" && !(saved.island >= 2)) this._moveToLargeIsland(state);
        if (saved.island === 2) state.depleted = [];
        this.applyNetworkState(state);
        this._giantDay = +saved.giantDay || 0;
        for (const key of Object.keys(saved.profiles || {}).slice(0, 16)) {
          const p = saved.profiles[key];
          if (p && typeof p.pub === "string" && p.state && typeof p.state === "object" && p.state.inventory)
            this.profiles[key] = { pub: p.pub.slice(0, 16), state: p.state };
        }
        this._saveBlocked = false;
      }
    } catch (error) {
      console.warn("Survival-Speicher konnte nicht geladen werden:", error);
    }
  },

  /* Stände von der 1600-m-Insel: jede Basis als Ganzes mit ihrem Ort verschieben und neu aufsetzen */
  _moveToLargeIsland(state) {
    /* Beute und Rohstoffplätze liegen auf der neuen Insel anders: der alte Stand davon gilt nicht mehr */
    delete state.activeLoot; delete state.lootRespawn; delete state.lootLeft; state.depleted = [];
    const open = (Array.isArray(state.structures) ? state.structures : []).filter(r => r && [r.x, r.y, r.z].every(Number.isFinite));
    const snap = v => Math.round(v / GRID) * GRID;
    while (open.length) {
      const base = [open.pop()];
      for (let i = 0; i < base.length; i++) for (let k = open.length - 1; k >= 0; k--) {
        if (Math.hypot(open[k].x - base[i].x, open[k].z - base[i].z) <= 12) base.push(open.splice(k, 1)[0]);
      }
      const anchor = base.slice().sort((a, b) => a.y - b.y)[0];
      const [dx, dz] = ISLAND.shiftFormer(anchor.x, anchor.z).map(snap);
      /* Basen in einem Ort ziehen mit ihm um; nur die aus dem freien Gelände brauchen eine neue freie Stelle */
      const atPlace = Object.values(ISLAND.FORMER).some(p => Math.hypot(anchor.x - p[0], anchor.z - p[1]) < 120);
      const [ex, ez] = atPlace ? [dx, dz] : this._freeBaseSpot(base, dx, dz);
      const dy = World.heightAt(anchor.x + ex, anchor.z + ez) - anchor.y;
      for (const r of base) { r.x += ex; r.z += ez; r.y += dy; }
    }
    for (const bag of Array.isArray(state.bags) ? state.bags : []) {
      if (!bag || !Number.isFinite(bag.x) || !Number.isFinite(bag.z)) continue;
      const [dx, dz] = ISLAND.shiftFormer(bag.x, bag.z);
      bag.x += dx; bag.z += dz;
      if (Number.isFinite(bag.y)) bag.y = World.heightAt(bag.x, bag.z);
    }
    const things = (Array.isArray(state.vehicles) ? state.vehicles : []).concat(Object.values(state.players || {}));
    for (const t of things) {                        // Autos und Figuren, soweit ein Standort gespeichert ist
      if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.z)) continue;
      const [dx, dz] = ISLAND.shiftFormer(t.x, t.z);
      t.x += dx; t.z += dz;
      if (Number.isFinite(t.y)) t.y = World.heightAt(t.x, t.z);
    }
  },

  /* Die Basis darf nicht in Häusern, auf Straßen, Bauplätzen oder im Meer landen: nächste freie Stelle */
  _freeBaseSpot(base, dx, dz) {
    const free = (ox, oz) => base.every(r => {
      const x = r.x + ox, z = r.z + oz;
      return Math.max(Math.abs(x), Math.abs(z)) < World.HALF - 8 && World.heightAt(x, z) > ISLAND.SEA + 1.2 && !ISLAND.placeAt(x, z)
        && !World._roadsNear(x, z).some(q => World._distToSeg(x, z, q.x1, q.z1, q.x2, q.z2) < q.w / 2 + 3)
        && !World.colliders.some(c => x > c.minX - 2 && x < c.maxX + 2 && z > c.minZ - 2 && z < c.maxZ + 2);
    });
    for (let ring = 0; ring <= 60; ring++)
      for (let k = 0, n = Math.max(1, ring * 8); k < n; k++) {
        const a = k / n * Math.PI * 2;
        const ox = dx + Math.round(Math.cos(a) * ring * 8 / GRID) * GRID, oz = dz + Math.round(Math.sin(a) * ring * 8 / GRID) * GRID;
        if (free(ox, oz)) return [ox, oz];
      }
    return [dx, dz];
  },

  /* Ältere Stände: Bauten auf das neue Gelände setzen – jede zusammenhängende Basis als Ganzes */
  /* regionsDone: Stände mit Geländestand 2 kennen die weichen Regionen schon, nur der Wildnisrand ist neu */
  /* marker: Geländestand des Spielstands (ohne = harte Grenzen, 2 = weiche Regionen, 3 = Trassen nur vom nächsten Stück) */
  _settleStructures(list, marker) {
    if (!Array.isArray(list) || !World._openWorldZones) return;
    const open = list.filter(r => r && [r.x, r.y, r.z].every(Number.isFinite));
    while (open.length) {
      const base = [open.pop()];
      for (let i = 0; i < base.length; i++) for (let k = open.length - 1; k >= 0; k--) {
        if (Math.hypot(open[k].x - base[i].x, open[k].z - base[i].z) <= 6) base.push(open.splice(k, 1)[0]);
      }
      const anchor = base.filter(r => r.type === "foundation").sort((a, b) => a.y - b.y)[0] || base.slice().sort((a, b) => a.y - b.y)[0];
      const before = marker === 3 ? World._legacy(() => World.heightAt(anchor.x, anchor.z))
        : marker === 2 ? World.midHeightAt(anchor.x, anchor.z) : World.oldHeightAt(anchor.x, anchor.z);
      const shift = World.heightAt(anchor.x, anchor.z) - before;
      for (const r of base) r.y += shift;
    }
  },

  /* Einmal deutlich sagen, dass nichts gespeichert wird */
  _warnUnsaved(text) {
    if (this._warnedUnsaved) return;
    this._warnedUnsaved = true;
    UISys.toast(text);
  },

  _savePersistentState() {
    if (!this.enabled() || (NetSys.active && !NetSys.isHost) || typeof localStorage === "undefined") return;
    if (NetSys.active && NetSys.matchMode !== "coop") return;   // Deathmatch-Welten füllen sonst den Speicher
    if (this._saveBlocked) { this._warnUnsaved("Spielstand unlesbar, es wird nicht gespeichert (Pause → Welt neu beginnen)"); return; }
    try {
      const state = this.networkState();
      const local = this.localState();
      const savedPlayer = Object.assign({}, local, {
        inventory: Object.assign({}, local.inventory),
        equip: Object.assign({}, local.equip), skills: Object.assign({}, local.skills), quality: Object.assign({}, local.quality),
        quest: local.quest && Object.assign({}, local.quest),
        hp: local.hp > 0 ? local.hp : 100,
      });
      state.players = { local: savedPlayer };
      localStorage.setItem(this._storageKey(), JSON.stringify({
        version: 2,
        island: 3,                         // Inselgröße 3200 m, Bäume seit dem Nachladen anders verteilt
        terrain: 4,                        // Geländestand mit weichen Grenzen und weichen Pass-Böschungen
        giantDay: this._giantDay || 0,     // sonst käme der Hüne nach dem Neuladen noch einmal
        state,
        profiles: this._storeProfiles(),
      }));
    } catch (error) {
      console.warn("Survival-Speicher konnte nicht geschrieben werden:", error);
      this._warnUnsaved("Speichern fehlgeschlagen: der Browser-Speicher ist voll oder gesperrt");
    }
  },

  _createLoot() {
    const zones = { supplyYard: [], depot: [], woodland: [], trail: [] };
    const designed = World.places.length > 0;      // entworfene Karte: genau die Fundstellen mit Quelle, ohne Obergrenze
    for (const spot of World.pickupSpots) {
      if (designed && !spot.source) continue;      // Waffen-/Munitionsplätze der Häuser sind keine Rohstoffe
      const sourceId = spot.source === "farm" ? "woodland"
        : spot.source === "port" ? "supplyYard"
          : spot.x < 0 ? (spot.z < 0 ? "supplyYard" : "woodland")
            : (spot.z < 0 ? "depot" : "trail");
      zones[sourceId].push(spot);
    }
    let index = 0;
    for (const sourceId of Object.keys(SURVIVAL_SOURCES)) {
      const source = SURVIVAL_SOURCES[sourceId];
      for (const spot of zones[sourceId].slice(0, designed ? Infinity : 8)) {
        const kind = source.items[(index + Math.floor(World.generationSeed % source.items.length)) % source.items.length];
        const amount = 1 + ((index + Math.floor(World.generationSeed / 7)) % 3);
        const group = this._buildLoot(kind);
        const y = World.heightAt(spot.x, spot.z);
        group.position.set(spot.x, y, spot.z);
        group.rotation.y = (index * 2.4) % (Math.PI * 2);
        this.scene.add(group);
        this.loot.push({
          id: "loot-" + index, kind, amount, source: source.name, x: spot.x, y, z: spot.z,
          group, active: true, respawn: 0,
        });
        index++;
      }
    }
  },

  _buildLoot(kind) {
    return ItemModels.build(kind);
  },

  /* Kleine Dinge sieht man ohnehin nicht weit: ferne Beute gar nicht erst zeichnen */
  _cullLoot() {
    const p = Player.pos;
    for (const item of this.loot) {
      const model = item.group.children[0];
      if (model) model.visible = Math.abs(item.x - p.x) < 80 && Math.abs(item.z - p.z) < 80;
    }
  },

  /* Ring unter dem Gegenstand, den F gerade aufheben würde */
  _markTarget(item) {
    if (!this._ring) {
      this._ring = new THREE.Mesh(new THREE.TorusGeometry(.42, .022, 4, 24),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .75, depthWrite: false }));
      this._ring.rotation.x = Math.PI / 2;
    }
    if (item) { this._ring.position.set(item.x, item.y + .03, item.z); if (this._ring.parent !== this.scene) this.scene.add(this._ring); }
    else if (this._ring.parent) this._ring.parent.remove(this._ring);
  },

  _positionFor(id) {
    if (!NetSys.active || id === NetSys.peerId) return Player.pos;
    if (NetSys.isHost && NetSys._actors && NetSys._actors[id]) return NetSys._actors[id];
    const peer = NetSys.peers[id];
    if (!peer || performance.now() - peer.lastSeen > 5000) return null;
    return peer.group.position;
  },

  /* ein Spieltag dauert vier Minuten (wie der Lauf der Sonne) */
  daysAlive(state) { return 1 + Math.floor((state.alive || 0) / 240); },
  survivedText(state) {
    const s = Math.round(state.alive || 0);
    return this.daysAlive(state) + (this.daysAlive(state) === 1 ? " Tag" : " Tage") + " (" + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") + " Min.)";
  },

  tickStamina(dt, sprinting, moving) {
    if (!this.enabled()) return 100;
    const state = this.localState();
    if (sprinting && moving && state.stamina > 0) state.stamina = Math.max(0, state.stamina - dt * 25 * (1 - .15 * this.skill(state, "endurance")));
    else state.stamina = Math.min(100, state.stamina + dt * (moving ? 10 : 18));
    return state.stamina;
  },

  requestAction(action) {
    if (!this.enabled() || !Game.state.started || Game.state.dead) return false;
    if (NetSys.active && NetSys.connected && !NetSys.isHost) {
      NetSys._send({ t: "survivalAction", action, seq: ++NetSys._actionSeq });
      return true;
    }
    return this.handleAction(this._localId(), action);
  },

  handleNetworkAction(id, action) {
    if (!this.enabled() || !NetSys.active || !NetSys.isHost
        || typeof id !== "string" || id.length > 64) return false;
    return this.handleAction(id, action);
  },

  handleAction(id, action) {
    const move = typeof action === "string" && /^(chest|vehicle)(Put|Take):([a-zA-Z_0-9]{1,24}):(one|stack|all)$/.exec(action);
    if (move) return this.transfer(id, move[1], move[2] === "Put", move[3], move[4]);
    const mod = typeof action === "string" && /^(attach|detach):(sight|suppressor|extMag|muzzle|mag):([a-z]{1,12})$/.exec(action);
    const item = mod || (typeof action === "string" && /^(use|equip|unequip|drop|craft|harvest|build|skill|buy|sell|repair):([a-zA-Z_0-9]{1,24})$/.exec(action));
    if (item) {
      const msg = mod ? this[mod[1]](id, mod[2], mod[3]) : this.itemAction(id, item[1], item[2]);
      if (!msg) return false;
      const failed = msg[0] === "!";
      if (id === this._localId()) UISys.toast(failed ? msg.slice(1) : msg);
      else if (NetSys.isHost) NetSys._sendToPeer(id, { t: "note", text: failed ? msg.slice(1) : msg });
      if (failed) return false;
      this.updateHud();
      this._broadcastState();
      this._savePersistentState();
      return true;
    }
    const allowed = ["loot", "eat", "drink", "bandage", "medkit", "filter", "build",
      "buildStation", "buildStorage", "buildGate", "toggleGate", "door", "storageStore", "storageTake",
      "vehicleStore", "vehicleTake", "vehicleRefuel", "vehicleRepair", "repair", "quest", "mission", "horn"];
    const scrapId = typeof action === "string" && /^dismantle:([\w-]{1,80})$/.exec(action);
    if (!scrapId && !allowed.includes(action)) return false;
    const pos = this._positionFor(id);
    if (!pos) return false;
    if (action === "horn") return this.honk(id);
    const state = this._ensurePlayer(id);
    if (scrapId) {
      const msg = this.dismantle(id, scrapId[1]);
      if (!msg) return false;
      this._notify(id, msg.replace(/^!/, ""));
      if (msg[0] === "!") return false;
      this.updateHud(); this._broadcastState(); this._savePersistentState();
      return true;
    }
    let changed = false;
    let message = "";
    const plain = { build: "wall", buildStation: "bench", buildStorage: "storage", buildGate: "gate" }[action];
    if (plain) {                                   // sonst bliebe ein fehlgeschlagener Bau stumm
      const cost = SURVIVAL_STRUCTURE_DEFS[plain].refund;
      if (Object.keys(cost).some(k => !(state.inventory[k] >= cost[k]))) { this._notify(id, "Material fehlt"); return false; }
    }
    /* F: Beute und Beutesack zuerst, sonst das nächste Ziel (dieselbe Wahl wie die Anzeige) */
    const use = action === "loot" && !this.pickupAt(pos) && this.useTarget(id, pos);
    if (use) {
      if (use.kind === "door") return this.handleAction(id, "door");
      const msg = use.kind === "plot" ? this.usePlot(id, use.s) : use.kind === "collector" ? this.useCollector(id, use.s)
        : use.kind === "generator" ? this.useGenerator(id, use.s) : use.kind === "turret" ? this.useTurret(id, use.s)
        : use.kind === "scoop" ? this.scoopWater(id) : use.kind === "pump" ? this.fillCan(id) : this.fish(id, pos);
      this._notify(id, msg.replace(/^!/, ""));
      if (msg[0] === "!") return false;
      this.updateHud(); this._broadcastState(); this._savePersistentState();
      return true;
    }
    if (action === "loot") {
      let nearest = null, best = 2.2 * 2.2;
      for (const item of this.loot) {
        if (!item.active) continue;
        const dx = item.x - pos.x, dz = item.z - pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < best && Math.abs((pos.y || 0) - item.y) < 2.2) { nearest = item; best = d2; }
      }
      const bag = !nearest && this.nearestBag(pos);
      if (bag) {
        const got = this.lootBag(state, bag);
        if (!got) { this._notify(id, "Inventar voll"); return false; }
        message = "Eingesammelt: " + got;
        changed = true;
      }
      if (nearest) {
        let n = nearest.amount;                                   // so viel, wie noch getragen werden kann
        while (n > 0 && !this.canCarry(state.inventory, nearest.kind, n, state)) n--;
        if (n <= 0) {
          this._notify(id, "Inventar voll");
          return false;
        }
        /* das erste Stück bringt seinen Zustand mit; sonst zählt das bessere */
        if (this.wears(nearest.kind)) {
          const found = this.lootQuality(nearest), had = state.inventory[nearest.kind] > 0;
          (state.quality = state.quality || {})[nearest.kind] = had ? Math.max(found, this.qualityOf(state, nearest.kind)) : found;
        }
        state.inventory[nearest.kind] += n;
        message = nearest.source + ": " + SURVIVAL_ITEMS[nearest.kind] + " +" + n;
        if (n < nearest.amount) {                                 // der Rest bleibt liegen
          nearest.full = nearest.full || nearest.amount;
          nearest.amount -= n;
          message += " (Rest " + nearest.amount + " bleibt)";
        } else {
          nearest.amount = nearest.full || nearest.amount;        // wächst vollständig nach
          nearest.active = false;
          nearest.respawn = 55 + (nearest.x * 17 + nearest.z * 31 + World.generationSeed) % 35;
          if (nearest.respawn < 55) nearest.respawn += 35;
          nearest.group.visible = false;
        }
        changed = true;
      }
    } else if (action === "eat" && (state.inventory.cannedFood > 0 || state.inventory.berries > 0) && state.hunger < 100) {
      const food = state.inventory.cannedFood > 0 ? "cannedFood" : "berries";
      state.inventory[food]--;
      state.hunger = Math.min(100, state.hunger + (food === "cannedFood" ? 48 : 32));
      message = food === "cannedFood" ? "Dosenproviant gegessen" : "Beeren gegessen";
      changed = true;
    } else if (action === "drink" && state.inventory.water > 0 && state.thirst < 100) {
      state.inventory.water--;
      state.thirst = Math.min(100, state.thirst + 40);
      message = "Wasser getrunken";
      changed = true;
    } else if (action === "bandage" && state.inventory.cloth >= 2 && state.hp < 100) {
      state.inventory.cloth -= 2;
      state.hp = Math.min(100, state.hp + 35);
      if (id === this._localId()) Player.hp = state.hp;
      message = "Feldverband hergestellt und angelegt";
      changed = true;
    } else if (action === "medkit" && state.inventory.cloth >= 1 && state.inventory.herbs >= 2 && state.hp < 100) {
      state.inventory.cloth--;
      state.inventory.herbs -= 2;
      state.hp = Math.min(100, state.hp + 55);
      if (id === this._localId()) Player.hp = state.hp;
      message = "Kräuterumschlag hergestellt und angelegt";
      changed = true;
    } else if (action === "filter" && state.inventory.cloth >= 1 && state.inventory.wood >= 1 && state.thirst < 100) {
      state.inventory.cloth--;
      state.inventory.wood--;
      state.thirst = Math.min(100, state.thirst + 45);
      message = "Filterflasche hergestellt und benutzt";
      changed = true;
    } else if (action === "build" && state.inventory.wood >= 4 && state.inventory.scrap >= 2) {
      if (this._placeBarrier(id)) {
        state.inventory.wood -= 4;
        state.inventory.scrap -= 2;
        message = "Schutzwand errichtet";
        changed = true;
      } else this._notify(id, "Hier ist kein Platz");
    } else if (action === "buildStation" && state.inventory.wood >= 6 && state.inventory.scrap >= 2) {
      if (this._placeStructure(id, "bench")) {
        state.inventory.wood -= 6; state.inventory.scrap -= 2;
        message = "Werkbank errichtet"; changed = true;
      } else this._notify(id, "Hier ist kein Platz");
    } else if (action === "buildStorage" && state.inventory.wood >= 4 && state.inventory.scrap >= 1) {
      if (this._placeStructure(id, "storage")) {
        state.inventory.wood -= 4; state.inventory.scrap--;
        message = "Lagerkiste errichtet"; changed = true;
      } else this._notify(id, "Hier ist kein Platz");
    } else if (action === "buildGate" && state.inventory.wood >= 5 && state.inventory.scrap >= 2) {
      if (this._placeStructure(id, "gate")) {
        state.inventory.wood -= 5; state.inventory.scrap -= 2;
        message = "Tor errichtet"; changed = true;
      } else this._notify(id, "Hier ist kein Platz");
    } else if (action === "door" || (action === "toggleGate" && this._nearestStructure(pos, "door"))) {
      const msg = this.toggleDoor(id);
      if (msg) { message = msg.replace(/^!/, ""); changed = msg[0] !== "!"; if (!changed) this._notify(id, message); }
    } else if (action === "toggleGate") {
      const gate = this._nearestStructure(pos, "gate");
      if (gate) {
        this._setStructureOpen(gate, !gate.opened);
        message = gate.opened ? "Tor geoeffnet" : "Tor geschlossen";
        changed = true;
      }
    } else if (action === "storageStore" || action === "storageTake") {
      const storage = this._nearestStructure(pos, "storage");
      if (storage) {
        const source = action === "storageStore" ? state.inventory : storage.storage;
        const target = action === "storageStore" ? storage.storage : state.inventory;
        const kind = Object.keys(source).find(item => source[item] > 0
          && (action === "storageStore"
            ? ((target[item] || 0) < SURVIVAL_STRUCTURE_DEFS.storage.slots * this.STACK_SIZE
              && ((target[item] || 0) % this.STACK_SIZE > 0
                || this.storageSlots(storage) < SURVIVAL_STRUCTURE_DEFS.storage.slots))
            : this.canCarry(target, item, Math.min(this.STACK_SIZE, source[item]))));
        if (kind) {
          const amount = Math.min(this.STACK_SIZE - ((target[kind] || 0) % this.STACK_SIZE), source[kind]);
          source[kind] -= amount;
          target[kind] = (target[kind] || 0) + amount;
          if (!source[kind]) delete source[kind];
          message = "Lager: " + SURVIVAL_ITEMS[kind] + " " + (action === "storageStore" ? "+" : "-") + amount;
          changed = true;
        }
      }
    } else if (action === "vehicleStore") {
      const vehicle = this._nearVehicle(pos);
      if (vehicle) {
        const kinds = Object.keys(state.inventory);
        const kind = kinds.find(item => state.inventory[item] > 0
          && (vehicle.cargo[item] || 0) < vehicle.cargoSlots * this.STACK_SIZE
          && ((vehicle.cargo[item] || 0) % this.STACK_SIZE > 0
            || this.vehicleCargoSlots(vehicle) < vehicle.cargoSlots));
        if (kind) {
          const amount = Math.min(this.STACK_SIZE - ((vehicle.cargo[kind] || 0) % this.STACK_SIZE),
            state.inventory[kind]);
          state.inventory[kind] -= amount;
          vehicle.cargo[kind] = (vehicle.cargo[kind] || 0) + amount;
          message = "Fahrzeuglager: " + SURVIVAL_ITEMS[kind] + " +" + amount;
          changed = true;
        }
      }
    } else if (action === "vehicleTake") {
      const vehicle = this._nearVehicle(pos);
      if (vehicle) {
        const kind = Object.keys(vehicle.cargo).find(item => vehicle.cargo[item] > 0);
        if (kind && this.canCarry(state.inventory, kind, Math.min(this.STACK_SIZE, vehicle.cargo[kind]))) {
          const amount = Math.min(this.STACK_SIZE, vehicle.cargo[kind]);
          vehicle.cargo[kind] -= amount;
          if (!vehicle.cargo[kind]) delete vehicle.cargo[kind];
          state.inventory[kind] += amount;
          message = "Fahrzeuglager: " + SURVIVAL_ITEMS[kind] + " -" + amount;
          changed = true;
        }
      }
    } else if (action === "vehicleRefuel" && state.inventory.fuelCan > 0) {
      const vehicle = this._nearVehicle(pos);
      if (vehicle && VehicleSys.refuel(vehicle, 40) > 0) {
        state.inventory.fuelCan--;
        state.inventory.emptyCan = (state.inventory.emptyCan || 0) + 1;   // der Kanister bleibt
        message = "Fahrzeug mit Treibstoff versorgt";
        changed = true;
      }
    } else if (action === "repair" || (action === "vehicleRepair" && !this._nearVehicle(pos))) {
      message = this.repairStructure(id);
      if (message.startsWith("!")) { this._notify(id, message.slice(1)); return false; }
      changed = !!message;
    } else if (action === "vehicleRepair" && state.inventory.scrap >= 2 && state.inventory.wood >= 1) {
      const vehicle = this._nearVehicle(pos);
      if (vehicle && VehicleSys.repair(vehicle, 55) > 0) {
        state.inventory.scrap -= 2;
        state.inventory.wood--;
        message = "Fahrzeug mit Metallteilen und Holz repariert";
        changed = true;
      }
    } else if (action === "mission" && (World.inSafeZone(pos.x, pos.z) || this.nearTrader(pos))) {
      const msg = this.turnInMission(id, state);
      message = msg.replace(/^!/, "");
      if (id !== this._localId()) NetSys._sendToPeer(id, { t: "note", text: message });
      else if (msg[0] === "!") UISys.toast(message);
      changed = msg[0] !== "!";
    } else if (action === "quest" && (World.inSafeZone(pos.x, pos.z) || this.nearTrader(pos))) {
      const say = text => {
        if (id === this._localId()) UISys.toast(text);
        else if (NetSys.isHost) NetSys._sendToPeer(id, { t: "note", text });
      };
      if (!state.quest) {
        state.quest = { index: (state.orders || 0) % ORDERS.length };
        const order = ORDERS[state.quest.index];
        message = "Auftrag angenommen: " + order.required + " × " + ITEM_DEFS[order.kind].name;
        if (id !== this._localId()) say(message);
        changed = true;
      } else {
        const order = ORDERS[state.quest.index];
        const after = Object.assign({}, state.inventory);
        after[order.kind] = (after[order.kind] || 0) - order.required;
        if (after[order.kind] < 0) say("Auftrag: " + ITEM_DEFS[order.kind].name + " " + (state.inventory[order.kind] || 0) + "/" + order.required);
        else if (!this.canCarry(after, "token", order.tokens, state)) say("Kein Platz für die Marken");
        else {
          state.inventory[order.kind] -= order.required;
          this.give(state, "token", order.tokens);
          state.orders = (state.orders || 0) + 1;
          state.quest = null;
          message = "Auftrag abgeschlossen: " + order.tokens + " Marken";
          if (id !== this._localId()) say(message);     // lokal meldet es das Ende von handleAction
          changed = true;
        }
      }
    }

    if (changed) {
      if (id === this._localId()) {
        Player.hp = state.hp;
        UISys.toast(message);
      }
      this.updateHud();
      this._broadcastState();
      this._savePersistentState();
      if (action.startsWith("vehicle") && NetSys.active && NetSys.isHost) {
        const vehicle = this._nearVehicle(pos);
        if (vehicle) NetSys.sendVehicleState(vehicle);
      }
    } else if (id === this._localId()) {
      UISys.toast(action === "loot" ? "Nichts zum Sammeln in Reichweite" : "Ressourcen fehlen oder Bedarf ist gedeckt");
    }
    return changed;
  },

  _placeBarrier(id) {
    return this._placeStructure(id, "wall");
  },

  _placeStructure(id, type) {
    const pos = this._positionFor(id);
    const def = SURVIVAL_STRUCTURE_DEFS[type];
    if (!pos || !def) return false;
    const yaw = id === this._localId() ? Game.state.yaw : (NetSys.peers[id] ? NetSys.peers[id].tyaw - Math.PI : 0);
    const x = Math.round(pos.x - Math.sin(yaw) * 3);
    const z = Math.round(pos.z - Math.cos(yaw) * 3);
    const y = World.heightAt(x, z);
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    const halfX = def.width / 2 * c + def.depth / 2 * s;
    const halfZ = def.width / 2 * s + def.depth / 2 * c;
    const collider = { minX: x - halfX, maxX: x + halfX, minZ: z - halfZ,
      maxZ: z + halfZ, minY: y, maxY: y + def.height };
    for (const other of World.colliders) {
      if (other.maxY !== undefined && other.maxY < y || other.minY !== undefined && other.minY > y + def.height) continue;
      if (collider.minX < other.maxX && collider.maxX > other.minX
          && collider.minZ < other.maxZ && collider.maxZ > other.minZ) return false;
    }
    const record = {
      id: type + "-" + id + "-" + (++this._structureCounter), type, x, y, z, yaw,
      hp: 100, opened: false, storage: {}, collider, owner: this._ownerKey(id),
      minimapRect: { x, z, w: def.width, d: def.depth, c: "#a18a69" },
    };
    this._createStructureModel(record);
    this.structures.push(record);
    record.group.updateMatrixWorld(true);
    return true;
  },

  _createStructureModel(record) {
    const def = SURVIVAL_STRUCTURE_DEFS[record.type] || SURVIVAL_STRUCTURE_DEFS.wall;
    record.group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: def.color, roughness: .9 });
    record.meshes = this._parts(record.type).map(([w, h, d, ox, oy, oz]) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(ox, oy + h / 2, oz || 0);
      mesh.castShadow = true;
      mesh.userData.structure = record;
      record.group.add(mesh);
      return mesh;
    });
    record.mesh = record.meshes[0];
    record.group.position.set(record.x, record.y, record.z);
    record.group.rotation.y = record.yaw;
    this.scene.add(record.group);
    record.colliders = this._structureColliders(record);
    record.collider = record.colliders[0];
    World.minimapRects.push(record.minimapRect);
    if (record.type === "campfire") {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(.24, .6, 7), new THREE.MeshBasicMaterial({ color: 0xffa02e }));
      flame.position.y = .55;
      record.group.add(flame);
    }
    if (record.type === "plot") this._growLook(record);
    if (record.type === "lamp" || record.type === "turret" || record.type === "generator") this._baseLook(record);
    this._setStructureOpen(record, this._openable(record) && record.opened);
  },

  _parts(type) {
    const def = SURVIVAL_STRUCTURE_DEFS[type] || SURVIVAL_STRUCTURE_DEFS.wall;
    return def.parts || [[def.width, def.height, def.depth, 0, 0]];
  },
  _openable(record) { return record.type === "gate" || record.type === "door"; },

  _structureColliders(record) {
    const c = Math.abs(Math.cos(record.yaw)), s = Math.abs(Math.sin(record.yaw));
    return this._parts(record.type).map(([w, h, d, ox, oy, oz = 0]) => {
      const x = record.x + Math.cos(record.yaw) * ox + Math.sin(record.yaw) * oz,
        z = record.z - Math.sin(record.yaw) * ox + Math.cos(record.yaw) * oz;
      const halfX = w / 2 * c + d / 2 * s, halfZ = w / 2 * s + d / 2 * c;
      return { minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ,
        minY: record.y + oy, maxY: record.y + oy + h };
    });
  },

  _setStructureOpen(record, opened) {
    const remove = (list, item) => {
      const i = list.indexOf(item);
      if (i >= 0) list.splice(i, 1);
    };
    record.colliders.forEach(c => remove(World.colliders, c));
    record.meshes.forEach(m => { remove(World.blockers, m); remove(World.shootTargets, m); m.visible = !opened; });
    record.opened = opened;
    if (!opened) {
      if ((SURVIVAL_STRUCTURE_DEFS[record.type] || {}).walkable) { World.shootTargets.push(...record.meshes); return; }
      World.colliders.push(...record.colliders);
      World.blockers.push(...record.meshes);
      World.shootTargets.push(...record.meshes);
    }
  },

  /* ---------- Rasterbau ---------- */
  /* Wohin käme das Bauteil? Ausgehend vom Punkt vor dem Spieler aufs Raster gerundet. */
  gridSpot(type, pos, yaw) {
    const def = SURVIVAL_STRUCTURE_DEFS[type];
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const px = pos.x + fx * 2.6, pz = pos.z + fz * 2.6;
    const cell = v => Math.round(v / GRID) * GRID, edge = v => Math.round((v - GRID / 2) / GRID) * GRID + GRID / 2;
    let x = px, z = pz, rot = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
    if (def.grid === "cell") { x = cell(px); z = cell(pz); rot = 0; }
    else if (def.grid === "climb") { x = cell(px); z = cell(pz); }           // steigt in Blickrichtung
    else if (def.grid === "edge") {
      if (Math.abs(fz) >= Math.abs(fx)) { x = cell(px); z = edge(pz); rot = 0; }
      else { x = edge(px); z = cell(pz); rot = Math.PI / 2; }
    }
    const floor = this.structures.find(s => s.type === "foundation" && Math.abs(s.x - x) <= GRID / 2 + .1 && Math.abs(s.z - z) <= GRID / 2 + .1
      && Math.abs(s.y + .3 - pos.y) < 2.5);
    let y = floor && type !== "foundation" ? floor.y + .3 : World.heightAt(x, z);
    if (def.raise) {
      const wall = this.structures.find(s => (s.type === "housewall" || s.type === "windowwall" || s.type === "doorframe") && Math.hypot(s.x - x, s.z - z) <= GRID / 2 + .1);
      if (!wall) return { error: "Ein Dach braucht eine Wand darunter" };
      y = wall.y + def.raise;
    }
    if (type === "door") {
      const frame = this.structures.find(s => s.type === "doorframe" && Math.hypot(s.x - x, s.z - z) < .5);
      if (!frame) return { error: "Eine Tür braucht einen Türrahmen" };
      y = frame.y; rot = frame.yaw;
    }
    return { x, y, z, yaw: rot };
  },

  buildPiece(id, type) {
    const def = SURVIVAL_STRUCTURE_DEFS[type], state = this._ensurePlayer(id), pos = this._positionFor(id);
    if (!def || !def.cost || !pos) return "";
    if (Object.keys(def.cost).some(k => !(state.inventory[k] >= def.cost[k]))) return "!Material fehlt";
    if (this.structures.length >= 250) return "!Zu viele Bauteile auf der Karte";
    const yaw = id === this._localId() ? Game.state.yaw : (NetSys._actors[id] ? NetSys._actors[id].yaw : 0);
    const spot = this.gridSpot(type, pos, yaw);
    if (spot.error) return "!" + spot.error;
    if (World.inSafeZone(spot.x, spot.z)) return "!In der sicheren Zone darf nicht gebaut werden";
    if (World._wet(spot.x, spot.z)) return "!Im Wasser lässt sich nicht bauen";
    if (this.structures.some(s => s.type === type && Math.hypot(s.x - spot.x, s.z - spot.z) < .5 && Math.abs(s.y - spot.y) < 1)) return "!Hier steht schon eines";
    const record = { id: type + "-" + id + "-" + (++this._structureCounter) + "-" + Date.now() % 100000, type,
      x: spot.x, y: spot.y, z: spot.z, yaw: spot.yaw, hp: 100, opened: false, storage: {}, owner: this._ownerKey(id),
      plantedAt: type === "collector" ? Date.now() : 0,                  // Sammler: ab jetzt füllt er sich
      minimapRect: { x: spot.x, z: spot.z, w: def.width, d: def.depth, c: "#a18a69" } };
    // Nicht in Häuser, Autos oder Felsen bauen
    const own = this.structures.reduce((set, s) => (s.colliders.forEach(c => set.add(c)), set), new Set());
    const blocked = this._structureColliders(record).some(a => World.colliders.some(o => !own.has(o)
      && a.minX < o.maxX - .3 && a.maxX > o.minX + .3 && a.minZ < o.maxZ - .3 && a.maxZ > o.minZ + .3
      && a.minY < (o.maxY === undefined ? 1e9 : o.maxY) - .3 && a.maxY > (o.minY === undefined ? -1e9 : o.minY) + .3));
    if (blocked) return "!Hier ist kein Platz";
    for (const k in def.cost) state.inventory[k] -= def.cost[k];
    this._createStructureModel(record);
    this.structures.push(record);
    this._lightBase();
    record.group.updateMatrixWorld(true);
    this.addXp(state, 5);
    return def.name + " gebaut";
  },

  toggleDoor(id) {
    const pos = this._positionFor(id), door = pos && this._nearestStructure(pos, "door");
    if (!door) return "";
    if (door.owner !== this._ownerKey(id)) return "!Diese Tür gehört jemand anderem";
    this._setStructureOpen(door, !door.opened);
    return door.opened ? "Tür geöffnet" : "Tür geschlossen";
  },

  _nearVehicle(pos) {
    let nearest = null, best = 4 * 4;
    for (const vehicle of VehicleSys.vehicles) {
      const d2 = (vehicle.x - pos.x) ** 2 + (vehicle.z - pos.z) ** 2;
      if (d2 < best) { nearest = vehicle; best = d2; }
    }
    return nearest;
  },

  vehicleCargoSlots(vehicle) {
    return Object.values(vehicle.cargo).reduce((slots, amount) => slots + Math.ceil(amount / this.STACK_SIZE), 0);
  },

  /* Gezielt umladen: welcher Gegenstand und wie viel (1, ein Stapel, alles) */
  transfer(id, where, put, kind, amount) {
    if (!this.enabled() || !Object.prototype.hasOwnProperty.call(ITEM_DEFS, kind)) return false;
    const pos = this._positionFor(id), state = this._ensurePlayer(id);
    const box = pos && (where === "chest" ? this._nearestStructure(pos, "storage") : this._nearVehicle(pos));
    if (!box) return false;
    const content = where === "chest" ? box.storage : box.cargo;
    const slots = where === "chest" ? SURVIVAL_STRUCTURE_DEFS.storage.slots : box.cargoSlots;
    const source = put ? state.inventory : content, target = put ? content : state.inventory;
    let n = Math.min(source[kind] || 0, amount === "one" ? 1 : amount === "stack" ? this.STACK_SIZE : 999);
    if (put) {                                              // Platz im Behälter
      const used = Object.values(content).reduce((sum, v) => sum + Math.ceil(v / this.STACK_SIZE), 0);
      const open = (this.STACK_SIZE - ((content[kind] || 0) % this.STACK_SIZE)) % this.STACK_SIZE;
      n = Math.min(n, open + Math.max(0, slots - used) * this.STACK_SIZE);
    } else {
      while (n > 0 && !this.canCarry(state.inventory, kind, n, state)) n--;
    }
    const say = text => { if (id === this._localId()) UISys.toast(text); else if (NetSys.isHost) NetSys._sendToPeer(id, { t: "note", text }); };
    if (n <= 0) { if (source[kind] > 0) say(put ? "Kein Platz mehr" : "Zu schwer oder kein Platz"); return false; }
    source[kind] -= n;
    if (!source[kind] && source === content) delete source[kind];
    target[kind] = (target[kind] || 0) + n;
    say((where === "chest" ? "Lager: " : "Fahrzeuglager: ") + SURVIVAL_ITEMS[kind] + (put ? " +" : " -") + n);
    if (where === "vehicle" && NetSys.active && NetSys.isHost) NetSys.sendVehicleState(box);
    this.updateHud(); this._broadcastState(); this._savePersistentState();
    return true;
  },

  storageSlots(storage) {
    return Object.values(storage.storage).reduce((slots, amount) => slots + Math.ceil(amount / this.STACK_SIZE), 0);
  },

  pickupAt(pos) {
    return this.loot.some(l => l.active && Math.hypot(l.x - pos.x, l.z - pos.z) < 2.2 && Math.abs((pos.y || 0) - l.y) < 2.2) || !!this.nearestBag(pos);
  },
  useTarget(id, pos) {
    let best = null, bd = Infinity;
    for (const [kind, range] of [["door", 4], ["plot", 2.2], ["collector", 2.6], ["generator", 2.6], ["turret", 2.6]]) {
      const s = this._nearestStructure(pos, kind);
      const d = s ? Math.hypot(s.x - pos.x, s.z - pos.z) : Infinity;
      if (d < range && d < bd) { best = { kind, s }; bd = d; }
    }
    if (best) return best;
    if (this.nearPump(pos) && this._ensurePlayer(id).inventory.emptyCan > 0) return { kind: "pump" };
    /* am Wasser: mit Angel wird geangelt, geduckt (oder ohne Angel) Wasser geschöpft */
    const actor = NetSys.active && id !== NetSys.peerId && NetSys._actors && NetSys._actors[id];
    const low = actor ? actor.crouch : Player.crouching;
    if (this.canFish(id, pos) && !low) return { kind: "fish" };
    return World.nearWater(pos.x, pos.z, 2.5) ? { kind: "scoop" } : null;
  },

  _nearestStructure(pos, type) {
    let nearest = null, best = 4 * 4;
    for (const structure of this.structures) {
      if (structure.type !== type) continue;
      const d2 = (structure.x - pos.x) ** 2 + (structure.z - pos.z) ** 2;
      if (d2 < best) { nearest = structure; best = d2; }
    }
    return nearest;
  },

  _removeStructure(record) {
    this._setStructureOpen(record, true);
    this.scene.remove(record.group);
    Util.disposeGroup(record.group);
    const n = World.minimapRects.indexOf(record.minimapRect);
    if (n >= 0) World.minimapRects.splice(n, 1);
  },

  /* Was sich gerade abreißen ließe: Teile in Reichweite, auf denen nichts steht, das nächste zuerst */
  dismantleTargets(pos) {
    const d = s => Math.hypot(s.x - pos.x, s.z - pos.z);
    return this.structures.filter(s => this._reachable(s, pos) && !this._carries(s)).sort((a, b) => d(a) - d(b));
  },
  _reachable(s, pos) { return Math.hypot(s.x - pos.x, s.z - pos.z) < 3.2 && Math.abs((pos.y || 0) - s.y) < 3.5; },
  /* Trägt das Teil noch etwas? */
  _carries(record) {
    const near = (o, r) => Math.abs(o.x - record.x) <= r && Math.abs(o.z - record.z) <= r;
    const others = this.structures.filter(o => o !== record);
    if (record.type === "foundation") return others.some(o => near(o, GRID / 2 + .1) && o.y > record.y + .1);
    if (record.type === "doorframe" && others.some(o => o.type === "door" && near(o, .5))) return true;
    if (record.type !== "doorframe" && record.type !== "housewall" && record.type !== "windowwall") return false;
    return others.some(roof => roof.type === "roof" && Math.hypot(roof.x - record.x, roof.z - record.z) <= GRID / 2 + .1
      && !others.some(o => (o.type === "doorframe" || o.type === "housewall" || o.type === "windowwall") && Math.hypot(roof.x - o.x, roof.z - o.z) <= GRID / 2 + .1));
  },
  /* Eigenes Bauteil abbauen: halbes Material zurück, Inhalt und Übriges als Beutesack */
  dismantle(id, target) {
    const pos = this._positionFor(id), record = this.structures.find(s => s.id === target);
    if (!pos || !record || !this._reachable(record, pos)) return "!Kein Bauteil in Reichweite";
    const def = SURVIVAL_STRUCTURE_DEFS[record.type];
    if (record.owner !== this._ownerKey(id)) return "!Das hat jemand anderes gebaut";
    if (this._carries(record)) return "!Darauf steht noch etwas – erst das abbauen";
    const state = this._ensurePlayer(id), spill = Object.assign({}, record.storage);
    const cost = def.cost || def.refund || {};
    for (const kind in cost) {
      let n = Math.floor(cost[kind] / 2);
      while (n > 0 && this.canCarry(state.inventory, kind, 1, state)) { this.give(state, kind, 1); n--; }
      if (n) spill[kind] = (spill[kind] || 0) + n;
    }
    this._removeStructure(record);
    this.structures.splice(this.structures.indexOf(record), 1);
    this._lightBase();
    this.dropBag(record.x, record.z, spill);
    return def.name + " abgerissen";
  },

  damageStructure(record, amount) {
    if (!record || !this.structures.includes(record) || !Number.isFinite(amount) || amount <= 0
        || (NetSys.active && !NetSys.isHost)) return false;
    const tough = ((SURVIVAL_STRUCTURE_DEFS[record.type] || {}).hp || 100) * (record.metal ? 2.5 : 1);
    record.hp = Math.max(0, record.hp - Math.min(amount, 250) * 100 / tough);
    if (record.hp <= 0) {
      this.dropBag(record.x, record.z, record.storage);        // Inhalt bleibt als Beutesack liegen
      this._removeStructure(record);
      this.structures.splice(this.structures.indexOf(record), 1);
      this._lightBase();                        // ohne Erzeuger geht das Licht aus
    } else {
      this._updateStructureLook(record);
      this._damaged = true;                       // Horden treffen oft: gebündelt verschicken
      return true;
    }
    this._broadcastState();
    this._savePersistentState();
    return true;
  },

  _syncStructures(records) {
    if (!Array.isArray(records)) return;
    const validRecords = records.filter(r => r && typeof r.id === "string");
    const known = new Set(validRecords.map(r => r.id));
    for (const structure of this.structures.slice()) {
      if (!known.has(structure.id)) {
        this._removeStructure(structure);
        this.structures.splice(this.structures.indexOf(structure), 1);
      }
    }
    for (const r of validRecords) {
      const type = r.type || "wall";
      if (r.id.length > 80 || ![r.x, r.y, r.z, r.yaw].every(Number.isFinite)
          || Math.abs(r.x) > World.HALF - 5 || Math.abs(r.z) > World.HALF - 5
          || !Object.prototype.hasOwnProperty.call(SURVIVAL_STRUCTURE_DEFS, type)) continue;
      const existing = this.structures.find(s => s.id === r.id);
      if (existing) {
        existing.hp = Number.isFinite(r.hp) ? Util.clamp(r.hp, 1, 100) : existing.hp;
        if (existing.type !== type) continue;
        existing.metal = r.metal === true;
        if (existing.type === "plot" && ((existing.plantedAt || 0) !== (+r.plantedAt || 0) || (existing.veg || "") !== (r.veg === "potato" ? "potato" : ""))) { existing.veg = r.veg === "potato" ? "potato" : ""; existing.plantedAt = +r.plantedAt || 0; this._growLook(existing); }
        if (this._openable(existing) && existing.opened !== (r.opened === true)) this._setStructureOpen(existing, r.opened === true);
        if (["storage", "generator", "turret"].includes(existing.type) && r.storage && typeof r.storage === "object") {
          existing.storage = this._sanitizeStorage(r.storage, type);
        }
        if (["lamp", "turret", "generator"].includes(existing.type)) this._baseLook(existing);
        this._updateStructureLook(existing);
        continue;
      }
      const record = { id: r.id, x: r.x, y: r.y, z: r.z, yaw: r.yaw, metal: r.metal === true, veg: r.veg === "potato" ? "potato" : "",
        type, opened: r.opened === true, owner: typeof r.owner === "string" ? r.owner.slice(0, 64) : "host",
        hp: Number.isFinite(r.hp) ? Util.clamp(r.hp, 1, 100) : 100,
        storage: this._sanitizeStorage(r.storage || {}, type), plantedAt: Util.clamp(+r.plantedAt || 0, 0, Date.now()),
        minimapRect: { x: r.x, z: r.z, w: SURVIVAL_STRUCTURE_DEFS[type].width,
          d: SURVIVAL_STRUCTURE_DEFS[type].depth, c: "#a18a69" } };
      this._createStructureModel(record);
      this._updateStructureLook(record);
      this.structures.push(record);
    }
    for (const s of this.structures) {
      if (s.type === "lamp" || s.type === "turret" || s.type === "generator") this._baseLook(s);
      /* nur die Bauten selbst neu verorten: die ganze Szene fünfmal je Sekunde hängt schwache Geräte ab */
      s.group.updateMatrixWorld(true);
    }
  },

  _updateStructureLook(record) {
    const def = SURVIVAL_STRUCTURE_DEFS[record.type] || SURVIVAL_STRUCTURE_DEFS.wall;
    const material = record.mesh.material;
    material.color.setHex(record.metal ? 0x8c969e : def.color).multiplyScalar(.45 + .55 * record.hp / 100);
    material.metalness = record.metal ? .55 : 0;
    material.roughness = record.metal ? .55 : .9;
  },

  _sanitizeStorage(storage, type) {
    const safe = {};
    for (const kind of Object.keys(ITEM_DEFS)) {
      const amount = storage[kind];
      if (Number.isInteger(amount) && amount > 0) safe[kind] = Math.min(amount, 999);
    }
    // Fächergrenze gilt nur für die Kiste; Anlage und Erzeuger haben eigene Obergrenzen
    if (type === "storage" && Object.values(safe).reduce((slots, amount) => slots + Math.ceil(amount / this.STACK_SIZE), 0)
        > SURVIVAL_STRUCTURE_DEFS.storage.slots) return {};
    return safe;
  },

  _flushDamage(dt) {
    if (!this._damaged || (this._damageT = (this._damageT || 0) - dt) > 0) return;
    this._damaged = false; this._damageT = .5;
    this._broadcastState(); this._savePersistentState();
  },

  update(dt) {
    if (!this.enabled() || !Game.state.started) { if (this._ring) this._markTarget(null); return; }
    this._cullLoot();
    if (NetSys.active && !NetSys.isHost) {
      this.updateHud();
      return;
    }
    if (!NetSys.active && !Game.state.playing) return;

    const ids = NetSys.active ? [NetSys.peerId, ...Object.keys(NetSys.peers)] : ["local"];
    for (const id of ids) {
      const state = this._ensurePlayer(id);
      if (id === this._localId()) state.hp = Player.hp;
      const pos = this._positionFor(id);
      if (!pos) continue;
      if (id !== this._localId()) {
        const peer = NetSys.peers[id];
        this.tickRemoteStamina(state, dt, !!(peer && peer.sprinting), !!(peer && peer.moving));
      }
      state.alive = (state.alive || 0) + dt;                 // so lange schon am Leben
      state.hunger = Math.max(0, state.hunger - dt * .075);
      state.thirst = Math.max(0, state.thirst - dt * .13);
      if (this.missionFind(id, state, pos)) { this._broadcastState(); this._savePersistentState(); }
      const hurt = this.ailmentDamage(state) + this.zoneDamage(state, pos, dt) + this.swimDamage(state, pos, dt);
      if (hurt > 0) {
        state.damageTimer -= dt;
        if (state.damageTimer <= 0) {
          state.damageTimer = 1;
          if (id === this._localId()) {
            Player.damage(hurt, null, true);
            state.hp = Player.hp;
          } else NetSys.damagePlayer(id, hurt, null, true);
        }
      } else {
        state.damageTimer = 1;
        this.recover(id, state, pos, dt);
      }
    }

    this.updateHordes(dt);
    this.updateAirdrop(dt);
    this.updateBeacon(dt);
    this.updateLife(dt);
    this.updateTraps(dt);
    this.updateBase(dt);
    this._flushDamage(dt);
    this.updateNodes(dt);
    for (const item of this.loot) {
      if (item.active) continue;
      item.respawn -= dt;
      if (item.respawn <= 0) {
        item.active = true;
        item.group.visible = true;
      }
    }

    if (NetSys.active) {
      this._syncTimer -= dt;
      if (NetSys.isHost && this._syncTimer <= 0) {
        this._syncTimer = .2;
        this._broadcastState();
      }
    }
    this._saveTimer -= dt;
    if (this._saveTimer <= 0) {
      this._saveTimer = 5;
      this._savePersistentState();
    }
    this.updateHud();
  },

  tickRemoteStamina(state, dt, sprinting, moving) {
    if (sprinting && moving && state.stamina > 0) state.stamina = Math.max(0, state.stamina - dt * 25 * (1 - .15 * this.skill(state, "endurance")));
    else state.stamina = Math.min(100, state.stamina + dt * (moving ? 10 : 18));
  },

  /* Jeder Gast bekommt nur das eigene Inventar */
  _broadcastState() {
    if (!NetSys.active || !NetSys.isHost) return;
    for (const g of NetSys._guests) if (g.pid) NetSys._sendToPeer(g.pid, { t: "survivalState", state: this.networkState(g.pid) });
  },

  networkState(forId) {
    const players = {};
    for (const id in this.players) {
      if (forId && id !== forId) continue;
      const p = this.players[id];
      players[id] = { hunger: p.hunger, thirst: p.thirst, stamina: p.stamina, hp: p.hp,
        inventory: Object.assign({}, p.inventory), quest: p.quest && Object.assign({}, p.quest),
        equip: Object.assign({}, p.equip), died: !!p.died, skills: Object.assign({}, p.skills), bleeding: p.bleeding, brokenLeg: p.brokenLeg, infection: p.infection, xp: p.xp, orders: p.orders || 0, filter: p.filter || 0,
        mods: JSON.parse(JSON.stringify(p.mods || {})), mission: p.mission || 0, quality: Object.assign({}, p.quality), alive: Math.round(p.alive || 0), ownerKey: this._ownerKey(id) };
    }
    const looks = {};                                   // was alle angelegt haben (auch für die anderen sichtbar)
    for (const id in this.players) looks[id] = Object.assign({}, this.players[id].equip);
    return {
      players,
      looks,
      activeLoot: this.loot.filter(item => item.active).map(item => item.id),
      lootRespawn: this.loot.filter(item => !item.active).map(item => ({ id: item.id, seconds: item.respawn })),
      lootLeft: this.loot.filter(item => item.full && item.amount < item.full).map(item => [item.id, item.amount]),
      structures: this.structures.map(s => ({ id: s.id, type: s.type, x: s.x, y: s.y, z: s.z,
        yaw: s.yaw, hp: s.hp, opened: s.opened, storage: s.storage, owner: s.owner, plantedAt: s.plantedAt || 0, metal: s.metal || undefined, veg: s.veg || undefined })),
      dayTime: World.dayTime,
      day: World.day,
      rain: World.raining,
      beacon: this.beacon && { x: this.beacon.x, z: this.beacon.z },
      bags: this.bagState(),
      depleted: this.depletedState(),
      vehicles: VehicleSys.vehicles.map(v => ({
        id: v.id, x: v.x, z: v.z, yaw: v.yaw, speed: v.speed, hp: v.hp,
        disabled: v.disabled, driverId: v.driverId, fuel: v.fuel, cargo: v.cargo,
      })),
    };
  },

  _sanitizePlayer(p) {
    const next = this._newPlayer();
    next.hunger = Util.clamp(p.hunger, 0, 100);
    next.thirst = Util.clamp(p.thirst, 0, 100);
    next.stamina = Number.isFinite(p.stamina) ? Util.clamp(p.stamina, 0, 100) : 100;
    next.hp = Number.isFinite(p.hp) ? Util.clamp(p.hp, 0, 100) : 100;
    for (const kind of Object.keys(ITEM_DEFS)) {
      if (Number.isFinite(p.inventory[kind])) next.inventory[kind] = Util.clamp(Math.floor(p.inventory[kind]), 0, 999);
    }
    for (const slot in EQUIP_SLOTS) {
      const item = p.equip && p.equip[slot];
      if (ITEM_DEFS[item] && ITEM_DEFS[item].equip === slot) next.equip[slot] = item;
    }
    next.died = p.died === true;
    if (typeof p.ownerKey === "string") next.ownerKey = p.ownerKey.slice(0, 64);
    next.skills = {};
    for (const skill in SKILLS) next.skills[skill] = Util.clamp(Math.floor(+(p.skills && p.skills[skill]) || 0), 0, SKILL_MAX);
    next.bleeding = p.bleeding === true;
    next.brokenLeg = p.brokenLeg === true;
    next.infection = Util.clamp(+p.infection || 0, 0, 100);
    next.xp = Util.clamp(Math.floor(+p.xp || 0), 0, 1e6);
    next.orders = Util.clamp(Math.floor(+p.orders || 0), 0, 1e6);
    next.filter = Util.clamp(+p.filter || 0, 0, FILTER_SECONDS);
    for (const wid of Object.keys(WEAPON_DEFS)) {
      for (const item of Object.keys(ATTACHMENTS)) {
        const a = ATTACHMENTS[item];
        if (p.mods && p.mods[wid] && p.mods[wid][a.slot] === item && a.guns.includes(wid)) (next.mods[wid] || (next.mods[wid] = {}))[a.slot] = item;
      }
    }
    for (const kind of Object.keys(ITEM_DEFS)) {
      if (p.quality && Number.isFinite(p.quality[kind]) && this.wears(kind)) next.quality[kind] = Util.clamp(p.quality[kind], 0, 100);
    }
    next.alive = Number.isFinite(p.alive) ? Util.clamp(p.alive, 0, 1e8) : 0;
    next.mission = Util.clamp(Math.floor(+p.mission || 0), 0, MISSIONS.length);
    if (p.quest) next.quest = { index: ORDERS[p.quest.index] ? p.quest.index : 0 };   // alte Stände: Heilkräuter
    return next;
  },

  applyNetworkState(snapshot) {
    if (!snapshot || typeof snapshot !== "object" || !snapshot.players || typeof snapshot.players !== "object") return;
    const players = {};
    for (const id of Object.keys(snapshot.players).slice(0, 4)) {
      const p = snapshot.players[id];
      if (typeof id !== "string" || !p || !Number.isFinite(p.hunger) || !Number.isFinite(p.thirst)
          || !p.inventory || typeof p.inventory !== "object") continue;
      players[id] = this._sanitizePlayer(p);
    }
    this.players = players;
    this.looks = Outfits.cleanLooks(snapshot.looks);
    this._ensurePlayer(this._localId());
    if (Array.isArray(snapshot.activeLoot)) {
      const active = new Set(snapshot.activeLoot.filter(id => typeof id === "string"));
      for (const item of this.loot) {
        item.active = active.has(item.id);
        item.group.visible = item.active;
        item.respawn = 0;
      }
    }
    if (Array.isArray(snapshot.lootRespawn)) {
      for (const entry of snapshot.lootRespawn.slice(0, this.loot.length)) {
        if (!entry) continue;
        const item = this.loot.find(loot => loot.id === entry.id);
        if (!item || item.active || !Number.isFinite(entry.seconds)) continue;
        item.respawn = Util.clamp(entry.seconds, 0, 120);
      }
    }
    if (Array.isArray(snapshot.lootLeft)) {
      const left = new Map(snapshot.lootLeft.filter(e => Array.isArray(e) && typeof e[0] === "string").map(e => [e[0], Math.floor(+e[1]) || 0]));
      for (const item of this.loot) {
        if (left.has(item.id)) { item.full = item.full || item.amount; item.amount = Util.clamp(left.get(item.id), 1, item.full); }
        else if (item.full) item.amount = item.full;
      }
    }
    this._syncStructures(snapshot.structures);
    if (Array.isArray(snapshot.bags)) this.syncBags(snapshot.bags);
    this.syncNodes(snapshot.depleted);
    if (Number.isFinite(snapshot.dayTime)) World.dayTime = Util.clamp(snapshot.dayTime, 0, .999999);
    World.raining = snapshot.rain === true;
    if (NetSys.active && !NetSys.isHost) {
      const b = snapshot.beacon;
      this.showBeacon(b && Number.isFinite(b.x) && Number.isFinite(b.z) ? b : null);
    }
    if (Number.isFinite(snapshot.day)) World.day = Util.clamp(Math.floor(snapshot.day), 1, 1e6);
    if (Array.isArray(snapshot.vehicles)) {
      for (const saved of snapshot.vehicles.slice(0, VehicleSys.vehicles.length)) {
        if (!saved || !Number.isInteger(saved.id) || !VehicleSys.vehicles[saved.id]) continue;
        const vehicle = VehicleSys.vehicles[saved.id];
        if (![saved.x, saved.z, saved.yaw, saved.speed, saved.hp].every(Number.isFinite)) continue;
        VehicleSys.applyNetworkState(Object.assign({}, saved, {
          from: NetSys.isHost ? NetSys.peerId : "host",
        }));
      }
    }
    const local = this.localState();
    if (Number.isFinite(local.hp) && Player.hp !== local.hp) {
      Player.hp = local.hp;
      UISys.updateHud();
    }
    this.updateHud();
  },

  notePlayerHp(id, hp) {
    if (!NetSys.isHost || !Number.isFinite(hp)) return;
    const state = this._ensurePlayer(id);
    if (state.hp <= 0 && hp > 0) {
      this.onRespawn(id);
      return;
    }
    state.hp = Util.clamp(hp, 0, 100);
  },

  onRespawn(id) {
    const state = this._ensurePlayer(id);
    state.bleeding = false; state.brokenLeg = false; state.infection = 0; state.died = false;
    state.hunger = Math.max(state.hunger, 65);
    state.thirst = Math.max(state.thirst, 65);
    state.hp = 100;
    state.damageTimer = 1;
    this._broadcastState();
  },

  removePlayer(id) {
    this._storeProfiles();                  // Stand sichern, bevor er aus der Sitzung fällt
    delete this.guestKeys[id];
    delete this.players[id];
    this._broadcastState();
  },

  _touch() { return typeof TouchSys !== "undefined" && !!TouchSys.enabled; },
  /* Am Handy gibt es keine Tasten: Kürzel durch die Knöpfe ersetzen */
  _touchHint(text) {
    if (/^F: /.test(text)) return "NEHMEN: " + text.slice(3);
    if (/^E: /.test(text)) return "AUTO: " + text.slice(3);
    return /^[IOKPUY]: /.test(text) ? "TASCHE: " + text.replace(/(^| · )[IOKPUY]: /g, "$1") : text;
  },

  updateHud() {
    const panel = document.getElementById("survivalPanel");
    const goal = document.getElementById("survivalGoal");
    if (goal && this.enabled()) { const g = this.nextGoal(this.localState()); goal.textContent = g ? "Ziel: " + g : ""; }
    if (!panel) return;
    panel.style.display = this.enabled() ? "block" : "none";
    if (document.body && document.body.classList) document.body.classList.toggle("survival", this.enabled());
    UISys.updateHotbar();
    UISys.updateCompass();
    const stance = document.getElementById("stance");
    if (stance) stance.textContent = Player.swimming
      ? "Schwimmen · " + (this.swimLeft(this.localState(), Player.swimT) > 0 ? "noch " + Math.ceil(this.swimLeft(this.localState(), Player.swimT)) + " s Kraft" : "du ertrinkst!")
      : "Haltung: " + (Player.prone ? "liegend · fast unsichtbar" : Player.crouching ? "geduckt · leise" : "aufrecht");
    if (!this.enabled()) return;
    const state = this.localState();
    const hunger = document.getElementById("hungerBar");
    const thirst = document.getElementById("thirstBar");
    const stamina = document.getElementById("staminaBar");
    const inventory = document.getElementById("survivalInventory");
    const lootHint = document.getElementById("lootHint");
    const questHint = document.getElementById("questHint");
    const worldCycle = document.getElementById("worldCycle");
    if (hunger) hunger.style.width = Math.round(state.hunger) + "%";
    if (thirst) thirst.style.width = Math.round(state.thirst) + "%";
    if (stamina) stamina.style.width = Math.round(state.stamina) + "%";
    const immunity = document.getElementById("immunityBar");
    if (immunity) immunity.style.width = Math.round(Util.clamp(100 - (state.infection || 0), 0, 100)) + "%";
    if (worldCycle) {
      const hour = Math.floor((World.dayTime * 24 + 6) % 24);
      const moon = World.fullMoon();
      if (moon && !this._moon) UISys.toast("Vollmond – die Infizierten strömen zusammen!");
      this._moon = moon;
      worldCycle.textContent = "Tag " + this.daysAlive(state) + (moon ? " · Vollmond" : World.nightLevel > .5 ? " · Nacht" : "")
        + " · " + String(hour).padStart(2, "0") + ":00 · Bedrohung "
        + Math.round(World.nightLevel * 100) + "%" + (World.raining ? " · 🌧 Regen" : "");
    }
    if (questHint) {
      questHint.textContent = state.quest
        ? "Auftrag: " + ITEM_DEFS[ORDERS[state.quest.index].kind].name + " " + Math.min(state.inventory[ORDERS[state.quest.index].kind] || 0,
          ORDERS[state.quest.index].required) + "/" + ORDERS[state.quest.index].required
        : World.inSafeZone(Player.pos.x, Player.pos.z) || this.nearTrader(Player.pos) ? (this._touch() ? "TASCHE: Auftrag annehmen" : "J: Auftrag annehmen (oder über I)") : "";
    }
    const usage = this.inventoryUsage(state.inventory), max = this.limits(state);
    const ailments = document.getElementById("ailments");
    if (ailments) ailments.textContent = [this.zoneText(state), state.bleeding && "🩸 Blutung", state.brokenLeg && "🦴 Beinbruch",
      state.infection > 0 && "Infiziert"].filter(Boolean).join(" · ");
    if (inventory) inventory.textContent = "🎒 " + usage.slots + "/" + max.slots + " · " + usage.weight.toFixed(1) + "/" + max.weight + " kg";
    InvUI.render();
    if (lootHint) {
      const pos = Player.pos;
      let nearest = null, best = 3.2 * 3.2;
      for (const item of this.loot) {
        if (!item.active) continue;
        const dx = item.x - pos.x, dz = item.z - pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < best && Math.abs(pos.y - item.y) < 2.2) { nearest = item; best = d2; }
      }
      this._markTarget(nearest);
      const vehicle = this._nearVehicle(Player.pos);
      const storage = this._nearestStructure(Player.pos, "storage");
      const gate = this._nearestStructure(Player.pos, "gate");
      /* unter dem Fadenkreuz: was hier liegt oder was man hier tun kann – sonst nichts */
      const hint = nearest
        ? "F: " + SURVIVAL_ITEMS[nearest.kind] + (this.wears(nearest.kind) ? " " + this.lootQuality(nearest) + " %" : "") + (nearest.amount > 1 ? " ×" + nearest.amount : "") + " · " + nearest.source
        : storage ? "O: einlagern · P: entnehmen · Kistenlager "
          + this.storageSlots(storage) + "/" + SURVIVAL_STRUCTURE_DEFS.storage.slots + " Stapel"
          : gate ? "K: Tor öffnen/schließen"
            : vehicle ? "O: einlagern · P: entnehmen · U: tanken · Y: reparieren"
          : this.nearTrader(Player.pos) ? "I: Handeln"
          : this.nearestBag(pos) ? "F: Beutesack durchsuchen" : ({ door: "F: Tür öffnen/schließen", plot: "F: Beet bepflanzen/ernten (geduckt: Kartoffel)", collector: "F: Wasser schöpfen", generator: "F: Treibstoff nachfüllen", turret: "F: Sturmgewehrmunition laden", fish: "F: Angeln · geduckt F: Wasser schöpfen", scoop: "F: Wasser schöpfen (abkochen!)", pump: "F: Kanister an der Zapfsäule füllen" })[(this.useTarget(this._localId(), pos) || {}).kind] || "";
      lootHint.textContent = this._touch() ? this._touchHint(hint) : hint;
    }
  },
};
