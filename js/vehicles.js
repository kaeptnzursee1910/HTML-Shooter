"use strict";

/* Driveable open-world cars. The driver remains at the vehicle position and
   therefore uses the normal player damage and respawn path. */
const VehicleSys = {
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
    if ((Game.state.mapId !== "openworld" && Game.state.mapId !== "frontier") || !World.root) return;
    const colors = [0x9b3c32, 0x315c83, 0x63814b, 0x777d84, 0xb28b44, 0x704d7d];
    World.vehicleSpawns.forEach((spawn, i) => {
      const vehicle = {
        id: i, x: spawn.x, z: spawn.z, yaw: spawn.yaw, speed: 0,
        hp: 180, maxHp: 180, driverId: null, disabled: false,
        fuel: 100, maxFuel: 100, cargo: {}, cargoSlots: 8,
        group: new THREE.Group(), cooldowns: new Map(),
      };
      vehicle.group.position.set(vehicle.x, World.heightAt(vehicle.x, vehicle.z), vehicle.z);
      vehicle.group.rotation.y = vehicle.yaw;
      vehicle.group.userData.vehicle = vehicle;
      this._buildVehicle(vehicle, colors[i % colors.length]);
      World.root.add(vehicle.group);
      this.vehicles.push(vehicle);
    });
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
    const body = box(1.9, .7, 4.2, 0, .66, 0, bodyMat, true);
    vehicle.body = body;
    box(1.52, .68, 2.15, 0, 1.28, .12, glass, false);
    for (const x of [-.98, .98]) for (const z of [-1.32, 1.32]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(.34, .34, .24, 12), dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, .35, z);
      wheel.castShadow = true;
      vehicle.group.add(wheel);
    }
    for (const x of [-.62, .62]) {
      box(.32, .16, .08, x, .67, -2.12, new THREE.MeshStandardMaterial({
        color: 0xffe6a1, emissive: 0xffb52e, emissiveIntensity: .65,
      }), false);
      box(.32, .16, .08, x, .67, 2.12, new THREE.MeshStandardMaterial({
        color: 0xd83932, emissive: 0x8e1210, emissiveIntensity: .35,
      }), false);
    }
  },

  reset() {
    if (this.driving) this.driving.driverId = null;
    this.driving = null;
    for (const v of this.vehicles) {
      if (v.group.parent) v.group.parent.remove(v.group);
      World.shootTargets = World.shootTargets.filter(m => m.userData.vehicle !== v);
    }
    this.vehicles = [];
    this._hitCooldowns.clear();
  },

  toggle() {
    if (this.driving) { this.exit(); return; }
    let best = null, bestDist = 3.6;
    for (const v of this.vehicles) {
      if (v.disabled || v.driverId) continue;
      const dist = Math.hypot(Player.pos.x - v.x, Player.pos.z - v.z);
      if (dist < bestDist) { best = v; bestDist = dist; }
    }
    if (best) this.enter(best);
    else UISys.toast("Nähere dich einem freien Fahrzeug");
  },

  enter(vehicle) {
    if (!vehicle || vehicle.disabled || vehicle.driverId || vehicle.fuel <= 0) {
      if (vehicle && vehicle.fuel <= 0) UISys.toast("Fahrzeugtank ist leer");
      return false;
    }
    this.driving = vehicle;
    vehicle.driverId = NetSys.active ? NetSys.peerId : "local";
    vehicle.aimOffset = Game.state.yaw - vehicle.yaw;
    Player.pos.set(vehicle.x, World.heightAt(vehicle.x, vehicle.z), vehicle.z);
    Player.onGround = true;
    if (NetSys.active) {
      if (NetSys.isHost) NetSys.sendVehicleState(vehicle);
      else NetSys._send({ t: "vehicleIntent", action: "enter", id: vehicle.id });
    }
    UISys.toast("Fahrzeug übernommen · WASD fahren · E aussteigen");
    return true;
  },

  exit(force) {
    const v = this.driving;
    if (!v) return false;
    const sideX = Math.cos(v.yaw) * 2.1, sideZ = -Math.sin(v.yaw) * 2.1;
    const positions = [
      [v.x + sideX, v.z + sideZ], [v.x - sideX, v.z - sideZ],
    ];
    let out = null;
    for (const [x, z] of positions) {
      const candidate = new THREE.Vector3(x, World.heightAt(x, z), z);
      World.resolve(candidate, .5);
      if (Math.hypot(candidate.x - x, candidate.z - z) < .8) { out = candidate; break; }
    }
    if (!out && !force) { UISys.toast("Kein Platz zum Aussteigen"); return false; }
    if (out) Player.pos.copy(out);
    Player.onGround = true;
    Player.velY = 0;
    Player.hp = Math.max(0, Player.hp);
    v.driverId = null;
    v.speed = 0;
    this.driving = null;
    if (NetSys.active) {
      if (NetSys.isHost) NetSys.sendVehicleState(v);
      else NetSys._send({ t: "vehicleIntent", action: "exit", id: v.id });
    }
    if (!force) UISys.toast("Fahrzeug verlassen");
    return true;
  },

  update(dt, input, allowControl) {
    const v = this.driving;
    if (v && allowControl && !v.disabled) {
      const throttle = (input.z > .1 ? 1 : input.z < -.1 ? -1 : 0);
      const acceleration = throttle > 0 ? 13 : throttle < 0 ? 8 : 0;
      v.speed += throttle * acceleration * dt;
      if (!throttle) v.speed *= Math.max(0, 1 - dt * 1.7);
      v.speed = Util.clamp(v.speed, -7, 19);
      if (Math.abs(v.speed) > .3) v.yaw -= input.x * Math.sign(v.speed) * dt * .72;
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      const oldX = v.x, oldZ = v.z;
      const nx = v.x + fx * v.speed * dt, nz = v.z + fz * v.speed * dt;
      const candidate = new THREE.Vector3(nx, World.heightAt(nx, nz), nz);
      World.resolve(candidate, 1.15, 2.1);
      this._resolveVehicle(candidate, v);
      if (Math.hypot(candidate.x - nx, candidate.z - nz) > 1.1) v.speed *= -.18;
      else { v.x = candidate.x; v.z = candidate.z; }
      const travelled = Math.hypot(v.x - oldX, v.z - oldZ);
      v.fuel = Math.max(0, v.fuel - travelled * .035);
      if (v.fuel <= 0) v.speed = 0;
      v.group.position.set(v.x, World.heightAt(v.x, v.z), v.z);
      v.group.rotation.y = v.yaw;
      Player.pos.set(v.x, v.group.position.y, v.z);
      Player.onGround = true;
      Player.velY = 0;
      Game.state.yaw = v.yaw + v.aimOffset;
      Game.camera.position.set(v.x, v.group.position.y + 1.55, v.z);
      Game.camera.rotation.set(Game.state.pitch, Game.state.yaw, 0);
      this._syncTimer -= dt;
      if (NetSys.active && NetSys.isHost && this._syncTimer <= 0) {
        this._syncTimer = .1;
        NetSys.sendVehicleState(v);
      }
    }
    this._updateImpacts(dt);
    return !!this.driving;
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
    const acceleration = throttle > 0 ? 13 : throttle < 0 ? 8 : 0;
    vehicle.speed += throttle * acceleration * dt;
    if (!throttle) vehicle.speed *= Math.max(0, 1 - dt * 1.7);
    vehicle.speed = Util.clamp(vehicle.speed, -7, 19);
    if (Math.abs(vehicle.speed) > .3) vehicle.yaw -= input.steer * Math.sign(vehicle.speed) * dt * .72;
    const oldX = vehicle.x, oldZ = vehicle.z;
    const nx = vehicle.x - Math.sin(vehicle.yaw) * vehicle.speed * dt;
    const nz = vehicle.z - Math.cos(vehicle.yaw) * vehicle.speed * dt;
    const candidate = new THREE.Vector3(nx, World.heightAt(nx, nz), nz);
    World.resolve(candidate, 1.15, 2.1);
    this._resolveVehicle(candidate, vehicle);
    if (Math.hypot(candidate.x - nx, candidate.z - nz) > 1.1) vehicle.speed *= -.18;
    else { vehicle.x = candidate.x; vehicle.z = candidate.z; }
    const distance = Math.hypot(vehicle.x - oldX, vehicle.z - oldZ);
    vehicle.fuel = Math.max(0, vehicle.fuel - distance * .035);
    if (vehicle.fuel <= 0) vehicle.speed = 0;
    vehicle.group.position.set(vehicle.x, World.heightAt(vehicle.x, vehicle.z), vehicle.z);
    vehicle.group.rotation.y = vehicle.yaw;
    return true;
  },

  resolvePlayer(pos) {
    for (const v of this.vehicles) {
      if (this.driving === v || v.disabled) continue;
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
    if (wasDriving && state.driverId !== NetSys.peerId) this.driving = null;
    v.x = state.x; v.z = state.z; v.yaw = state.yaw;
    v.speed = Util.clamp(state.speed, -7, 19); v.driverId = state.driverId || null;
    if (Number.isFinite(state.fuel)) v.fuel = Util.clamp(state.fuel, 0, v.maxFuel);
    if (state.cargo && typeof state.cargo === "object" && !Array.isArray(state.cargo)) {
      const cargo = {};
      let slots = 0;
      for (const kind of Object.keys(state.cargo)) {
        const amount = state.cargo[kind];
        if (!SURVIVAL_ITEM_WEIGHT[kind] || !Number.isInteger(amount) || amount <= 0) continue;
        slots += Math.ceil(amount / 6);
        if (slots > v.cargoSlots) break;
        cargo[kind] = Math.min(amount, 999);
      }
      if (slots <= v.cargoSlots) v.cargo = cargo;
    }
    v.group.position.set(v.x, World.heightAt(v.x, v.z), v.z);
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
    if (vehicle.body) vehicle.body.material.color.setHex(0x9b3c32);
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
          if (id === source || peer.hp <= 0) continue;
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
