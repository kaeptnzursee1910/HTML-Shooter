"use strict";

/* Team-Arenen (eigene Entwürfe): 152 × 108 m, drei Wege, abgeschirmte Startbereiche,
   punktgespiegelt und damit für beide Seiten gleich. Nutzt die Bausteine aus world.js. */

const ARENA = { x: 76, z: 54, spawn: 66 };

Object.assign(World, {
  _paveMats: {},

  /* Bodenbelag knapp über dem Gelände (nur Optik, keine Kollision) */
  _pave(scene, x, z, w, d, color, tex, meters, y) {
    const key = color + "|" + tex;
    if (!this._paveMats[key]) this._paveMats[key] = this.withSeed(this._seedFromText("pave:" + key), () => {
      const map = tex ? this._surfaceTex(tex) : null;
      return new THREE.MeshStandardMaterial({ color: new THREE.Color(color).convertSRGBToLinear(), roughness: 1, map });
    });
    const geo = new THREE.PlaneGeometry(w, d);
    const uv = geo.attributes.uv;
    for (let i = 0; uv && uv.array && i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / (meters || 4), uv.getY(i) * d / (meters || 4));
    const m = new THREE.Mesh(geo, this._paveMats[key]);
    m.rotation.x = -Math.PI / 2; m.position.set(x, y || .02, z); m.receiveShadow = true;
    scene.add(m);
    return m;
  },

  /* fester Quader, der Kugeln und Sicht stoppt; Mauern bekommen eine Abdeckkante */
  _solid(scene, mat, x, z, w, d, h, color, cap) {
    this.addBox(scene, mat, w, h, d, x, h / 2, z, { collide: true, blocker: true, shootTarget: true, minimap: color || "#6d6258" });
    if (cap) this.addBox(scene, cap, w + .25, .22, d + .25, x, h + .11, z, { shootTarget: true });
  },

  /* Häuserkulisse jenseits der Mauer (unerreichbar, deshalb ohne Kollision) */
  _backdrop(scene, mats, minH, maxH, w) {
    const place = (x, z, bw, bd) => {
      const h = Util.rand(minH, maxH), mat = mats[Math.floor(Math.random() * mats.length)];
      this.addBox(scene, mat, bw, h, bd, x, h / 2, z, { castShadow: false });
      this.addBox(scene, this.MAT.roofGrey, bw + .5, .5, bd + .5, x, h + .25, z, { castShadow: false });
      for (let y = 2.4; y < h - 1; y += 3) this.addBox(scene, this.MAT.glass, bw + .1, 1.1, bd + .1, x, y, z, { castShadow: false });
    };
    for (let x = -ARENA.x + w / 2; x < ARENA.x; x += w + 3) for (const s of [-1, 1]) place(x, s * (ARENA.z + 8), w, 6);
    for (let z = -ARENA.z + w / 2; z < ARENA.z; z += w + 3) for (const s of [-1, 1]) place(s * (ARENA.x + 8), z, 6, w);
  },

  /* Rahmen aller Arenen: Außenmauer, Sichtschutz vor den Startbereichen, Versorgung */
  _arenaFrame(scene, wallMat, screenMat, capMat) {
    const { x: X, z: Z } = ARENA;
    this._addFlatRect(-X - 18, X + 18, -Z - 18, Z + 18, 24);
    for (const [x, z, w, d] of [[0, -Z - 1, 2 * X + 3, 1], [0, Z + 1, 2 * X + 3, 1], [-X - 1, 0, 1, 2 * Z + 1], [X + 1, 0, 1, 2 * Z + 1]]) {
      this._solid(scene, wallMat, x, z, w, d, 5, "#5c6470", capMat);
    }
    for (const s of [-1, 1]) {
      this._solid(scene, screenMat, s * 55, 0, 1.6, 22, 3.6, "#6d6258", capMat);
      for (const z of [-32, 32]) this._solid(scene, screenMat, s * 55, z, 1.6, 16, 3.6, "#6d6258", capMat);
      for (const [z, d] of [[0, 18], [-32, 12], [32, 12]]) {       // Teamfarbe zur Orientierung am eigenen Start
        this.addBox(scene, s < 0 ? this.MAT.containerR : this.MAT.containerB, .08, .8, d, s * 55.85, 2.5, z, { castShadow: false });
      }
    }
    this.pickupSpots.length = 0;
    for (const [x, z, type] of [[0, -38, "weapon"], [0, 38, "weapon"], [-12, 8, "health"], [12, -8, "health"],
      [-34, -30, "ammo"], [34, 30, "ammo"], [-34, 30, "ammo"], [34, -30, "ammo"], [-64, 14, "ammo"], [64, -14, "ammo"]]) {
      this.pickupSpots.push({ x, z, type });
    }
  },

  /* je Eintrag auch das punktgespiegelte Gegenstück */
  _twice(list, fn) { for (const e of list) for (const s of [1, -1]) fn(s, ...e); },

  /* ---------- Stadt: Straßenzug mit Höfen, Mitte mit liegen gebliebenem Bus ---------- */
  _arenaCity(scene) {
    const M = this.MAT;
    this._arenaFrame(scene, M.brick, M.concrete, M.roofGrey);
    this._pave(scene, 0, 0, 152, 108, 0x8b8f90, "concrete", 5);
    this._pave(scene, 0, 0, 152, 12, 0x3f4245, "concrete", 6, .03);
    this._pave(scene, 0, 0, 12, 108, 0x3f4245, "concrete", 6, .035);
    for (let x = -72; x <= 72; x += 6) if (Math.abs(x) > 8) this._pave(scene, x, 0, 2.6, .25, 0xe2c25a, null, 1, .045);
    this._twice([[-36, -19, "S"], [24, -19, "S"]], (s, x, z, face) =>
      this.buildShop(scene, s * x, s * z, 14, 9, { face: s > 0 ? face : "N", accentMat: s > 0 ? M.containerR : M.containerB }));
    this._twice([[-12, -19, 8], [6, -19, 12], [45, -19, 10]], (s, x, z, w) => this._solid(scene, M.brick, s * x, s * z, w, 1.2, 4, "#6d6258", M.roofGrey));
    // Bus in der Kreuzung bricht die lange Sichtlinie
    this._solid(scene, M.containerO, 0, 0, 3, 11, 2.9, "#9a6432", M.whiteMark);
    this.addBox(scene, M.glass, 3.06, .8, 10.2, 0, 2, 0);
    this._twice([[-24, -3], [-44, 4], [-8, 12], [-20, -38], [10, -30], [-48, -34], [-30, 34], [-2, 28]], (s, x, z) =>
      this.addCrate(scene, s * x, s * z, 1.4));
    this._twice([[-16, 4], [-40, -5]], (s, x, z) => this.addCar(scene, s * x, s * z, true));
    this._twice([[-30, -40, 1, 9], [14, -40, 1, 9], [-6, -28, 7, 1]], (s, x, z, w, d) => this._solid(scene, M.concrete, s * x, s * z, w, d, 1.6, "#777d78"));
    this._twice([[-46, 8], [-18, 8], [18, 8], [46, 8]], (s, x, z) => this.addLamp(scene, s * x, s * z));
    this._backdrop(scene, [M.plaster, M.plaster2, M.brick], 7, 15, 11);
  },

  /* ---------- Downtown: Platz mit Denkmalblock, Seiten als Arkaden ---------- */
  _arenaDowntown(scene) {
    const M = this.MAT;
    this._arenaFrame(scene, M.concrete, M.metalDark, M.metal);
    this._pave(scene, 0, 0, 152, 108, 0x9a948a, "brick", 7);
    this._pave(scene, 0, 0, 44, 34, 0xc2bcae, "brick", 3, .03);
    this._solid(scene, M.concrete, 0, 0, 9, 13, 6, "#9aa0a6", M.metal);
    this._solid(scene, M.metalDark, 0, 0, 3, 3, 10, "#4a5058", M.metal);
    this._twice([[-10, -10, 1.6, 8], [-10, 12, 6, 1.6]], (s, x, z, w, d) => this._solid(scene, M.concrete, s * x, s * z, w, d, 1.2, "#777d78", M.plaster));
    for (const z of [-19, 19]) {
      for (let x = -44; x <= 44; x += 8) this._solid(scene, M.plaster, x, z, 1.1, 1.1, 3.6, "#c4b8a4");
      this.addBox(scene, M.concrete, 92, .4, 5, 0, 3.8, z, { shootTarget: true, blocker: true });
      this.addBox(scene, M.plaster2, 92, .9, .3, 0, 4.45, z + (z < 0 ? 2.4 : -2.4), { shootTarget: true });
    }
    this._twice([[-36, -19, 7], [-12, -19, 7], [28, -19, 7]], (s, x, z, w) => this._solid(scene, M.brick, s * x, s * z, w, .5, 3.6));
    this._twice([[-36, -32, 5, 2.4], [8, -34, 2.4, 6], [-6, -44, 2.4, 8], [-42, 6, 4, 2], [-26, -5, 2, 6], [26, -36, 5, 2.4]],
      (s, x, z, w, d) => this._solid(scene, w > d ? M.containerB : M.containerR, s * x, s * z, w, d, 2.2, "#3c5a80"));
    this._twice([[-26, -42, "N"]], (s, x, z, face) =>                       // Kioske in den Seitengassen
      this.buildShop(scene, s * x, s * z, 11, 7, { face: s > 0 ? face : "S", accentMat: M.containerG }));
    this._twice([[-18, 3], [-45, -38], [-2, 26], [18, -44], [-36, 38]], (s, x, z) => this.addCrate(scene, s * x, s * z, 1.5));
    this._twice([[-22, 36], [40, -8]], (s, x, z) => this.addTaxi(scene, s * x, s * z, true));
    this._twice([[-22, 12], [-22, -12], [-48, 26]], (s, x, z) => this.addLamp(scene, s * x, s * z));
    this._backdrop(scene, [M.concrete, M.metalDark, M.plaster2, M.brick], 14, 38, 12);
  },

  /* ---------- Dschungel: Fluss in der Mitte, drei Übergänge zwischen Felsbänken ---------- */
  _arenaJungle(scene) {
    const M = this.MAT;
    this._arenaFrame(scene, M.woodDark, M.woodDark, M.hay);
    this._pave(scene, 0, 0, 152, 108, 0x6c5a3c, "rock", 9);
    for (const z of [-36, 0, 36]) this._pave(scene, 0, z, 130, 6, 0x9a825a, "rock", 4, .03);
    this.addWaterPatch(scene, 0, 0, 12, 108, -.01);
    for (const z of [-36, 0, 36]) {                       // Bohlenstege
      for (let x = -7; x <= 7; x += 1) this.addBox(scene, M.wood, .86, .1, 7, x, .07, z, { castShadow: false });
      for (const side of [-3.7, 3.7]) this.addBox(scene, M.woodDark, 15.4, .18, .25, 0, .14, z + side);
    }
    this._twice([[0, 11, 4, 13, 3.4], [0, 23, 5, 9, 2.6], [0, 48, 4.5, 11, 3.6], [1, 5.6, 3, 2, 1.4]], (s, x, z, w, d, h) => {
      this._solid(scene, M.rock, s * x, s * z, w, d, h, "#7d7f82");
      this.addBox(scene, M.foliage, w * .7, .5, d * .7, s * x, h + .2, s * z);
    });
    // Trennwände aus Stämmen
    this._twice([[-42, -19, 12], [-22, -19, 12], [-8, -19, 6], [20, -19, 14], [42, -19, 10]], (s, x, z, w) => {
      this._solid(scene, M.trunk, s * x, s * z, w, 1.4, 3.2, "#6b4a2f", M.hay);
      for (let i = -w / 2; i <= w / 2; i += 2) this.addBox(scene, M.woodDark, .5, 3.8, 1.7, s * x + i, 1.9, s * z, { shootTarget: true });
    });
    const supply = this.pickupSpots.length;
    this._twice([[-32, -8, "S"]], (s, x, z, face) => this.buildStiltHut(scene, s * x, s * z, 6.5, 5.5, { face: s > 0 ? face : "N" }));
    this.pickupSpots.length = supply;                     // Versorgung nur auf den gespiegelten Plätzen
    this._twice([[-20, 8, 4, 3], [-46, 7, 2.5, 6], [-18, -38, 3, 5], [-40, -40, 5, 3], [-24, 40, 3, 3], [-10, -10, 3, 2]],
      (s, x, z, w, d) => this._solid(scene, M.rock, s * x, s * z, w, d, 2, "#7d7f82"));
    this._twice([[-48, -12], [-28, -44], [-12, 30], [-44, 44], [-14, 13], [-30, 13], [-52, 46], [-34, -28]], (s, x, z) =>
      this.addJungleTree(scene, s * x, s * z, 1));
    this._twice([[-9, -44], [-36, 10], [-11, 46], [-58, -48], [-26, -10], [-48, 30]], (s, x, z) => this.addBananaPlant(scene, s * x, s * z));
    this._twice([[-22, -28], [-50, -30], [-8, 42]], (s, x, z) => this.addCrate(scene, s * x, s * z, 1.4));
    for (let x = -ARENA.x; x <= ARENA.x; x += 11) for (const s of [-1, 1]) this.addPalm(scene, x, s * (ARENA.z + 5));
    for (let z = -ARENA.z; z <= ARENA.z; z += 11) for (const s of [-1, 1]) this.addPalm(scene, s * (ARENA.x + 5), z);
  },

  /* ---------- Alpen: Bergdorf mit Kapelle und Felsterrassen ---------- */
  _arenaAlps(scene) {
    const M = this.MAT;
    this._arenaFrame(scene, M.rock, M.wood, M.whiteMark);
    this._pave(scene, 0, 0, 152, 108, 0xd4dde6, "plaster", 12);
    this._pave(scene, 0, 0, 152, 9, 0x8c8780, "brick", 4, .03);
    this._pave(scene, 0, 0, 30, 34, 0x9c968c, "brick", 4, .035);
    this.buildChapel(scene, 0, 0);
    this._twice([[-30, -19, "S"], [26, -19, "S"]], (s, x, z, face) =>
      this.buildHouse(scene, s * x, s * z, 12, 9, { wallMat: M.wood, roofMat: s > 0 ? M.roofRed : M.roofGrey, face: s > 0 ? face : "N" }));
    this._twice([[-46, -19, 10], [-13, -19, 10], [7, -19, 14], [43, -19, 10]], (s, x, z, w) =>
      this._solid(scene, M.rock, s * x, s * z, w, 2, 3.6, "#7d7f82", M.whiteMark));
    this._twice([[-22, -39, 9, 7], [20, -41, 7, 5]], (s, x, z, w, d) => {     // Terrassen in Stufen
      this._solid(scene, M.rock, s * x, s * z, w, d, 2.8, "#7d7f82", M.whiteMark);
      this._solid(scene, M.rock, s * (x + w / 2 + 1.2), s * z, 2.4, d - 1, 1.3, "#7d7f82");
    });
    this._twice([[-12, 4, 1, 8], [-42, 5, 6, 1], [-6, -30, 1, 9], [-40, -36, 1, 9], [2, -46, 1, 8]], (s, x, z, w, d) =>
      this._solid(scene, M.woodDark, s * x, s * z, w, d, 1.8, "#5f4a32", M.whiteMark));
    this._twice([[-20, 5], [-35, -5], [-50, -42], [-4, 30], [34, -36]], (s, x, z) => this.addCrate(scene, s * x, s * z, 1.4));
    this._twice([[-24, 9], [-48, 14], [-16, -46], [-50, 44], [-10, 44], [36, -46]], (s, x, z) => this.addFir(scene, s * x, s * z, 1.2));
    this._twice([[-38, 8]], (s, x, z) => this.addHaystack(scene, s * x, s * z, 1.3));
    for (let x = -ARENA.x; x <= ARENA.x; x += 7) for (const s of [-1, 1]) this.addFir(scene, x, s * (ARENA.z + Util.rand(5, 13)));
    for (let z = -ARENA.z; z <= ARENA.z; z += 7) for (const s of [-1, 1]) this.addFir(scene, s * (ARENA.x + Util.rand(5, 13)), z);
  },
});

