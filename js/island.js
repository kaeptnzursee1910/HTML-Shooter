"use strict";

/* Insel „Kieselholm“: fest entworfene Survival-Karte (Küste, Meer, Berg, Orte, Straßennetz).
   Küste, Bauplätze und Straßen sind feste Daten; der Kartenseed ändert nur Bewuchs und Beute.
   Die Höhen werden einmal in ein Raster im Format des Gelände-Netzes gerechnet – was man sieht,
   ist damit genau der Boden, auf dem man steht. Ergänzt World (nach world.js laden). */

const ISLAND = {
  SEA: -1.6,          // Meeresspiegel; bebautes Land liegt auf 0
  WADE: -2.6,         // tiefer kommt man nicht ins Wasser
  SIZE: 3220, SEG: 1024, HALF: 1600, TILES: 16,
  /* Grobe Küstenform (wird auf die vierfache Größe gestreckt und zusätzlich gezackt) */
  SHAPE: [[-60, -325], [40, -300], [120, -330], [210, -300], [270, -230], [330, -170], [320, -60], [340, 40],
    [300, 110], [345, 200], [340, 270], [295, 325], [230, 300], [170, 270], [100, 300], [40, 345], [-20, 335],
    [-45, 300], [-90, 298], [-115, 340], [-190, 325], [-250, 270], [-320, 240], [-340, 150], [-300, 60],
    [-330, -30], [-345, -120], [-320, -230], [-285, -310], [-200, -335], [-130, -285]],
  PEAK: { x: 1013, z: -693, r: 520, h: 74 },
  HILLS: [{ x: -1020, z: -200, r: 293, h: 30 }, { x: 240, z: 380, r: 227, h: 13 }, { x: -500, z: 600, r: 200, h: 11 }, { x: 1040, z: 240, r: 240, h: 20 },
    { x: -200, z: -600, r: 200, h: 14 }],
  /* Bausteine der Orte sind um diese Punkte herum beschrieben; ein Ort verschiebt sie an seine Stelle */
  ORIGIN: { harbor: [-60, 250], town: [-110, 40], farm: [145, 72], sawmill: [-86, -208], camping: [-270, 130], airfield: [50, -224],
    lighthouse: [303, 270], radio: [190, -130], checkpoint: [38, -50], base: [-236, -228], camp: [90, 232], fuel: [0, 0],
    quarry: [0, 0], hamlet: [0, 0], depot: [0, 0], clinic: [0, 0], substation: [0, 0], crash: [0, 0], outpost: [0, 0],
    downtown: [0, 0], jungle: [0, 0], temple: [0, 0], cabin: [0, 0], ruin: [0, 0], bivouac: [0, 0], wreck: [0, 0] },
  /* Orte: Bauplatz (eben) und Name auf Karte und Anzeige; r = Radius des Ortes */
  PLACES: [
    { id: "harbor", name: "Salzhaven", x: -229, z: 1158, r: 58, rect: [-279, -179, 1109, 1187] },
    { id: "town", name: "Birkfeld", x: -440, z: 160, r: 64 },
    { id: "farm", name: "Heidehof", x: 580, z: 288, r: 52 },
    { id: "sawmill", name: "Sägewerk Tannbruch", x: -344, z: -832, r: 36 },
    { id: "camping", name: "Zeltplatz Seeblick", x: -1080, z: 520, r: 28 },
    { id: "airfield", name: "Flugfeld Nordwind", x: 200, z: -896, r: 80, rect: [120, 280, -918, -872], label: -34 },
    { id: "lighthouse", name: "Kap Möwe", x: 1313, z: 1077, r: 26 },
    { id: "radio", name: "Funkstation Grauhorn", x: 760, z: -520, r: 16, h: 74, label: -26 },
    { id: "checkpoint", name: "Kontrollposten", x: 152, z: -200, r: 26 },
    { id: "base", name: "Sperrbasis Ostwacht", x: -1000, z: -940, r: 50 },
    { id: "camp", name: "Lager Anker", x: 360, z: 928, r: 28 },
    { id: "town2", kind: "town", name: "Weidenbruck", x: 940, z: 620, r: 64 },
    { id: "farm2", kind: "farm", name: "Rodenfeld", x: -760, z: -380, r: 52 },
    { id: "sawmill2", kind: "sawmill", name: "Holzhof Erlau", x: 1060, z: -40, r: 36 },
    { id: "camping2", kind: "camping", name: "Waldrast", x: 40, z: 320, r: 28 },
    { id: "checkpoint2", kind: "checkpoint", name: "Passwache", x: -840, z: 840, r: 26 },
    { id: "fuel", name: "Rasthof Mitte", x: 184, z: -520, r: 24 },
    { id: "quarry", kind: "quarry", name: "Steinbruch Kahlenberg", x: -747, z: -693, r: 38 },
    { id: "hamlet", kind: "hamlet", name: "Auenried", x: -400, z: 600, r: 34 },
    { id: "hamlet2", kind: "hamlet", name: "Moorhof", x: 587, z: -960, r: 34 },
    { id: "depot", kind: "depot", name: "Güterlager Ost", x: 853, z: 240, r: 42 },
    { id: "clinic", kind: "clinic", name: "Klinik Sonnhang", x: -800, z: 120, r: 36 },
    { id: "substation", kind: "substation", name: "Umspannwerk", x: 453, z: -160, r: 30 },
    { id: "crash", kind: "crash", name: "Absturzstelle", x: -293, z: -400, r: 28 },
    { id: "outpost", kind: "outpost", name: "Lager Nordlicht", x: -147, z: -1040, r: 28 },
    { id: "downtown", kind: "downtown", name: "Kieselstadt (Innenstadt)", x: 360, z: 520, r: 130, rect: [236, 484, 416, 624] },
    { id: "jungle", kind: "jungle", name: "Dschungeldorf Tamra", x: -690, z: 420, r: 44 },
    { id: "temple", kind: "temple", name: "Tempelruine", x: -640, z: 250, r: 34 },
    { id: "hamlet3", kind: "hamlet", name: "Sandbucht", x: -1080, z: -420, r: 34 },
    { id: "hamlet4", kind: "hamlet", name: "Hochfeld", x: -220, z: -640, r: 34 },
    { id: "hamlet5", kind: "hamlet", name: "Ostheide", x: 1060, z: 420, r: 34 },
    { id: "quarry2", kind: "quarry", name: "Kieswerk Süd", x: -60, z: 960, r: 38 },
    { id: "depot2", kind: "depot", name: "Nordhafen", x: 320, z: -1180, r: 42 },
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
    { id: "town2", w: 7, via: [[850, 622], [900, 622], [940, 622], [982, 622]] },
    { id: "farm2", w: 5, via: [[-760, -465], [-760, -425], [-760, -380]] },
    { id: "sawmill2", w: 5, via: [[1052, 14], [1064, -17]] },
    { id: "camping2", w: 5, via: [[62, 317]] },
    { id: "checkpoint2", w: 6, via: [[-850, 816], [-848, 838]] },
    { id: "fuel", w: 6, via: [[184, -507]] },
    { id: "quarry", w: 6, via: [] },
    { id: "hamlet", w: 5, via: [] },
    { id: "hamlet2", w: 5, via: [] },
    { id: "depot", w: 6, via: [[853, 290], [853, 242]] },
    { id: "clinic", w: 6, via: [[-800, 170], [-800, 128]] },
    { id: "substation", w: 5, via: [] },
    { id: "crash", w: 4, via: [] },
    { id: "outpost", w: 5, via: [[-147, -1032]] },
    { id: "downtown", w: 8, via: [[540, 660], [480, 620]] },
    { id: "jungle", w: 4, via: [[-690, 420]], dirt: true },
    { id: "temple", w: 3, via: [[-606, 214], [-606, 268], [-630, 272]], dirt: true },
    { id: "hamlet3", w: 5, via: [] },
    { id: "hamlet4", w: 5, via: [] },
    { id: "hamlet5", w: 5, via: [] },
    { id: "quarry2", w: 6, via: [] },
    { id: "depot2", w: 6, via: [[320, -1130], [320, -1180]] },
  ],
  FORESTS: [[-1020, -200, 195], [-1040, 860, 132], [-680, -660, 145], [-160, -380, 132], [400, -480, 115], [1000, 480, 155],
    [-600, 560, 121], [760, -1000, 132], [1060, -480, 144], [480, -720, 109], [-1120, 180, 115],
    [260, 80, 103], [-400, -80, 92], [1040, 880, 92], [-720, 200, 92], [-600, -1040, 115], [267, -1200, 92],
    [-800, 1067, 103], [600, 800, 126], [-160, 800, 103], [1200, 133, 103], [-1150, 100, 130], [-300, 900, 120], [1150, -150, 120], [1000, 750, 130], [0, -1050, 140], [-950, -650, 140], [200, -250, 110]],
  /* Lage der Orte auf der früheren, kleineren Insel (1600 m): alte Bauten ziehen mit ihrem Ort um */
  FORMER: { harbor: [-115, 549], town: [-220, 80], farm: [290, 144], sawmill: [-172, -416], camping: [-540, 260], airfield: [100, -448], lighthouse: [645, 538], radio: [380, -260], checkpoint: [76, -100], base: [-500, -470], camp: [180, 464], town2: [470, 310], farm2: [-380, -190], sawmill2: [530, -20], camping2: [20, 160], checkpoint2: [-420, 420], fuel: [92, -260] },
  shiftFormer(x, z) {
    const near = Object.entries(this.FORMER).map(([id, p]) => ({ id, p, d: Math.hypot(x - p[0], z - p[1]) })).sort((a, b) => a.d - b.d)[0];
    const now = near.d < 120 && this.PLACES.find(q => q.id === near.id);
    return now ? [now.x - near.p[0], now.z - near.p[1]] : [x, z];
  },

  _coast() {
    if (this.COAST) return this.COAST;
    const P = this.SHAPE, out = [], keep = this.PLACES.filter(p => ["harbor", "lighthouse"].includes(p.id));
    for (let i = 0; i < P.length; i++) {
      const a = [P[i][0] * 4, P[i][1] * 4], b = [P[(i + 1) % P.length][0] * 4, P[(i + 1) % P.length][1] * 4];
      out.push(a);
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if (keep.some(p => Math.hypot(p.x - mx, p.z - mz) < 220)) continue;     // Steg und Leuchtturm behalten ihr Ufer
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, o = (World._hash(i, 77) - .5) * Math.min(90, l * .5);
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
      const p = this.PLACES.find(q => !q.kind && q.id !== "fuel" && Math.hypot(x - this.ORIGIN[q.id][0], z - this.ORIGIN[q.id][1]) < (q.rect ? 100 : q.r + 14));
      if (!p) return [x * 4, z * 4];
      const d = this.offset(p);
      return [x + d[0], z + d[1]];
    };
    /* lange Stücke unterteilen, sonst schwingen die Kurven weit aus */
    const split = (p, loop) => p.flatMap((a, i) => {
      if (!loop && i === p.length - 1) return [a];
      const b = p[(i + 1) % p.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 70));
      return Array.from({ length: n }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    });
    const main = this.ROADS_SHAPE.map(r => ({ loop: r.loop, w: r.w, p: split(r.p.map(moved), r.loop) }));
    const points = main.slice(0, -1).flatMap(r => r.p);          // nicht an die Serpentine anschließen
    return main.concat(this.SPURS.map(s => {
      /* ohne eigene Punkte: gerade von der nächsten Seite in den Ort, ohne durch die Häuser zu schneiden */
      const place = !s.via.length && this.PLACES.find(q => q.id === s.id);
      const [tx, tz] = place ? [place.x, place.z] : s.via[0];
      const from = points.reduce((best, q) => Math.hypot(q[0] - tx, q[1] - tz) < Math.hypot(best[0] - tx, best[1] - tz) ? q : best);
      let via = s.via;
      if (place) {
        const dx = from[0] - place.x, dz = from[1] - place.z, side = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
        via = [place.r + 30, place.r, place.r - 14].map(d => [place.x + side[0] * d, place.z + side[1] * d]);
      }
      return { w: s.w, dirt: s.dirt, p: [from, ...via] };
    }), this.STREETS);
  },
  /* Straßenraster der Innenstadt */
  STREETS: [-120, -40, 40, 120].map(x => ({ w: 8, p: [[360 + x, 420], [360 + x, 620]] }))
    .concat([-100, -33, 33, 100].map(z => ({ w: 8, p: [[240, 520 + z], [480, 520 + z]] }))),
  /* Dschungel: Ellipse mit ausgefranstem Rand, 1 = tief drin */
  JUNGLE: { x: -720, z: 400, rx: 320, rz: 270 },
  jungleness(x, z) {
    const j = this.JUNGLE, d = Math.hypot((x - j.x) / j.rx, (z - j.z) / j.rz) + World._vnoise(x / 47, z / 47) * .16;
    return this._ease((1.12 - d) / .24);
  },

  _ease(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); },

  /* Abstand zur Küstenlinie: innen positiv, im Meer negativ */
  coastDist(x, z) {
    let E = this._edges;
    if (!E) {                                   // als flaches Zahlenfeld: wird millionenfach gebraucht
      const c = this._coast();
      E = this._edges = new Float64Array(c.length * 6);
      c.forEach((p, i) => {
        const q = c[(i + 1) % c.length], dx = q[0] - p[0], dz = q[1] - p[1];
        E.set([p[0], p[1], dx, dz, 1 / (dx * dx + dz * dz), p[1] + dz], i * 6);
      });
    }
    let inside = false, best = Infinity;
    for (let i = 0; i < E.length; i += 6) {
      const x1 = E[i], z1 = E[i + 1], dx = E[i + 2], dz = E[i + 3];
      if ((z1 > z) !== (E[i + 5] > z) && x < x1 + dx * (z - z1) / dz) inside = !inside;
      let t = ((x - x1) * dx + (z - z1) * dz) * E[i + 4];
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ax = x - x1 - dx * t, az = z - z1 - dz * t, d = ax * ax + az * az;
      if (d < best) best = d;
    }
    best = Math.sqrt(best);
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
  /* Bauplätze in der Nähe (64-m-Felder): bei rund 90 Orten und einer Million Rasterpunkten nötig */
  _padsNear(x, z) {
    let index = this._padIndex;
    if (!index) {
      index = this._padIndex = new Map();
      for (const p of this.PLACES) {
        const R = p.rect || [p.x - p.r, p.x + p.r, p.z - p.r, p.z + p.r];
        for (let i = Math.floor((R[0] - 40) / 64); i <= Math.floor((R[1] + 40) / 64); i++)
          for (let j = Math.floor((R[2] - 40) / 64); j <= Math.floor((R[3] + 40) / 64); j++) {
            const k = i * 1000 + j; if (!index.has(k)) index.set(k, []); index.get(k).push(p);
          }
      }
    }
    return index.get(Math.floor(x / 64) * 1000 + Math.floor(z / 64)) || this._noPads;
  },
  _noPads: [],
  withPads(x, z, h) {
    for (const p of this._padsNear(x, z)) {
      const d = this._padDist(p, x, z), blend = p.h ? 22 : 30;
      if (d < blend) h += ((p.h || 0) - h) * (1 - this._ease(d / blend));
    }
    return h;
  },

  /* Straßen als weiche Linienzüge (Catmull-Rom), etwa alle 4 m ein Punkt */
  roadLines() {
    if (this._lines) return this._lines;
    const built = [];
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
      /* Abzweig: beginnt auf der Höhe der Straße, von der er abgeht (sonst Stufe an der Einmündung) */
      if (!road.loop) {
        let best = 6, join = null;
        for (const line of built) for (const p of line) {
          const d = Math.hypot(p.x - pts[0].x, p.z - pts[0].z);
          if (d < best) { best = d; join = p; }
        }
        if (join) { pts[0].h = join.h; pts[0].fixed = true; }
      }
      built.push(pts);
      for (let it = 0; it < 1500; it++) for (let i = 1; i < pts.length - 1; i++)
        if (!pts[i].fixed) pts[i].h = (pts[i - 1].h + pts[i].h + pts[i + 1].h) / 3;
      return { w: road.w, dirt: road.dirt, pts };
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
        if (!core0) for (const p of this._padsNear(x, z)) K *= this._ease(this._padDist(p, x, z) / 10);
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
    const S = 800, canvas = document.createElement("canvas");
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
      deep: 0x4f6660, sand: 0xd9c493, grass: 0x5f8a3a, dry: 0x93984f, forest: 0x3f6130, rock: 0x8a857a, snow: 0xf2f5f8, jungle: 0x2c5a26, mud: 0x6b5a36,
    }).map(([k, v]) => [k, new THREE.Color(v).convertSRGBToLinear()])));
    const e = (a, b, v) => this._ease((v - a) / (b - a));
    out.copy(C.grass).lerp(C.dry, e(-.2, .8, m1) * .7);
    if (this.inForest(x + m2 * 14, z + m1 * 14)) out.lerp(C.forest, .75);
    const j = this.jungleness(x, z);
    if (j > 0) out.lerp(m1 > .25 ? C.mud : C.jungle, j * .9);
    out.multiplyScalar(.92 + m2 * .1);
    out.lerp(C.rock, Math.max(e(.13, .3, steep), e(38, 58, h + m1 * 4) * .8));
    out.lerp(C.snow, e(62, 70, h + m2 * 3) * (1 - e(.2, .34, steep) * .6));
    out.lerp(C.sand, 1 - e(this.SEA + .9, this.SEA + 1.55, h + m2 * .25));
    out.lerp(C.deep, 1 - e(this.SEA - 2.2, this.SEA - .2, h));
    return out;
  },
};

