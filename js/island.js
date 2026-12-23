"use strict";

/* Insel „Kieselholm“: fest entworfene Survival-Karte (Küste, Meer, Berg, Orte, Straßennetz).
   Küste, Bauplätze und Straßen sind feste Daten; der Kartenseed ändert nur Bewuchs und Beute.
   Die Höhen werden einmal in ein Raster im Format des Gelände-Netzes gerechnet – was man sieht,
   ist damit genau der Boden, auf dem man steht. Ergänzt World (nach world.js laden). */

const ISLAND = {
  SEA: -1.6,          // Meeresspiegel; bebautes Land liegt auf 0
  WADE: -2.6,         // tiefer kommt man nicht ins Wasser
  SIZE: 1620, SEG: 512, HALF: 800, TILES: 8,
  /* Grobe Küstenform (wird auf die doppelte Größe gestreckt und zusätzlich gezackt) */
  SHAPE: [[-60, -325], [40, -300], [120, -330], [210, -300], [270, -230], [330, -170], [320, -60], [340, 40],
    [300, 110], [345, 200], [340, 270], [295, 325], [230, 300], [170, 270], [100, 300], [40, 345], [-20, 335],
    [-45, 300], [-90, 298], [-115, 340], [-190, 325], [-250, 270], [-320, 240], [-340, 150], [-300, 60],
    [-330, -30], [-345, -120], [-320, -230], [-285, -310], [-200, -335], [-130, -285]],
  PEAK: { x: 380, z: -260, r: 230, h: 70 },
  HILLS: [{ x: -510, z: -100, r: 170, h: 24 }, { x: 120, z: 190, r: 130, h: 11 }, { x: -250, z: 300, r: 120, h: 9 }, { x: 520, z: 120, r: 140, h: 16 }],
  /* Bausteine der Orte sind um diese Punkte herum beschrieben; ein Ort verschiebt sie an seine Stelle */
  ORIGIN: { harbor: [-60, 250], town: [-110, 40], farm: [145, 72], sawmill: [-86, -208], camping: [-270, 130], airfield: [50, -224],
    lighthouse: [303, 270], radio: [190, -130], checkpoint: [38, -50], base: [-236, -228], camp: [90, 232], fuel: [0, 0] },
  /* Orte: Bauplatz (eben) und Name auf Karte und Anzeige; r = Radius des Ortes */
  PLACES: [
    { id: "harbor", name: "Salzhaven", x: -115, z: 549, r: 58, rect: [-165, -65, 500, 578] },
    { id: "town", name: "Birkfeld", x: -220, z: 80, r: 64 },
    { id: "farm", name: "Heidehof", x: 290, z: 144, r: 52 },
    { id: "sawmill", name: "Sägewerk Tannbruch", x: -172, z: -416, r: 36 },
    { id: "camping", name: "Zeltplatz Seeblick", x: -540, z: 260, r: 28 },
    { id: "airfield", name: "Flugfeld Nordwind", x: 100, z: -448, r: 80, rect: [20, 180, -470, -424], label: -34 },
    { id: "lighthouse", name: "Kap Möwe", x: 645, z: 538, r: 26 },
    { id: "radio", name: "Funkstation Grauhorn", x: 380, z: -260, r: 16, h: 70, label: -40 },
    { id: "checkpoint", name: "Kontrollposten", x: 76, z: -100, r: 26 },
    { id: "base", name: "Sperrbasis Ostwacht", x: -500, z: -470, r: 50 },
    { id: "camp", name: "Lager Anker", x: 180, z: 464, r: 28 },
    { id: "town2", kind: "town", name: "Weidenbruck", x: 470, z: 310, r: 64 },
    { id: "farm2", kind: "farm", name: "Rodenfeld", x: -380, z: -190, r: 52 },
    { id: "sawmill2", kind: "sawmill", name: "Holzhof Erlau", x: 530, z: -20, r: 36 },
    { id: "camping2", kind: "camping", name: "Waldrast", x: 20, z: 160, r: 28 },
    { id: "checkpoint2", kind: "checkpoint", name: "Passwache", x: -420, z: 420, r: 26 },
    { id: "fuel", name: "Rasthof Mitte", x: 92, z: -260, r: 24 },
  ],
  /* Straßen in Grundkoordinaten: Punkte bei einem Ort wandern mit ihm, die übrigen werden gestreckt */
  ROADS_SHAPE: [
    { loop: true, w: 8, p: [[-55, 231], [30, 224], [95, 205], [172, 145], [232, 50], [226, -28], [150, -48], [72, -44],
      [30, -52], [30, -125], [40, -185], [-30, -186], [-90, -174], [-160, -186], [-214, -180], [-236, -118],
      [-202, -40], [-190, 40], [-214, 112], [-188, 190], [-124, 230]] },
    { w: 7, p: [[-190, 40], [-150, 42], [-110, 42], [-72, 42], [-35, 14], [0, -26], [30, -52]] },   // Hauptstraße Birkfeld
    { w: 6, p: [[40, -185], [44, -200], [44, -224]] },                                              // Flugfeld
    { w: 5, p: [[-214, 112], [-240, 126], [-262, 132]] },                                           // Zeltplatz
    { w: 6, p: [[-214, -180], [-224, -198], [-234, -220]] },                                        // Sperrbasis
    { w: 6, p: [[95, 205], [170, 222], [248, 252], [290, 262]] },                                   // Kap Möwe
    { w: 5, p: [[150, -48], [222, -74], [254, -130], [226, -180], [170, -178], [148, -138], [168, -122], [188, -128]] }, // Serpentine
  ],
  /* Zufahrten der zusätzlichen Orte: vom nächsten Straßenpunkt über diese Punkte (Weltkoordinaten) */
  SPURS: [
    { id: "town2", w: 7, via: [[380, 312], [430, 312], [470, 312], [512, 312]] },
    { id: "farm2", w: 5, via: [[-380, -240], [-380, -190]] },
    { id: "sawmill2", w: 5, via: [[522, 34], [534, 3]] },
    { id: "camping2", w: 5, via: [[42, 157]] },
    { id: "checkpoint2", w: 6, via: [[-430, 394], [-428, 418]] },
    { id: "fuel", w: 6, via: [[92, -247]] },
  ],
  FORESTS: [[-510, -100, 150], [-520, 430, 100], [-340, -330, 110], [-80, -190, 100], [200, -240, 90], [500, 240, 120],
    [40, 260, 100], [-300, 280, 95], [380, -500, 100], [530, -240, 110], [240, -360, 85], [-560, 90, 90],
    [130, 40, 80], [-200, -40, 70], [520, 440, 70], [-360, 100, 70]],

  _coast() {
    if (this.COAST) return this.COAST;
    const P = this.SHAPE, out = [], keep = this.PLACES.filter(p => ["harbor", "lighthouse"].includes(p.id));
    for (let i = 0; i < P.length; i++) {
      const a = [P[i][0] * 2, P[i][1] * 2], b = [P[(i + 1) % P.length][0] * 2, P[(i + 1) % P.length][1] * 2];
      out.push(a);
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if (keep.some(p => Math.hypot(p.x - mx, p.z - mz) < 130)) continue;     // Steg und Leuchtturm behalten ihr Ufer
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, o = (World._hash(i, 77) - .5) * Math.min(64, l * .5);
      out.push([mx - (b[1] - a[1]) / l * o, mz + (b[0] - a[0]) / l * o]);
    }
    return (this.COAST = out);
  },

  /* Verschiebung eines Ortes gegenüber der Beschreibung seines Bausteins */
  offset(place) {
    const o = this.ORIGIN[place.kind || place.id];
    return [place.x - o[0], place.z - o[1]];
  },

  /* Straßen in Weltkoordinaten */
  roads() {
    const moved = ([x, z]) => {
      const p = this.PLACES.find(q => !q.kind && q.id !== "fuel" && Math.hypot(x - this.ORIGIN[q.id][0], z - this.ORIGIN[q.id][1]) < (q.rect ? 90 : q.r + 14));
      if (!p) return [x * 2, z * 2];
      const d = this.offset(p);
      return [x + d[0], z + d[1]];
    };
    const main = this.ROADS_SHAPE.map(r => ({ loop: r.loop, w: r.w, p: r.p.map(moved) }));
    const points = main.flatMap(r => r.p);
    return main.concat(this.SPURS.map(s => {
      const [tx, tz] = s.via[0];
      const from = points.reduce((best, q) => Math.hypot(q[0] - tx, q[1] - tz) < Math.hypot(best[0] - tx, best[1] - tz) ? q : best);
      return { w: s.w, p: [from, ...s.via] };
    }));
  },

  _ease(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); },

  /* Abstand zur Küstenlinie: innen positiv, im Meer negativ */
  coastDist(x, z) {
    let inside = false, best = Infinity;
    const c = this._coast();
    for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
      const [x1, z1] = c[j], [x2, z2] = c[i];
      if ((z1 > z) !== (z2 > z) && x < x1 + (x2 - x1) * (z - z1) / (z2 - z1)) inside = !inside;
      const dx = x2 - x1, dz = z2 - z1;
      const t = Util.clamp(((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz), 0, 1);
      best = Math.min(best, Math.hypot(x - x1 - dx * t, z - z1 - dz * t));
    }
    return inside ? best : -best;
  },

  /* Gelände ohne Bauplätze und Straßen */
  natural(x, z) {
    const d = this.coastDist(x, z) + World._vnoise(x / 23, z / 23) * 5;
    if (d <= 0) return Math.max(-7, this.SEA + d * .14);
    let h = this.SEA * (1 - this._ease(d / 16));                 // Strand
    const inland = this._ease((d - 16) / 55);
    const n = World._vnoise(x / 110 + 3.1, z / 110 - 1.7) * 7 + World._vnoise(x / 47 - 9, z / 47 + 4) * 3 + World._vnoise(x / 17, z / 17 + 8) * .8;
    h += Math.max(0, n + 2.5) * inland;
    for (const k of this.HILLS) h += k.h * this._ease(1 - Math.hypot(x - k.x, z - k.z) / k.r) * inland;
    const p = this.PEAK, u = 1 - Math.hypot(x - p.x, z - p.z) / p.r;
    if (u > 0) h += (p.h * this._ease(u) + (1 - Math.abs(World._vnoise(x / 31, z / 31))) * 7 * this._ease(u * 2) * this._ease((1 - u) * 3)) * inland;
    return h;
  },

  /* Abstand zum Bauplatz (0 = darauf) */
  _padDist(p, x, z) {
    if (p.rect) return Math.hypot(Math.max(p.rect[0] - x, x - p.rect[1], 0), Math.max(p.rect[2] - z, z - p.rect[3], 0));
    return Math.max(0, Math.hypot(x - p.x, z - p.z) - p.r);
  },
  withPads(x, z, h) {
    for (const p of this.PLACES) {
      const d = this._padDist(p, x, z), blend = p.h ? 22 : 30;
      if (d < blend) h += ((p.h || 0) - h) * (1 - this._ease(d / blend));
    }
    return h;
  },

  /* Straßen als weiche Linienzüge (Catmull-Rom), etwa alle 4 m ein Punkt */
  roadLines() {
    if (this._lines) return this._lines;
    this._lines = this.roads().map(road => {
      const P = road.p, n = P.length, at = i => road.loop ? P[(i + n) % n] : P[Util.clamp(i, 0, n - 1)];
      const pts = [];
      for (let i = 0; i < (road.loop ? n : n - 1); i++) {
        const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
        const steps = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / 4));
        for (let s = 0; s < steps; s++) {
          const t = s / steps, f = k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
          pts.push({ x: f(0), z: f(1) });
        }
      }
      pts.push(road.loop ? { x: pts[0].x, z: pts[0].z } : { x: P[n - 1][0], z: P[n - 1][1] });
      /* Längsprofil: auf Bauplätzen fest, dazwischen geglättet */
      for (const q of pts) {
        q.h = this.withPads(q.x, q.z, this.natural(q.x, q.z));
        q.fixed = this.PLACES.some(p => this._padDist(p, q.x, q.z) === 0);
      }
      for (let it = 0; it < 80; it++) for (let i = 1; i < pts.length - 1; i++)
        if (!pts[i].fixed) pts[i].h = (pts[i - 1].h + pts[i].h + pts[i + 1].h) / 3;
      return { w: road.w, pts };
    });
    return this._lines;
  },

  /* Höhenraster, einmal gerechnet (unabhängig vom Seed) */
  grid() {
    if (this._grid) return this._grid;
    const N = this.SEG + 1, cell = this.SIZE / this.SEG, half = this.SIZE / 2, data = new Float32Array(N * N);
    const segs = [];
    for (const line of this.roadLines()) for (let i = 0; i + 1 < line.pts.length; i++) segs.push({ a: line.pts[i], b: line.pts[i + 1], w: line.w });
    /* Straßenstücke nach Feldern sortiert: je Rasterpunkt nur die nahen prüfen */
    const BIN = 45, bins = new Map();
    for (const s of segs) {
      const key = Math.floor(s.a.x / BIN) * 1000 + Math.floor(s.a.z / BIN);
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push(s);
    }
    const near = (x, z) => {
      const out = [], bx = Math.floor(x / BIN), bz = Math.floor(z / BIN);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...bins.get((bx + i) * 1000 + bz + j) || []);
      return out;
    };
    let cache = [], cacheKey = null;
    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
      const x = -half + ix * cell, z = -half + iz * cell;
      let h = this.withPads(x, z, this.natural(x, z));
      let sum = 0, gsum = 0, K = 0, core0 = false;
      const key = Math.floor(x / BIN) * 1000 + Math.floor(z / BIN);
      if (key !== cacheKey) { cacheKey = key; cache = near(x, z); }
      for (const s of cache) {
        if (Math.abs(x - s.a.x) > 45 || Math.abs(z - s.a.z) > 45) continue;
        const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, l2 = dx * dx + dz * dz || 1;
        const t = Util.clamp(((x - s.a.x) * dx + (z - s.a.z) * dz) / l2, 0, 1);
        const d = Math.hypot(x - s.a.x - dx * t, z - s.a.z - dz * t);
        const gh = s.a.h + (s.b.h - s.a.h) * t, core = s.w / 2 + 3.2;
        const blend = Util.clamp(Math.abs(gh - h) * 1.5, 9, 28);
        if (d >= core + blend) continue;
        if (d <= core) core0 = true;
        const k = 1 - this._ease((d - core) / blend), e = Math.max(0, d - s.w / 2) + .05, weight = k * k / (e * e);
        sum += weight; gsum += weight * gh; if (k > K) K = k;
      }
      if (sum > 0) {                       // Bauplätze bleiben eben, außer auf der Fahrbahn selbst
        if (!core0) for (const p of this.PLACES) K *= this._ease(this._padDist(p, x, z) / 10);
        h += (gsum / sum - h) * K;
      }
      data[iz * N + ix] = h;
    }
    this._grid = { data, N, cell, half };
    return this._grid;
  },

  /* Höhe wie im Dreiecksnetz der PlaneGeometry (Diagonale von unten-links nach oben-rechts) */
  height(x, z) {
    const g = this.grid(), N = g.N;
    const fx = Util.clamp((x + g.half) / g.cell, 0, N - 1.0001), fz = Util.clamp((z + g.half) / g.cell, 0, N - 1.0001);
    const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i = iz * N + ix, D = g.data;
    if (u + v <= 1) return D[i] + (D[i + 1] - D[i]) * u + (D[i + N] - D[i]) * v;
    return D[i + N + 1] + (D[i + N] - D[i + N + 1]) * (1 - u) + (D[i + 1] - D[i + N + 1]) * (1 - v);
  },

  /* Kartenbild (Meer, Strand, Wiesen, Wald, Fels, Schnee mit Schattierung), einmal gemalt */
  chart() {
    if (this._chart !== undefined) return this._chart;
    const S = 420, canvas = document.createElement("canvas");
    canvas.width = canvas.height = S;
    const ctx = canvas.getContext("2d"), img = ctx.createImageData ? ctx.createImageData(S, S) : null;
    if (!img || !img.data) return (this._chart = null);
    const c = new THREE.Color(), half = this.SIZE / 2, step = this.SIZE / S;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -half + (i + .5) * step, z = -half + (j + .5) * step, h = this.height(x, z);
      const dx = (this.height(x + 5, z) - this.height(x - 5, z)) / 10, dz = (this.height(x, z + 5) - this.height(x, z - 5)) / 10;
      let light = Util.clamp(1 + (dx + dz) * .55, .65, 1.3);
      if (h < this.SEA) { c.setHex(h < this.SEA - 1.5 ? 0x2d6379 : 0x4a8d9c); light = 1; }
      else {
        this.shade(c, x, z, h, 1 - 1 / Math.hypot(1, dx, dz), World._vnoise(x * .021 + 31, z * .021 - 17), 0);
        c.convertLinearToSRGB();
      }
      const k = (j * S + i) * 4;
      img.data[k] = Math.min(255, c.r * light * 255); img.data[k + 1] = Math.min(255, c.g * light * 255);
      img.data[k + 2] = Math.min(255, c.b * light * 255); img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return (this._chart = canvas);
  },

  placeAt(x, z) { return this.PLACES.find(p => this._padDist(p, x, z) === 0) || null; },
  inForest(x, z) { const wob = 1 + World._vnoise(x / 38 + 5, z / 38 - 2) * .4 + World._vnoise(x / 13, z / 13) * .12;   // ausgefranster Rand
    return this.FORESTS.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r * wob); },

  /* Bodenfarbe: Meeresgrund, Strand, Wiese, Waldboden, Fels, Schnee */
  shade(out, x, z, h, steep, m1, m2) {
    const C = this._colors || (this._colors = Object.fromEntries(Object.entries({
      deep: 0x4f6660, sand: 0xd9c493, grass: 0x5f8a3a, dry: 0x93984f, forest: 0x3f6130, rock: 0x8a857a, snow: 0xf2f5f8,
    }).map(([k, v]) => [k, new THREE.Color(v).convertSRGBToLinear()])));
    const e = (a, b, v) => this._ease((v - a) / (b - a));
    out.copy(C.grass).lerp(C.dry, e(-.2, .8, m1) * .7);
    if (this.inForest(x + m2 * 14, z + m1 * 14)) out.lerp(C.forest, .75);
    out.multiplyScalar(.92 + m2 * .1);
    out.lerp(C.rock, Math.max(e(.13, .3, steep), e(30, 46, h + m1 * 4) * .8));
    out.lerp(C.snow, e(48, 56, h + m2 * 3) * (1 - e(.2, .34, steep) * .6));
    out.lerp(C.sand, 1 - e(this.SEA + .9, this.SEA + 1.55, h + m2 * .25));
    out.lerp(C.deep, 1 - e(this.SEA - 2.2, this.SEA - .2, h));
    return out;
  },
};