for (const [id, baseId, name, build, cover] of [
  ["tdm_city", "stadt", "Stadt-Arena", World._arenaCity, [[-30, 8, 6, 1], [30, -8, 6, 1], [-8, -41, 1, 7], [8, 41, 1, 7]]],
  ["tdm_downtown", "downtown", "Downtown-Arena", World._arenaDowntown, [[-34, -6, 6, 1], [34, 6, 6, 1], [-14, -40, 1, 7], [14, 40, 1, 7]]],
  ["tdm_jungle", "jungle", "Dschungel-Arena", World._arenaJungle, [[-28, 5, 6, 1], [28, -5, 6, 1], [-12, -30, 1, 7], [12, 30, 1, 7]]],
  ["tdm_alps", "alps", "Alpen-Arena", World._arenaAlps, [[-28, 7, 6, 1], [28, -7, 6, 1], [-14, -34, 1, 7], [14, 34, 1, 7]]],
]) {
  const base = World.MAPS[baseId];
  World.MAPS[id] = Object.assign({}, base, {
    id, name, desc: "Team-Arena mit drei Wegen",
    half: 100, navHalf: { x: ARENA.x, z: ARENA.z },
    spawn: { x: -ARENA.spawn, z: 0, yaw: -Math.PI / 2 },
    teamSpawns: { red: { x: -ARENA.spawn, z: 0 }, blue: { x: ARENA.spawn, z: 0 } },
    terrain: { amp: .8, ridgeStart: .9, ridgeAmp: id === "tdm_alps" ? 40 : 8 },
    cover, build,
  });
}

