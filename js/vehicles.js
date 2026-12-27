"use strict";

/* Driveable open-world cars. The driver remains at the vehicle position and
   therefore uses the normal player damage and respawn path. */
/* Fahrzeugtypen. Zuordnung nach Fahrzeugnummer (nicht nach Zufall), damit Spielstände passen.
     seats: Plätze samt Fahrer; riders: Sitzversatz [rechts, hinten] der Mitfahrer. */
const VEHICLE_TYPES = {
  car:   { name: "Geländewagen", hp: 180, max: 19, accel: 13, turn: .72, cargo: 8,  burn: .035, riders: [[.45, 0], [-.45, .9], [.45, .9]] },
  truck: { name: "Laster",       hp: 300, max: 14, accel: 8,  turn: .55, cargo: 16, burn: .06,  riders: [[.5, 0], [-.5, 1.6]] },
  buggy: { name: "Flitzer",      hp: 130, max: 26, accel: 19, turn: .95, cargo: 8,  burn: .028, riders: [[.45, .2]] },
  boat:  { name: "Motorboot",    hp: 160, max: 12, accel: 7,  turn: .8,  cargo: 8,  burn: .03,  riders: [[.45, .9], [-.45, .9]], water: true },
};
const VEHICLE_ORDER = ["car", "truck", "buggy"];

