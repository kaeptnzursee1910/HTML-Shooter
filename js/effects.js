"use strict";

/* Visuelle Effekte: Partikel, Bullet-Tracer, Einschlag-Decals, Screen-Shake. */
const Effects = {
  scene: null,
  particles: [], tracers: [], decals: [],
  trauma: 0,               // 0..1, wird quadratisch auf die Shake-Amplitude abgebildet
  _particleGeo: null, _decalGeo: null,

  init(scene) {
    this.scene = scene;
    this._particleGeo = new THREE.BoxGeometry(.1, .1, .1);
    this._decalGeo = new THREE.CircleGeometry(.14, 8);
  },

  /* ---------- Partikel ---------- */
  spawnBurst(pos, color, count, speed) {
    count = count || 10; speed = speed || 6;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this._particleGeo,
        new THREE.MeshBasicMaterial({ color }));
      m.position.copy(pos);
      this.scene.add(m);
      this.particles.push({
        mesh: m, life: .4 + Math.random() * .35, maxLife: .75,
        vel: new THREE.Vector3(
          (Math.random() - .5) * speed,
          Math.random() * speed * .8,
          (Math.random() - .5) * speed),
      });
    }
  },

  /* ---------- Patronenhülsen (fester Vorrat, keine neuen Objekte im Dauerfeuer) ---------- */
  shells: [], _shellNext: 0, _shellGeo: null, _shellMats: null,
  ejectShell(pos, right, red) {
    if (!this._shellGeo) {
      this._shellGeo = new THREE.BoxGeometry(.012, .012, .034);
      this._shellMats = [new THREE.MeshBasicMaterial({ color: 0xd2a24c }), new THREE.MeshBasicMaterial({ color: 0xc0392b })];
    }
    let s = this.shells[this._shellNext];
    if (!s) {
      s = { mesh: new THREE.Mesh(this._shellGeo, this._shellMats[0]), vel: new THREE.Vector3(), life: 0 };
      this.shells[this._shellNext] = s; this.scene.add(s.mesh);
    }
    this._shellNext = (this._shellNext + 1) % 30;
    s.mesh.material = this._shellMats[red ? 1 : 0];
    s.mesh.position.copy(pos); s.mesh.visible = true; s.life = .7;
    s.vel.copy(right).multiplyScalar(1.3 + Math.random() * .5);
    s.vel.y += 1.1 + Math.random() * .4;
  },

  /* ---------- Tracer (dünn leuchtender Strahl von A nach B) ---------- */
  tracer(from, to, color) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < .01) return;
    const geo = new THREE.CylinderGeometry(.02, .02, len, 4, 1, true);
    geo.translate(0, len / 2, 0);
    geo.rotateX(Math.PI / 2);           // Zylinder in +Z-Richtung
    const mat = new THREE.MeshBasicMaterial({
      color: color || 0xffe9a0, transparent: true, opacity: .9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(from);
    m.lookAt(to);
    this.scene.add(m);
    this.tracers.push({ mesh: m, life: .07, maxLife: .07 });
  },

  /* ---------- Einschlag-Decal an Wand ---------- */
  decal(point, normal) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x1a1a1a, transparent: true, opacity: .85, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2,
    });
    const m = new THREE.Mesh(this._decalGeo, mat);
    m.position.copy(point).addScaledVector(normal, .03);
    m.lookAt(point.clone().add(normal));
    this.scene.add(m);
    this.decals.push({ mesh: m, life: 10 });
    if (this.decals.length > 60) {      // älteste entfernen
      const old = this.decals.shift();
      this.scene.remove(old.mesh);
    }
  },

  /* ---------- Wurfgeschoss: Bogen vom Werfer zum Ziel, liegt dort bis zum Knall ---------- */
  throws: [], _throwGeo: null,
  throwArc(from, to, seconds, color, boom) {
    this._throwGeo = this._throwGeo || new THREE.BoxGeometry(.14, .2, .14);
    const m = new THREE.Mesh(this._throwGeo, new THREE.MeshBasicMaterial({ color }));
    m.position.copy(from);
    this.scene.add(m);
    this.throws.push({ mesh: m, from: from.clone(), to: to.clone(), t: 0, life: seconds, boom });
  },
  updateThrows(dt) {
    for (let i = this.throws.length - 1; i >= 0; i--) {
      const w = this.throws[i], flight = .6;
      w.t += dt;
      const k = Math.min(1, w.t / flight);
      w.mesh.position.lerpVectors(w.from, w.to, k);
      w.mesh.position.y += Math.sin(k * Math.PI) * 2;
      if (k < 1) { w.mesh.rotation.x += dt * 11; w.mesh.rotation.z += dt * 7; }
      if (w.t >= w.life) {
        if (w.boom) this.explosion(w.to);
        this.scene.remove(w.mesh); w.mesh.material.dispose(); this.throws.splice(i, 1);
      }
    }
  },

  explosion(at) {
    this.spawnBurst(at, 0xff6a20, 40, 11);
    this.spawnBurst(at, 0x555555, 24, 5);
  },

  /* ---------- Screen-Shake ---------- */
  shake(amount) { this.trauma = Math.min(1, this.trauma + amount); },

  /* ---------- Update ---------- */
  update(dt) {
    this.updateThrows(dt);
    // Partikel
    for (const p of this.particles) {
      p.life -= dt;
      p.vel.y -= 14 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const s = Math.max(.05, p.life / p.maxLife);
      p.mesh.scale.setScalar(s);
    }
    this.particles = this.particles.filter(p => {
      if (p.life <= 0) { this.scene.remove(p.mesh); p.mesh.material.dispose(); return false; }
      return true;
    });

    for (const s of this.shells) {
      if (s.life <= 0) continue;
      s.life -= dt; s.vel.y -= 9 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += dt * 14; s.mesh.rotation.y += dt * 9;
      if (s.life <= 0) s.mesh.visible = false;
    }

    // Tracer ausblenden
    for (const t of this.tracers) {
      t.life -= dt;
      t.mesh.material.opacity = Math.max(0, t.life / t.maxLife) * .9;
    }
    this.tracers = this.tracers.filter(t => {
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        t.mesh.material.dispose();
        return false;
      }
      return true;
    });

    // Decals verblassen
    for (const d of this.decals) {
      d.life -= dt;
      if (d.life < 2) d.mesh.material.opacity = Math.max(0, d.life / 2) * .85;
    }
    this.decals = this.decals.filter(d => {
      if (d.life <= 0) { this.scene.remove(d.mesh); d.mesh.material.dispose(); return false; }
      return true;
    });

    // Shake abklingen lassen
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
  },

  /* Shake-Versatz für ein Frame berechnen (wird vom Main-Loop auf den
     Kamerastandpunkt addiert; akkumuliert nicht). */
  shakeOffset(out) {
    const s = this.trauma * this.trauma;
    out.set(
      (Math.random() - .5) * .22 * s,
      (Math.random() - .5) * .22 * s,
      (Math.random() - .5) * .1 * s);
    return out;
  },

  reset() {
    for (const p of this.particles) this.scene.remove(p.mesh);
    for (const t of this.tracers) this.scene.remove(t.mesh);
    for (const d of this.decals) this.scene.remove(d.mesh);
    for (const s of this.shells) this.scene.remove(s.mesh);
    for (const w of this.throws) this.scene.remove(w.mesh);
    this.particles = []; this.tracers = []; this.decals = []; this.throws = [];
    this.shells = []; this._shellNext = 0;
    this.trauma = 0;
  },
};