/* ---------- Rundenkarten einkleiden ----------
   Nur Optik: Boden, Kulisse außerhalb der Mauern und Aufbauten über Kopfhöhe.
   Kollider, Deckung und Laufwege bleiben, wie sie sind. */
Object.assign(World, {
  _deco(scene, mat, w, h, d, x, y, z) { return this.addBox(scene, mat, w, h, d, x, y, z, { castShadow: y > 3 }); },

  /* Großer Zielort-Buchstabe aus Klötzen an der Ostmauer */
  _siteLetter(scene, letter, z, mat) {
    const rows = letter === "A" ? ["01110", "10001", "10001", "11111", "10001", "10001", "10001"]
      : ["11110", "10001", "10001", "11110", "10001", "10001", "11110"];
    const s = .5;
    this._deco(scene, this.MAT.metalDark, .1, 4.3, 3.3, 60.45, 2.55, z);
    rows.forEach((row, r) => { for (let c = 0; c < 5; c++) if (row[c] === "1") this._deco(scene, mat, .1, s, s, 60.35, 4.05 - r * s, z - 1 + c * s); });
  },

  /* Reihe von Bauten jenseits der Mauer */
  _skyline(minH, maxH, fn) {
    for (let x = -58; x <= 58; x += 13) for (const s of [-1, 1]) fn(x, s * 53, 10, 6, Util.rand(minH, maxH));
    for (let z = -40; z <= 40; z += 13) for (const s of [-1, 1]) fn(s * 68, z, 6, 10, Util.rand(minH, maxH));
  },

  _dressDepot(scene) {
    const M = this.MAT;
    this._pave(scene, 0, 0, 121, 91, 0x8d8177, "brick", 6);                     // Kopfsteinpflaster
    for (const z of [-31, 0, 31]) this._pave(scene, 0, z, 104, 9, 0x6f655c, "brick", 4, .03);
    this._skyline(6, 11, (x, z, w, d, h) => {                                   // Gerberhäuser mit Satteldach
      this._deco(scene, Math.random() < .5 ? M.brick : M.plaster2, w, h, d, x, h / 2, z);
      this._deco(scene, M.roofRed, w + .6, .7, d + .6, x, h + .35, z);
      this._deco(scene, M.roofRed, w * .7, .7, d * .7, x, h + 1.05, z);
      for (let y = 3; y < h - 1; y += 3) this._deco(scene, M.glass, w + .1, 1, d + .1, x, y, z);
    });
    for (const [x, z] of [[66, 36], [56, -54], [-30, 54]]) {                     // Schornsteine
      this._deco(scene, M.brick, 2.6, 22, 2.6, x, 11, z);
      this._deco(scene, M.metalDark, 3.1, .8, 3.1, x, 22.4, z);
    }
    // Leinen mit Häuten über dem Lagerhof (über Kopfhöhe)
    for (let x = 34; x <= 50; x += 8) {
      this._deco(scene, M.woodDark, .12, .12, 20, x, 5.4, -30);
      for (let z = -38; z <= -22; z += 4) this._deco(scene, M.wood, .08, 1.5, 1.6, x, 4.55, z);
    }
    this._siteLetter(scene, "A", -30, M.containerR); this._siteLetter(scene, "B", 30, M.containerB);
  },

  _dressYard(scene) {
    const M = this.MAT, colors = [M.containerR, M.containerB, M.containerG, M.containerO];
    this._pave(scene, 0, 0, 121, 91, 0x66696c, "concrete", 6);                  // Asphalt mit Fahrspuren
    for (const z of [-31, 31]) for (const off of [-5, 5]) this._pave(scene, 0, z + off, 100, .22, 0xd9b23c, null, 1, .035);
    for (let x = -36; x <= 36; x += 6) this._pave(scene, x, 0, 3, .22, 0xe6e6e6, null, 1, .035);
    this._skyline(3, 9, (x, z, w, d) => {                                       // gestapelte Container
      for (let level = 0, n = 1 + Math.floor(Math.random() * 3); level < n; level++) {
        this._deco(scene, colors[Math.floor(Math.random() * 4)], w, 2.6, d, x + Util.rand(-.6, .6), 1.3 + level * 2.65, z);
      }
    });
    for (const [z, mat] of [[-30, M.containerO], [30, M.containerB]]) {           // Portalkräne über den Zielorten
      for (const x of [34, 66]) this._deco(scene, mat, .9, 14, .9, x, 7, z + (z < 0 ? -20 : 20));
      for (const x of [34, 66]) this._deco(scene, mat, .7, .7, 22, x, 13.6, z + (z < 0 ? -10 : 10));
      this._deco(scene, mat, 33, 1.1, 1.1, 50, 13.6, z);
      this._deco(scene, M.metalDark, .1, 5, .1, 42, 10.6, z);
      this._deco(scene, M.metal, 2.2, .4, 1.4, 42, 8, z);
    }
    this._siteLetter(scene, "A", -30, M.containerR); this._siteLetter(scene, "B", 30, M.containerG);
  },

  _dressQuarry(scene) {
    const M = this.MAT;
    this._pave(scene, 0, 0, 121, 91, 0xa4957a, "rock", 11, .03);                // Schotter
    for (const z of [-30, 30]) this._pave(scene, 4, z, 96, 7, 0x8a7c64, "rock", 6, .04);
    this._skyline(5, 9, (x, z, w, d, h) => {                                    // Abbauwände in Stufen
      const out = v => v + Math.sign(v) * 4;
      this._deco(scene, M.rock, w + 4, h, d + 1, x, h / 2, z);
      if (Math.abs(z) > 50) this._deco(scene, M.rock, w + 3, h * .8, d, x + 3, h + h * .4, out(z));
      else this._deco(scene, M.rock, w, h * .8, d + 3, out(x), h + h * .4, z + 3);
    });
    // Förderband vom Brecher nach draußen
    for (let i = 0; i < 9; i++) this._deco(scene, M.metalDark, 3.4, .35, 1.6, 40 + i * 3, 6 + i * .55, -36 - i * 1.2);
    for (const [x, z] of [[46, -38], [58, -43]]) this._deco(scene, M.metal, .3, 7, .3, x, 3.5, z - 3.4);
    this._siteLetter(scene, "A", -28, M.containerR); this._siteLetter(scene, "B", 29, M.containerB);
  },
});