const VehicleSys = {
  riding: null,
  _rideYaw: 0,
  _rideWait: 0,
  _driveWait: 0,
  scene: null,
  vehicles: [],
  driving: null,
  _syncTimer: 0,
  _hitCooldowns: new Map(),

  init(scene) {
    this.scene = scene;
    this.loadMap();
  },

  loadMap() {
    this.reset();
    if (!World.isSurvivalMap(Game.state.mapId) || !World.root) return;
    const colors = [0x9b3c32, 0x315c83, 0x63814b, 0x777d84, 0xb28b44, 0x704d7d];
    /* Boote hängen hinten an: die Nummern der Landfahrzeuge bleiben für alte Spielstände gleich */
    World.vehicleSpawns.concat(this.boatSpawns()).forEach((spawn, i) => {
      const kind = spawn.kind || VEHICLE_ORDER[i % VEHICLE_ORDER.length], type = VEHICLE_TYPES[kind];
      const vehicle = {
        kind, type, riders: [], color: colors[i % colors.length],
        id: i, x: spawn.x, z: spawn.z, yaw: spawn.yaw, speed: 0,
        hp: type.hp, maxHp: type.hp, driverId: null, disabled: false,
        fuel: 100, maxFuel: 100, cargo: {}, cargoSlots: type.cargo,
        group: new THREE.Group(), cooldowns: new Map(),
      };
      vehicle.group.position.set(vehicle.x, this.groundY(vehicle, vehicle.x, vehicle.z), vehicle.z);
      vehicle.group.rotation.y = vehicle.yaw;
      vehicle.group.userData.vehicle = vehicle;
      this._buildVehicle(vehicle, colors[i % colors.length]);
      World.root.add(vehicle.group);
      this.vehicles.push(vehicle);
    });
  },

  /* Boote schwimmen auf dem Meeresspiegel, alles andere steht auf dem Boden */
  groundY(v, x, z) { return v.type.water ? World._grid.SEA - .15 : World.heightAt(x, z); },
  deepWater(x, z) { return World.heightAt(x, z) < World._grid.SEA - .7; },
  /* Ein Boot läuft auf, wo Bug oder Mitte kein tiefes Wasser mehr haben */
  _aground(v, x, z) {
    if (!v.type.water) return false;
    const bow = v.speed < 0 ? -2.1 : 2.1;
    return Math.max(Math.abs(x), Math.abs(z)) > World.HALF - 8 || !this.deepWater(x, z)
      || !this.deepWater(x - Math.sin(v.yaw) * bow, z - Math.cos(v.yaw) * bow);
  },
  /* Liegeplätze: am Steg und rundum dort, wo vom Ufer aus das offene Meer beginnt */
  boatSpawns() {
    if (!World._grid || World._grid.SEA === undefined) return [];
    const out = [], deep = (x, z) => this.deepWater(x, z);
    const add = (x, z, yaw) => { if (!out.some(o => Math.hypot(o.x - x, o.z - z) < 150)) out.push({ x, z, yaw, kind: "boat" }); };
    /* Steg: in den Koordinaten des Hafens gebaut, also mit ihm verschieben */
    const harbor = (World.places || []).find(p => p.id === "harbor");
    if (harbor) {
      const x = harbor.x - ISLAND.ORIGIN.harbor[0] - 61, z = harbor.z - ISLAND.ORIGIN.harbor[1] + 318;
      if (deep(x, z) && deep(x, z + 4)) add(x, z, Math.PI);
    }
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3 + .4, c = Math.cos(a), s = Math.sin(a);
      for (let r = 120; r < World.HALF - 90; r += 4) {
        if (![0, 20, 40, 60].every(d => deep(c * (r + d), s * (r + d)))) continue;
        add(c * (r + 5), s * (r + 5), Math.atan2(-c, -s));
        break;
      }
    }
    return out;
  },

  _buildBoat(vehicle, box, bodyMat, dark) {
    vehicle.body = box(2, .5, 3.4, 0, .15, .3, bodyMat, true);                  // Rumpf
    box(1.4, .5, .7, 0, .15, -1.75, bodyMat, true);                             // spitzer Bug
    box(.7, .5, .5, 0, .15, -2.3, bodyMat, true);
    for (const x of [-.95, .95]) box(.12, .3, 3.4, x, .55, .3, dark, true);     // Bordwände
    box(2, .3, .12, 0, .55, 2.05, dark, true);
    box(1.4, .45, .06, 0, .65, -1.25, dark, false);                             // Spritzschutz
    box(.35, .55, .4, 0, .45, 2.3, dark, false);                                // Außenborder
  },

  _buildVehicle(vehicle, color) {
    const box = (w, h, d, x, y, z, material, hitTarget) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      if (hitTarget) {
        mesh.userData.vehicle = vehicle;
        World.shootTargets.push(mesh);
      }
      vehicle.group.add(mesh);
      return mesh;
    };
    const bodyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color).convertSRGBToLinear(), roughness: .68, metalness: .12,
    });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x688493, roughness: .2, metalness: .35, transparent: true, opacity: .42, depthWrite: false,
    });
    const dark = new THREE.MeshStandardMaterial({ color: 0x202429, roughness: .9 });
    if (vehicle.type.water) return this._buildBoat(vehicle, box, bodyMat, dark);
    const truck = vehicle.kind === "truck", buggy = vehicle.kind === "buggy";
    const width = truck ? 2.1 : buggy ? 1.6 : 1.9, length = truck ? 5 : buggy ? 3.2 : 4.2;
    const radius = truck ? .44 : buggy ? .4 : .34, axle = length / 2 - .75;
    const body = box(width, buggy ? .42 : .7, length, 0, buggy ? .58 : .66, 0, bodyMat, true);
    vehicle.body = body;
    if (truck) {
      box(1.95, 1.05, 1.5, 0, 1.52, 0, glass, false);                          // Führerhaus um den Fahrer
      box(2.0, .1, 1.55, 0, 2.1, 0, bodyMat, true);                            // Dach
      for (const x of [-1, 1]) box(.1, .6, 1.6, x, 1.3, 1.65, dark, true);      // Bordwände
      box(2.1, .6, .1, 0, 1.3, 2.45, dark, true);
    } else if (buggy) {
      for (const x of [-.7, .7]) for (const z of [-.3, .9]) box(.09, 1.15, .09, x, 1.33, z, dark, false);   // Überrollbügel
      for (const x of [-.7, .7]) box(.09, .09, 1.3, x, 1.9, .3, dark, false);
      box(1.5, .09, .09, 0, 1.9, -.3, dark, false);
    } else {
      box(1.52, .68, 2.15, 0, 1.28, .12, glass, false);
    }
    for (const x of [-width / 2 - .03, width / 2 + .03]) for (const z of [-axle, axle]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, buggy ? .32 : .24, 12), dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, radius, z);
      wheel.castShadow = true;
      vehicle.group.add(wheel);
    }
    for (const x of [-width / 3, width / 3]) {
      box(.32, .16, .08, x, .67, -length / 2 - .02, new THREE.MeshStandardMaterial({
        color: 0xffe6a1, emissive: 0xffb52e, emissiveIntensity: .65,
      }), false);
      box(.32, .16, .08, x, .67, length / 2 + .02, new THREE.MeshStandardMaterial({
        color: 0xd83932, emissive: 0x8e1210, emissiveIntensity: .35,
      }), false);
    }
  },

  /* Sitzposition eines Mitfahrers in der Welt */
  seatPos(v, seat) {
    const [right, back] = v.type.riders[Math.max(0, Math.min(seat, v.type.riders.length - 1))];
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    return { x: v.x + c * right + s * back, z: v.z - s * right + c * back };
  },
  localId() { return NetSys.active ? NetSys.peerId : "local"; },
  /* Schussziele eines Spielers: das Fahrzeug, in dem er selbst sitzt, ist nicht im Weg */
  targetsFor(id) {
    const own = this.vehicles.find(v => v.driverId === id || v.riders.includes(id));
    return own ? World.shootTargets.filter(m => m.userData.vehicle !== own) : World.shootTargets;
  },

  /* Als Mitfahrer einsteigen: frei umsehen und schießen, der Fahrer lenkt */
  ride(v) {
    if (!v || v.disabled || v.riders.length >= v.type.riders.length) return false;
    this.riding = v;
    v.riders.push(this.localId());
    this._rideYaw = v.yaw;
    this._rideWait = Date.now() + 2000;           // so lange darf die Bestätigung des Hosts dauern
    Player.onGround = true; Player.velY = 0;
    if (NetSys.active) {
      if (NetSys.isHost) NetSys.sendVehicleState(v);
      else NetSys._send({ t: "vehicleIntent", action: "ride", id: v.id });
    }
    UISys.toast("Du fährst mit · E aussteigen");
    return true;
  },
  dropRider(id) {
    for (const v of this.vehicles) {
      const i = v.riders.indexOf(id);
      if (i < 0) continue;
      v.riders.splice(i, 1);
      if (NetSys.active && NetSys.isHost) NetSys.sendVehicleState(v);
    }
  },

  reset() {
    if (this.driving) this.driving.driverId = null;
    this.driving = null;
    this.riding = null;
    for (const v of this.vehicles) {
      if (v.group.parent) v.group.parent.remove(v.group);
      World.shootTargets = World.shootTargets.filter(m => m.userData.vehicle !== v);
    }
    this.vehicles = [];
    this._hitCooldowns.clear();
  },

  toggle() {
    if (this.driving || this.riding) { this.exit(); return; }
    let best = null, bestDist = 3.6;
    for (const v of this.vehicles) {
      if (v.disabled || (v.driverId && v.riders.length >= v.type.riders.length)) continue;
      const dist = Math.hypot(Player.pos.x - v.x, Player.pos.z - v.z);
      if (dist < bestDist) { best = v; bestDist = dist; }
    }
    if (best && best.driverId) this.ride(best);
    else if (best) this.enter(best);
    else UISys.toast("Nähere dich einem freien Fahrzeug");
  },

  enter(vehicle) {
    if (!vehicle || vehicle.disabled || vehicle.driverId || vehicle.fuel <= 0) {
      if (vehicle && vehicle.fuel <= 0) UISys.toast("Fahrzeugtank ist leer");
      return false;
    }
    this.driving = vehicle;
    this._driveWait = Date.now() + 2000;
    vehicle.driverId = NetSys.active ? NetSys.peerId : "local";
    vehicle.aimOffset = Game.state.yaw - vehicle.yaw;
    vehicle.viewYaw = vehicle.yaw;
    Player.pos.set(vehicle.x, this.groundY(vehicle, vehicle.x, vehicle.z), vehicle.z);
    Player.onGround = true;
    if (NetSys.active) {
      if (NetSys.isHost) NetSys.sendVehicleState(vehicle);
      else NetSys._send({ t: "vehicleIntent", action: "enter", id: vehicle.id });
    }
    UISys.toast("Fahrzeug übernommen · WASD fahren · E aussteigen");
    return true;
  },

  exit(force) {
    const v = this.driving || this.riding;
    if (!v) return false;
    const rider = this.riding === v;
    const sideX = Math.cos(v.yaw) * 2.1, sideZ = -Math.sin(v.yaw) * 2.1;
    const positions = [
      [v.x + sideX, v.z + sideZ], [v.x - sideX, v.z - sideZ],
    ];
    let out = null;
    for (const [x, z] of positions) {
      const candidate = new THREE.Vector3(x, v.type.water ? World.footHeight(x, z) : World.heightAt(x, z), z);
      World.resolve(candidate, .5, undefined, v.type.water);
      if (Math.hypot(candidate.x - x, candidate.z - z) < .8) { out = candidate; break; }
    }
    if (!out && !force) { UISys.toast("Kein Platz zum Aussteigen"); return false; }
    if (out) Player.pos.copy(out);
    Player.onGround = true;
    Player.velY = 0;
    Player.hp = Math.max(0, Player.hp);
    if (rider) {
      v.riders = v.riders.filter(id => id !== this.localId());
      this.riding = null;
    } else {
      v.driverId = null;
      v.speed = 0;
      this.driving = null;
    }
    if (NetSys.active) {
      if (NetSys.isHost) NetSys.sendVehicleState(v);
      else NetSys._send({ t: "vehicleIntent", action: rider ? "leave" : "exit", id: v.id });
    }
    if (!force) UISys.toast("Fahrzeug verlassen");
    return true;
  },

  update(dt, input, allowControl) {
    const v = this.driving;
    if (v && allowControl && !v.disabled) {
      v.aimOffset = Game.state.yaw - v.viewYaw;          // am Steuer frei umsehen
      const throttle = (input.z > .1 ? 1 : input.z < -.1 ? -1 : 0);
      const acceleration = throttle > 0 ? v.type.accel : throttle < 0 ? 8 : 0;
      v.speed += throttle * acceleration * dt;
      if (!throttle) v.speed *= Math.max(0, 1 - dt * 1.7);
      v.speed = Util.clamp(v.speed, -7, v.type.max);
      if (Math.abs(v.speed) > .3) v.yaw -= input.x * Math.sign(v.speed) * dt * v.type.turn;
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      const oldX = v.x, oldZ = v.z;
      const nx = v.x + fx * v.speed * dt, nz = v.z + fz * v.speed * dt;
      const candidate = new THREE.Vector3(nx, this.groundY(v, nx, nz), nz);
      World.resolve(candidate, 1.15, 2.1, v.type.water);     // Boote dürfen aufs Wasser
      this._resolveVehicle(candidate, v);
      if (this._aground(v, candidate.x, candidate.z) || Math.hypot(candidate.x - nx, candidate.z - nz) > 1.1) v.speed *= -.18;
      else { v.x = candidate.x; v.z = candidate.z; }
      const travelled = Math.hypot(v.x - oldX, v.z - oldZ);
      v.fuel = Math.max(0, v.fuel - travelled * v.type.burn);
      if (v.fuel <= 0) v.speed = 0;
      v.group.position.set(v.x, this.groundY(v, v.x, v.z), v.z);
      v.group.rotation.y = v.yaw;
      Player.pos.set(v.x, v.group.position.y, v.z);
      Player.onGround = true;
      Player.velY = 0;
      Game.state.yaw = v.yaw + v.aimOffset;
      v.viewYaw = v.yaw;
      Game.camera.position.set(v.x, v.group.position.y + 1.55, v.z);
      Game.camera.rotation.set(Game.state.pitch, Game.state.yaw, 0);
      this._syncTimer -= dt;
      if (NetSys.active && NetSys.isHost && this._syncTimer <= 0) {
        this._syncTimer = .1;
        NetSys.sendVehicleState(v);
      }
    }
    const r = this.riding;
    if (r) {
      if (NetSys.active && !NetSys.isHost) {          // zwischen zwei Meldungen des Hosts weiterrechnen
        r.x -= Math.sin(r.yaw) * r.speed * dt; r.z -= Math.cos(r.yaw) * r.speed * dt;
        r.group.position.set(r.x, this.groundY(r, r.x, r.z), r.z);
        r.group.rotation.y = r.yaw;
      }
      const seat = this.seatPos(r, r.riders.indexOf(this.localId()));
      Player.pos.set(seat.x, this.groundY(r, seat.x, seat.z), seat.z);
      Player.onGround = true; Player.velY = 0;
      Game.state.yaw += r.yaw - this._rideYaw;          // Blick dreht mit dem Fahrzeug
      this._rideYaw = r.yaw;
      Game.camera.position.set(seat.x, Player.pos.y + 1.65, seat.z);
      Game.camera.rotation.set(Game.state.pitch, Game.state.yaw, 0);
    }
    if (this.driving || this.riding) {   // wer sitzt, schwimmt nicht (auch wenn er aus dem Wasser eingestiegen ist)
      Player.swimming = false;
      Player.swimT = Math.max(0, (Player.swimT || 0) - dt * 4);
    }
    this._updateImpacts(dt);
    return !!(this.driving || this.riding);
  },

  _resolveVehicle(pos, vehicle) {
    for (const other of this.vehicles) {
      if (other === vehicle || other.hp <= 0) continue;
      const dx = pos.x - other.x, dz = pos.z - other.z;
      const d = Math.hypot(dx, dz), min = 2.1;
      if (d < min) {
        pos.x = other.x + dx / (d || 1) * min;
        pos.z = other.z + dz / (d || 1) * min;
      }
    }
  },

  simulateRemoteDriver(vehicle, dt, input) {
    if (!vehicle || vehicle.disabled || vehicle.driverId == null) return false;
    const throttle = input.throttle > .1 ? 1 : input.throttle < -.1 ? -1 : 0;
    const acceleration = throttle > 0 ? vehicle.type.accel : throttle < 0 ? 8 : 0;
    vehicle.speed += throttle * acceleration * dt;
    if (!throttle) vehicle.speed *= Math.max(0, 1 - dt * 1.7);
    vehicle.speed = Util.clamp(vehicle.speed, -7, vehicle.type.max);
    if (Math.abs(vehicle.speed) > .3) vehicle.yaw -= input.steer * Math.sign(vehicle.speed) * dt * vehicle.type.turn;
    const oldX = vehicle.x, oldZ = vehicle.z;
    const nx = vehicle.x - Math.sin(vehicle.yaw) * vehicle.speed * dt;
    const nz = vehicle.z - Math.cos(vehicle.yaw) * vehicle.speed * dt;
    const candidate = new THREE.Vector3(nx, this.groundY(vehicle, nx, nz), nz);
    World.resolve(candidate, 1.15, 2.1, vehicle.type.water);
    this._resolveVehicle(candidate, vehicle);
    if (this._aground(vehicle, candidate.x, candidate.z) || Math.hypot(candidate.x - nx, candidate.z - nz) > 1.1) vehicle.speed *= -.18;
    else { vehicle.x = candidate.x; vehicle.z = candidate.z; }
    const distance = Math.hypot(vehicle.x - oldX, vehicle.z - oldZ);
    vehicle.fuel = Math.max(0, vehicle.fuel - distance * vehicle.type.burn);
    if (vehicle.fuel <= 0) vehicle.speed = 0;
    vehicle.group.position.set(vehicle.x, this.groundY(vehicle, vehicle.x, vehicle.z), vehicle.z);
    vehicle.group.rotation.y = vehicle.yaw;
    return true;
  },

  resolvePlayer(pos) {
    for (const v of this.vehicles) {
      if (this.driving === v || this.riding === v || v.disabled) continue;
      const dx = pos.x - v.x, dz = pos.z - v.z, d = Math.hypot(dx, dz);
      if (d < 1.45) {
        pos.x = v.x + dx / (d || 1) * 1.45;
        pos.z = v.z + dz / (d || 1) * 1.45;
      }
    }
  },

  applyNetworkState(state, force) {
    const v = this.vehicles[state.id];
    if (!v || ![state.x, state.z, state.yaw, state.speed, state.hp].every(Number.isFinite)
        || (state.driverId !== null && typeof state.driverId !== "string")) return false;
    if (Math.abs(state.x) > World.HALF - 3 || Math.abs(state.z) > World.HALF - 3) return false;
    if (NetSys.isHost && state.from !== NetSys.peerId
        && Math.hypot(state.x - v.x, state.z - v.z) > 7) return false;
    const wasDriving = this.driving === v;
    if (wasDriving && !force) return true;
    if (wasDriving && state.driverId === NetSys.peerId) this._driveWait = 0;
    else if (wasDriving) {
      if (!state.driverId && Date.now() < this._driveWait)          // ältere Meldung: Host weiß noch nichts davon
        state = Object.assign({}, state, { driverId: NetSys.peerId });
      else this.driving = null;
    }
    v.x = state.x; v.z = state.z; v.yaw = state.yaw;
    v.speed = Util.clamp(state.speed, -7, v.type.max); v.driverId = state.driverId || null;
    if (Array.isArray(state.riders)) {
      v.riders = state.riders.filter(id => typeof id === "string").slice(0, v.type.riders.length);
      if (this.riding === v && !v.riders.includes(this.localId())) {
        if (Date.now() < this._rideWait) v.riders.push(this.localId());     // Host weiß noch nichts davon
        else this.riding = null;
      } else if (this.riding === v) this._rideWait = 0;
    }
    if (Number.isFinite(state.fuel)) v.fuel = Util.clamp(state.fuel, 0, v.maxFuel);
    if (state.cargo && typeof state.cargo === "object" && !Array.isArray(state.cargo)) {
      const cargo = {};
      let slots = 0;
      for (const kind of Object.keys(state.cargo)) {
        const amount = state.cargo[kind];
        if (!ITEM_DEFS[kind] || !Number.isInteger(amount) || amount <= 0) continue;
        slots += Math.ceil(amount / 6);
        if (slots > v.cargoSlots) break;
        cargo[kind] = Math.min(amount, 999);
      }
      if (slots <= v.cargoSlots) v.cargo = cargo;
    }
    v.group.position.set(v.x, this.groundY(v, v.x, v.z), v.z);
    v.group.rotation.y = v.yaw;
    this.setNetworkDamage(v.id, state.hp, !!state.disabled);
    if (wasDriving && force) {
      Player.pos.set(v.x, v.group.position.y, v.z);
      Game.camera.position.set(v.x, v.group.position.y + 1.55, v.z);
    }
    return true;
  },

  setNetworkDamage(id, hp, disabled) {
    const v = this.vehicles[id];
    if (!v || !Number.isFinite(hp)) return;
    v.hp = Math.max(0, Math.min(v.maxHp, hp));
    v.disabled = disabled || v.hp <= 0;
    if (v.disabled) {
      v.speed = 0;
      if (v.body) v.body.material.color.setHex(0x282b30);
    }
  },

  refuel(vehicle, amount) {
    if (!vehicle || vehicle.disabled || !Number.isFinite(amount) || amount <= 0) return 0;
    const added = Math.min(amount, vehicle.maxFuel - vehicle.fuel);
    vehicle.fuel += added;
    if (NetSys.active && NetSys.isHost) NetSys.sendVehicleState(vehicle);
    return added;
  },

  repair(vehicle, amount) {
    if (!vehicle || !Number.isFinite(amount) || amount <= 0) return 0;
    vehicle.disabled = false;
    const restored = Math.min(amount, vehicle.maxHp - vehicle.hp);
    vehicle.hp += restored;
    if (vehicle.body) vehicle.body.material.color.setHex(vehicle.color).convertSRGBToLinear();
    if (NetSys.active && NetSys.isHost) NetSys.sendVehicleState(vehicle);
    return restored;
  },

  applyDamage(id, amount, attacker) {
    const v = this.vehicles[id];
    if (!v || v.disabled) return false;
    v.hp = Math.max(0, v.hp - Math.max(1, amount | 0));
    if (v.hp <= 0) {
      v.disabled = true;
      v.speed = 0;
      if (v.body) v.body.material.color.setHex(0x282b30);
      if (this.driving === v) UISys.toast("Fahrzeug zerstört – du bist weiter verwundbar");
    }
    if (NetSys.active && NetSys.isHost) NetSys.broadcastVehicleDamage(v, attacker);
    return true;
  },

  _updateImpacts(dt) {
    if (NetSys.active && !NetSys.isHost) return;
    for (const v of this.vehicles) {
      if (v.disabled || Math.abs(v.speed) < 7) continue;
      const source = v.driverId || "local";
      for (const e of EnemySys.enemies) {
        if (e.state !== "alive") continue;
        const key = "enemy:" + e.id;
        const cd = v.cooldowns.get(key) || 0;
        if (cd > 0) { v.cooldowns.set(key, cd - dt); continue; }
        if (Math.hypot(e.group.position.x - v.x, e.group.position.z - v.z) < 2.3) {
          v.cooldowns.set(key, 1.2);
          EnemySys.applyHit(e, Math.max(85, Math.abs(v.speed) * 11),
            e.group.position.clone(), false, source);
        }
      }
      if (NetSys.active) {
        for (const [id, peer] of Object.entries(NetSys.peers)) {
          if (id === source || peer.hp <= 0 || v.riders.includes(id)) continue;
          const key = "player:" + id;
          const cd = v.cooldowns.get(key) || 0;
          if (cd > 0) { v.cooldowns.set(key, cd - dt); continue; }
          const actor = NetSys.isHost && NetSys._actors[id] ? NetSys._actors[id] : peer.group.position;
          if (Math.hypot(actor.x - v.x, actor.z - v.z) < 2.2) {
            v.cooldowns.set(key, 1.2);
            NetSys.damagePlayer(id, Math.max(30, Math.abs(v.speed) * 4), v.group.position);
          }
        }
      }
    }
  },
};