/* Kleine Fundorte abseits der Wege: immer an denselben Stellen */
ISLAND.addFinds = function () {
  const kinds = ["cabin", "ruin", "bivouac", "wreck"], lines = this.roads(), P = this.PEAK;
  const nearRoad = (x, z) => lines.some(l => l.p.some((a, i) => {
    const b = l.p[i + 1] || (l.loop ? l.p[0] : null);
    return b && World._distToSeg(x, z, a[0], a[1], b[0], b[1]) < 45;
  }));
  for (let i = 0, made = 0; i < 4000 && made < 60; i++) {
    const x = Math.round((World._hash(i, 301) - .5) * 2800), z = Math.round((World._hash(i, 733) - .5) * 2800);
    if (this.coastDist(x, z) < 70 || Math.hypot(x - P.x, z - P.z) < P.r + 30 || nearRoad(x, z)) continue;
    if (this.PLACES.some(p => Math.hypot(x - p.x, z - p.z) < p.r + (p.minor ? 170 : 90))) continue;
    this.PLACES.push({ id: "find" + made, kind: kinds[made % 4], name: "Fundort", minor: true, x, z, r: 11 });
    made++;
  }
};
ISLAND.addFinds();

Object.assign(World, {
  places: [],

  /* Straßenband entlang eines Linienzugs, quer mehrfach unterteilt, damit es dem Gelände folgt */
  _addCurvedRoad(scene, pts, width, yOff, dirt) {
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
    if (dirt && !this._dirtMat) this._dirtMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x7a6440).convertSRGBToLinear(), roughness: 1,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(geo, dirt ? this._dirtMat : this._roadMat);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  },

  /* Baustein in eigener Gruppe um seine Grundkoordinaten bauen und dann an den Ort schieben */
  _atOffset(scene, ox, oz, build) {
    const keys = ["colliders", "blockers", "shootTargets", "minimapRects", "pickupSpots", "_excl", "_flatZones",
      "buildings", "furniture", "_roads", "waterRects", "stiltHuts", "house2List", "treeSpots", "safeZones", "traders", "vehicleSpawns", "lighthouses"];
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
    ISLAND.chart();                            // Geländekarte gleich mitbauen, nicht erst im ersten Bild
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
      this._addCurvedRoad(scene, line.pts, line.w, .06 + line.w * .002, line.dirt);
      for (let i = 0; i + 1 < line.pts.length; i++)
        this._roads.push({ x1: line.pts[i].x, z1: line.pts[i].z, x2: line.pts[i + 1].x, z2: line.pts[i + 1].z, w: line.w });
    }

    /* Meer rundum */
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(5600, 5600), M_.water);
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
      quarry: group => {                                       // Steinbruch: Halden, Bagger, Werkstatt
        scene = group;
        hall("industrial", -20, -12, 13, 10);
        house("home", 20, -14, 8, 7, { wallMat: M_.wood });
        for (const [x, z, s] of [[-24, 18, 2.6], [-14, 26, 2], [14, 24, 2.8], [24, 16, 2.2], [4, -28, 2.4]]) this.addRock(scene, x, z, s);
        box(M_.containerO, 4.6, 1.6, 2.4, 12, 1.2, 4, solid); box(M_.containerO, 1.8, 1.5, 2, 13, 2.7, 4, solid);
        box(M_.metalDark, 6, .4, .4, 8.5, 3.6, 4, {});
        supply(-10, 10, "port"); supply(12, 14, "port"); supply(2, -14, "port");
        car(-10, 2, 0);
      },
      hamlet: group => {                                       // Weiler: vier Höfe um einen Brunnen
        scene = group;
        house("home", -15, -13, 9, 8, { wallMat: M_.wood, chimney: true });
        house("home", 15, -13, 8, 8, { wallMat: M_.plaster2, roofMat: M_.roofGrey });
        house("home", -15, 15, 8, 8, { wallMat: M_.brick, face: "N" });
        house("police", 15, 15, 9, 8, { wallMat: M_.plaster, face: "N" });
        for (let i = 0; i < 8; i++) box(M_.rock, .6, .8, .6, -7 + Math.cos(i * .785) * 1.1, .4, Math.sin(i * .785) * 1.1, { collide: true });
        for (const [x, z] of [[-24, 14], [24, 9], [22, 13]]) this.addHaystack(scene, x, z, 1.3);
        supply(-6, -6, "farm"); supply(8, 8, "farm"); supply(-24, 8, "farm");
      },
      depot: group => {                                        // Güterlager: Containerreihen
        scene = group;
        hall("industrial", -22, -18, 14, 11);
        hall("police", 22, -18, 13, 10);
        const colors = [M_.containerR, M_.containerB, M_.containerG, M_.containerO];
        for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) {
          const x = [-30, -18, 18, 30][i], z = 12 + row * 9;   // die Mitte bleibt als Zufahrt frei
          box(colors[(row + i) % 4], 8, 2.6, 2.6, x, 1.3, z, solid);
          if ((row + i) % 3 === 0) box(colors[(row + i + 1) % 4], 8, 2.6, 2.6, x, 3.9, z, solid);
        }
        this.addCrane(scene, 34, 6, 18);
        supply(-8, 17, "port"); supply(10, 26, "port"); supply(-30, 6, "port"); supply(28, 2, "port");
        car(-10, -2, 1.57);
      },
      clinic: group => {                                       // Landklinik: viel Medizin
        scene = group;
        shop("clinic", 0, -14, 13, 9, { accentMat: M_.containerG });
        house("clinic", -18, -8, 9, 8, { wallMat: M_.plaster });
        house("clinic", 18, -8, 9, 8, { wallMat: M_.plaster });
        shop("grocery", 18, 16, 10, 8, { face: "N", accentMat: M_.containerB });
        box(M_.containerR, 1.2, .3, .2, 0, 4.5, -9.4, {}); box(M_.containerR, .3, 1.2, .2, 0, 4.5, -9.4, {});
        this.addCar(scene, -12, 8, true, 0xd8dde0);
        for (const [x, z] of [[-6, -4], [8, 6]]) this.addBench(scene, x, z, 0);
        supply(-14, 12, "farm"); supply(6, -4, "farm");
        car(-18, 14, 0);
      },
      substation: group => {                                   // Umspannwerk: Masten, Trafos, Werkstatt
        scene = group;
        hall("industrial", -14, -10, 11, 9);
        for (const x of [4, 12, 20]) {
          box(M_.metalDark, .35, 11, .35, x, 5.5, -10, { collide: true }); box(M_.metalDark, 3.4, .16, .16, x, 10.6, -10, {});
          box(M_.containerB, 2.4, 2, 2, x, 1, -2, solid);
        }
        this.addFence(scene, 6, -16, 24, -16); this.addFence(scene, 24, -16, 24, 4);
        supply(-16, 8, "port"); supply(8, 6, "port");
      },
      crash: group => {                                        // abgestürztes Transportflugzeug
        scene = group;
        box(M_.plaster, 13, 2.4, 2.6, -8, 1.1, -10, solid);
        box(M_.plaster, 2.4, .25, 9, -7, 2.5, -14, {});
        box(M_.containerR, .3, 3, 2, -15, 3, -10, {});
        box(M_.plaster, 4, 1.6, 2.2, 10, .7, -12, solid);
        for (const [x, z] of [[2, -14], [5, -6], [-14, 4], [12, 2], [14, -3]]) this.addCrate(scene, x, z);
        for (const [x, z] of [[-6, -4], [9, -7], [-12, -2]]) supply(x, z, "port");
        this.addCampfire(scene, 12, 10);
      },
      outpost: group => {                                      // zweites sicheres Lager mit Händler
        scene = group;
        this.safeZones.push({ x: 0, z: 0, radius: 20, name: "Lager Nordlicht" });
        this.addTrader(scene, 9, -2);
        this.addCampfire(scene, -5, 6);
        tent(-12, -2, 0x3f6b55); tent(-9, -12, 0x4a5a86); tent(8, -13, 0x8a4b3a);
        house("home", -16, 14, 8, 7, { wallMat: M_.wood });
        supply(12, 10, "farm");
      },
      downtown: group => {                                     // Innenstadt: 3 × 3 Blöcke zwischen den Straßen
        scene = group;
        this._nycInit();
        box(this.MAT.concrete, 244, .03, 204, 0, .015, 0, { castShadow: false });          // Pflaster statt Wiese
        box(this._texturedMat(0x5a8238, "leaves", 1.6, 1), 68, .03, 52, 0, .045, 67, { castShadow: false });   // Rasen im Stadtpark
        for (const bx of [-80, 0, 80]) for (const [z0, z1] of [[-96, -37], [-29, 29], [37, 96]])
          this._sidewalkRing(scene, bx - 36, bx + 36, z0, z1);
        const walls = [M_.brick, M_.brownstone, M_.plaster2, M_.concrete], uses = ["home", "police", "clinic", "industrial"];
        [[-97, -66, 5], [-63, -66, 6], [63, -66, 4], [97, -66, 7], [97, 0, 5]].forEach(([x, z, floors], n) => {
          this.buildTower(scene, x, z, 14, 12, { floors, wallMat: walls[n % 4], face: z < 0 ? "S" : "N", glass: n % 4 === 3, roofGear: floors >= 5 });
          tag(uses[n % 4]);
          this.pickupSpots.push({ x, z: z + 1, type: "supply", source: n % 2 ? "port" : "farm" });
        });
        const sky = [this.MAT.facadeLime, this.MAT.facadeBrown, this.MAT.facadeGrey, this.MAT.curtain];
        [[-18, -68, 46], [17, -62, 62], [62, -8, 38], [68, 17, 30]].forEach(([x, z, h], n) =>
          this.addSkyscraper(scene, x, z, n < 2 ? 24 : 18, n < 2 ? 26 : 16, h, { mat: sky[n], top: ["spire", "water", "antenna", "crown"][n] }));
        shop("grocery", -96, -14, 12, 9, { accentMat: M_.containerG });
        shop("clinic", -66, -14, 12, 9, { accentMat: M_.containerR });
        shop("industrial", -96, 14, 12, 9, { face: "N", accentMat: M_.containerO });
        shop("police", -66, 14, 12, 9, { face: "N", accentMat: M_.containerB });
        this.addFountain(scene, 0, 0, 3);                      // Marktplatz
        this.addStatue(scene, 0, -16);
        for (const [x, z] of [[-10, 6], [10, 6]]) this.addBench(scene, x, z, 0);
        for (const x of [-20, -12, 12, 20]) this.addMarketStall(scene, x, 16);
        for (const x of [-100, -84, -68]) house("home", x, 56, 9, 8, { wallMat: M_.brownstone, roofMat: M_.roofGrey });
        for (const x of [-100, -68]) house("home", x, 78, 9, 8, { face: "N", wallMat: M_.brick });
        this.addWaterPatch(scene, 0, 72, 20, 12, .06);         // Stadtpark
        this.addPlayground(scene, -22, 54);
        for (const [x, z] of [[-28, 46], [-14, 86], [16, 86], [28, 72], [28, 46], [-28, 72], [10, 48]]) this.addTree(scene, x, z, 1.3);
        hall("police", 66, 56, 15, 11);
        hall("industrial", 96, 80, 14, 11);
        for (const z of [46, 66]) this.addCar(scene, 96, z, true, 0x2e4d78);
        for (const x of [-119, -41, 41, 119]) for (const z of [-66, -16, 16, 66]) this.addLamp(scene, x + (x < 0 ? 6 : -6), z);
        for (const [x, z] of [[-30, -33], [46, 33], [-86, 33]]) this.addCar(scene, x, z + 2, true);
        for (const [x, z] of [[14, -37], [-50, 37]]) this.addHydrant(scene, x, z);
        for (const [x, z, src] of [[-80, 0, "farm"], [0, -40, "port"], [80, 40, "port"], [-20, 66, "farm"], [30, -90, "port"]]) supply(x, z, src);
        car(-52, -33, 1.57); car(52, 33, 1.57); car(40, -70, 0); car(-40, 70, 0);
      },
      jungle: group => {                                       // Dschungeldorf: Stelzenhütten ums Feuer
        scene = group;
        this.buildStiltHut(scene, -18, -14, 6.5, 5.5, { face: "S" });
        this.buildStiltHut(scene, 16, -18, 6.5, 5.5, { face: "S" });
        this.buildStiltHut(scene, 20, 14, 6.5, 5.5, { face: "N" });
        house("home", -20, 16, 7, 6, { wallMat: M_.wood, roofMat: M_.hay, face: "N" });
        house("home", -2, 26, 7, 6, { wallMat: M_.wood, roofMat: M_.hay, face: "N" });
        this.addCampfire(scene, 2, -2);
        for (const [x, z] of [[-28, -2], [30, -2], [8, -30]]) this.addHaystack(scene, x, z, 1.2);
        for (const [x, z] of [[-10, 8], [12, 2], [-6, -24], [28, 24]]) supply(x, z, "farm");
        this.addCrate(scene, 9, 9); this.addBarrel(scene, -11, -8);
        car(14, 30, 1.57);
      },
      temple: group => {                                       // überwucherte Tempelruine
        scene = group;
        for (let n = 0; n < 4; n++) box(M_.rock, 18 - n * 4, 1.2, 12 - n * 2.6, 0, .6 + n * 1.2, -12, solid);
        for (const [x, z, h] of [[-12, 4, 5], [-6, 4, 3.2], [6, 4, 5], [12, 4, 1.8], [-12, 14, 2.4], [12, 14, 4.4]]) box(M_.rock, 1.4, h, 1.4, x, h / 2, z, solid);
        box(M_.rock, 6, .9, 1.4, 9, 5.4, 4, {});
        for (const [x, z] of [[-16, -2], [17, -8], [2, 18]]) this.addRock(scene, x, z, 1.6);
        for (const [x, z, src] of [[-3, -3, "port"], [4, -2, "port"], [0, 10, "farm"], [-14, -12, "port"]]) supply(x, z, src);
        this.pickupSpots.push({ x: 0, z: 2, type: "weapon" });
      },
      cabin: group => {                                        // einsame Hütte
        scene = group;
        house("home", 0, -3, 7, 6, { wallMat: M_.wood, chimney: true });
        this.addHaystack(scene, 7, 3, 1.1); this.addBarrel(scene, -5, 2);
        supply(3, 5, "farm"); supply(-6, -4, "farm");
      },
      ruin: group => {                                         // Mauerreste
        scene = group;
        for (const [x, z, w, h, d] of [[-4, -4, 6, 2.6, .5], [-7, -1, .5, 1.8, 5], [5, -3, .5, 2.2, 4], [1, 5, 5, 1, .5]]) box(M_.brick, w, h, d, x, h / 2, z, solid);
        this.addRock(scene, 6, 5, 1); this.addCrate(scene, -3, 1);
        supply(0, 0, "port"); supply(-4, 3, "farm");
      },
      bivouac: group => {                                      // verlassenes Nachtlager
        scene = group;
        tent(-4, -2, 0x3f6b55); tent(4, -3, 0x9a7b3a);
        this.addCampfire(scene, 0, 3); this.addCrate(scene, 5, 3);
        supply(-3, 4, "farm"); supply(3, 0, "port");
      },
      wreck: group => {                                        // liegengebliebener Transport
        scene = group;
        this.addCar(scene, 0, 0, true, 0x6e4a32); this.addCar(scene, -6, 5, false, 0x55603f);
        this.addBarrel(scene, 3, 3); this.addCrate(scene, -2, -4); this.addSandbags(scene, 4, -4, 4, true);
        supply(2, -3, "port"); supply(-3, 2, "port");
      },
    };
    for (const place of ISLAND.PLACES) this._atOffset(root, ...ISLAND.offset(place), build[place.kind || place.id]);
    scene = root;
    this._islandNature(scene);
  },

  /* Wälder, einzelne Bäume, Felsen und Bodendeko (hängt am Kartenseed) */
  _islandNature(scene) {
    const free = (x, z, margin) => !(ISLAND.jungleness(x, z) > .5) && this.heightAt(x, z) > ISLAND.SEA + 1.2 && !ISLAND.placeAt(x, z) && this._scatterOk(x, z, margin);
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
    for (let i = 0, made = 0; i < 20000 && made < 1900; i++) {
      const x = Util.rand(-1420, 1420), z = Util.rand(-1420, 1430);
      if (!free(x, z, 2.5) || this.heightAt(x, z) > 42) continue;
      tree(x, z, Util.rand(.8, 1.5)); made++;
    }
    for (let i = 0, made = 0; i < 12000 && made < 1000; i++) {
      const high = made < 380;                                      // Felsen vor allem am Berg
      const P = ISLAND.PEAK;
      const x = high ? P.x + Util.rand(-340, 340) : Util.rand(-1420, 1420), z = high ? P.z + Util.rand(-340, 340) : Util.rand(-1420, 1430);
      const s = Util.rand(.6, 1.6);
      if (!free(x, z, s + 2)) continue;
      this.addRock(scene, x, z, s); made++;
    }
    /* Dschungel: Urwaldriesen, Bananenstauden, Bambus und dichtes Unterholz */
    const J = ISLAND.JUNGLE;
    const inside = (x, z, m) => ISLAND.jungleness(x, z) > .5 && this.heightAt(x, z) > ISLAND.SEA + 1.2 && !ISLAND.placeAt(x, z) && this._scatterOk(x, z, m);
    const grow = (want, margin, add) => {
      for (let i = 0, made = 0; i < want * 6 && made < want; i++) {
        const x = J.x + Util.rand(-J.rx, J.rx) * 1.15, z = J.z + Util.rand(-J.rz, J.rz) * 1.15;
        if (inside(x, z, margin)) { add(x, z); made++; }
      }
    };
    grow(1250, 2, (x, z) => this.addJungleTree(scene, x, z, Util.rand(.8, 1.25)));
    grow(1300, 1, (x, z) => this.addBananaPlant(scene, x, z));
    grow(260, 1.2, (x, z) => this.addBamboo(scene, x, z));
    this.addClutter(scene, { type: "fern", count: 3400, colors: [0x2f6a28, 0x4a7d2e], filter: (x, z) => ISLAND.jungleness(x, z) > .4 && this.heightAt(x, z) > ISLAND.SEA + 1.4,
      minX: J.x - J.rx, maxX: J.x + J.rx, minZ: J.z - J.rz, maxZ: J.z + J.rz });
    const meadow = (x, z) => this.heightAt(x, z) > ISLAND.SEA + 1.4 && this.heightAt(x, z) < 34;
    this.addClutter(scene, { type: "tuft", count: 9000, filter: meadow });
    this.addClutter(scene, { type: "flower", count: 1400, filter: meadow });
  },
});

World.MAPS.island = {
  id: "island", name: "Insel Kieselholm", desc: "Küste, Berg, Stadt und Dschungel",
  half: 1600, survival: true, tiles: 16, segments: 1024,
  spawn: { x: 356, z: 924, yaw: -1.85 },
  teamSpawns: { red: { x: -520, z: 160 }, blue: { x: 360, z: 160 } },
  cover: [[134, -200, 5, .7], [174, -210, .7, 5], [-1004, -919, 5, .7], [-990, -944, .7, 5]],
  sky: 0xa9cbe6, fog: 0xb4d0e6, fogNear: 110, fogFar: 430,
  palette: { low: 0x5f8a3a, high: 0x93984f, rock: 0x8a857a },
  tex: "city", clouds: .38, spawnMaxH: 30,
  zenith: 0x3a72b8,
  light: { sun: 0xfff2da, sunI: 2.15, hemiSky: 0xd4e8ff, hemiGround: 0x5a5440, hemiI: .65 },
  places: ISLAND.PLACES,
  shade: (out, x, z, h, steep, m1, m2) => ISLAND.shade(out, x, z, h, steep, m1, m2),
  build: World._buildIsland,
};