for (const [id, dress] of [["rounds_depot", World._dressDepot], ["rounds_yard", World._dressYard], ["rounds_quarry", World._dressQuarry]]) {
  const build = World.MAPS[id].build;
  World.MAPS[id] = Object.assign({}, World.MAPS[id], {
    build(scene) {
      build.call(this, scene);
      this.withSeed(this._seedFromText("deko:" + id), () => dress.call(this, scene));   // eigene Folge: Spielwelt unverändert
    },
  });
}

/* ---------- Survival-Welten ausgestalten ----------
   Ufer, Straßenmarken, Regionsschilder und ein richtiges Waldlager. Ohne Geländeänderung und mit eigener
   Zufallsfolge: gespeicherte Basen stehen weiter richtig. Feste Teile nur in der Bauverbotszone des Lagers. */
const REGION_SIGNS = [["Altstadt", -40, -12], ["Hochviertel", 40, -12], ["Grünschlucht", -40, 12], ["Kammland", 40, 12]];

Object.assign(World, {
  _signMats: {},
  _sign(scene, text, x, z, rotY) {
    if (!this._signMats[text]) this._signMats[text] = this.withSeed(this._seedFromText("schild:" + text), () => {
      const map = this._canvasTex(256, (g, S) => {
        g.fillStyle = "#5a4630"; g.fillRect(0, 0, S, S);
        g.fillStyle = "#f1e6c8"; g.font = "bold 96px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText(text, S / 2, S / 2, S - 18);
      });
      return new THREE.MeshStandardMaterial({ map, roughness: .9 });
    });
    const y = this.heightAt(x, z), M = this.MAT;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1), this._signMats[text]);
    const back = new THREE.Mesh(this.UNIT_BOX, M.woodDark);
    board.position.set(x + Math.sin(rotY) * .07, y + 1.9, z + Math.cos(rotY) * .07); board.rotation.y = rotY;
    back.scale.set(2.5, 1.1, .1); back.position.set(x, y + 1.9, z); back.rotation.y = rotY;
    scene.add(board, back);
    for (const s of [-1, 1]) this.addBox(scene, M.woodDark, .12, 2.3, .12, x + Math.cos(rotY) * s, y + 1.15, z - Math.sin(rotY) * s);
  },

  /* Steine und Schilf entlang der beiden Flüsse (niedrig, ohne Kollision) */
  _dressRivers(scene) {
    const M = this.MAT;
    for (const river of [-115, 115]) for (const side of [-1, 1]) {
      for (let x = -385; x <= 385; x += Util.rand(2.2, 4.4)) {
        const z = river + side * (9 + Util.rand(-.9, 1.2)), ground = this.heightAt(x, z);
        if (Math.abs(x) < 12 || ground > .5) continue;                     // Brücke, Hang
        const y = Math.max(ground, .025);                                  // Ufer liegt auf Wasserhöhe
        const stone = this.addBox(scene, M.rock, Util.rand(.7, 2.2), Util.rand(.14, .3), Util.rand(.6, 1.6), x, y + .05, z, { castShadow: false });
        stone.rotation.y = Util.rand(0, 3);
        if (Math.random() < .55) for (let i = 0; i < 4; i++) {
          const h = Util.rand(.5, 1.1);
          this.addBox(scene, i % 2 ? M.foliage2 : M.hay, .05, h, .05, x + Util.rand(-.7, .7), y + h / 2, z + side * Util.rand(-.3, .9), { castShadow: false });
        }
      }
    }
  },

  _dressRoads(scene) {
    const M = this.MAT;
    for (let v = -380; v <= 380; v += 22) for (const s of [-6.2, 6.2]) for (const [x, z] of [[v, s], [s, v]]) {
      if (Math.abs(v) < 14 || this.nearWater(x, z, 2)) continue;
      const y = this.heightAt(x, z);
      this.addBox(scene, M.whiteMark, .14, .9, .14, x, y + .45, z, { castShadow: false });
      this.addBox(scene, M.containerR, .16, .14, .16, x, y + .8, z, { castShadow: false });
    }
    for (const [name, x, z] of REGION_SIGNS) this._sign(scene, name, x, z, x < 0 ? Math.PI / 2 : -Math.PI / 2);
  },

  /* Waldlager: Zelte, Sitzstämme, Holzstapel – hier darf niemand bauen */
  _dressCamp(scene) {
    const M = this.MAT;
    const solid = (x, z, w, h, d) => {
      const y = this.heightAt(x, z);
      this.colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: y, maxY: y + h, deco: true });
    };
    const part = (mat, w, h, d, x, y, z, tilt) => {
      const m = this.addBox(scene, mat, w, h, d, x, this.heightAt(x, z) + y, z, { blocker: true, shootTarget: true });
      if (tilt) m.rotation.z = tilt;
      return m;
    };
    for (const [x, z, mat] of [[-287, -229, M.containerG], [-285, -246, M.containerO], [-264, -247, M.containerB]]) {
      for (const s of [-1, 1]) part(mat, .1, 2.2, 3.2, x + s * .72, .9, z, s * .72);      // Zeltbahnen
      this.addBox(scene, M.woodDark, .12, .12, 3.5, x, this.heightAt(x, z) + 1.75, z);
      solid(x, z, 2.6, 1.6, 3.2);
    }
    for (const [x, z, w, d] of [[-260, -222.6, 2.6, .5], [-262.6, -225, .5, 2.4], [-257.4, -225, .5, 2.4]]) {
      part(M.trunk, w, .45, d, x, .22, z); solid(x, z, w, .45, d);
    }
    for (let row = 0; row < 3; row++) for (let i = 0; i < 6 - row; i++) part(M.trunk, .34, .34, 1.4, -283.5 + i * .36 + row * .18, .17 + row * .32, -237.5);
    solid(-282.6, -237.5, 2.2, 1, 1.4);
    this._sign(scene, "Waldlager", -270, -243, 0);
  },

  /* Bewuchs einer Region als Teile {Form, Material, Lage} – ohne Kollision */
  _sprig(put, theme, x, z, s) {
    const M = this.MAT, y = this.heightAt(x, z), R = Util.rand;
    if (theme === "alps") {                                       // junge Tannen und Geröll
      put("trunk", M.trunk, x, y + .25 * s, z, s, s, s);
      put("fir", M.pine, x, y + .95 * s, z, s, s, s);
      put("pebble", M.rock, x + R(-1.4, 1.4), y + .1, z + R(-1.4, 1.4), s, s * .6, s);
    } else if (theme === "jungle") {                              // junge Urwaldbäume und Farn
      if (s > 1.1) {
        put("trunk", M.trunk, x, y + .7 * s, z, s * .7, s * 2.6, s * .7);
        put("leaf", M.foliage, x, y + 1.6 * s, z, s * 1.5, s * .7, s * 1.5);
      }
      for (let i = 0; i < 6; i++) {
        put("frond", i % 2 ? M.foliage : M.foliage2, x + Math.cos(i) * .35 * s, y + .45 * s, z + Math.sin(i) * .35 * s,
          s, s, s, Math.sin(i) * .8, -Math.cos(i) * .8);
      }
    } else if (theme === "stadt") {                               // Büsche
      put("leaf", M.foliage2, x, y + .35 * s, z, s, s * .8, s);
      put("leaf", M.foliage, x + .45 * s, y + .25 * s, z + .3 * s, s * .7, s * .7, s * .7);
    } else {                                                      // Downtown: aufgebrochene Gehwegplatten
      for (let i = 0; i < 3; i++) {
        const sx = x + R(-1.8, 1.8), sz = z + R(-1.8, 1.8);
        const tilt = Math.abs(this.heightAt(sx + 1, sz) - this.heightAt(sx - 1, sz)) + Math.abs(this.heightAt(sx, sz + 1) - this.heightAt(sx, sz - 1));
        if (tilt > .25) continue;                                   // Platten liegen nur auf ebenem Boden
        put("slab", M.rock, sx, this.heightAt(sx, sz) + .02, sz, R(.8, 1.7), 1, R(.8, 1.7), 0, 0, R(-.3, .3));
      }
    }
  },

  /* Die Themen greifen ineinander: Nahe der Grenze dicht und hoch, mit dem Abstand klein und licht */
  _dressBorders(scene) {
    const themeAt = (x, z) => z < 0 ? (x < 0 ? "stadt" : "downtown") : (x < 0 ? "jungle" : "alps");
    const forms = {
      trunk: new THREE.CylinderGeometry(.07, .1, .5, 5), fir: new THREE.ConeGeometry(.55, 1.3, 7),
      leaf: new THREE.IcosahedronGeometry(.5, 0), frond: new THREE.ConeGeometry(.14, 1.2, 4),
      pebble: new THREE.DodecahedronGeometry(.3, 0), slab: new THREE.BoxGeometry(1, .08, 1),
    };
    const bins = new Map(), o = new THREE.Object3D();
    const put = (form, mat, x, y, z, sx, sy, sz, rx, rz, ry) => {
      const key = form + "|" + mat.uuid + "|" + Math.floor(x / 160) + "|" + Math.floor(z / 160);
      let bin = bins.get(key);
      if (!bin) bins.set(key, bin = { form, mat, cx: (Math.floor(x / 160) + .5) * 160, cz: (Math.floor(z / 160) + .5) * 160, list: [] });
      o.position.set(x, y, z); o.rotation.set(rx || 0, ry || 0, rz || 0); o.scale.set(sx, sy, sz); o.updateMatrix();
      bin.list.push(o.matrix.clone());
    };
    for (let i = 0; i < 3000; i++) {
      const alongX = i % 2 === 0, t = Util.rand(-385, 385), side = Math.random() < .5 ? -1 : 1;
      const d = 3 + Math.pow(Math.random(), 1.7) * 95;
      const x = alongX ? t : side * d, z = alongX ? side * d : t;
      const from = alongX ? themeAt(t, -side) : themeAt(-side, t);        // Region jenseits der Grenze
      if (Math.abs(x) < 8 || Math.abs(z) < 8 || this.nearWater(x, z, 2) || this.heightAt(x, z) > 12) continue;
      if (this.colliders.some(c => x > c.minX - 1 && x < c.maxX + 1 && z > c.minZ - 1 && z < c.maxZ + 1)) continue;
      if (this._roads.some(r => UISys.onRoad(r, { x, z }))) continue;
      this._sprig(put, from, x, z, (2.1 - 1.5 * d / 100) * Util.rand(.75, 1.2));
    }
    for (const bin of bins.values()) {
      const geo = forms[bin.form].clone();                        // eigene Hülle je Abschnitt fürs Aussortieren
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(bin.cx, 6, bin.cz), 130);
      const mesh = new THREE.InstancedMesh(geo, bin.mat, bin.list.length);
      bin.list.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  },

  _dressWild(scene) {
    this._dressRivers(scene);
    this._dressRoads(scene);
    this._dressCamp(scene);
    this._dressBorders(scene);
  },
});