Object.assign(World, {
  places: [],

  /* Straßenband entlang eines Linienzugs, quer mehrfach unterteilt, damit es dem Gelände folgt */
  _addCurvedRoad(scene, pts, width, yOff) {
    const COLS = 4, positions = [], uvs = [], indices = [];
    let len = 0;
    const fine = [pts[0]];
    for (let i = 1; i < pts.length; i++) for (let s = 1; s <= 2; s++)
      fine.push({ x: Util.lerp(pts[i - 1].x, pts[i].x, s / 2), z: Util.lerp(pts[i - 1].z, pts[i].z, s / 2) });
    for (let i = 0; i < fine.length; i++) {
      const a = fine[Math.max(0, i - 1)], b = fine[Math.min(fine.length - 1, i + 1)], p = fine[i];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
      if (i) len += Math.hypot(p.x - fine[i - 1].x, p.z - fine[i - 1].z);
      for (let c = 0; c <= COLS; c++) {
        const o = width / 2 - width * c / COLS, x = p.x + nx * o, z = p.z + nz * o;
        positions.push(x, this.heightAt(x, z) + yOff, z);
        uvs.push(len / 14, c / COLS);
        if (c < COLS && i < fine.length - 1) {
          const k = i * (COLS + 1) + c, m = k + COLS + 1;
          indices.push(k, m, k + 1, k + 1, m, m + 1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    if (!this._roadMat) {
      this._roadMat = new THREE.MeshStandardMaterial({ map: this._roadTexture(false), roughness: .92, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    }
    const mesh = new THREE.Mesh(geo, this._roadMat);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  },

  /* Baustein in eigener Gruppe um seine Grundkoordinaten bauen und dann an den Ort schieben */
  _atOffset(scene, ox, oz, build) {
    const keys = ["colliders", "blockers", "shootTargets", "minimapRects", "pickupSpots", "_excl", "_flatZones",
      "buildings", "furniture", "_roads", "treeSpots", "safeZones", "traders", "vehicleSpawns", "lighthouses"];
    const kept = Object.fromEntries(keys.map(key => [key, this[key]]));
    for (const key of keys) this[key] = [];
    const group = new THREE.Group();
    group.position.set(ox, 0, oz);
    scene.add(group);
    this._grid = { height: (x, z) => ISLAND.height(x + ox, z + oz), SEA: ISLAND.SEA, WADE: ISLAND.WADE };
    build(group);
    this._grid = ISLAND;
    for (const key of keys) {
      kept[key].push(...this[key].map(item => this._offsetZoneItem(key, item, ox, oz)));
      this[key] = kept[key];
    }
  },

  _buildIsland(scene) {
    const root = scene;
    this._grid = ISLAND;                       // ab jetzt kommt die Höhe aus dem Raster
    ISLAND.grid();
    this.places = ISLAND.PLACES;
    const M_ = this.MAT, box = (mat, w, h, d, x, y, z, opts) => this.addBox(scene, mat, w, h, d, x, y, z, opts);
    const solid = { collide: true, blocker: true, shootTarget: true };
    /* Gebäude bekommen ihren Typ: er bestimmt, was darin liegt */
    const tag = type => { this.buildings[this.buildings.length - 1].type = type; };
    const house = (type, x, z, w, d, opts) => { this.buildHouse(scene, x, z, w, d, opts); tag(type); };
    const shop = (type, x, z, w, d, opts) => { this.buildShop(scene, x, z, w, d, opts); tag(type); };
    const hall = (type, x, z, w, d, opts) => { this.buildWarehouse(scene, x, z, w, d, opts); tag(type); };
    const supply = (x, z, source) => this.pickupSpots.push({ x, z, type: "supply", source });
    const lines = ISLAND.roadLines();

    for (const line of lines) {
      this._addCurvedRoad(scene, line.pts, line.w, .06 + line.w * .002);
      for (let i = 0; i + 1 < line.pts.length; i++)
        this._roads.push({ x1: line.pts[i].x, z1: line.pts[i].z, x2: line.pts[i + 1].x, z2: line.pts[i + 1].z, w: line.w });
    }

    /* Meer rundum */
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(2800, 2800), M_.water);
    sea.rotation.x = -Math.PI / 2; sea.position.y = ISLAND.SEA;
    scene.add(sea);
    this.openWorldWater.push(sea);

  const tent = (x, z, color) => {
    const t = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2, 4), new THREE.MeshStandardMaterial({ color, roughness: 1 }));
    t.position.set(x, this.heightAt(x, z) + 1, z); t.rotation.y = Math.PI / 4; t.castShadow = true;
    scene.add(t); this.blockers.push(t);
    this.colliders.push({ minX: x - 1.3, maxX: x + 1.3, minZ: z - 1.3, maxZ: z + 1.3, minY: 0, maxY: 1.7 });
  };
    const car = (x, z, yaw) => this.vehicleSpawns.push({ x, z, yaw });
    const build = {
      harbor: group => {
        scene = group;
      /* ----- Salzhaven: Fischerhafen ----- */
      house("home", -92, 214, 9, 8, { wallMat: M_.plaster });
      house("home", -74, 214, 8, 8, { wallMat: M_.brick, roofMat: M_.roofGrey });
      house("home", -56, 213, 10, 8, { wallMat: M_.plaster2, chimney: true });
      house("police", -36, 212, 9, 8, { wallMat: M_.plaster, roofMat: M_.roofGrey });
      shop("grocery", -70, 250, 11, 8, { face: "N", accentMat: M_.containerB });
      hall("industrial", -92, 262, 13, 10);
      hall("industrial", -30, 254, 12, 10);
      for (let z = 281; z <= 321; z += 4) {                        // Steg ins Meer
        box(M_.woodDark, 4.4, .2, 4, -55, -.35, z, { collide: true });
        for (const dx of [-2, 2]) box(M_.woodDark, .3, 4, .3, -55 + dx, -2.3, z + 1.8, { castShadow: false });
      }
      box(M_.containerR, 3.2, 1.1, 7.5, -47, ISLAND.SEA + .35, 316, solid);      // Fischkutter
      box(M_.plaster, 2.2, 1.3, 2.4, -47, ISLAND.SEA + 1.5, 318, {});
      this.addCrane(scene, -46, 270, 16);
      [[-40, 268, M_.containerB], [-40, 271, M_.containerR], [-72, 272, M_.containerG]].forEach(([x, z, mat]) => box(mat, 5.6, 2.5, 2.4, x, 1.25, z, solid));
      for (const [x, z] of [[-60, 276], [-58.5, 277.5], [-82, 250], [-19, 248]]) this.addBarrel(scene, x, z);
      for (const [x, z] of [[-78, 224], [-44, 236]]) this.addLamp(scene, x, z);
      this.addCar(scene, -48, 240, true);
      supply(-62, 284, "port"); supply(-84, 244, "port");
        car(...[-18, 231.5, 1.6]);
      },
      town: group => {
        scene = group;
      /* ----- Birkfeld: Kleinstadt an der Hauptstraße ----- */
      [[-152, M_.plaster, "home"], [-134, M_.brick, "home"], [-116, M_.plaster2, "home"], [-78, M_.plaster, "police"]]
        .forEach(([x, wallMat, type], i) => house(type, x, 27, 9 + i % 2, 8, { wallMat, roofMat: i % 2 ? M_.roofGrey : M_.roofRed }));
      shop("clinic", -97, 27, 11, 8, {});
      shop("grocery", -134, 58, 12, 8, { face: "N", accentMat: M_.containerG });
      house("home", -152, 58, 9, 8, { face: "N", wallMat: M_.brick, chimney: true });
      house("home", -116, 58, 9, 8, { face: "N", wallMat: M_.plaster });
      house("home", -98, 58, 8, 8, { face: "N", wallMat: M_.plaster2, roofMat: M_.roofGrey });
      shop("industrial", -79, 59, 11, 8, { face: "N", accentMat: M_.containerO });
      this.buildChapel(scene, -112, 2); tag("home");
      house("home", -146, 4, 10, 8, { wallMat: M_.wood, chimney: true });
      for (const x of [-165, -143, -106, -88]) this.addLamp(scene, x, 36.5);
      for (const [x, z] of [[-125, 37], [-70, 47]]) this.addBench(scene, x, z, 0);
      this.addCar(scene, -88, 48, true);
      this.addWaterTower(scene, -74, 4);
      for (const [x, z] of [[-140, 36], [-104, 48], [-84, 36]]) this.addBin(scene, x, z);
      for (const x of [-161, -143, -125, -107, -89]) this.addTree(scene, x, x < -120 ? 17 : 68, 1.1);
      this.addFence(scene, -164, 68, -90, 70);
      this.addCar(scene, -138, 36, true);
      this.addMarketStall(scene, -99, 72);
        supply(-104, 74, "farm"); supply(-142, 14, "farm"); supply(-72, 14, "port");
        car(...[-150, 42, 1.57]);
      },
      farm: group => {
        scene = group;
      /* ----- Heidehof: Bauernhof mit Feldern ----- */
      house("home", 132, 52, 10, 8, { wallMat: M_.wood, chimney: true });
      house("home", 160, 52, 9, 8, { wallMat: M_.plaster });
      hall("industrial", 152, 92, 14, 11, { mat: M_.wood });
      for (let row = 0; row < 9; row++) {
        box(M_.woodDark, 22, .12, 1.1, 118, .06, 76 + row * 3.2, { castShadow: false });
        for (let i = 0; i < 12; i++) box(M_.hay, .5, .7, .5, 108.5 + i * 1.75, .4, 76 + row * 3.2, { castShadow: false });
      }
      for (const [x, z] of [[176, 76], [180, 84], [173, 92]]) this.addHaystack(scene, x, z, 1.5);
      this.addFence(scene, 105, 72, 105, 106); this.addFence(scene, 105, 106, 131, 106);
      supply(150, 72, "farm"); supply(120, 90, "farm"); supply(172, 100, "farm");
        car(...[145, 68, 1.57]);
      },
      sawmill: group => {
        scene = group;
      /* ----- Sägewerk ----- */
      hall("industrial", -96, -214, 15, 11, { mat: M_.wood });
      house("home", -70, -204, 9, 8, { wallMat: M_.wood });
      for (const [x, z] of [[-108, -196], [-92, -196], [-76, -224]])
        for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++)
          box(M_.trunk, 7, .75, .75, x, .38 + row * .72, z + i * .8 + row * .4, row === 0 ? solid : {});
      supply(-82, -196, "farm");
      },
      camping: group => {
        scene = group;
      /* ----- Zeltplatz ----- */
      tent(-274, 118, 0x8a4b3a); tent(-264, 120, 0x3f6b55); tent(-278, 142, 0x4a5a86); tent(-266, 148, 0x9a7b3a);
      this.addCampfire(scene, -270, 130);
      house("home", -288, 130, 8, 7, { wallMat: M_.wood });
      supply(-272, 136, "farm"); supply(-260, 144, "farm");
      },
      airfield: group => {
        scene = group;
      /* ----- Flugfeld ----- */
      const runway = [];
      for (let x = -24; x <= 124; x += 4) runway.push({ x, z: -232 });
      this._addCurvedRoad(scene, runway, 15, .09);
      this._roads.push({ x1: -24, z1: -232, x2: 124, z2: -232, w: 15 });
      hall("military", 6, -210, 14, 11);
      hall("industrial", 78, -210, 14, 11);
      house("military", 108, -210, 9, 8, { wallMat: M_.plaster2, roofMat: M_.roofGrey });
      box(M_.plaster, 11, 1.7, 1.8, 30, 1.5, -232, solid);          // liegengebliebenes Flugzeug
      box(M_.plaster, 2.2, .18, 11, 31, 1.7, -232, {});
      box(M_.containerR, .25, 2.2, 1.6, 25, 3, -232, {});
      supply(36, -236, "port"); supply(-14, -222, "port");
        car(...[43, -204, 0]);
      },
      checkpoint: group => {
        scene = group;
      /* ----- Kontrollposten ----- */
      house("military", 50, -66, 9, 8, { wallMat: M_.plaster2, roofMat: M_.roofGrey });
      for (const x of [22, 38]) this.addSandbags(scene, x, -68, 5, true);
      this.addSandbags(scene, 40, -34, 4, false);
      this.addCar(scene, 44, -34, false, 0x55603f);
      supply(44, -52, "port");
        car(...[30, -44, 0]);
      },
      base: group => {
        scene = group;
      /* ----- Sperrbasis (abgelegen, beste Beute) ----- */
      hall("military", -258, -244, 15, 11);
      hall("military", -216, -248, 14, 11);
      house("military", -264, -216, 10, 8, { wallMat: M_.plaster2, roofMat: M_.roofGrey });
      house("military", -208, -222, 9, 8, { wallMat: M_.plaster2, roofMat: M_.roofGrey });
      this.addFence(scene, -280, -268, -192, -268); this.addFence(scene, -280, -268, -280, -194);
      this.addFence(scene, -192, -268, -192, -194); this.addFence(scene, -280, -194, -240, -194);
      this.addFence(scene, -212, -194, -192, -194);
      for (const [x, z] of [[-240, -199], [-214, -199], [-244, -232]]) this.addSandbags(scene, x, z, 4, true);
      this.addCar(scene, -244, -212, false, 0x4f5a3a);
      for (let i = 0; i < 4; i++) box(i % 2 ? M_.containerG : M_.containerB, 5.6, 2.5, 2.4, -240 + i * 1.2, 1.25, -260 + (i % 2) * 6, solid);
      supply(-236, -238, "port"); supply(-252, -200, "port");
        car(...[-224, -198, .42]);
      },
      radio: group => {
        scene = group;
      /* ----- Funkstation auf dem Gipfel ----- */
      const top = this.heightAt(184, -136);
      for (const [dx, dz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) box(M_.metalDark, .22, 22, .22, 184 + dx, top + 11, -136 + dz, { collide: true });
      for (let y = 3; y < 22; y += 3.5) box(M_.metalDark, 2.6, .12, 2.6, 184, top + y, -136, { castShadow: false });
      box(M_.lampGlow, .5, .5, .5, 184, top + 22.4, -136, {});
      box(M_.containerB, 5.6, 2.5, 2.4, 196, top + 1.25, -138, solid);
      this.addSandbags(scene, 190, -119, 5, true);
      supply(190, -135, "port"); supply(195, -124, "port");
      },
      lighthouse: group => {
        scene = group;
      /* ----- Kap Möwe ----- */
      this._addLighthouse(scene, 312, 272);
      house("home", 292, 278, 8, 7, { wallMat: M_.plaster });
      supply(306, 262, "port");
      },
      camp: group => {
        scene = group;
      /* ----- Lager Anker: sicherer Start ----- */
      this.safeZones.push({ x: 90, z: 234, radius: 22, name: "Lager Anker" });
      this.addTrader(scene, 100, 232);
      this.addCampfire(scene, 86, 240);
      tent(78, 232, 0x3f6b55); tent(82, 248, 0x8a4b3a);
        car(...[108, 222, 1.9]);
      },
      fuel: group => {
        scene = group;                                            // Tankstelle am Rasthof
        shop("grocery", -2, -12, 11, 8, { accentMat: M_.containerR });
        for (const x of [-6, 6]) box(M_.metalDark, .3, 4, .3, x, 2, 6, { collide: true });
        box(M_.containerR, 15, .35, 7, 0, 4.1, 6, {});
        for (const x of [-3, 3]) box(M_.containerO, .7, 1.5, .5, x, .75, 6, solid);
        this.addCar(scene, -9, 6, false);
        supply(3, 9, "port"); supply(-3, 9, "port"); car(9, 12, 0);
      },
    };
    for (const place of ISLAND.PLACES) this._atOffset(root, ...ISLAND.offset(place), build[place.kind || place.id]);
    scene = root;
    this._islandNature(scene);
  },

  /* Wälder, einzelne Bäume, Felsen und Bodendeko (hängt am Kartenseed) */
  _islandNature(scene) {
    const free = (x, z, margin) => this.heightAt(x, z) > ISLAND.SEA + 1.2 && !ISLAND.placeAt(x, z) && this._scatterOk(x, z, margin);
    const tree = (x, z, s) => {
      const h = this.heightAt(x, z);
      if (h > 18 || z < -180) this.addFir(scene, x, z, s); else this.addTree(scene, x, z, s);
    };
    for (const [cx, cz, r] of ISLAND.FORESTS) {
      for (let i = 0, n = Math.round(r * r / 150); i < n; i++) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r * 1.35;
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        if (ISLAND.inForest(x, z) && free(x, z, 2) && this.heightAt(x, z) < 42) tree(x, z, Util.rand(.9, 1.6));
      }
    }
    for (let i = 0, made = 0; i < 5000 && made < 520; i++) {
      const x = Util.rand(-690, 690), z = Util.rand(-690, 700);
      if (!free(x, z, 2.5) || this.heightAt(x, z) > 42) continue;
      tree(x, z, Util.rand(.8, 1.5)); made++;
    }
    for (let i = 0, made = 0; i < 3000 && made < 280; i++) {
      const high = made < 110;                                      // Felsen vor allem am Berg
      const P = ISLAND.PEAK;
      const x = high ? P.x + Util.rand(-200, 200) : Util.rand(-690, 690), z = high ? P.z + Util.rand(-200, 200) : Util.rand(-690, 700);
      const s = Util.rand(.6, 1.6);
      if (!free(x, z, s + 2)) continue;
      this.addRock(scene, x, z, s); made++;
    }
    const meadow = (x, z) => this.heightAt(x, z) > ISLAND.SEA + 1.4 && this.heightAt(x, z) < 34;
    this.addClutter(scene, { type: "tuft", count: 2600, filter: meadow });
    this.addClutter(scene, { type: "flower", count: 380, filter: meadow });
  },
});

World.MAPS.island = {
  id: "island", name: "Insel Kieselholm", desc: "Küste, Berg und Orte zum Durchsuchen",
  half: 800, survival: true, tiles: 8, segments: 512,
  spawn: { x: 176, z: 460, yaw: -1.85 },
  teamSpawns: { red: { x: -260, z: 180 }, blue: { x: 180, z: 80 } },
  cover: [[58, -100, 5, .7], [98, -110, .7, 5], [-504, -449, 5, .7], [-490, -474, .7, 5]],
  sky: 0xa9cbe6, fog: 0xb4d0e6, fogNear: 110, fogFar: 430,
  palette: { low: 0x5f8a3a, high: 0x93984f, rock: 0x8a857a },
  tex: "city", clouds: .38, spawnMaxH: 30,
  zenith: 0x3a72b8,
  light: { sun: 0xfff2da, sunI: 2.15, hemiSky: 0xd4e8ff, hemiGround: 0x5a5440, hemiI: .65 },
  places: ISLAND.PLACES,
  shade: (out, x, z, h, steep, m1, m2) => ISLAND.shade(out, x, z, h, steep, m1, m2),
  build: World._buildIsland,
};
