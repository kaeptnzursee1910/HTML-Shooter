"use strict";

/* Stückweises Nachladen der großen Insel.
   Die Spiellogik gilt immer für die ganze Karte: Höhenraster, Straßen, Beute und alle
   Hindernisse (der Host rechnet auch für weit entfernte Gäste).
   Nur das Sichtbare – Gelände, Gebäude, Bäume, Felsen, Gras – entsteht je Kachel (201 m) rund um
   die Spieler und verschwindet wieder. Die Trefferflächen kommen mit ihrer Kachel, deshalb lädt
   der Host auch die Umgebung der Mitspieler. */

const STREAM_LOAD = 430;        // Kachelrand näher als das: laden (Sichtweite 400 m)
const STREAM_DROP = 600;        // weiter weg als das bei allen: wieder freigeben
const STREAM_NOW = 150;         // so nah muss sofort alles stehen (Start, Sprung, Wiedereinstieg)
const STREAM_SLICE = 24;        // Bäume/Felsen je Bauschritt
const STREAM_PARTS = 120;       // Bauteile je Bauschritt

Object.assign(World, {
  _stream: null,

  /* Alle Bäume und Felsen als schlichte Liste festlegen (eigener Zufall, keine 3D-Objekte).
     Die Reihenfolge ist fest: auf ihr beruhen die Nummern der Holzvorkommen. */
  _islandNature() {
    let state = (this.generationSeed % 2147483646) + 1;
    const rand = (a, b) => a + (b - a) * ((state = state * 48271 % 2147483647) / 2147483647);
    const tiles = new Map(), S = ISLAND.SIZE / ISLAND.TILES, half = ISLAND.SIZE / 2;
    const add = (kind, x, z, s) => {
      const key = Math.floor((x + half) / S) + Math.floor((z + half) / S) * ISLAND.TILES;
      if (!tiles.has(key)) tiles.set(key, []);
      const rec = { kind, x, z, s, seed: state };
      tiles.get(key).push(rec);
      const box = (rx, rz) => this.colliders.push(rec.box = { minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz });
      if (kind === "tree" || kind === "fir") { this.treeSpots.push({ x, z, rec }); box(.35, .35); }
      else if (kind === "rock") box(s * .8, s * .7);
      else if (kind === "jungle") box(.55 * s, .55 * s);
      else if (kind === "bamboo") box(1, 1);
    };

    const free = (x, z, margin) => !(ISLAND.jungleness(x, z) > .5) && this.heightAt(x, z) > ISLAND.SEA + 1.2 && !ISLAND.placeAt(x, z) && this._scatterOk(x, z, margin);
    const tree = (x, z, s) => add(this.heightAt(x, z) > 18 || z < -180 ? "fir" : "tree", x, z, s);
    for (const [cx, cz, r] of ISLAND.FORESTS) {
      for (let i = 0, n = Math.round(r * r / 150); i < n; i++) {
        const a = rand(0, Math.PI * 2), d = Math.sqrt(rand(0, 1)) * r * 1.35;
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        if (ISLAND.inForest(x, z) && free(x, z, 2) && this.heightAt(x, z) < 42) tree(x, z, rand(.9, 1.6));
      }
    }
    for (let i = 0, made = 0; i < 20000 && made < 1900; i++) {
      const x = rand(-1420, 1420), z = rand(-1420, 1430);
      if (!free(x, z, 2.5) || this.heightAt(x, z) > 42) continue;
      tree(x, z, rand(.8, 1.5)); made++;
    }
    for (let i = 0, made = 0; i < 12000 && made < 1000; i++) {
      const high = made < 380;                                      // Felsen vor allem am Berg
      const P = ISLAND.PEAK;
      const x = high ? P.x + rand(-340, 340) : rand(-1420, 1420), z = high ? P.z + rand(-340, 340) : rand(-1420, 1430);
      const s = rand(.6, 1.6);
      if (!free(x, z, s + 2)) continue;
      add("rock", x, z, s); made++;
    }
    /* Dschungel: Urwaldriesen, Bananenstauden und Bambus */
    const J = ISLAND.JUNGLE;
    const inside = (x, z, m) => ISLAND.jungleness(x, z) > .5 && this.heightAt(x, z) > ISLAND.SEA + 1.2 && !ISLAND.placeAt(x, z) && this._scatterOk(x, z, m);
    const grow = (want, margin, kind, s0, s1) => {
      for (let i = 0, made = 0; i < want * 6 && made < want; i++) {
        const x = J.x + rand(-J.rx, J.rx) * 1.15, z = J.z + rand(-J.rz, J.rz) * 1.15;
        if (inside(x, z, margin)) { add(kind, x, z, rand(s0, s1)); made++; }
      }
    };
    grow(1250, 2, "jungle", .8, 1.25);
    grow(1300, 1, "banana", 1, 1);
    grow(260, 1.2, "bamboo", 1, 1);

    this._stream = { tiles, parts: new Map(), size: S, live: new Map(), job: null, material: null };
  },

  /* Die fertig gebauten festen Teile (Häuser, Stege, Zäune …) in Bauteillisten je Kachel umpacken:
     Form, Material, Lage und ob sie Schüsse aufhalten. Die 3D-Objekte selbst entstehen erst mit
     ihrer Kachel. Sehr Großes (Meer, lange Straßenzüge) bleibt stehen. */
  _packStatic(root) {
    const st = this._stream;
    if (!st) return;
    root.updateMatrixWorld(true);
    const blockers = new Set(this.blockers), shots = new Set(this.shootTargets), packed = new Set(), parents = new Set();
    const keep = new Set([...this.openWorldWater, ...this.tacticalCover]);
    if (this.skyGroup) this.skyGroup.traverse(o => keep.add(o));
    const sphere = new THREE.Sphere(), S = st.size, half = ISLAND.SIZE / 2;
    const clamp = v => Math.max(0, Math.min(ISLAND.TILES - 1, Math.floor((v + half) / S)));
    root.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || o.children.length || !o.visible || keep.has(o)) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      sphere.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld);
      if (sphere.radius > 60) return;
      const x = sphere.center.x, z = sphere.center.z, key = clamp(x) + clamp(z) * ISLAND.TILES;
      if (!st.parts.has(key)) st.parts.set(key, []);
      st.parts.get(key).push({ cell: Math.floor(x / 64) * 1000 + Math.floor(z / 64), geometry: o.geometry, material: o.material,
        matrix: new Float32Array(o.matrixWorld.elements), cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder,
        blocker: blockers.has(o), shot: shots.has(o) });
      packed.add(o);
      parents.add(o.parent);
    });
    for (const list of st.parts.values()) list.sort((a, b) => a.cell - b.cell);
    for (const p of parents) p.children = p.children.filter(o => { if (!packed.has(o)) return true; o.parent = null; return false; });
    const drop = list => { let n = 0; for (const o of list) if (!packed.has(o)) list[n++] = o; list.length = n; };
    drop(this.blockers);
    drop(this.shootTargets);
  },

  /* Bauteil wieder zum Objekt machen; Trefferflächen landen in den Listen der Kachel */
  _unpack(part, p, tile, matrix) {
    const mesh = new THREE.Mesh(p.geometry, p.material);
    matrix.fromArray(p.matrix).decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.castShadow = p.cast; mesh.receiveShadow = p.receive; mesh.renderOrder = p.order;
    part.add(mesh);
    if (p.blocker) { tile.blockers.push(mesh); }
    if (p.shot) { tile.shootTargets.push(mesh); this.shootTargets.push(mesh); }
  },

  /* Gelände der Kachel direkt aus dem Höhenraster (Normalen aus den Nachbarpunkten: keine Nähte) */
  _tileGround(tx, tz) {
    const G = ISLAND.grid(), per = ISLAND.SEG / ISLAND.TILES, cell = G.cell, half = G.half, N = G.N;
    const geo = new THREE.PlaneGeometry(1, 1, per, per);
    const pos = geo.attributes.position, nrm = geo.attributes.normal, uv = geo.attributes.uv;
    const colors = new Float32Array(pos.count * 3), c = new THREE.Color(), n = new THREE.Vector3();
    const at = (i, j) => G.data[Math.max(0, Math.min(N - 1, j)) * N + Math.max(0, Math.min(N - 1, i))];
    for (let iy = 0, v = 0; iy <= per; iy++) for (let ix = 0; ix <= per; ix++, v++) {
      const i = tx * per + ix, j = tz * per + iy, x = -half + i * cell, z = -half + j * cell, h = at(i, j);
      pos.setXYZ(v, x, -z, h);                        // die Gruppe ist um -90° gekippt
      n.set((at(i - 1, j) - at(i + 1, j)) / (2 * cell), (at(i, j + 1) - at(i, j - 1)) / (2 * cell), 1).normalize();
      nrm.setXYZ(v, n.x, n.y, n.z);
      uv.setXY(v, i / ISLAND.SEG, 1 - j / ISLAND.SEG);
      this.currentMap.shade(c, x, z, h, 1 - n.z, this._vnoise(x * .021 + 31, z * .021 - 17), this._vnoise(x * .075 - 5, z * .075 + 9));
      colors[v * 3] = c.r; colors[v * 3 + 1] = c.g; colors[v * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this._stream.material);
    mesh.receiveShadow = true;
    return mesh;
  },

  /* Eine Kachel in Häppchen bauen: je Schritt das Gelände, ein paar Bäume/Felsen oder das Gras.
     Eine dichte Dschungelkachel am Stück würde das Bild spürbar anhalten. */
  *_tileSteps(key) {
    const st = this._stream, S = st.size;
    const tx = key % ISLAND.TILES, tz = Math.floor(key / ISLAND.TILES);
    const group = new THREE.Group(), tile = { group, ground: this._tileGround(tx, tz), blockers: [], shootTargets: [] };
    this.root.add(group);
    this.ground.add(tile.ground);
    tile.ground.updateMatrixWorld(true);
    st.job.tile = tile;
    yield;

    /* Gebäude: je 64-m-Zelle ein Schritt (große Zellen geteilt), damit das Verschmelzen wirkt */
    const parts = st.parts.get(key) || [], matrix = new THREE.Matrix4();
    for (let from = 0; from < parts.length;) {
      let to = from + 1;
      while (to < parts.length && parts[to].cell === parts[from].cell && to - from < STREAM_PARTS) to++;
      const part = new THREE.Group();
      group.add(part);
      for (; from < to; from++) this._unpack(part, parts[from], tile, matrix);
      part.updateMatrixWorld(true);
      this._batchStatic(part);
      part.updateMatrixWorld(true);
      yield;
    }

    const cell = r => Math.floor(r.x / 64) * 1000 + Math.floor(r.z / 64);
    const records = (st.tiles.get(key) || []).slice().sort((a, b) => cell(a) - cell(b));
    tile.slices = [];
    for (let from = 0; from < records.length; from += STREAM_SLICE) {
      const slice = { records: records.slice(from, from + STREAM_SLICE) };
      tile.slices.push(slice);
      this._buildSlice(tile, slice);
      yield;
    }

    /* Gras, Blumen, Farn: reine Zierde, je Kachel mit eigenem Zufall */
    const x0 = -ISLAND.SIZE / 2 + tx * S, z0 = -ISLAND.SIZE / 2 + tz * S, J = ISLAND.JUNGLE;
    const area = { minX: x0, maxX: x0 + S, minZ: z0, maxZ: z0 + S };
    const land = (x, z) => this.heightAt(x, z) > ISLAND.SEA + 1.4 && this.heightAt(x, z) < 34;
    this.withSeed(this.generationSeed + 977 * (key + 1), () => {
      this._placeClutter(group, Object.assign({ type: "tuft", count: 52, filter: land }, area));
      this._placeClutter(group, Object.assign({ type: "flower", count: 8, filter: land }, area));
      if (Math.abs(x0 + S / 2 - J.x) < J.rx + S / 2 && Math.abs(z0 + S / 2 - J.z) < J.rz + S / 2)
        this._placeClutter(group, Object.assign({ type: "fern", count: 420, colors: [0x2f6a28, 0x4a7d2e],
          filter: (x, z) => ISLAND.jungleness(x, z) > .4 && this.heightAt(x, z) > ISLAND.SEA + 1.4 }, area));
    });
    group.updateMatrixWorld(true);

    /* Trefferflächen vor die Bauten der Spieler einreihen (siehe _blockersAlong) */
    if (this._blockerIndex) {
      this.blockers.splice(this._staticBlockers, 0, ...tile.blockers);
      this._staticBlockers += tile.blockers.length;
      this._indexAdd(tile.blockers);
    } else this.blockers.push(...tile.blockers);
    st.live.set(key, tile);
  },

  /* Ein Häppchen Bäume/Felsen; gefällte Bäume hinterlassen nur ihren Stumpf */
  _buildSlice(tile, slice) {
    const part = new THREE.Group();
    tile.group.add(part);
    const keep = { colliders: this.colliders.length, treeSpots: this.treeSpots.length, blockers: this.blockers.length, shoot: this.shootTargets.length };
    for (const r of slice.records) this.withSeed(r.seed, () => {
      if (r.gone) this._addStump(part, r);
      else if (r.kind === "tree") this.addTree(part, r.x, r.z, r.s);
      else if (r.kind === "fir") this.addFir(part, r.x, r.z, r.s);
      else if (r.kind === "rock") this.addRock(part, r.x, r.z, r.s);
      else if (r.kind === "jungle") this.addJungleTree(part, r.x, r.z, r.s);
      else if (r.kind === "banana") this.addBananaPlant(part, r.x, r.z);
      else this.addBamboo(part, r.x, r.z);
    });
    this.colliders.length = keep.colliders;             // die Hindernisse gelten schon für die ganze Karte
    this.treeSpots.length = keep.treeSpots;
    slice.part = part;
    slice.blockers = this.blockers.splice(keep.blockers);
    slice.shots = this.shootTargets.slice(keep.shoot);
    tile.blockers.push(...slice.blockers);
    tile.shootTargets.push(...slice.shots);
    part.updateMatrixWorld(true);
    this._batchStatic(part);
    part.updateMatrixWorld(true);
  },

  _addStump(part, r) {
    if (!this._stump) this._stump = { geo: new THREE.CylinderGeometry(.3, .38, .55, 8), mat: new THREE.MeshStandardMaterial({ color: new THREE.Color(0x6e5234).convertSRGBToLinear(), roughness: 1 }) };
    const mesh = new THREE.Mesh(this._stump.geo.clone(), this._stump.mat);
    mesh.position.set(r.x, this.heightAt(r.x, r.z) + .25, r.z);
    mesh.receiveShadow = true;
    part.add(mesh);
  },

  /* Baum fällen oder nachwachsen lassen: Hindernis schalten und sein Häppchen neu bauen */
  setTreeGone(rec, gone) {
    const st = this._stream;
    if (!st || !rec || !!rec.gone === gone) return;
    rec.gone = gone;
    const at = this.colliders.indexOf(rec.box);
    if (gone && at >= 0) this.colliders.splice(at, 1);
    else if (!gone && at < 0) this.colliders.push(rec.box);
    const half = ISLAND.SIZE / 2, key = Math.floor((rec.x + half) / st.size) + Math.floor((rec.z + half) / st.size) * ISLAND.TILES;
    if (st.job && st.job.key === key) this._runJob(Infinity);
    const tile = st.live.get(key);
    const slice = tile && tile.slices.find(s => s.records.includes(rec));
    if (!slice) return;                                  // nicht geladen: baut sich beim Laden richtig
    const oldBlockers = new Set(slice.blockers), oldShots = new Set(slice.shots);
    const without = (list, set) => { let n = 0; for (const o of list) if (!set.has(o)) list[n++] = o; list.length = n; };
    without(tile.blockers, oldBlockers); without(tile.shootTargets, oldShots);
    without(this.blockers, oldBlockers); without(this.shootTargets, oldShots);
    if (this._blockerIndex) {
      this._staticBlockers -= slice.blockers.length;
      for (const cell of this._blockerIndex.values()) without(cell, oldBlockers);
    }
    this._disposeGroup(slice.part);
    tile.group.remove(slice.part);
    this._buildSlice(tile, slice);
    tile.group.updateMatrixWorld(true);
    if (this._blockerIndex) {
      this.blockers.splice(this._staticBlockers, 0, ...slice.blockers);
      this._staticBlockers += slice.blockers.length;
      this._indexAdd(slice.blockers);
    } else this.blockers.push(...slice.blockers);
  },

  _disposeGroup(group) {
    const shared = new Set([this.UNIT_BOX, ...Object.values(this._geoCache)]);
    group.traverse(o => {
      if (o.isInstancedMesh && o.dispose) o.dispose();
      if (o.isMesh && o.geometry && !shared.has(o.geometry)) o.geometry.dispose();
    });
  },

  /* der gefällte Baum kippt sichtbar um und verschwindet */
  _falling: [],
  fellAnimation(x, z, awayFrom) {
    const y = this.heightAt(x, z), pivot = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x6e5234).convertSRGBToLinear(), roughness: 1 });
    const leaf = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x335c2a).convertSRGBToLinear(), roughness: 1 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.18, .3, 3.4, 7), wood);
    trunk.position.y = 1.9;
    const crown = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3, 8), leaf);
    crown.position.y = 4.4;
    pivot.add(trunk, crown);
    pivot.position.set(x, y, z);
    pivot.rotation.order = "YXZ";
    pivot.rotation.y = awayFrom ? Math.atan2(x - awayFrom.x, z - awayFrom.z) : 0;
    this.root.add(pivot);
    this._falling.push({ pivot, t: 0 });
  },
  updateFalling(dt) {
    for (let i = this._falling.length - 1; i >= 0; i--) {
      const f = this._falling[i];
      f.t += dt;
      f.pivot.rotation.x = Math.min(Math.PI / 2, f.t * f.t * 1.1);
      if (f.t < 2) continue;
      f.pivot.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
      if (f.pivot.parent) f.pivot.parent.remove(f.pivot);
      this._falling.splice(i, 1);
    }
  },

  /* Angefangene Kachel weiterbauen, höchstens bis zum Zeitpunkt „until“; true = fertig */
  _runJob(until) {
    const job = this._stream.job;
    if (!job) return true;
    do {
      if (job.steps.next().done) { this._stream.job = null; return true; }
    } while (performance.now() < until);
    return false;
  },

  _startJob(key) {
    this._stream.job = { key, tile: null };
    this._stream.job.steps = this._tileSteps(key);
  },

  _loadTile(key) {
    const st = this._stream;
    if (st.job && st.job.key !== key) this._runJob(Infinity);
    if (st.live.has(key)) return;
    if (!st.job) this._startJob(key);
    this._runJob(Infinity);
  },

  _unloadTile(key) {
    const st = this._stream, tile = st.live.get(key);
    if (!tile) return;
    st.live.delete(key);
    const gone = new Set(tile.blockers), shot = new Set(tile.shootTargets);
    const keepOnly = (list, set) => { let n = 0; for (const o of list) if (!set.has(o)) list[n++] = o; list.length = n; };
    keepOnly(this.blockers, gone);
    keepOnly(this.shootTargets, shot);
    if (this._blockerIndex) {
      this._staticBlockers -= tile.blockers.length;
      for (const cell of this._blockerIndex.values()) keepOnly(cell, gone);
    }
    const shared = new Set([this.UNIT_BOX, ...Object.values(this._geoCache)]);
    tile.group.traverse(o => {
      if (o.isInstancedMesh && o.dispose) o.dispose();
      if (o.isMesh && o.geometry && !shared.has(o.geometry)) o.geometry.dispose();
    });
    this.root.remove(tile.group);
    this.ground.remove(tile.ground);
    tile.ground.geometry.dispose();
  },

  /* Abstand eines Punkts zum Rand der Kachel */
  _tileDist(key, p) {
    const S = this._stream.size, x0 = -ISLAND.SIZE / 2 + (key % ISLAND.TILES) * S, z0 = -ISLAND.SIZE / 2 + Math.floor(key / ISLAND.TILES) * S;
    return Math.hypot(Math.max(x0 - p.x, p.x - x0 - S, 0), Math.max(z0 - p.z, p.z - z0 - S, 0));
  },

  /* Um wen herum geladen sein muss: die eigene Figur, beim Host auch die Mitspieler */
  _streamCenters() {
    const own = typeof Player !== "undefined" && Player.pos ? Player.pos : this.currentMap.spawn;
    const list = [{ x: own.x, z: own.z, load: STREAM_LOAD, drop: STREAM_DROP }];
    if (typeof NetSys !== "undefined" && NetSys.active && NetSys.isHost)
      for (const id in NetSys.peers) {
        const g = NetSys.peers[id].group;
        if (g) list.push({ x: g.position.x, z: g.position.z, load: STREAM_LOAD, drop: STREAM_DROP });   // so weit, wie sie sehen und schießen
      }
    return list;
  },

  /* Einmal je Bild: Fehlendes in der Nähe nachbauen (wenige Millisekunden), Fernes freigeben */
  streamUpdate(budget, centers) {
    const st = this._stream;
    if (!st || !this.ground) return;
    centers = centers || this._streamCenters();
    const want = [];
    for (let key = 0; key < ISLAND.TILES * ISLAND.TILES; key++) {
      let near = Infinity, load = false, hold = false;
      for (const c of centers) {
        const d = this._tileDist(key, c);
        if (d < c.load) load = true;
        if (d < c.drop) hold = true;
        near = Math.min(near, d);
      }
      if (st.live.has(key)) { if (!hold) this._unloadTile(key); }
      else if (load) want.push([near, key]);
    }
    want.sort((a, b) => a[0] - b[0]);
    const until = performance.now() + (budget === undefined ? 8 : budget);
    for (const [near, key] of want) if (near < STREAM_NOW) this._loadTile(key);      // direkt um die Figur: sofort
    let next = 0;
    do {
      if (!st.job) {
        while (next < want.length && st.live.has(want[next][1])) next++;
        if (next >= want.length) break;
        this._startJob(want[next++][1]);
      }
    } while (this._runJob(until) && performance.now() < until);
    if (ISLAND.chartStep) ISLAND.chartStep(6);
  },

  /* Alles auf einmal (nur für Tests und Messungen) */
  streamAll() {
    if (!this._stream) return;
    for (let key = 0; key < ISLAND.TILES * ISLAND.TILES; key++) this._loadTile(key);
  },
});