for (const id of ["openworld", "frontier"]) {
  const build = World.MAPS[id].build;
  World.MAPS[id] = Object.assign({}, World.MAPS[id], {
    build(scene) {
      build.call(this, scene);
      this.withSeed(this._seedFromText("deko:wildnis"), () => this._dressWild(scene));
    },
  });
}

/* ---------- Einzelkarte „Stadt“: Südsiedlung ----------
   Markt, Häuserzeile, Hof und Obstwiese im bisher leeren Süden. Nicht in der Open World. */
Object.assign(World, {
  _freeArea(x, z, w, d) {
    const x0 = x - w / 2 - 1.5, x1 = x + w / 2 + 1.5, z0 = z - d / 2 - 1.5, z1 = z + d / 2 + 1.5;
    return !this.colliders.some(c => c.maxX > x0 && c.minX < x1 && c.maxZ > z0 && c.minZ < z1)
      && !this.pickupSpots.some(p => p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1)
      && !this.vehicleSpawns.some(p => p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1);
  },

  _dressStadt(scene) {
    const M = this.MAT, put = (x, z, w, d, fn) => { if (this._freeArea(x, z, w, d)) fn(); };
    this._addFlatRect(-168, 150, -20, 48, 26);
    for (const [cx, len] of [[-70, 190], [78, 110]]) this.addRoad(scene, cx, 4, len, 7, true, .05);
    for (const x of [-145, -75, 15]) this.addRoad(scene, x, -11, 30, 6, false, .06);
    // Häuserzeile südlich der Dorfstraße
    const walls = [M.plaster, M.brick, M.plaster2];
    [-156, -136, -117, -98, -42, -22].forEach((x, i) => put(x, 18, 10, 9, () =>
      this.buildHouse(scene, x, 18, 10, 9, { face: "N", wallMat: walls[i % 3], roofMat: i % 2 ? M.roofRed : M.roofGrey, chimney: i % 3 === 0 })));
    // Marktplatz
    this._pave(scene, -68, 20, 30, 22, 0x9b9285, "brick", 4, .04);
    put(-68, 22, 6, 6, () => this.addFountain(scene, -68, 22, 2.4));
    for (const [x, z, mat] of [[-78, 14, M.containerR], [-68, 13, M.containerG], [-58, 14, M.containerB], [-78, 29, M.containerO]]) {
      put(x, z, 3, 2, () => this.addMarketStall(scene, x, z, mat));
    }
    for (const [x, z] of [[-83, 9], [-53, 9], [-83, 31], [-53, 31]]) this.addLamp(scene, x, z);
    this.addBench(scene, -61, 27, 2.4); this.addBench(scene, -75, 25, -2);
    // Hof: Scheune, Wohnhaus, Koppel, Heu
    put(48, 24, 20, 13, () => this.buildWarehouse(scene, 48, 24, 20, 13, { mat: M.woodDark }));
    put(74, 20, 10, 9, () => this.buildHouse(scene, 74, 20, 10, 9, { face: "N", wallMat: M.wood, roofMat: M.roofRed, chimney: true }));
    for (const [x1, z1, x2, z2] of [[32, 36, 90, 36], [32, 14, 32, 36], [90, 14, 90, 36]]) this.addFence(scene, x1, z1, x2, z2);
    for (const [x, z] of [[62, 30], [64.5, 31], [36, 31], [83, 31]]) put(x, z, 2, 2, () => this.addHaystack(scene, x, z, 1.2));
    // Obstwiese in Reihen
    for (let x = 100; x <= 138; x += 9.5) for (let z = 12; z <= 42; z += 10) put(x, z, 2.5, 2.5, () => this.addTree(scene, x, z, .75));
    for (const [x, z] of [[-33, 10], [30, 9], [-108, 9]]) put(x, z, 2, 4.5, () => this.addCar(scene, x, z, true));
  },
});

