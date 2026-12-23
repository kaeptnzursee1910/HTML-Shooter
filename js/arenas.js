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