{
  const build = World.MAPS.stadt.build;
  World.MAPS.stadt = Object.assign({}, World.MAPS.stadt, {
    build(scene) {
      build.call(this, scene);
      if (!this._buildingOpenWorldZone) this.withSeed(this._seedFromText("deko:stadt"), () => this._dressStadt(scene));
    },
  });
}

/* Open World: Die Skyline steigt von den Regionsgrenzen zur Innenstadt hin an, statt als Wand zu beginnen.
   Nur die Optik wird gestaucht (keine neuen Objekte, Kollision und Zufallsfolge bleiben gleich). */
{
  const add = World.addSkyscraper;
  World.addSkyscraper = function (scene, x, z, ...rest) {
    const from = scene.children.length, fromC = this.colliders.length, out = add.call(this, scene, x, z, ...rest);
    if (this._buildingOpenWorldZone && scene.userData.region) {
      const d = Math.min(Math.abs(x + scene.position.x), Math.abs(z + scene.position.z));
      const t = Util.clamp((d - 20) / 150, 0, 1), f = .28 + .72 * t * t * (3 - 2 * t);
      for (const m of scene.children.slice(from)) { m.position.y *= f; m.scale.y *= f; }
      for (const c of this.colliders.slice(fromC)) if (Number.isFinite(c.maxY)) { c.minY *= f; c.maxY *= f; }
    }
    return out;
  };
}
