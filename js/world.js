"use strict";

/* Welt: Gelände, Straßen, Häuser mit begehbaren Räumen, Lagerhallen,
   Props (Kisten, Fässer, Felsen, Bäume, Zäune, Laternen), Kollisions-Collider,
   Sichtlinien-Blocker und Pickup-Positionen. Alles prozedural → offline. */

const World = {
  HALF: 200,                 // Spielfeld geht von -HALF bis +HALF (400×400 m)
  generationSeed: 1,
  colliders: [],             // AABBs für Bewegung {minX,maxX,minZ,maxZ}
  blockers: [],              // Meshes, die Schüsse/Sicht blocken (Wände etc.)
  shootTargets: [],          // Meshes, in die Kugeln einschlagen können
  minimapRects: [],          // {x,z,w,d,c} für die Minimap
  pickupSpots: [],           // {x,z,type:'weapon'|'ammo'|'health'}
  _excl: [],                 // Ausschlusszonen für Streu-Platzierung
  _flatZones: [],            // ebene Zonen (Gebäude, Areale) – Gelände wird dort geebnet
  house2List: [],            // zweistöckige Häuser (für Tests: Treppen-Positionen)
  _helipads: [],             // Dach-Landeplätze {x,z,y} (Tests)
  stiltHuts: [],             // Stelzenhütten {cx,cz,lift} (Tests)
  buildings: [],             // alle Gebäude {cx,cz,w,d} – für Tests/Übersicht
  furniture: [],             // registrierte Möbel {y0} – Tests prüfen, dass alles geerdet ist
  tacticalCover: [],         // zusätzliche Deckung/Sichtlinienbrecher pro Map
  vehicleSpawns: [],         // fahrbare Fahrzeuge, die beim Kartenladen erzeugt werden
  traders: [],
  safeZones: [],         // fahrbare Fahrzeuge, die beim Kartenladen erzeugt werden
  openWorldWater: [],
  openWorldBridges: [],
  lighthouses: [],
  smokes: [],                // Rauchwolken (blocken Sicht, keine Kugeln)
  /* Halbe Ausdehnung des Bereichs, in dem Bots Wege suchen */
  navHalf() { const n = this.currentMap && this.currentMap.navHalf; return n || { x: this.HALF, z: this.HALF }; },
  treeSpots: [],             // Bäume (Holz auf Survival-Karten)
  _roads: [],                // Straßengrundrisse {x1,z1,x2,z2,w} – Streu-Platzierung hält Abstand
  _grades: [],               // geneigte Trassen {x1,z1,x2,z2,h1,h2,w,blend} – formen das Gelände (Serpentinen)

  /* ---------- geteilte Geometrien & Materialien ---------- */
  UNIT_BOX: null,
  MAT: {},
  _geoCache: {},
  _rayMaterials: {},

  newSeed() {
    return (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0 || 1;
  },

  _seedFromText(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return hash >>> 0;
  },

  withSeed(seed, callback) {
    const originalRandom = Math.random;
    let state = (seed >>> 0) || 1;
    Math.random = () => {
      state = (state + 0x6D2B79F5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    try { return callback(); }
    finally { Math.random = originalRandom; }
  },

  /* Manches entsteht erst beim ersten Gebrauch und verbraucht dabei Zufall aus der Kartenfolge. Damit
     derselbe Seed immer dieselbe Welt ergibt, wird vor jedem Laden auf den Stand nach dem Spielstart
     zurückgesetzt (sonst stünde eine gespeicherte Basis plötzlich in einem Haus). */
  _resetLazy() {
    const caches = [this._texCache, this._geoCache, this.MAT];
    if (!this._lazyBase) {
      if (this._loadedOnce) this._lazyBase = { keys: caches.map(c => new Set(Object.keys(c))), road: !!this._roadMat };
      this._loadedOnce = true;
      return;
    }
    caches.forEach((cache, i) => {
      for (const k in cache) if (!this._lazyBase.keys[i].has(k)) { if (cache[k] && cache[k].dispose) cache[k].dispose(); delete cache[k]; }
    });
    if (!this._lazyBase.road) this._roadMat = null;
  },

  initShared() {
    this.UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
    // Renderer gibt sRGB aus → Materialfarben in den linearen Arbeitsraum umrechnen
    const M = (color, rough, metal) => new THREE.MeshStandardMaterial({ color: new THREE.Color(color).convertSRGBToLinear(), roughness: rough === undefined ? .9 : rough, metalness: metal || 0 });
    this.MAT = {
      plaster:   M(0xd8cfc0),
      plaster2:  M(0xc4b8a4),
      brick:     M(0x9c6b52),
      roofRed:   M(0x8f4a3c, .8),
      roofGrey:  M(0x5a6068, .8),
      wood:      M(0x8a6f4d),
      woodDark:  M(0x5f4a32),
      floorWood: M(0xa07d55, .85),
      concrete:  M(0x9aa0a6, .95),
      metal:     M(0x7c848e, .55, .5),
      metalDark: M(0x4a5058, .6, .4),
      containerR:M(0xa63d2f, .7, .2),
      containerB:M(0x2f5da6, .7, .2),
      containerO:M(0xc07a2a, .7, .2),
      containerG:M(0x3d7a45, .7, .2),
      rock:      M(0x7d7f82, 1),
      trunk:     M(0x6b4a2f, 1),
      foliage:   M(0x3e6b32, 1),
      foliage2:  M(0x4d7a38, 1),
      pine:      M(0x2f5233, 1),
      hay:       M(0xc9b458, 1),
      lampGlow:  new THREE.MeshStandardMaterial({ color: new THREE.Color(0xfff2c0).convertSRGBToLinear(), emissive: new THREE.Color(0xffdf80).convertSRGBToLinear(), emissiveIntensity: .9 }),
      boundary:  M(0x6b7280),
      glass:     new THREE.MeshStandardMaterial({ color: new THREE.Color(0x2a4152).convertSRGBToLinear(), roughness: .18, metalness: .55 }),
      water:     new THREE.MeshStandardMaterial({ color: new THREE.Color(0x3d7a8c).convertSRGBToLinear(), roughness: .12, metalness: .05, transparent: true, opacity: .82 }),
      whiteMark: M(0xe9edf0),
    };
    // Wasserfläche bekommt eine dezente Wellen-Textur (wird in updateWater animiert)
    this.MAT.water.map = this._waterTexture();
    this.MAT.water.map.repeat.set(3, 3);
    this._applySurfaceTextures();
  },

  /* ---------- Prozedurale Oberflächen (Putz, Ziegel, Holz, Beton …) ----------
     Kachelbare Canvas-Texturen (hell/neutral → Materialfarbe bleibt
     bestimmend). Weil fast alles aus skalierten Einheitsboxen besteht, würden
     normale UVs gestreckt; stattdessen projiziert _worldUV die Textur in
     Weltkoordinaten (dominante Normalenachse) → gleichmäßige Kachelung. */
  _canvasTex(size, draw) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    draw(g, size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (THREE.sRGBEncoding !== undefined) t.encoding = THREE.sRGBEncoding;
    return t;
  },

  // Feine Körnung: n Pünktchen, abwechselnd hell/dunkel
  _speckle(g, S, n, a, maxSize) {
    for (let i = 0; i < n; i++) {
      g.fillStyle = Math.random() < .5 ? "rgba(0,0,0," + (a * Math.random()).toFixed(3) + ")"
                                       : "rgba(255,255,255," + (a * Math.random()).toFixed(3) + ")";
      const s = 1 + Math.random() * (maxSize || 2);
      g.fillRect(Math.random() * S, Math.random() * S, s, s);
    }
  },

  // Weiche Flecken (Verwitterung), kachelbar durch 3×3-Wiederholung
  _blotches(g, S, n, rgb, a, rMin, rMax) {
    for (let i = 0; i < n; i++) {
      const x = Math.random() * S, y = Math.random() * S, r = rMin + Math.random() * (rMax - rMin);
      const al = (a * (.4 + Math.random() * .6)).toFixed(3);
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        gr.addColorStop(0, "rgba(" + rgb + "," + al + ")");
        gr.addColorStop(1, "rgba(" + rgb + ",0)");
        g.fillStyle = gr;
        g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  },

  _surfaceTex(kind) {
    const W = this;
    const base = (g, S, col) => { g.fillStyle = col || "#f2f2f2"; g.fillRect(0, 0, S, S); };
    switch (kind) {
      case "plaster": return this._canvasTex(256, (g, S) => {
        base(g, S);
        W._blotches(g, S, 10, "90,84,72", .10, 20, 60);
        W._blotches(g, S, 6, "255,255,255", .18, 15, 45);
        W._speckle(g, S, 2600, .10, 2);
      });
      case "brick": return this._canvasTex(256, (g, S) => {
        base(g, S, "#d6d2cc");                       // Fugenmörtel
        const rows = 16, cols = 6, bh = S / rows, bw = S / cols;
        for (let r = 0; r < rows; r++) {
          const off = (r % 2) * bw / 2;
          for (let c = -1; c < cols; c++) {
            const v = 175 + Math.floor(Math.random() * 80);
            const tint = Math.floor(Math.random() * 20);
            g.fillStyle = "rgb(" + v + "," + (v - tint) + "," + (v - tint * 1.4 | 0) + ")";
            g.fillRect(c * bw + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
          }
        }
        W._speckle(g, S, 1800, .12, 2);
        W._blotches(g, S, 5, "40,30,25", .12, 20, 50);
      });
      case "roof": return this._canvasTex(256, (g, S) => {
        base(g, S, "#e6e6e6");
        const rows = 8, cols = 8, rh = S / rows, cw = S / cols;
        for (let r = 0; r < rows; r++) {
          const off = (r % 2) * cw / 2;
          for (let c = -1; c < cols; c++) {
            const v = 200 + Math.floor(Math.random() * 55);
            const gr = g.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
            gr.addColorStop(0, "rgb(" + v + "," + v + "," + v + ")");
            gr.addColorStop(1, "rgb(" + (v * .72 | 0) + "," + (v * .72 | 0) + "," + (v * .72 | 0) + ")");
            g.fillStyle = gr;
            g.fillRect(c * cw + off + 1, r * rh, cw - 2, rh - 3);
          }
        }
        W._speckle(g, S, 1200, .1, 2);
      });
      case "concrete": return this._canvasTex(256, (g, S) => {
        base(g, S, "#eeeeee");
        W._blotches(g, S, 12, "70,70,70", .10, 18, 55);
        W._speckle(g, S, 3500, .14, 2);
        g.fillStyle = "rgba(0,0,0,.18)";             // Plattenfugen
        g.fillRect(0, 0, S, 2); g.fillRect(0, 0, 2, S);
        g.fillStyle = "rgba(0,0,0,.08)";
        for (let i = 0; i < 4; i++) g.fillRect((i + .5) * S / 4, (i * 53) % S, 1, 22);  // Haarrisse
      });
      case "wood": return this._canvasTex(256, (g, S) => {
        base(g, S, "#e8e8e8");
        const n = 8, ph = S / n;
        for (let i = 0; i < n; i++) {                // Dielen/Bretter
          const v = 190 + Math.floor(Math.random() * 60);
          g.fillStyle = "rgb(" + v + "," + v + "," + v + ")";
          g.fillRect(0, i * ph + 1, S, ph - 2);
          for (let k = 0; k < 7; k++) {              // Maserung
            g.fillStyle = "rgba(60,40,20," + (.05 + Math.random() * .08).toFixed(3) + ")";
            g.fillRect(0, i * ph + 2 + Math.random() * (ph - 4), S, 1);
          }
          g.fillStyle = "rgba(0,0,0,.35)";           // Stoßfuge
          g.fillRect(Math.random() * S, i * ph, 2, ph);
        }
        g.fillStyle = "rgba(0,0,0,.4)";
        for (let i = 0; i < n; i++) g.fillRect(0, i * ph, S, 1.5);
      });
      case "metal": return this._canvasTex(128, (g, S) => {
        base(g, S, "#e4e4e4");
        for (let i = 0; i < 160; i++) {              // gebürstet
          g.fillStyle = "rgba(" + (Math.random() < .5 ? "0,0,0" : "255,255,255") + "," + (Math.random() * .08).toFixed(3) + ")";
          g.fillRect(0, Math.random() * S, S, 1);
        }
        W._blotches(g, S, 4, "60,50,40", .12, 10, 30);
      });
      case "corrugated": return this._canvasTex(128, (g, S) => {
        const gr = g.createLinearGradient(0, 0, 16, 0);  // Wellblech-Rippen
        gr.addColorStop(0, "#9a9a9a"); gr.addColorStop(.5, "#ffffff"); gr.addColorStop(1, "#9a9a9a");
        g.fillStyle = gr;
        for (let x = 0; x < S; x += 16) { g.save(); g.translate(x, 0); g.fillRect(0, 0, 16, S); g.restore(); }
        W._blotches(g, S, 5, "90,50,20", .16, 8, 26);   // Rost
        W._speckle(g, S, 500, .1, 2);
      });
      case "rock": return this._canvasTex(256, (g, S) => {
        base(g, S, "#e2e2e2");
        W._blotches(g, S, 18, "40,40,40", .16, 12, 50);
        W._blotches(g, S, 8, "255,255,255", .2, 10, 35);
        W._speckle(g, S, 3000, .18, 3);
        g.strokeStyle = "rgba(0,0,0,.25)"; g.lineWidth = 1.2;   // Risse
        for (let i = 0; i < 7; i++) {
          let x = Math.random() * S, y = Math.random() * S;
          g.beginPath(); g.moveTo(x, y);
          for (let k = 0; k < 5; k++) { x += (Math.random() - .5) * 40; y += Math.random() * 25; g.lineTo(x, y); }
          g.stroke();
        }
      });
      case "leaves": return this._canvasTex(128, (g, S) => {
        base(g, S, "#e0e0e0");
        for (let i = 0; i < 420; i++) {
          const v = Math.random() < .5 ? "0,0,0" : "255,255,255";
          g.fillStyle = "rgba(" + v + "," + (Math.random() * .22).toFixed(3) + ")";
          g.beginPath();
          g.ellipse(Math.random() * S, Math.random() * S, 2 + Math.random() * 4, 1 + Math.random() * 2, Math.random() * 3, 0, Math.PI * 2);
          g.fill();
        }
      });
      case "bark": return this._canvasTex(64, (g, S) => {
        base(g, S, "#e0e0e0");
        for (let i = 0; i < 40; i++) {
          g.fillStyle = "rgba(0,0,0," + (.08 + Math.random() * .2).toFixed(3) + ")";
          g.fillRect(Math.random() * S, 0, 1 + Math.random() * 2, S);
        }
      });
    }
    return null;
  },

  /* Weltkoordinaten-UV: Textur nach dominanter Flächennormale projizieren */
  _worldUV(mat, metersPerTile) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWorldUV = { value: 1 / metersPerTile };
      shader.vertexShader = "uniform float uWorldUV;\n" + shader.vertexShader.replace(
        "#include <worldpos_vertex>",
        "#include <worldpos_vertex>\n" +
        "#ifdef USE_MAP\n" +
        "  vec4 wpUV = modelMatrix * vec4( transformed, 1.0 );\n" +
        "  #ifdef USE_INSTANCING\n  wpUV = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );\n  #endif\n" +
        "  vec3 nUV = abs( normalize( mat3( modelMatrix ) * objectNormal ) );\n" +
        "  vUv = ( nUV.y > max( nUV.x, nUV.z ) ? wpUV.xz : ( nUV.x > nUV.z ? wpUV.zy : wpUV.xy ) ) * uWorldUV;\n" +
        "#endif\n");
    };
    mat.customProgramCacheKey = () => "worldUV";
  },

  _applySurfaceTextures() {
    const T = {};
    const tex = k => T[k] || (T[k] = this._surfaceTex(k));
    const set = (name, kind, meters) => {
      const m = this.MAT[name];
      if (!m) return;
      m.map = tex(kind);
      this._worldUV(m, meters);
      m.needsUpdate = true;
    };
    set("plaster", "plaster", 3);   set("plaster2", "plaster", 3.4);
    set("brick", "brick", 1.6);
    set("roofRed", "roof", 2.2);    set("roofGrey", "roof", 2.2);
    set("wood", "wood", 2.4);       set("woodDark", "wood", 2.4);   set("floorWood", "wood", 2.0);
    set("concrete", "concrete", 4); set("boundary", "concrete", 5);
    set("metal", "metal", 1.5);     set("metalDark", "metal", 1.5);
    for (const c of ["containerR", "containerB", "containerO", "containerG"]) set(c, "corrugated", 1.2);
    set("rock", "rock", 3);
    set("trunk", "bark", .8);
    set("hay", "leaves", 1.2);
    for (const f of ["foliage", "foliage2", "pine"]) { set(f, "leaves", 1.6); this.MAT[f].flatShading = true; }
    this.MAT.rock.flatShading = true;
  },

  _boxGeo(w, h, d) { return this.UNIT_BOX; },

  cyl(r, h, seg) {
    const key = "c" + r + "_" + h + "_" + (seg || 10);
    if (!this._geoCache[key]) this._geoCache[key] = this.withSeed(this._seedFromText("geometry:" + key),
      () => new THREE.CylinderGeometry(r, r, h, seg || 10));
    return this._geoCache[key];
  },

  /* ---------- Grundbaustein: Box mit optionaler Kollision ---------- */
  addBox(scene, mat, w, h, d, x, y, z, opts) {
    opts = opts || {};
    const rayMat = source => {
      const key = source.uuid;
      if (!this._rayMaterials[key]) {
        this._rayMaterials[key] = this.withSeed(this._seedFromText("ray-material:" + key), () => source.clone());
        this._rayMaterials[key].side = THREE.DoubleSide;
      }
      return this._rayMaterials[key];
    };
    const meshMat = opts.blocker || opts.shootTarget
      ? Array.isArray(mat) ? mat.map(rayMat) : rayMat(mat)
      : mat;
    const m = new THREE.Mesh(this.UNIT_BOX, meshMat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.castShadow = opts.castShadow !== false;
    m.receiveShadow = opts.receiveShadow !== false;
    scene.add(m);
    if (opts.collide) {
      // minY/maxY merken → resolve() kann Durchgänge unter Sturzbalken erlauben
      this.colliders.push({
        minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2,
        minY: y - h / 2, maxY: y + h / 2,
      });
    }
    if (opts.noSupport) { /* Stufen: nur für supportHeight relevant, s. dort */ }
    if (opts.blocker) this.blockers.push(m);
    if (opts.shootTarget) this.shootTargets.push(m);
    if (opts.minimap) this.minimapRects.push({ x, z, w, d, c: opts.minimap });
    return m;
  },

  /* ---------- Möbel-Helfer ----------
     Grundregel: Jedes Möbel steht auf dem Boden (Unterkante = baseY).
     Keine schwebenden Bauteile. Pro Möbelstück maximal ein Collider. */

  // Tisch: Platte bei .75 m, vier Beine bis zum Boden
  addTable(scene, x, z, baseY, w, d) {
    w = w || 1.4; d = d || .9;
    const topT = .08, hTop = .75;
    this.addBox(scene, this.MAT.woodDark, w, topT, d, x, baseY + hTop - topT / 2, z, { collide: true });
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      this.addBox(scene, this.MAT.woodDark, .08, hTop - topT, .08,
        x + sx * (w / 2 - .09), baseY + (hTop - topT) / 2, z + sz * (d / 2 - .09), { castShadow: false });
    }
    this.furniture.push({ y0: baseY });
  },

  // Stuhl mit Rückenlehne; Lehne zeigt in Richtung (bdx,bdz)
  addChair(scene, x, z, baseY, bdx, bdz) {
    const seatH = .46;
    this.addBox(scene, this.MAT.woodDark, .44, .05, .44, x, baseY + seatH - .025, z, { collide: true });
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      this.addBox(scene, this.MAT.woodDark, .05, seatH - .05, .05,
        x + sx * .17, baseY + (seatH - .05) / 2, z + sz * .17, { castShadow: false });
    }
    // Rückenlehne auf der Rückseite (Gegenrichtung zum Blick)
    this.addBox(scene, this.MAT.woodDark, bdx ? .05 : .44, .5, bdz ? .05 : .44,
      x - bdx * .2, baseY + seatH + .23, z - bdz * .2, { castShadow: false });
    this.furniture.push({ y0: baseY });
  },

  // Bett: Gestell steht auf dem Boden, Kopfteil + Matratze + Kissen.
  // along='x'|'z', headSign=+1/-1 (Kopfteil an diesem Ende)
  addBed(scene, x, z, baseY, along, headSign) {
    const L = 2.0, W = 1.15, frameH = .3;
    const bw = along === "x" ? L : W, bd = along === "x" ? W : L;
    this.addBox(scene, this.MAT.woodDark, bw, frameH, bd, x, baseY + frameH / 2, z, { collide: true });
    // Kopfteil am gewählten Ende, ragt über die Matratze hinaus
    const hx = along === "x" ? headSign * (L / 2 - .04) : 0;
    const hz = along === "z" ? headSign * (L / 2 - .04) : 0;
    this.addBox(scene, this.MAT.woodDark,
      along === "x" ? .08 : W, .75, along === "x" ? W : .08,
      x + hx, baseY + frameH + .3, z + hz, { castShadow: false });
    // Matratze + Kissen
    this.addBox(scene, M(0xbfd0dd), bw - .12, .16, bd - .12, x, baseY + frameH + .08, z, { castShadow: false });
    const px = along === "x" ? headSign * (L / 2 - .35) : 0;
    const pz = along === "z" ? headSign * (L / 2 - .35) : 0;
    this.addBox(scene, M(0xe8e4da), along === "x" ? .5 : W - .3, .1, along === "x" ? W - .3 : .5,
      x + px, baseY + frameH + .21, z + pz, { castShadow: false });
    this.furniture.push({ y0: baseY });
  },

  // Regal-Einheit: Seiten + Rückwand tragen die Böden (nichts schwebt).
  // rot = Y-Rotation des Möbels (Rückwand zeigt dann in diese Richtung)
  addShelfUnit(scene, x, z, baseY, w, h, d, rot) {
    w = w || 1.6; h = h || 1.9; d = d || .4;
    const grp = new THREE.Group();
    const sideT = .05;
    // Seitenpaneele bis zum Boden (lokal um den Ursprung)
    this.addBox(grp, this.MAT.wood, sideT, h, d, -w / 2 + sideT / 2, baseY + h / 2, 0, { castShadow: false });
    this.addBox(grp, this.MAT.wood, sideT, h, d, w / 2 - sideT / 2, baseY + h / 2, 0, { castShadow: false });
    // Rückwand
    this.addBox(grp, this.MAT.woodDark, w - 2 * sideT, h, .04, 0, baseY + h / 2, -d / 2 + .02);
    // Böden zwischen den Seiten (getragen von diesen)
    for (const sy of [.35, .8, 1.25, 1.7]) {
      if (sy < h - .1) this.addBox(grp, this.MAT.wood, w - 2 * sideT, .04, d - .06,
        0, baseY + sy, .01, { castShadow: false });
    }
    grp.rotation.y = rot || 0;
    grp.position.set(x, 0, z);
    scene.add(grp);
    // Ein Collider für das ganze Möbelstück (AABB; bei 90°-Rotation w/d vertauscht)
    const swap = Math.abs(Math.sin(rot || 0)) > .5;
    const cw = swap ? d : w, cd = swap ? w : d;
    this.colliders.push({ minX: x - cw / 2, maxX: x + cw / 2, minZ: z - cd / 2, maxZ: z + cd / 2, minY: baseY, maxY: baseY + h });
    this.furniture.push({ y0: baseY });
  },

  // Sofa: Sockel steht auf dem Boden. along='x'|'z' = Längsachse,
  // backSign=±1 legt fest, auf welcher Quer-Seite die Rückenlehne sitzt.
  addSofa(scene, x, z, baseY, along, backSign) {
    const L = 1.9, W = .85;
    const bw = along === "x" ? L : W, bd = along === "x" ? W : L;
    this.addBox(scene, M(0x5a4a3f), bw, .32, bd, x, baseY + .16, z, { collide: true });   // Sockel/Rahmen
    this.addBox(scene, M(0x6b584a), bw - .1, .14, bd - .1, x, baseY + .39, z, { castShadow: false });  // Sitzkissen
    const bs = backSign || -1;
    if (along === "x") {
      // Rückenlehne quer (Nord-/Süd-Seite), Armlehnen an den Längsenden
      this.addBox(scene, M(0x5a4a3f), L, .5, .2, x, baseY + .57, z + bs * (W / 2 - .1), { castShadow: false });
      for (const s of [-1, 1]) this.addBox(scene, M(0x5a4a3f), .18, .3, W, x + s * (L / 2 - .09), baseY + .47, z, { castShadow: false });
    } else {
      // Rückenlehne längs (Ost-/West-Seite), Armlehnen an den Kopfenden
      this.addBox(scene, M(0x5a4a3f), .2, .5, L, x + bs * (W / 2 - .1), baseY + .57, z, { castShadow: false });
      for (const s of [-1, 1]) this.addBox(scene, M(0x5a4a3f), W, .3, .18, x, baseY + .47, z + s * (L / 2 - .09), { castShadow: false });
    }
    this.furniture.push({ y0: baseY });
  },

  // Theke: massiver Körper vom Boden bis zur Platte
  addCounter(scene, x, z, baseY, w, d, h) {
    w = w || 2.2; d = d || .7; h = h || 1.0;
    this.addBox(scene, this.MAT.woodDark, w, h - .06, d, x, baseY + (h - .06) / 2, z, { collide: true });
    this.addBox(scene, this.MAT.wood, w + .12, .06, d + .1, x, baseY + h - .03, z, { castShadow: false });
    this.furniture.push({ y0: baseY });
  },

  /* ---------- Mauer mit Öffnungen (Tür/Fenster) ----------
     openings: [{c, w, b, top}] – c = Mitte entlang der Mauer ab Startpunkt */
  buildWallRun(scene, x1, z1, x2, z2, h, t, mat, openings, opts) {
    opts = opts || {};
    const by = opts.baseY || 0;                 // Etagen-Offset (Obergeschoss)
    const alongX = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
    const start = alongX ? Math.min(x1, x2) : Math.min(z1, z2);
    const L = alongX ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    const fixed = alongX ? z1 : x1;
    openings = (openings || []).slice().sort((a, b) => a.c - b.c);

    const seg = (s, e, y0, y1) => {
      if (e - s < .01 || y1 - y0 < .01) return;
      const len = e - s, hh = y1 - y0;
      const cx = alongX ? start + (s + e) / 2 : fixed;
      const cz = alongX ? fixed : start + (s + e) / 2;
      const w = alongX ? len : t, d = alongX ? t : len;
      this.addBox(scene, mat, w, hh, d, cx, by + y0 + hh / 2, cz, {
        collide: opts.collide !== false, blocker: true, shootTarget: true,
        minimap: opts.minimap || null, castShadow: true,
      });
    };

    let cursor = 0;
    for (const o of openings) {
      const s = o.c - o.w / 2, e = o.c + o.w / 2;
      seg(cursor, s, 0, h);                 // voller Abschnitt links vom Fenster
      if (o.b > 0) seg(s, e, 0, o.b);       // Brüstung unten
      if (o.top < h) seg(s, e, o.top, h);   // Sturz oben
      cursor = e;
    }
    seg(cursor, L, 0, h);                   // restlicher Abschnitt rechts

    // Rahmen für Optik: Fenster mit Kreuz, Türen mit Zarge + Sturzleiste
    for (const o of openings) {
      const cx = alongX ? start + o.c : fixed;
      const cz = alongX ? fixed : start + o.c;
      if (o.b <= 0) {
        // Türrahmen (dekorativ, ohne Kollision) – macht Türen von außen sichtbar
        const fh = o.top;
        if (alongX) {
          this.addBox(scene, this.MAT.woodDark, .16, fh, t + .12, cx - o.w / 2 - .08, by + fh / 2, cz, { collide: false, castShadow: false });
          this.addBox(scene, this.MAT.woodDark, .16, fh, t + .12, cx + o.w / 2 + .08, by + fh / 2, cz, { collide: false, castShadow: false });
          this.addBox(scene, this.MAT.woodDark, o.w + .32, .16, t + .12, cx, by + o.top + .08, cz, { collide: false, castShadow: false });
        } else {
          this.addBox(scene, this.MAT.woodDark, t + .12, fh, .16, cx, by + fh / 2, cz - o.w / 2 - .08, { collide: false, castShadow: false });
          this.addBox(scene, this.MAT.woodDark, t + .12, fh, .16, cx, by + fh / 2, cz + o.w / 2 + .08, { collide: false, castShadow: false });
          this.addBox(scene, this.MAT.woodDark, t + .12, .16, o.w + .32, cx, by + o.top + .08, cz, { collide: false, castShadow: false });
        }
      } else {
        const fh = o.top - o.b, fw = o.w;
        const yMid = by + o.b + fh / 2;
        if (alongX) {
          this.addBox(scene, this.MAT.woodDark, .08, fh, t * .6, cx, yMid, cz, { collide: false, castShadow: false });
          this.addBox(scene, this.MAT.woodDark, fw, .08, t * .6, cx, yMid, cz, { collide: false, castShadow: false });
        } else {
          this.addBox(scene, this.MAT.woodDark, t * .6, fh, .08, cx, yMid, cz, { collide: false, castShadow: false });
          this.addBox(scene, this.MAT.woodDark, t * .6, .08, fw, cx, yMid, cz, { collide: false, castShadow: false });
        }
      }
    }
  },

  /* ---------- Haus mit Innenraum ---------- */
  buildHouse(scene, cx, cz, w, d, opts) {
    opts = opts || {};
    const h = opts.h || 3.2, t = .3;
    const wallMat = opts.wallMat || this.MAT.plaster;
    const roofMat = opts.roofMat || this.MAT.roofRed;

    this._addFlatCircle(cx, cz, Math.max(w, d) * .75 + 4);   // Grundstück ebnen
    this.buildings.push({ cx, cz, w, d, face: opts.face || "S" });

    // Haustürseite: 'S' (Südwand, Default) oder 'N' – damit Reihen entlang
    // von Straßen die Tür zur Straße hin haben können
    const faceN = opts.face === "N";
    const frontOps = [{ c: w * .5, w: 1.6, b: 0, top: 2.3 }];
    if (w >= 9) frontOps.push({ c: w * .8, w: 1.2, b: 1.1, top: 2.3 });
    const backOps = w >= 8
      ? [{ c: w * .3, w: 1.5, b: 1.1, top: 2.3 }, { c: w * .7, w: 1.5, b: 1.1, top: 2.3 }]
      : [{ c: w * .5, w: 1.4, b: 1.1, top: 2.3 }];

    this.minimapRects.push({ x: cx, z: cz, w, d, c: "#9fb4c8" });   // Grundriss für Minimap
    if (!faceN) {
      this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, h, t, wallMat, frontOps, {});
      this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, h, t, wallMat, backOps, {});
    } else {
      this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, h, t, wallMat, backOps, {});
      this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, h, t, wallMat, frontOps, {});
    }
    // Ost-/Westwände laufen über die volle Tiefe → überlappen sich an den
    // Ecken mit Nord-/Südwand (Blockhaus-Prinzip) → keine Lücken
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, h, t, wallMat, [{ c: d / 2, w: 1.4, b: 1.1, top: 2.3 }], {});
    this.buildWallRun(scene, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, h, t, wallMat, [{ c: d / 2, w: 1.4, b: 1.1, top: 2.3 }], {});

    // Innenwand mit Türdurchgang
    const partLen = w - 2 * t;
    this.buildWallRun(scene, cx - w / 2 + t, cz, cx + w / 2 - t, cz, h, .18, wallMat, [{ c: partLen * .35, w: 1.4, b: 0, top: 2.2 }], { collide: true });

    // Sockel (Terrassenfundament) – verdeckt den Übergang zum Gelände
    this.addBox(scene, this.MAT.concrete, w + .5, 1.4, d + .5, cx, -.5, cz, { castShadow: false });

    // Boden + Dach (Dach blockt Schüsse/Sicht → keine Schüsse durch die Decke)
    this.addBox(scene, opts.floorMat || this.MAT.floorWood, w - .1, .06, d - .1, cx, .03, cz, { castShadow: false });
    this.addBox(scene, roofMat, w + 1, .28, d + 1, cx, h + .14, cz, { blocker: true, shootTarget: true });
    if (opts.chimney) {
      this.addBox(scene, this.MAT.brick, .7, 1.4, .7, cx + w * .3, h + .9, cz - d * .25, {});
    }

    // Einrichtung (alles geerdet): Schlafzimmer im hinteren Raum,
    // Wohn-/Essbereich im vorderen – nichts steht in Tür-/Fensterdurchgängen
    const innerX = w / 2 - t;   // halbe Innenbreite
    // Bett: Kopfteil Richtung Rückwand, Ostseite des hinteren Raums
    this.addBed(scene, cx + Math.min(w * .3, innerX - .75), cz - d / 2 + t + 1.1, 0, "z", -1);
    // Regal an der Westwand (Rückwand zur Wand)
    this.addShelfUnit(scene, cx - innerX + .25, cz - d * .3, 0, 1.6, 1.9, .4, Math.PI / 2);
    // Esstisch mit zwei Stühlen im vorderen Raum (östlich der Türachse)
    const fx = cx + w * .18, fz = cz + d * .25;
    this.addTable(scene, fx, fz, 0);
    this.addChair(scene, fx - .45, fz, 0, -1, 0);   // Rücken nach Westen
    this.addChair(scene, fx + .45, fz, 0, 1, 0);    // Rücken nach Osten
    // Sofa an der Ostwand des vorderen Raums
    this.addSofa(scene, cx + innerX - .55, cz + d * .02, 0, "z", 1);

    // Dachdetails: Antenne + Dachhäuschen (nur Deko, keine Kollision)
    if (!opts.noRoofProps) {
      if (Math.random() < .65) {
        const ax = cx - w * .3, az = cz + d * .2;
        this.addBox(scene, this.MAT.metalDark, .07, 1.9, .07, ax, h + 1.2, az, {});
        this.addBox(scene, this.MAT.metalDark, .8, .06, .06, ax, h + 1.95, az, { castShadow: false });
      }
      if (Math.random() < .4) {
        this.addBox(scene, this.MAT.woodDark, 1.2, 1.0, 1.2, cx + w * .25, h + .78, cz - d * .2, {});
      }
    }

    // Deckenlampe (Leuchte + optionales Licht – viele Punktlichter kosten
    // Performance, daher nur für wenige Gebäude aktiv)
    this.addBox(scene, this.MAT.lampGlow, .5, .08, .5, cx, h - .12, cz, { castShadow: false });
    if (opts.light) {
      const light = new THREE.PointLight(0xffd9a0, .75, 16, 1.6);
      light.position.set(cx, h - .4, cz);
      scene.add(light);
    }

    this._excl.push({ minX: cx - w / 2 - 3, maxX: cx + w / 2 + 3, minZ: cz - d / 2 - 3, maxZ: cz + d / 2 + 3 });
    // Ein Pickup pro Gebäude (Typ rotiert), damit die große Karte nicht
    // mit Pickups überflutet wird
    const kinds = ["weapon", "ammo", "health"];
    this.pickupSpots.push({ x: cx + w * .25, z: cz + d * .15, type: kinds[this.buildings.length % 3] });
  },

  /* ---------- Lagerhalle (offenes Dach) ---------- */
  buildWarehouse(scene, cx, cz, w, d, opts) {
    opts = opts || {};
    const h = opts.h || 5.5, t = .35;
    const mat = opts.mat || this.MAT.metal;

    this._addFlatCircle(cx, cz, Math.max(w, d) * .75 + 4);         // Grundstück ebnen
    this.buildings.push({ cx, cz, w, d });
    this.minimapRects.push({ x: cx, z: cz, w, d, c: "#8b93a0" });   // Grundriss für Minimap
    // Südwand mit großem Tor
    this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, h, t, mat, [{ c: w * .5, w: 5, b: 0, top: h - 1.2 }], {});
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, h, t, mat, [], {});
    // Seitenwände über volle Tiefe → Ecken ohne Lücken (wie beim Haus)
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, h, t, mat, [{ c: d * .5, w: 1.8, b: 0, top: 2.4 }], {});
    this.buildWallRun(scene, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, h, t, mat, [], {});

    // Sockel (Terrassenfundament) + Betonboden
    this.addBox(scene, this.MAT.concrete, w + .5, 1.4, d + .5, cx, -.5, cz, { castShadow: false });
    this.addBox(scene, this.MAT.concrete, w - .1, .05, d - .1, cx, .025, cz, { castShadow: false });

    // Container + Fässer im Inneren
    const contMats = [this.MAT.containerR, this.MAT.containerB, this.MAT.containerO, this.MAT.containerG];
    let ci = 0;
    for (let ix = -1; ix <= 1; ix++) {
      const px = cx + ix * w * .3, pz = cz - d * .22;
      const cm = contMats[ci++ % contMats.length];
      this.addBox(scene, cm, 5.6, 2.5, 2.4, px, 1.25, pz, { collide: true, blocker: true, shootTarget: true, minimap: "#c07a2a" });
      if (Math.random() < .6) {
        this.addBox(scene, contMats[ci++ % contMats.length], 5.6, 2.5, 2.4, px, 3.75, pz, {});
      }
    }
    for (let i = 0; i < 6; i++) {
      this.addBarrel(scene, cx + Util.rand(-w * .35, w * .35), cz + d * .28 + Util.rand(-1.5, 1.5));
    }

    // Regale an der Ostwand (Lagerfläche im Inneren)
    this.addShelfUnit(scene, cx + w / 2 - t - .5, cz - d * .05, 0,
      Math.min(3.2, d * .4), 1.9, .45, -Math.PI / 2);
    this.addShelfUnit(scene, cx + w / 2 - t - .5, cz + d * .18, 0,
      Math.min(2.6, d * .35), 1.9, .45, -Math.PI / 2);

    this._excl.push({ minX: cx - w / 2 - 4, maxX: cx + w / 2 + 4, minZ: cz - d / 2 - 4, maxZ: cz + d / 2 + 4 });
    const kinds = ["weapon", "ammo", "health"];
    this.pickupSpots.push({ x: cx - w * .35, z: cz + d * .1, type: kinds[this.buildings.length % 3] });
  },

  /* ---------- Einkaufsladen (flaches Dach, Schaufenster, Regale) ---------- */
  buildShop(scene, cx, cz, w, d, opts) {
    opts = opts || {};
    const h = 3.8, t = .3;
    const faceN = opts.face === "N";
    const accent = opts.accentMat || this.MAT.containerR;

    this._addFlatCircle(cx, cz, Math.max(w, d) * .75 + 4);
    this.buildings.push({ cx, cz, w, d, face: opts.face || "S" });
    this.minimapRects.push({ x: cx, z: cz, w, d, c: "#b8c8d8" });

    // Frontwand: große Schaufenster + Tür (offene Öffnungen → schießbar/durchsehbar)
    const frontOps = [
      { c: w * .24, w: 2.8, b: .9, top: 2.8 },
      { c: w * .5, w: 1.6, b: 0, top: 2.5 },
      { c: w * .76, w: 2.8, b: .9, top: 2.8 },
    ];
    const backOps = [{ c: w * .3, w: 1.6, b: 1.2, top: 2.6 }, { c: w * .7, w: 1.6, b: 1.2, top: 2.6 }];
    if (!faceN) {
      this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, h, t, this.MAT.plaster2, frontOps, {});
      this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, h, t, this.MAT.plaster2, backOps, {});
    } else {
      this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, h, t, this.MAT.plaster2, backOps, {});
      this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, h, t, this.MAT.plaster2, frontOps, {});
    }
    // Seitenwände über volle Tiefe → Ecken ohne Lücken
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, h, t, this.MAT.plaster2, [{ c: d * .5, w: 1.6, b: 1.2, top: 2.6 }], {});
    this.buildWallRun(scene, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, h, t, this.MAT.plaster2, [{ c: d * .5, w: 1.6, b: 1.2, top: 2.6 }], {});

    // Sockel + Boden + flaches Dach mit Markise und Schild
    this.addBox(scene, this.MAT.concrete, w + .5, 1.4, d + .5, cx, -.5, cz, { castShadow: false });
    this.addBox(scene, this.MAT.concrete, w - .1, .06, d - .1, cx, .03, cz, { castShadow: false });
    this.addBox(scene, this.MAT.roofGrey, w + .8, .3, d + .8, cx, h + .15, cz, { blocker: true, shootTarget: true });
    const fz = faceN ? -1 : 1;   // Richtung zur Frontseite
    this.addBox(scene, accent, w * .72, .1, 1.6, cx, 3.0, cz + fz * (d / 2 + .8),
      { castShadow: false, blocker: true, shootTarget: true });          // Markise
    // Dachdetails: Klimaanlage + seltener Wassertank (nur Deko)
    this.addBox(scene, this.MAT.metalDark, 1.3, .7, 1.0, cx - w * .25, h + .65, cz - d * .2, {});
    if (Math.random() < .4) {
      const tank = new THREE.Mesh(this.cyl(.7, 1.1, 10), this.MAT.metal);
      tank.position.set(cx + w * .28, h + .85, cz + d * .22); tank.castShadow = true;
      scene.add(tank);
    }
    this.addBox(scene, accent, w * .5, .9, .22, cx, h - .75, cz + fz * (d / 2 + .12), {});                          // Schild

    // Einrichtung: zwei Regale an der Rückwand (entgegen der Front) + Theke
    // nahe der Front – alle geerdet; die Türachse in der Mitte bleibt frei
    const backZ = faceN ? cz + d / 2 - t - .35 : cz - d / 2 + t + .35;
    this.addShelfUnit(scene, cx - w * .24, backZ, 0, Math.min(2.6, w * .3), 1.9, .45, faceN ? Math.PI : 0);
    this.addShelfUnit(scene, cx + w * .24, backZ, 0, Math.min(2.6, w * .3), 1.9, .45, faceN ? Math.PI : 0);
    this.addCounter(scene, cx + w * .22, cz + fz * (d / 2 - 1.7), 0, 2.4, .7, 1.0);

    // Deckenleuchten (emissiv, ohne Punktlicht)
    this.addBox(scene, this.MAT.lampGlow, w * .5, .06, .4, cx, h - .1, cz, { castShadow: false });

    this._excl.push({ minX: cx - w / 2 - 3, maxX: cx + w / 2 + 3, minZ: cz - d / 2 - 3, maxZ: cz + d / 2 + 3 });
    const kinds = ["weapon", "ammo", "health"];
    this.pickupSpots.push({ x: cx - w * .3, z: cz + d * .25, type: kinds[this.buildings.length % 3] });
  },

  /* ---------- Zweistöckiges Haus (OG begehbar: Treppe, Deckenöffnung,
     Geländer, Balkon mit Schießscharte) ---------- */
  buildHouse2(scene, cx, cz, w, d, opts) {
    opts = opts || {};
    const t = .3, h1 = 3.0, slabT = .25;
    const lvl2 = h1 + slabT;          // Obergeschoss-Boden 3.25 m
    const h2 = 3.0;                   // OG-Wandhöhe
    const wallMat = opts.wallMat || this.MAT.plaster;
    const faceN = opts.face === "N";
    const hasBalcony = opts.balcony !== false;

    this._addFlatCircle(cx, cz, Math.max(w, d) * .75 + 4);
    this.buildings.push({ cx, cz, w, d, face: opts.face || "S" });
    this.minimapRects.push({ x: cx, z: cz, w, d, c: "#8fa8c0" });

    /* ----- Treppe: gerade, entlang der Ost-Innenwand, steigt von Süden nach Norden ---- */
    const steps = 13, rise = lvl2 / steps;      // ~0.25 m – mit Ankle-Skip begehbar
    const stW = 1.35, stD = .34;
    const stX0 = cx + w / 2 - t - .15 - stW;    // Westkante der Treppe
    const stZ1 = cz + d / 2 - t - 2.0;          // erste Stufe (Südende); lässt Anlauffläche frei
    for (let i = 0; i < steps; i++) {
      const top = (i + 1) * rise;
      this.addBox(scene, this.MAT.woodDark, stW, top, stD,
        stX0 + stW / 2, top / 2, stZ1 - i * stD, { collide: true, blocker: true, shootTarget: true });
    }

    /* ----- Decke (OG-Boden) mit Öffnung über der Treppe ---- */
    const holeX0 = stX0 - .15, holeX1 = cx + w / 2 - t + .05;
    const holeZ0 = stZ1 - steps * stD - .45, holeZ1 = stZ1 + .4;
    const slabY = lvl2 - slabT / 2;
    // P1: Westteil über volle Tiefe
    this.addBox(scene, this.MAT.floorWood, holeX0 - (cx - w / 2), slabT, d,
      (cx - w / 2 + holeX0) / 2, slabY, cz, { collide: true, blocker: true, shootTarget: true });
    // P2: Nordstreifen über der Öffnung
    this.addBox(scene, this.MAT.floorWood, holeX1 - holeX0, slabT, holeZ0 - (cz - d / 2),
      (holeX0 + holeX1) / 2, slabY, (cz - d / 2 + holeZ0) / 2, { collide: true, blocker: true, shootTarget: true });
    // P3: Südstreifen
    this.addBox(scene, this.MAT.floorWood, holeX1 - holeX0, slabT, cz + d / 2 - holeZ1,
      (holeX0 + holeX1) / 2, slabY, (holeZ1 + cz + d / 2) / 2, { collide: true, blocker: true, shootTarget: true });
    // Geländer an der Westkante der Deckenöffnung (Schutz vor Sturz in den Schacht)
    this.addBox(scene, this.MAT.woodDark, .12, 1.05, holeZ1 - holeZ0,
      holeX0 - .06, lvl2 + .525, (holeZ0 + holeZ1) / 2, { collide: true, blocker: true, shootTarget: true });

    /* ----- Wände: Erdgeschoss (baseY=0) und Obergeschoss (baseY=lvl2) ---- */
    const frontOps = [{ c: w * .5, w: 1.6, b: 0, top: 2.3 }];
    if (w >= 9) frontOps.push({ c: w * .75, w: 1.4, b: 1.0, top: 2.3 });
    const backOps = w >= 8
      ? [{ c: w * .3, w: 1.5, b: 1.0, top: 2.3 }, { c: w * .7, w: 1.5, b: 1.0, top: 2.3 }]
      : [{ c: w * .5, w: 1.4, b: 1.0, top: 2.3 }];
    const sideOps = [{ c: d / 2, w: 1.4, b: 1.0, top: 2.3 }];

    // OG-Frontwand: Balkontür (mittig) + Fenster (offene Öffnungen → Schuss/Sicht frei)
    const ogFrontOps = hasBalcony
      ? [{ c: w * .5, w: 1.5, b: 0, top: 2.2 }, { c: w * .8, w: 1.4, b: .9, top: 2.3 }]
      : backOps;

    const wallS = faceN ? backOps : frontOps;
    const wallN = faceN ? frontOps : backOps;
    // Extend ground-floor walls through the slab depth so its recessed edge
    // cannot leave a horizontal sightline at the floor transition.
    this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, lvl2, t, wallMat, wallS, {});
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, lvl2, t, wallMat, wallN, {});
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, lvl2, t, wallMat, sideOps, {});
    this.buildWallRun(scene, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, lvl2, t, wallMat, sideOps, {});

    const ogS = faceN ? backOps : ogFrontOps;
    const ogN = faceN ? ogFrontOps : backOps;
    this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, h2, t, wallMat, ogS, { baseY: lvl2 });
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, h2, t, wallMat, ogN, { baseY: lvl2 });
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, h2, t, wallMat,
      [{ c: d * .35, w: 1.4, b: .9, top: 2.2 }, { c: d * .7, w: 1.4, b: .9, top: 2.2 }], { baseY: lvl2 });
    this.buildWallRun(scene, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, h2, t, wallMat,
      [{ c: d * .35, w: 1.4, b: .9, top: 2.2 }, { c: d * .7, w: 1.4, b: .9, top: 2.2 }], { baseY: lvl2 });

    // OG-Innenwand mit Türdurchgang (unterbricht nicht den Treppenraum im Osten)
    const partLen = holeX0 - (cx - w / 2 + t);
    this.buildWallRun(scene, cx - w / 2 + t, cz - d * .05, holeX0, cz - d * .05,
      h2, .18, wallMat, [{ c: partLen * .4, w: 1.3, b: 0, top: 2.1 }], { baseY: lvl2 });

    /* ----- Balkon (Plattform + Brüstung als Collider; Tür im OG) ---- */
    if (hasBalcony) {
      const bw = Math.min(4.2, w * .6);
      const doorWX = cx;                                   // Balkontür ist mittig in der Fassade
      const fz = faceN ? -1 : 1;
      const balcZ = cz + fz * (d / 2 + .85);
      this.addBox(scene, this.MAT.concrete, bw, .22, 1.7, doorWX, lvl2 - .11, balcZ,
        { collide: true, blocker: true, shootTarget: true });
      // Brüstung: drei Seiten (vorne + links/rechts), offen zur Hauswand
      const outZ = balcZ + fz * (.85 - .06);
      this.addBox(scene, wallMat, bw, 1.0, .12, doorWX, lvl2 + .5, outZ,
        { collide: true, blocker: true, shootTarget: true });
      this.addBox(scene, wallMat, .12, 1.0, 1.7, doorWX - bw / 2 + .06, lvl2 + .5, balcZ,
        { collide: true, blocker: true, shootTarget: true });
      this.addBox(scene, wallMat, .12, 1.0, 1.7, doorWX + bw / 2 - .06, lvl2 + .5, balcZ,
        { collide: true, blocker: true, shootTarget: true });
    }

    /* ----- Sockel, Boden, flaches Dach mit Attika ---- */
    this.addBox(scene, this.MAT.concrete, w + .5, 1.4, d + .5, cx, -.5, cz, { castShadow: false });
    this.addBox(scene, opts.floorMat || this.MAT.floorWood, w - .1, .06, d - .1, cx, .03, cz, { castShadow: false });
    const roofY = lvl2 + h2;
    this.addBox(scene, this.MAT.roofGrey, w + .7, .3, d + .7, cx, roofY + .15, cz,
      { blocker: true, shootTarget: true });
    for (const [px, pz, pw, pd] of [
      [cx, cz - d / 2 - .28, w + .7, .14], [cx, cz + d / 2 + .28, w + .7, .14],
      [cx - w / 2 - .28, cz, .14, d + .7], [cx + w / 2 + .28, cz, .14, d + .7]]) {
      this.addBox(scene, wallMat, pw, .5, pd, px, roofY + .55, pz, { blocker: true, shootTarget: true });
    }
    if (opts.chimney) {
      this.addBox(scene, this.MAT.brick, .7, 1.4, .7, cx - w * .25, roofY + 1.0, cz - d * .2, {});
    }

    /* ----- Einrichtung (alles geerdet): EG Theke + Regal, OG Bett + Regal.
       Der Treppenraum im Osten bleibt frei; nichts steht in Türdurchgängen. ---- */
    const innerX2 = w / 2 - t;
    // EG: Theke im vorderen Bereich, Regal an der Westwand
    this.addCounter(scene, cx - w * .18, cz + d * (faceN ? -.3 : .3), 0, 2.2, .7, .95);
    this.addShelfUnit(scene, cx - innerX2 + .25, cz - d * .15, 0, 1.6, 1.9, .4, Math.PI / 2);
    // OG: Bett mit Kopfteil an der Westwand (Süd-/Nordseite je nach Facade),
    // Regal an der Innenwand – beides westlich der Treppenöffnung
    const ogBz = cz + d * (faceN ? -.3 : .3);
    this.addBed(scene, cx - innerX2 + .75, ogBz, lvl2, "z", faceN ? 1 : -1);
    this.addShelfUnit(scene, holeX0 - 1.1, cz - d * .05 + (faceN ? -.9 : .9), lvl2, 1.4, 1.8, .35, faceN ? Math.PI : 0);

    // Deckenleuchten pro Etage (emissiv; Punktlicht nur wenn opts.light)
    this.addBox(scene, this.MAT.lampGlow, .5, .08, .5, cx - w * .15, h1 - .12, cz + d * .15, { castShadow: false });
    this.addBox(scene, this.MAT.lampGlow, .5, .08, .5, cx - w * .15, lvl2 + h2 - .12, cz + d * .15, { castShadow: false });
    if (opts.light) {
      const light = new THREE.PointLight(0xffd9a0, .7, 18, 1.6);
      light.position.set(cx, lvl2 + h2 - .4, cz);
      scene.add(light);
    }

    this._excl.push({ minX: cx - w / 2 - 3, maxX: cx + w / 2 + 3, minZ: cz - d / 2 - 3, maxZ: cz + d / 2 + 3 });
    const kinds = ["weapon", "ammo", "health"];
    this.pickupSpots.push({ x: cx + w * .25, z: cz - d * .15, type: kinds[this.buildings.length % 3] });
    // Treppen-Referenz für Tests (Hinauflaufen bis lvl2)
    this.house2List.push({ cx, cz, w, d, face: opts.face || "S", stX: stX0 + stW / 2, stZ1, lvl2 });
  },

  /* ---------- Treppenhauskern eines Turms (Südostecke) ----------
     Der Kern ist ein eigener, ummauerter Schacht an der Ostwand: Flucht A
     (Westband, steigt nach Norden) → Podest (volle Kernbreite, +floorH/2) →
     Flucht B (Ostband, steigt nach Süden). Südlich der Treppen liegt auf jeder
     Etage ein Vorraum mit Tür nach Westen in die Etagenräume. */
  _towerCore(cx, cz, w, d, t) {
    const steps = 7, stW = 1.35, stD = .34, coreW = 3.9;
    const x1 = cx + w / 2 - t, x0 = x1 - coreW;            // Kern-Innenkanten (x)
    const innerS = cz + d / 2 - t, innerN = cz - d / 2 + t, innerW = cx - w / 2 + t;
    const stXA = x0 + .15, stXB = x1 - .15 - stW;          // Westkanten der Fluchten
    const zA0 = innerS - 2.3;                              // Fußende Flucht A (Stufenmitte)
    const zL0 = zA0 - steps * stD;                         // Nordkante Lauf A / Südkante Podest
    const holeZ0 = zL0 - 1.15, holeZ1 = zA0 - .05;         // Deckenöffnung (nur im Kern)
    const wallZ = holeZ0 - t / 2;                          // Nordwand Kern = Trennwand der Etage
    const doorZ = innerS - 1.15;                           // Kerntür (Mitte, z) im Vorraum
    return { steps, stW, stD, coreW, x0, x1, innerS, innerN, innerW, stXA, stXB, zA0, zL0, holeZ0, holeZ1, wallZ, doorZ };
  },

  /* ---------- Wendeltreppe eines Etagenwechsels (für buildTower) ----------
     Schmale Trittplatten: So bleibt unter der gestapelten Treppe der nächsten
     Etage genug Kopffreiheit. */
  _towerStairs(scene, cx, cz, w, d, t, floorH, slabT, by) {
    const C = this._towerCore(cx, cz, w, d, t);
    const steps = C.steps, rise = floorH / (steps * 2);   // ~0.21 m – begehbar
    const stW = C.stW, stD = C.stD;
    const o = { collide: true, blocker: true, shootTarget: true };
    // Flucht A: Trittplatten steigen nach Norden (-z), von by auf by+floorH/2
    for (let j = 0; j < steps; j++) {
      this.addBox(scene, this.MAT.concrete, stW, .14, stD, C.stXA + stW / 2, by + (j + 1) * rise - .07, C.zA0 - j * stD, o);
    }
    // Podest: volle Kernbreite, Oberkante = by + floorH/2
    this.addBox(scene, this.MAT.concrete, C.coreW, slabT, .95, (C.x0 + C.x1) / 2, by + floorH / 2 - slabT / 2, C.zL0 - .475, o);
    // Flucht B: Trittplatten steigen nach Süden (+z), von by+floorH/2 auf by+floorH
    for (let j = 0; j < steps; j++) {
      this.addBox(scene, this.MAT.concrete, stW, .14, stD,
        C.stXB + stW / 2, by + floorH / 2 + (j + 1) * rise - .07, C.zL0 + stD / 2 + j * stD, o);
    }
  },

  /* ---------- Wolkenkratzer mit begehbarem Treppenhaus ----------
     Mehrere Etagen (floorH je 3 m); zwischen jeder Etage eine Wendeltreppe
     (_towerStairs). Die Decken haben über beiden Fluchten + Landing einen
     offenen Schacht → volle Kopffreiheit; Fenster sind offene Öffnungen
     (Sicht/Schuss frei). Dach mit Attika. */
  buildTower(scene, cx, cz, w, d, opts) {
    opts = opts || {};
    const floors = Math.max(2, opts.floors || 4);
    const t = .3, floorH = 3.0, slabT = .25;
    const wallMat = opts.wallMat || this.MAT.plaster2;
    const faceN = opts.face === "N";

    this._addFlatCircle(cx, cz, Math.max(w, d) * .75 + 4);
    this.buildings.push({ cx, cz, w, d, face: opts.face || "S" });
    this.minimapRects.push({ x: cx, z: cz, w, d, c: "#6e7887" });

    /* ----- Treppenhaus: ummauerter Kern in der Südostecke (siehe _towerCore).
       Etage = zwei Räume: Südraum (mit Kerntür) und Nordraum (über Tür in der
       Trennwand), beide auf jeder Etage vom Treppenhaus aus erreichbar. */
    const C = this._towerCore(cx, cz, w, d, t);
    const { stW, stXA, stXB, zA0, innerS, innerN, innerW, x0, x1, holeZ0, holeZ1, wallZ, doorZ } = C;
    const roomDoorX = (innerW + x0) / 2 - 1.2;                      // Tür in der Trennwand (Westteil)

    // Fenster grobmaschig entlang einer Wandlänge (Performance: wenige
    // Öffnungen → weniger Segmente/Rahmen pro Turm)
    const winOps = (len) => {
      const n = Math.max(2, Math.round(len / 5));
      const ops = [];
      for (let i = 0; i < n; i++) {
        ops.push({ c: (i + .5) * len / n, w: Math.min(1.8, len / n - 1.4), b: .9, top: 2.3 });
      }
      return ops;
    };

    /* ----- Wände pro Etage (baseY = Etagenhöhe) ---- */
    for (let f = 0; f < floors; f++) {
      const by = f * floorH;
      // Frontwand: EG hat die Tür, Obergeschosse Fenster
      const frontOps = f === 0
        ? [{ c: w * .5, w: 1.8, b: 0, top: 2.4 }]
        : winOps(w);
      const backOps = winOps(w);
      const sideOps = winOps(d);
      if (!faceN) {
        this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, floorH, t, wallMat, frontOps, { baseY: by });
        this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, floorH, t, wallMat, backOps, { baseY: by });
      } else {
        this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, floorH, t, wallMat, backOps, { baseY: by });
        this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, floorH, t, wallMat, frontOps, { baseY: by });
      }
      // Seitenwände über volle Tiefe → Ecken ohne Lücken
      this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, floorH, t, wallMat, sideOps, { baseY: by });
      this.buildWallRun(scene, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, floorH, t, wallMat, sideOps, { baseY: by });

      // Glasfassade: dunkle Banden zwischen den Fensteröffnungen (nur Deko –
      // die offenen Fenster bleiben schuss-/sichtfrei wie bisher)
      if (opts.glass && f > 0) {
        const gy = by + .35;
        this.addBox(scene, this.MAT.glass, w - .2, .7, t * .5, cx, gy, cz + d / 2 + .08, { castShadow: false });
        this.addBox(scene, this.MAT.glass, w - .2, .7, t * .5, cx, gy, cz - d / 2 - .08, { castShadow: false });
        this.addBox(scene, this.MAT.glass, t * .5, .7, d - .2, cx - w / 2 - .08, gy, cz, { castShadow: false });
        this.addBox(scene, this.MAT.glass, t * .5, .7, d - .2, cx + w / 2 + .08, gy, cz, { castShadow: false });
      }

      // Wendeltreppe zur nächsten Etage (außer über der obersten)
      if (f < floors - 1) this._towerStairs(scene, cx, cz, w, d, t, floorH, slabT, by);

      // Treppenhauswände: Nordwand des Kerns läuft als Trennwand der Etage
      // von Westwand bis Ostwand durch (Tür zum Nordraum im Westteil);
      // Westwand des Kerns mit Tür vom Vorraum in den Südraum.
      const dw = 1.3;
      this.buildWallRun(scene, innerW, wallZ, x1, wallZ, floorH, t * .7, this.MAT.plaster,
        [{ c: roomDoorX - innerW, w: dw, b: 0, top: 2.3 }], { baseY: by });
      this.buildWallRun(scene, x0 - t * .35, wallZ, x0 - t * .35, innerS, floorH, t * .7, this.MAT.plaster,
        [{ c: doorZ - wallZ, w: 1.4, b: 0, top: 2.3 }], { baseY: by });

      // Einrichtung: EG Büro (Theke+Regal), Obergeschosse abwechselnd Schreibtisch
      if (f === 0) {
        this.addCounter(scene, cx - w * .15, cz + d * (faceN ? -.3 : .3), by, Math.min(2.4, w * .3), .7, .95);
        this.addShelfUnit(scene, cx - w / 2 + t + .25, cz - d * .1, by, 1.6, 1.9, .4, Math.PI / 2);
      } else if (f % 2 === 1) {
        // Schreibtisch im Nordstreifen der Decke (der Schacht ist offen –
        // mittig wäre er über dem Treppenraum)
        this.addTable(scene, cx - w * .2, cz - d * .3, by, 1.5, .8);
        this.addChair(scene, cx - w * .2, cz - d * .3 + .75, by, 0, 1);
      }
    }

    /* ----- Decken (Etagenböden 1..floors-1): ganze Etage begehbar, offen ist
       nur der Schacht im Treppenhauskern über beiden Fluchten + Podest. ---- */
    const SO = { collide: true, blocker: true, shootTarget: true };
    const slabParts = (y, ext) => {
      const wx0 = innerW - ext, n0 = innerN - ext, s1 = innerS + ext, e1 = x1 + ext;
      this.addBox(scene, this.MAT.concrete, x0 - wx0, slabT, s1 - n0, (wx0 + x0) / 2, y, (n0 + s1) / 2, SO);        // Westteil (Räume)
      this.addBox(scene, this.MAT.concrete, e1 - x0, slabT, s1 - holeZ1, (x0 + e1) / 2, y, (holeZ1 + s1) / 2, SO);  // Vorraum im Kern
      this.addBox(scene, this.MAT.concrete, e1 - x0, slabT, holeZ0 - n0, (x0 + e1) / 2, y, (n0 + holeZ0) / 2, SO);  // Nordraum-Ostteil
    };
    const railMid = (y) => this.addBox(scene, this.MAT.metalDark, stXB - .25 - (stXA + stW + .25), 1.05, .12,
      (stXA + stW + .25 + stXB - .25) / 2, y + .525, holeZ1 + .06, SO);
    for (let lvl = 1; lvl < floors; lvl++) {
      slabParts(lvl * floorH - slabT / 2, 0);
      // Geländer Vorraum-Kante nur MITTEN zwischen den Fluchten
      // (Westkante = Abgang Flucht A, Ostkante = Ankunft Flucht B → frei)
      railMid(lvl * floorH);
    }

    /* ----- Dach mit Attika ---- */
    const roofY = floors * floorH;
    if (opts.roofAccess) {
      // Dach mit Schacht-Öffnung + letzte Wendeltreppe bis aufs Dach
      // (Platten wie bei den Decken, nur mit .35-Überstand bis zur Attika)
      const rx0 = cx - w / 2 - .35, rx1 = cx + w / 2 + .35;
      const rz0 = cz - d / 2 - .35, rz1 = cz + d / 2 + .35;
      this.addBox(scene, this.MAT.roofGrey, x0 - rx0, .3, rz1 - rz0, (rx0 + x0) / 2, roofY + .15, cz, SO);
      this.addBox(scene, this.MAT.roofGrey, rx1 - x0, .3, rz1 - holeZ1, (x0 + rx1) / 2, roofY + .15, (holeZ1 + rz1) / 2, SO);
      this.addBox(scene, this.MAT.roofGrey, rx1 - x0, .3, holeZ0 - rz0, (x0 + rx1) / 2, roofY + .15, (rz0 + holeZ0) / 2, SO);
      // Absturzsicherung um die Dachluke (Nord- + Westkante, Mitte Süd)
      this.addBox(scene, this.MAT.metalDark, x1 - x0, 1.05, .12, (x0 + x1) / 2, roofY + .3 + .525, holeZ0 - .06, SO);
      this.addBox(scene, this.MAT.metalDark, .12, 1.05, holeZ1 - holeZ0, x0 - .06, roofY + .3 + .525, (holeZ0 + holeZ1) / 2, SO);
      railMid(roofY + .3);
      // Letzte Wendeltreppe: von der obersten Etage aufs Dach
      this._towerStairs(scene, cx, cz, w, d, t, floorH, slabT, (floors - 1) * floorH);
    } else {
      this.addBox(scene, this.MAT.roofGrey, w + .7, .3, d + .7, cx, roofY + .15, cz,
        { blocker: true, shootTarget: true });
    }
    for (const [px, pz, pw, pd] of [
      [cx, cz - d / 2 - .28, w + .7, .14], [cx, cz + d / 2 + .28, w + .7, .14],
      [cx - w / 2 - .28, cz, .14, d + .7], [cx + w / 2 + .28, cz, .14, d + .7]]) {
      this.addBox(scene, wallMat, pw, .6, pd, px, roofY + .6, pz, { blocker: true, shootTarget: true });
    }

    /* ----- Dachausstattung (begehbar über das Treppenhaus) ---- */
    if (opts.roofGear) {
      // Klimaanlagen an der Nordwest-Ecke
      for (const [ax, az] of [[cx - w * .28, cz - d * .28], [cx - w * .05, cz - d * .3]]) {
        this.addBox(scene, this.MAT.metalDark, 1.7, 1.1, 1.3, ax, roofY + .85, az,
          { collide: true, blocker: true, shootTarget: true });
        const fan = new THREE.Mesh(this.cyl(.45, .18, 10), this.MAT.metal);
        fan.position.set(ax, roofY + 1.5, az); scene.add(fan);
      }
      // Wassertank auf Beinen an der Südostecke
      const wx = cx + w * .3, wz = cz + d * .28;
      for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
        this.addBox(scene, this.MAT.metalDark, .14, .9, .14, wx + sx * .7, roofY + .75, wz + sz * .7, {});
      }
      const tank = new THREE.Mesh(this.cyl(1.0, 1.5, 12), this.MAT.metal);
      tank.position.set(wx, roofY + 1.95, wz); tank.castShadow = true; scene.add(tank);
      this.blockers.push(tank); this.shootTargets.push(tank);
      this.colliders.push({ minX: wx - 1.05, maxX: wx + 1.05, minZ: wz - 1.05, maxZ: wz + 1.05, minY: roofY + 1.2, maxY: roofY + 2.7 });
    }
    if (opts.helipad) {
      // Landeplatz: dunkle Scheibe + weißes H – mittig auf dem Dach
      this._helipads.push({ x: cx - w * .15, z: cz, y: roofY });
      const pad = new THREE.Mesh(this.cyl(4.2, .08, 26), M(0x2f3338));
      pad.position.set(cx - w * .15, roofY + .34, cz); scene.add(pad);
      this.shootTargets.push(pad);
      const hy = roofY + .4;
      this.addBox(scene, this.MAT.whiteMark, .45, .04, 3.2, cx - w * .15 - .95, hy, cz, { castShadow: false });
      this.addBox(scene, this.MAT.whiteMark, .45, .04, 3.2, cx - w * .15 + .95, hy, cz, { castShadow: false });
      this.addBox(scene, this.MAT.whiteMark, 1.9, .04, .45, cx - w * .15, hy, cz, { castShadow: false });
    }

    // Sockel + Estrich EG
    this.addBox(scene, this.MAT.concrete, w + .5, 1.4, d + .5, cx, -.5, cz, { castShadow: false });
    this.addBox(scene, this.MAT.floorWood, w - .1, .06, d - .1, cx, .03, cz, { castShadow: false });

    // Deckenleuchten pro Etage (emissiv; Punktlicht nur wenn opts.light)
    for (let f = 0; f < floors; f++) {
      this.addBox(scene, this.MAT.lampGlow, .6, .07, .6,
        cx - w * .15, f * floorH + floorH - .12, cz + d * .1, { castShadow: false });
    }
    if (opts.light) {
      const light = new THREE.PointLight(0xffd9a0, .7, 20, 1.6);
      light.position.set(cx, floorH - .4, cz);
      scene.add(light);
    }

    this._excl.push({ minX: cx - w / 2 - 3, maxX: cx + w / 2 + 3, minZ: cz - d / 2 - 3, maxZ: cz + d / 2 + 3 });
    const kinds = ["weapon", "ammo", "health"];
    this.pickupSpots.push({ x: cx + w * .25, z: cz - d * .15, type: kinds[this.buildings.length % 3] });

    // Treppen-Referenz für Tests (Fußende Flucht A der ersten Wendeltreppe)
    this.house2List.push({ cx, cz, w, d, face: opts.face || "S", stX: stXA + stW / 2, stZ1: zA0, lvl2: floorH,
                           xB: stXB + stW / 2, coreX0: x0, doorZ, wallZ, roomDoorX });
  },

  /* ---------- Props: parkende Autos & Roller ---------- */
  addCar(scene, x, z, alongX, colorHex) {
    const h = this.heightAt(x, z);
    const L = 4.3, W = 1.85;
    const bw = alongX ? L : W, bd = alongX ? W : L;
    const mat = M(colorHex === undefined ? Util.pick([0x8a2f2f, 0x2f4a6b, 0x5c636e, 0x7a6a4f, 0x3d5c40, 0x9aa0a6]) : colorHex);
    this.addBox(scene, mat, bw, .68, bd, x, h + .62, z, { collide: true, blocker: true, shootTarget: true });   // Karosserie
    const cabL = alongX ? L * .5 : W * .9, cabD = alongX ? W * .88 : L * .5;
    this.addBox(scene, M(0x2a3138), cabL, .55, cabD, x + (alongX ? -.2 : 0), h + 1.22, z + (alongX ? 0 : -.2),   // Kabine/glas
      { blocker: true, shootTarget: true });
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {   // Räder
      const wx = x + (alongX ? sx * L * .32 : sx * W * .42);
      const wz = z + (alongX ? sz * W * .42 : sz * L * .32);
      this.addBox(scene, M(0x1c1e22), alongX ? .62 : .3, .5, alongX ? .3 : .62, wx, h + .28, wz, { castShadow: false });
    }
  },

  addMoped(scene, x, z, alongX) {
    const h = this.heightAt(x, z);
    const bw = alongX ? 1.9 : .65, bd = alongX ? .65 : 1.9;
    this.addBox(scene, M(Util.pick([0x6b3d2f, 0x374a5c, 0x4a5c37])), bw, .62, bd, x, h + .68, z,
      { collide: true, blocker: true, shootTarget: true });
    this.addBox(scene, this.MAT.metalDark, alongX ? .12 : .5, .5, alongX ? .5 : .12,
      x + (alongX ? .7 : 0), h + 1.15, z + (alongX ? 0 : .7), { castShadow: false });   // Lenker
  },

  /* ---------- Props ---------- */
  addCrate(scene, x, z, s, y) {
    s = s || Util.rand(.9, 1.4);
    const h = this.heightAt(x, z);
    this.addBox(scene, Math.random() < .5 ? this.MAT.wood : this.MAT.woodDark, s, s, s, x, (y || 0) + s / 2 + h, z, { collide: true, shootTarget: true });
    if (!y && Math.random() < .35) this.addCrate(scene, x + Util.rand(-.15, .15), z + Util.rand(-.15, .15), s * .7, s);
  },

  addBarrel(scene, x, z) {
    const mats = [this.MAT.containerR, this.MAT.metalDark, this.MAT.containerG];
    const m = new THREE.Mesh(this.cyl(.45, 1.15, 12), Util.pick(mats));
    m.position.set(x, .575 + this.heightAt(x, z), z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    this.colliders.push({ minX: x - .48, maxX: x + .48, minZ: z - .48, maxZ: z + .48 });
    this.shootTargets.push(m);
  },

  addRock(scene, x, z, s) {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const m = new THREE.Mesh(geo, this.MAT.rock);
    m.scale.set(s * Util.rand(.9, 1.4), s * Util.rand(.6, .95), s * Util.rand(.9, 1.3));
    m.rotation.y = Math.random() * Math.PI;
    m.position.set(x, s * .35 + this.heightAt(x, z), z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    this.colliders.push({ minX: x - s * .8, maxX: x + s * .8, minZ: z - s * .7, maxZ: z + s * .7 });
    this.blockers.push(m);
    this.shootTargets.push(m);
  },

  addTree(scene, x, z, s) {
    this.treeSpots.push({ x, z });
    s = s || Util.rand(.9, 1.5);
    const h = this.heightAt(x, z);
    const trunk = new THREE.Mesh(this.cyl(.2 * s, 2.6 * s, 7), this.MAT.trunk);
    trunk.position.set(x, 1.3 * s + h, z);
    trunk.castShadow = true;
    scene.add(trunk);
    this.blockers.push(trunk);
    this.shootTargets.push(trunk);

    if (Math.random() < .5) {   // Kiefer: zwei Stapelkegel
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.3 * s, 2.4 * s, 7), this.MAT.pine);
      c1.position.set(x, 3.2 * s + h, z); c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(.95 * s, 1.9 * s, 7), this.MAT.pine);
      c2.position.set(x, 4.6 * s + h, z); c2.castShadow = true;
      scene.add(c1, c2);
      this.blockers.push(c1, c2);
    } else {                    // Laubbaum: zwei Kugeln
      const f1 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.35 * s, 1), Math.random() < .5 ? this.MAT.foliage : this.MAT.foliage2);
      f1.position.set(x, 3.4 * s + h, z); f1.castShadow = true;
      const f2 = new THREE.Mesh(new THREE.IcosahedronGeometry(.9 * s, 1), this.MAT.foliage);
      f2.position.set(x + .5 * s, 4.2 * s + h, z - .3 * s); f2.castShadow = true;
      scene.add(f1, f2);
      this.blockers.push(f1, f2);
    }
    this.colliders.push({ minX: x - .35, maxX: x + .35, minZ: z - .35, maxZ: z + .35 });
  },

  addFence(scene, x1, z1, x2, z2) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    // Zaun-Korridor ebnen, damit Latten nicht ein-/durchgehen
    this._addFlatRect(Math.min(x1, x2) - 3, Math.max(x1, x2) + 3,
                      Math.min(z1, z2) - 3, Math.max(z1, z2) + 3);
    const n = Math.max(2, Math.round(len / 3));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const px = x1 + dx * t, pz = z1 + dz * t;
      this.addBox(scene, this.MAT.woodDark, .14, 1.15, .14, px, .575 + this.heightAt(px, pz), pz,
        { castShadow: false, blocker: true, shootTarget: true });
    }
    const alongX = Math.abs(dx) >= Math.abs(dz);
    for (const ry of [.5, .92]) {
      this.addBox(scene, this.MAT.wood, alongX ? len : .08, .1, alongX ? .08 : len,
        x1 + dx / 2, ry + this.heightAt(x1 + dx / 2, z1 + dz / 2), z1 + dz / 2,
        { castShadow: false, blocker: true, shootTarget: true });
    }
    // Kollision als eine dünne AABB entlang der Zaunlinie
    const minX = Math.min(x1, x2) - .15, maxX = Math.max(x1, x2) + .15;
    const minZ = Math.min(z1, z2) - .15, maxZ = Math.max(z1, z2) + .15;
    this.colliders.push({ minX, maxX, minZ, maxZ, minY: 0, maxY: 1.2 });
  },

  addLamp(scene, x, z) {
    const h = this.heightAt(x, z);
    const pole = new THREE.Mesh(this.cyl(.09, 5.2, 8), this.MAT.metalDark);
    pole.position.set(x, 2.6 + h, z);
    pole.castShadow = true;
    scene.add(pole);
    this.colliders.push({ minX: x - .2, maxX: x + .2, minZ: z - .2, maxZ: z + .2 });
    this.addBox(scene, this.MAT.metalDark, 1.1, .1, .1, x + .5, 5.1 + h, z, { castShadow: false });
    this.addBox(scene, this.MAT.lampGlow, .5, .16, .3, x + 1, 4.98 + h, z, { castShadow: false });
  },

  /* ---------- Neue Props: Stadtmobiliar, Deko & Naturvarianten ---------- */

  // Bank (rotierbar); Collider = AABB der gedrehten Eckpunkte
  addBench(scene, x, z, rotY) {
    rotY = rotY || 0;
    const h = this.heightAt(x, z);
    const g = new THREE.Group();
    const seat = new THREE.Mesh(this.UNIT_BOX, this.MAT.woodDark);
    seat.scale.set(1.8, .09, .5); seat.position.y = .46; g.add(seat);
    const back = new THREE.Mesh(this.UNIT_BOX, this.MAT.woodDark);
    back.scale.set(1.8, .5, .08); back.position.set(0, .78, -.23); g.add(back);
    for (const sx of [-.72, .72]) {
      const leg = new THREE.Mesh(this.UNIT_BOX, this.MAT.metalDark);
      leg.scale.set(.1, .46, .5); leg.position.set(sx, .23, 0); g.add(leg);
    }
    g.traverse(o => { o.castShadow = o.receiveShadow = true; });
    g.position.set(x, h, z); g.rotation.y = rotY; scene.add(g);
    const c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY));
    const ex = (1.8 * c + .5 * s) / 2, ez = (1.8 * s + .5 * c) / 2;
    this.colliders.push({ minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez });
  },

  addBin(scene, x, z) {
    const h = this.heightAt(x, z);
    const m = new THREE.Mesh(this.cyl(.32, .8, 10), this.MAT.metalDark);
    m.position.set(x, .4 + h, z); m.castShadow = m.receiveShadow = true; scene.add(m);
    this.colliders.push({ minX: x - .35, maxX: x + .35, minZ: z - .35, maxZ: z + .35 });
  },

  // Bushaltestelle: Pfosten + Dach + Glasscheibe (blockt Schüsse/Sicht)
  addBusStop(scene, x, z) {
    const h = this.heightAt(x, z);
    for (const sx of [-1.5, 1.5]) {
      this.addBox(scene, this.MAT.metalDark, .12, 2.5, .12, x + sx, 1.25 + h, z - .7, { collide: true });
    }
    this.addBox(scene, this.MAT.metalDark, 3.4, .12, 1.7, x, 2.56 + h, z, {});            // Dach
    this.addBox(scene, this.MAT.glass, 3.0, 1.8, .07, x, 1.35 + h, z - .7,               // Rückwandglas
      { blocker: true, shootTarget: true });
    this.addBench(scene, x, z + .2, 0);
  },

  // Telefonzelle: geschlossener Kasten mit offener Front (+z)
  addPhoneBooth(scene, x, z) {
    const h = this.heightAt(x, z);
    this.addBox(scene, this.MAT.containerR, 1.2, .18, 1.2, x, 2.62 + h, z, {});           // Dach
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      this.addBox(scene, this.MAT.containerR, .1, 2.5, .1, x + sx * .53, 1.3 + h, z + sz * .53, {});
    }
    this.addBox(scene, this.MAT.glass, .96, 1.9, .06, x, 1.4 + h, z - .53, { blocker: true, shootTarget: true });
    this.addBox(scene, this.MAT.glass, .06, 1.9, .96, x - .53, 1.4 + h, z, { blocker: true, shootTarget: true });
    this.addBox(scene, this.MAT.glass, .06, 1.9, .96, x + .53, 1.4 + h, z, { blocker: true, shootTarget: true });
    this.colliders.push({ minX: x - .62, maxX: x + .62, minZ: z - .62, maxZ: z + .62 });
  },

  // Marktstand: Pfosten, Theke (Deckung), Streifenmarkise
  addMarketStall(scene, x, z, accentMat) {
    const h = this.heightAt(x, z);
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      this.addBox(scene, this.MAT.woodDark, .12, 2.35, .12, x + sx * 1.5, 1.17 + h, z + sz * 1.0, {});
    }
    this.addBox(scene, this.MAT.wood, 3.1, .95, .8, x, .475 + h, z + .6, { collide: true, shootTarget: true });
    const n = 6;
    for (let i = 0; i < n; i++) {
      this.addBox(scene, i % 2 ? this.MAT.whiteMark : accentMat,
        3.4 / n + .02, .07, 2.5,
        x - 1.7 + (i + .5) * 3.4 / n, 2.45 + h, z, { castShadow: false });
    }
  },

  // Brunnen: Steinrand aus Segmenten (je ein Collider), Wasser innen, Mitte mit Säule
  addFountain(scene, x, z, r) {
    const h = this.heightAt(x, z);
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sx = x + Math.cos(a) * r, sz = z + Math.sin(a) * r;
      this.addBox(scene, this.MAT.concrete, .55, .75, .55, sx, .375 + h, sz,
        { collide: true, blocker: true, shootTarget: true });
    }
    const water = new THREE.Mesh(this.cyl(r - .15, .06, 20), this.MAT.water);
    water.position.set(x, .58 + h, z);
    scene.add(water);
    this.addBox(scene, this.MAT.concrete, .4, 1.5, .4, x, .75 + h, z, { collide: true });   // Säule
    const bowl = new THREE.Mesh(this.cyl(.6, .22, 12), this.MAT.concrete);
    bowl.position.set(x, 1.55 + h, z); bowl.castShadow = true; scene.add(bowl);
    this._excl.push({ minX: x - r - 2, maxX: x + r + 2, minZ: z - r - 2, maxZ: z + r + 2 });
  },

  // Statue auf Sockel (Deckung)
  addStatue(scene, x, z) {
    const h = this.heightAt(x, z);
    this.addBox(scene, this.MAT.concrete, 1.5, 1.1, 1.5, x, .55 + h, z,
      { collide: true, blocker: true, shootTarget: true });
    const fig = M(0x8f9296);
    this.addBox(scene, fig, .55, 1.1, .4, x, 1.65 + h, z, { blocker: true, shootTarget: true });   // Körper
    this.addBox(scene, fig, .3, .32, .3, x, 2.36 + h, z, {});                                       // Kopf
    this.addBox(scene, fig, .18, .8, .18, x + .42, 1.75 + h, z, { castShadow: false });            // Arm
    this._excl.push({ minX: x - 2, maxX: x + 2, minZ: z - 2, maxZ: z + 2 });
  },

  // Kinderspielplatz: Schaukelgestell (Deckung) + Rutsche (Deko)
  addPlayground(scene, x, z) {
    const h = this.heightAt(x, z);
    for (const sx of [-1.6, 1.6]) {   // A-Rahmen: schräge Stützen + Querstrebe
      this.addBox(scene, this.MAT.containerO, .14, 2.5, .14, x + sx, 1.25 + h, z - .8, { collide: true });
      this.addBox(scene, this.MAT.containerO, .14, 2.5, .14, x + sx, 1.25 + h, z + .8, { collide: true });
    }
    this.addBox(scene, this.MAT.metalDark, 3.6, .14, .14, x, 2.5 + h, z, {});   // Traversse
    for (const sx of [-.8, .8]) {     // Schaukeln: Seile + Sitz (Deko)
      this.addBox(scene, this.MAT.metalDark, .05, 1.7, .05, x + sx - .25, 1.65 + h, z, { castShadow: false });
      this.addBox(scene, this.MAT.metalDark, .05, 1.7, .05, x + sx + .25, 1.65 + h, z, { castShadow: false });
      this.addBox(scene, this.MAT.woodDark, .6, .08, .3, x + sx, .8 + h, z, {});
    }
    // Rutsche: Podest + schräge Fläche (nur Deko, keine Kollision)
    this.addBox(scene, this.MAT.containerB, 1.0, 1.2, 1.0, x - 3.4, .6 + h, z, { collide: true });
    const slide = this.addBox(scene, this.MAT.metal, .9, .1, 2.6, x - 3.4, .75 + h, z + 1.7, {});
    slide.rotation.x = .5;
    this._excl.push({ minX: x - 5, maxX: x + 3, minZ: z - 3, maxZ: z + 4 });
  },

  // Wasserturm (Industrie): Beine + Tank auf Gestell
  addWaterTower(scene, x, z) {
    const h = this.heightAt(x, z);
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      this.addBox(scene, this.MAT.metalDark, .3, 6, .3, x + sx * 1.5, 3 + h, z + sz * 1.5, { collide: true });
    }
    const tank = new THREE.Mesh(this.cyl(2.2, 2.6, 14), this.MAT.metal);
    tank.position.set(x, 7.3 + h, z); tank.castShadow = tank.receiveShadow = true; scene.add(tank);
    this.blockers.push(tank); this.shootTargets.push(tank);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.3, 1.0, 14), this.MAT.metalDark);
    cap.position.set(x, 9.1 + h, z); cap.castShadow = true; scene.add(cap);
    this.colliders.push({ minX: x - 2.3, maxX: x + 2.3, minZ: z - 2.3, maxZ: z + 2.3, minY: 6, maxY: 8.7 });
    this._excl.push({ minX: x - 4, maxX: x + 4, minZ: z - 4, maxZ: z + 4 });
  },

  // Werbetafel auf zwei Pfosten (Deckung)
  addBillboard(scene, x, z, alongX) {
    const h = this.heightAt(x, z);
    const bw = alongX ? 5.0 : .3, bd = alongX ? .3 : 5.0;
    for (const s of [-1.8, 1.8]) {
      this.addBox(scene, this.MAT.metalDark, .22, 3.4, .22,
        x + (alongX ? s : 0), 1.7 + h, z + (alongX ? 0 : s), { collide: true });
    }
    const panel = M(Util.pick([0xc8b04a, 0x4a7fc8, 0xc85a4a]));
    this.addBox(scene, panel, bw, 2.2, bd, x, 4.3 + h, z,
      { collide: true, blocker: true, shootTarget: true });
    this._excl.push({ minX: x - 3.5, maxX: x + 3.5, minZ: z - 1.5, maxZ: z + 1.5 });
  },

  // Sandsackschanze (tiefe Deckung)
  addSandbags(scene, x, z, len, alongX) {
    const h = this.heightAt(x, z);
    const L = len || 3;
    for (let row = 0; row < 2; row++) {
      const n = Math.max(2, Math.round(L / .7));
      for (let i = 0; i < n - row; i++) {
        const off = (i + row * .5) * L / n - L / 2 + .3;
        this.addBox(scene, this.MAT.hay, alongX ? .68 : .5, .34, alongX ? .5 : .68,
          x + (alongX ? off : row * .1), .17 + row * .34 + h, z + (alongX ? row * .1 : off),
          { castShadow: false });
      }
    }
    const w = alongX ? L : 1.0, d = alongX ? 1.0 : L;
    this.colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: h, maxY: h + .7 });
    // Schuss-Deckung: unsichtbare Blocker-Box über der Chanze
    const blk = this.addBox(scene, this.MAT.hay, w, .02, d, x, h + .35, z, { castShadow: false });
    blk.visible = false;
    this.blockers.push(blk);
  },

  // Zebrastreifen (rein optisch, liegt auf der Straße)
  addCrosswalk(scene, x, z, alongX) {
    const h = this.heightAt(x, z) + .075;
    const n = 6;
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * 1.1;
      this.addBox(scene, this.MAT.whiteMark, alongX ? .55 : 7.5, .02, alongX ? 7.5 : .55,
        x + (alongX ? off : 0), h, z + (alongX ? 0 : off), { castShadow: false });
    }
  },

  // Ampel: Pfosten + Kopf mit drei Lampen
  addTrafficLight(scene, x, z) {
    const h = this.heightAt(x, z);
    this.addBox(scene, this.MAT.metalDark, .16, 3.4, .16, x, 1.7 + h, z, { collide: true });
    this.addBox(scene, this.MAT.metalDark, .42, 1.15, .35, x, 3.6 + h, z, {});
    const cols = [0xd84a3a, 0xd8b23a, 0x4ad86a];
    for (let i = 0; i < 3; i++) {
      this.addBox(scene, M(cols[i]), .2, .2, .06, x, 3.95 - i * .35 + h, z + .19, { castShadow: false });
    }
  },

  // Palme (Dschungel): gebogener Stamm + Wedelkrone
  addPalm(scene, x, z, s) {
    this.treeSpots.push({ x, z });
    s = s || Util.rand(.9, 1.4);
    const h = this.heightAt(x, z);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.16 * s, .3 * s, 5 * s, 7), this.MAT.trunk);
    trunk.position.set(x, 2.5 * s + h, z);
    trunk.rotation.z = Util.rand(-.12, .12);
    trunk.castShadow = true; scene.add(trunk);
    this.blockers.push(trunk); this.shootTargets.push(trunk);
    const topY = 5 * s + h;
    for (let i = 0; i < 6; i++) {   // Wedel: flache, nach außen zeigende Boxen
      const a = (i / 6) * Math.PI * 2 + Util.rand(-.2, .2);
      const frond = this.addBox(scene, this.MAT.foliage2, 2.4 * s, .07, .55 * s,
        x + Math.cos(a) * 1.1 * s, topY - .25 * s, z + Math.sin(a) * 1.1 * s, { castShadow: false });
      frond.rotation.y = -a;
      frond.rotation.z = Util.rand(.15, .4);
    }
    this.colliders.push({ minX: x - .35, maxX: x + .35, minZ: z - .35, maxZ: z + .35 });
  },

  // Tanne/Fichte (Alpen): drei Stapelkegel
  addFir(scene, x, z, s) {
    this.treeSpots.push({ x, z });
    s = s || Util.rand(.9, 1.6);
    const h = this.heightAt(x, z);
    const trunk = new THREE.Mesh(this.cyl(.18 * s, 1.6 * s, 7), this.MAT.trunk);
    trunk.position.set(x, .8 * s + h, z); trunk.castShadow = true; scene.add(trunk);
    this.blockers.push(trunk); this.shootTargets.push(trunk);
    let y = 1.2 * s;
    for (const [r, ch] of [[1.5, 2.2], [1.15, 1.9], [.8, 1.6]]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r * s, ch * s, 8), this.MAT.pine);
      cone.position.set(x, y + ch * s / 2 + h, z); cone.castShadow = true;
      scene.add(cone); this.blockers.push(cone);
      y += ch * s * .55;
    }
    this.colliders.push({ minX: x - .35, maxX: x + .35, minZ: z - .35, maxZ: z + .35 });
  },

  // Bambuscluster: mehrere dünne Halme, ein Collider fürs Ganze
  addBamboo(scene, x, z) {
    const h = this.heightAt(x, z);
    for (let i = 0; i < 6; i++) {
      const bx = x + Util.rand(-.8, .8), bz = z + Util.rand(-.8, .8);
      const bh = Util.rand(3.2, 4.6);
      const stalk = new THREE.Mesh(this.cyl(.06, bh, 5), this.MAT.foliage2);
      stalk.position.set(bx, bh / 2 + h, bz); stalk.castShadow = true;
      scene.add(stalk); this.blockers.push(stalk);
    }
    this.colliders.push({ minX: x - 1, maxX: x + 1, minZ: z - 1, maxZ: z + 1 });
  },

  // Wasserfläche (Teich, Reisfeld, Frostsee) – nur Deko, ohne Kollision
  waterRects: [],
  /* Wasser in Reichweite (zum Angeln) */
  /* Große Karte mit tausenden Straßenstücken: nach 48-m-Feldern sortiert (neu, sobald welche dazukommen) */
  _roadsNear(x, z) {
    const C = 48;
    if (this._roadIndexOf !== this._roads || this._roadIndexLength !== this._roads.length) {
      this._roadIndexOf = this._roads; this._roadIndexLength = this._roads.length;
      const index = this._roadIndex = new Map();
      for (const r of this._roads) {
        for (let i = Math.floor((Math.min(r.x1, r.x2) - 12) / C); i <= Math.floor((Math.max(r.x1, r.x2) + 12) / C); i++)
          for (let j = Math.floor((Math.min(r.z1, r.z2) - 12) / C); j <= Math.floor((Math.max(r.z1, r.z2) + 12) / C); j++) {
            const k = i * 1000 + j; if (!index.has(k)) index.set(k, []); index.get(k).push(r);
          }
      }
    }
    return this._roadIndex.get(Math.floor(x / C) * 1000 + Math.floor(z / C)) || [];
  },

  nearWater(x, z, range) {
    if (this._grid) {                               // Meer: Boden unter dem Spiegel in Reichweite
      for (const d of [0, range / 2, range]) for (let a = 0; a < (d ? 12 : 1); a++)
        if (this.heightAt(x + Math.cos(a * Math.PI / 6) * d, z + Math.sin(a * Math.PI / 6) * d) < this._grid.SEA) return true;
      return false;
    }
    return this.waterRects.some(r => Math.hypot(Math.max(Math.abs(x - r.x) - r.w / 2, 0), Math.max(Math.abs(z - r.z) - r.d / 2, 0)) <= range);
  },
  addWaterPatch(scene, x, z, w, d, y) {
    this.waterRects.push({ x, z, w, d });
    const wy = y !== undefined ? y : this.heightAt(x, z) + .05;
    const m = new THREE.Mesh(this.UNIT_BOX, this.MAT.water);
    m.scale.set(w, .1, d);
    m.position.set(x, wy, z);
    scene.add(m);
  },

  // Baustellenkran: Fundament + Mast (Kollision), Ausleger/Lasthaken als Deko
  addCrane(scene, x, z, hgt) {
    const h = this.heightAt(x, z);
    hgt = hgt || 24;
    this.addBox(scene, this.MAT.concrete, 3, .8, 3, x, .4 + h, z, { collide: true });
    this.addBox(scene, this.MAT.containerO, 1.1, hgt, 1.1, x, hgt / 2 + h, z,
      { collide: true, blocker: true, shootTarget: true });
    const topY = hgt + h;
    this.addBox(scene, this.MAT.metalDark, 1.6, 1.4, 1.6, x, topY + .7, z, {});            // Kabine
    this.addBox(scene, this.MAT.containerO, 14, .8, .8, x + 7.5, topY + 1.2, z, {});       // Ausleger
    this.addBox(scene, this.MAT.containerO, 4, .8, .8, x - 2.5, topY + 1.2, z, {});        // Gegnerträger
    this.addBox(scene, this.MAT.concrete, 1.6, 1.6, 1.2, x - 4, topY + .8, z, {});         // Gegenlast
    this.addBox(scene, this.MAT.metalDark, .06, hgt * .55, .06, x + 12, topY - hgt * .27, z, { castShadow: false }); // Seil
    this.addBox(scene, this.MAT.metalDark, .5, .5, .5, x + 12, topY - hgt * .55, z, {});   // Haken
    this._excl.push({ minX: x - 6, maxX: x + 16, minZ: z - 4, maxZ: z + 4 });
  },

  // Heuschober (Kegel auf runder Basis)
  addHaystack(scene, x, z, s) {
    s = s || Util.rand(1.2, 1.8);
    const h = this.heightAt(x, z);
    const base = new THREE.Mesh(this.cyl(s * .9, .5, 10), this.MAT.hay);
    base.position.set(x, .25 + h, z); base.castShadow = true; scene.add(base);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(s, s * 1.8, 10), this.MAT.hay);
    cone.position.set(x, .5 + s * .9 + h, z); cone.castShadow = true; scene.add(cone);
    this.blockers.push(base, cone); this.shootTargets.push(base, cone);
    this.colliders.push({ minX: x - s * .8, maxX: x + s * .8, minZ: z - s * .8, maxZ: z + s * .8 });
  },

  // Lagerfeuer: Steinring + Scheite (Dschungel-Dorf)
  addCampfire(scene, x, z) {
    const h = this.heightAt(x, z);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      this.addBox(scene, this.MAT.rock, .35, .28, .35,
        x + Math.cos(a) * .8, .14 + h, z + Math.sin(a) * .8, { castShadow: false });
    }
    for (let i = 0; i < 3; i++) {
      const log = this.addBox(scene, this.MAT.woodDark, .9, .16, .16, x, .2 + h, z, { castShadow: false });
      log.rotation.y = (i / 3) * Math.PI;
    }
    this.colliders.push({ minX: x - .9, maxX: x + .9, minZ: z - .9, maxZ: z + .9, minY: h, maxY: h + .4 });
  },

  /* ---------- Stelzenhütte (Dschungel): erhöhter Boden, Treppe, Strohdach ---- */
  buildStiltHut(scene, cx, cz, w, d, opts) {
    opts = opts || {};
    const lift = 1.3, t = .25, h = 2.4;
    const faceN = opts.face === "N";
    this._addFlatCircle(cx, cz, Math.max(w, d) * .75 + 4);
    this.minimapRects.push({ x: cx, z: cz, w, d, c: "#8a7a4d" });
    this.stiltHuts.push({ cx, cz, lift });

    // Stelzen (Ecken + Mitte)
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      this.addBox(scene, this.MAT.woodDark, .28, lift, .28,
        cx + sx * (w / 2 - .3), lift / 2, cz + sz * (d / 2 - .3), { collide: true });
    }
    // Bodenplattform (blockt Schüsse von unten)
    this.addBox(scene, this.MAT.floorWood, w, .18, d, cx, lift - .09, cz,
      { collide: true, blocker: true, shootTarget: true });

    // Wände mit Türöffnung auf der Frontseite (baseY = Plattformhöhe)
    const frontOps = [{ c: w * .5, w: 1.4, b: 0, top: 2.1 }];
    const backOps = [{ c: w * .35, w: 1.2, b: 1.0, top: 2.1 }, { c: w * .7, w: 1.2, b: 1.0, top: 2.1 }];
    const sideOps = [{ c: d * .5, w: 1.1, b: 1.0, top: 2.1 }];
    if (!faceN) {
      this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, h, t, this.MAT.wood, frontOps, { baseY: lift });
      this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, h, t, this.MAT.wood, backOps, { baseY: lift });
    } else {
      this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, h, t, this.MAT.wood, backOps, { baseY: lift });
      this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, h, t, this.MAT.wood, frontOps, { baseY: lift });
    }
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, h, t, this.MAT.wood, sideOps, { baseY: lift });
    this.buildWallRun(scene, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, h, t, this.MAT.wood, sideOps, { baseY: lift });

    // Treppe zur Tür (Frontseite): 5 Stufen à .26 m – begehbar
    const fz = faceN ? -1 : 1;
    const steps = 5, rise = lift / steps;
    for (let i = 0; i < steps; i++) {
      const top = (i + 1) * rise;
      this.addBox(scene, this.MAT.woodDark, 1.3, top, .34,
        cx + w * .25, top / 2, cz + fz * (d / 2 + .5 + (steps - 1 - i) * .34),
        { collide: true, blocker: true, shootTarget: true });
    }

    // Strohdach: zwei gestapelte, verjüngte Platten
    this.addBox(scene, this.MAT.hay, w + 1.2, .3, d + 1.2, cx, lift + h + .15, cz,
      { blocker: true, shootTarget: true });
    this.addBox(scene, this.MAT.hay, w * .6, .35, d * .6, cx, lift + h + .45, cz,
      { blocker: true, shootTarget: true });

    // Einrichtung (geerdet auf der Plattform)
    this.addTable(scene, cx - w * .2, cz - d * .15, lift);
    this.addChair(scene, cx - w * .2 + .8, cz - d * .15, lift, 1, 0);

    this._excl.push({ minX: cx - w / 2 - 3, maxX: cx + w / 2 + 3, minZ: cz - d / 2 - 4, maxZ: cz + d / 2 + 4 });
    const kinds = ["weapon", "ammo", "health"];
    this.pickupSpots.push({ x: cx + w * .25, z: cz + d * .15, type: kinds[this.buildings.length % 3] });
  },

  /* ---------- Kapelle (Alpen-Dorf): Langhaus + Glockenturm mit Kreuz ---- */
  buildChapel(scene, cx, cz, opts) {
    opts = opts || {};
    const w = 7, d = 9, h = 4.2, t = .35;
    this._addFlatCircle(cx, cz, Math.max(w, d) * .75 + 5);
    this.buildings.push({ cx, cz, w: w + 3, d, face: "S" });
    this.minimapRects.push({ x: cx, z: cz, w: w + 3, d, c: "#d8d2c4" });

    // Langhaus: Südwand mit Tür, Fenster an allen Seiten
    const frontOps = [{ c: w * .5, w: 1.6, b: 0, top: 2.6 }];
    const winOps = (len) => [
      { c: len * .3, w: 1.0, b: 1.4, top: 3.0 },
      { c: len * .7, w: 1.0, b: 1.4, top: 3.0 },
    ];
    this.buildWallRun(scene, cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, h, t, this.MAT.plaster, frontOps, {});
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, h, t, this.MAT.plaster, winOps(w), {});
    this.buildWallRun(scene, cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, h, t, this.MAT.plaster, winOps(d), {});
    this.buildWallRun(scene, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, h, t, this.MAT.plaster, winOps(d), {});

    // Sockel + Boden + gestuftes Satteldach (zwei sich verjüngende Platten)
    this.addBox(scene, this.MAT.concrete, w + .5, 1.4, d + .5, cx, -.5, cz, { castShadow: false });
    this.addBox(scene, this.MAT.floorWood, w - .1, .06, d - .1, cx, .03, cz, { castShadow: false });
    this.addBox(scene, this.MAT.roofRed, w + .9, .3, d + .9, cx, h + .15, cz, { blocker: true, shootTarget: true });
    this.addBox(scene, this.MAT.roofRed, w * .62, .5, d * .7, cx, h + .55, cz, { blocker: true, shootTarget: true });

    // Glockenturm an der Südostecke: Quader + Pyramidendach (Kegel, 4 Seiten) + Kreuz
    const tx = cx + w / 2 + 1.4, tz = cz + d / 2 - 1.4;
    this.addBox(scene, this.MAT.plaster, 2.2, 7.5, 2.2, tx, 3.75, tz,
      { collide: true, blocker: true, shootTarget: true });
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.9, 2.4, 4), this.MAT.roofRed);
    spire.position.set(tx, 8.7, tz); spire.rotation.y = Math.PI / 4; spire.castShadow = true;
    scene.add(spire); this.blockers.push(spire);
    this.addBox(scene, this.MAT.metalDark, .12, 1.1, .12, tx, 10.3, tz, {});   // Kreuz
    this.addBox(scene, this.MAT.metalDark, .6, .12, .12, tx, 10.45, tz, {});

    // Innenausstattung: Bänke (geerdet), Altartisch
    for (let i = 0; i < 3; i++) {
      this.addBox(scene, this.MAT.woodDark, w - 2.4, .5, .45,
        cx, .25, cz + d * .18 - i * 1.6, { collide: true });
    }
    this.addCounter(scene, cx, cz - d / 2 + t + 1.0, 0, 1.8, .7, 1.0);

    this._excl.push({ minX: cx - w / 2 - 4, maxX: tx + 3, minZ: cz - d / 2 - 4, maxZ: cz + d / 2 + 4 });
    const kinds = ["weapon", "ammo", "health"];
    this.pickupSpots.push({ x: cx - w * .3, z: cz + d * .2, type: kinds[this.buildings.length % 3] });
  },

  /* ---------- Straßen ---------- */
  _roadTexture(vertical) {
    const key = "road" + (vertical ? "V" : "H");
    if (this._texCache[key]) return this._texCache[key];
    const c = document.createElement("canvas");
    c.width = 256; c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "#3b3d41"; g.fillRect(0, 0, 256, 128);
    this._blotches(g, 256, 8, "0,0,0", .18, 10, 30);          // Flickstellen/Ölflecken
    this._speckle(g, 256, 2600, .16, 2);                       // Asphaltkörnung
    g.fillStyle = "rgba(0,0,0,.22)";                           // Fahrspuren (dunkler)
    g.fillRect(0, 26, 256, 18); g.fillRect(0, 84, 256, 18);
    g.fillStyle = "rgba(230,230,225,.85)";                     // Randlinien
    if (vertical) { g.fillRect(6, 0, 4, 128); g.fillRect(246, 0, 4, 128); }
    else { g.fillRect(0, 6, 256, 4); g.fillRect(0, 118, 256, 4); }
    g.fillStyle = "#e0c547";                                   // gestrichelte Mittellinie
    if (vertical) {
      for (let y = 0; y < 128; y += 43) g.fillRect(125, y, 6, 24);
    } else {
      for (let x = 0; x < 256; x += 85) g.fillRect(x, 61, 48, 6);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (THREE.sRGBEncoding !== undefined) t.encoding = THREE.sRGBEncoding;   // sonst wirkt Asphalt ausgewaschen hellgrau
    this._texCache[key] = t;
    return t;
  },

  /* Straße als Riemchen-Mesh, das dem Gelände folgt (Kurve über Hügel) */
  _addRoadRibbon(scene, x1, z1, x2, z2, width, yOff) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;      // along
    const px = -uz, pz = ux;                 // perpendicular
    const n = Math.max(8, Math.ceil(len / 4));
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const cxp = x1 + dx * t, czp = z1 + dz * t;
      // Höhen an beiden Randpunkten einzeln tasten → Straße folgt auch Quergefälle
      const lx = cxp + px * width / 2, lz = czp + pz * width / 2;
      const rx = cxp - px * width / 2, rz = czp - pz * width / 2;
      positions.push(lx, this.heightAt(lx, lz) + yOff, lz);
      positions.push(rx, this.heightAt(rx, rz) + yOff, rz);
      const u = t * len / 14;                // Texturkachel alle ~14 m
      uvs.push(u, 0, u, 1);
      if (i < n) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);   // winding: nach oben
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    // Ein gemeinsames Material für alle Straßen (Striche laufen entlang u)
    if (!this._roadMat) {
      this._roadMat = new THREE.MeshStandardMaterial({ map: this._roadTexture(false), roughness: .92, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    }
    const m = new THREE.Mesh(geo, this._roadMat);
    m.receiveShadow = true;
    scene.add(m);
    return m;
  },

  addRoad(scene, cx, cz, len, width, horizontal, y) {
    if (horizontal) this._addRoadRibbon(scene, cx - len / 2, cz, cx + len / 2, cz, width, y || .06);
    else this._addRoadRibbon(scene, cx, cz - len / 2, cx, cz + len / 2, width, (y || .02) + .045);
  },

  /* ---------- Geländetextur pro Map-Variante (gecacht) ---------- */
  _texCache: {},
  _grassTexture(variant) {
    variant = variant || "city";
    if (this._texCache[variant]) return this._texCache[variant];
    return this.withSeed(this._seedFromText("grass:" + variant), () => {
    /* Neutrale, helle Basis: Die Farbe kommt aus den Vertex-Farben der
       Map-Palette (inkl. großflächiger Variation) – die Textur liefert nur
       Struktur (Halme, Erde, Steinchen). */
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    const bases = { city: "#e4e8dc", jungle: "#dfe6d6", alps: "#e6e8e0", urban: "#e2e2de" };
    g.fillStyle = bases[variant] || bases.city; g.fillRect(0, 0, 256, 256);
    this._blotches(g, 256, 10, variant === "jungle" ? "70,50,30" : "110,90,60", .22, 10, 34);   // Erdflecken
    this._blotches(g, 256, 8, "255,255,220", .16, 14, 40);                                       // sonnige Stellen
    // Halme: kurze, leicht schräge Striche in hell/dunkel
    for (let i = 0; i < 2600; i++) {
      const x = Math.random() * 256, y = Math.random() * 256;
      const dark = Math.random() < .55;
      g.strokeStyle = dark ? "rgba(20,40,10," + (.12 + Math.random() * .2).toFixed(3) + ")"
                           : "rgba(255,255,230," + (.10 + Math.random() * .2).toFixed(3) + ")";
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - .5) * 3, y - 3 - Math.random() * 5); g.stroke();
    }
    if (variant === "alps" || variant === "urban") {          // Kiesel / Schotter
      for (let i = 0; i < 160; i++) {
        g.fillStyle = "rgba(" + (Math.random() < .5 ? "90,90,90" : "240,240,240") + ",.35)";
        g.beginPath(); g.arc(Math.random() * 256, Math.random() * 256, .8 + Math.random() * 1.6, 0, Math.PI * 2); g.fill();
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(70, 70);
    t.anisotropy = 8;
    if (THREE.sRGBEncoding !== undefined) t.encoding = THREE.sRGBEncoding;
    this._texCache[variant] = t;
    return t;
    });
  },

  /* Wasser-Textur: helle Basis mit Wellenbögen → wird auf die Wasserrfarbe multipliziert */
  _waterTexture() {
    return this.withSeed(0x57415452, () => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = "#cfe4e6"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = Math.random() < .5 ? "rgba(255,255,255,.35)" : "rgba(140,180,190,.3)";
      g.lineWidth = 1 + Math.random() * 2;
      g.beginPath();
      const x = Math.random() * 256, y = Math.random() * 256;
      g.arc(x, y, 4 + Math.random() * 18, Math.random() * Math.PI, Math.random() * Math.PI + 2.2);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (THREE.sRGBEncoding !== undefined) t.encoding = THREE.sRGBEncoding;
    return t;
    });
  },

  /* Wasserflächen-Animation: Textur wandert langsam */
  updateWater(dt) {
    const m = this.MAT.water && this.MAT.water.map;
    if (!m) return;
    m.offset.x += dt * .012;
    m.offset.y += dt * .007;
  },

  /* Sonnenrichtung (Welt) – Licht in main.js, Himmels-Shader und Sonnen-
     Scheibe nutzen dieselbe Richtung; ~38° Höhe → lange, sichtbare Schatten */
  SUN_DIR: new THREE.Vector3(70, 62, 38).normalize(),
  _envTime: 0,
  dayTime: .25,
  day: 1,                                   // Welttag (wechselt um 6 Uhr); jede vierte Nacht ist Vollmond
  fullMoon() { return this.day % 4 === 0 && this.nightLevel > .6; },
  /* Survival-Wetter: der Host würfelt Regenschauer, `wet` zieht auf jedem Gerät weich nach */
  raining: false, weatherTimer: 200, wet: 0,
  _tickWeather(dt, running) {
    if (running) {
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        this.raining = !this.raining;
        this.weatherTimer = this.raining ? Util.rand(60, 140) : Util.rand(180, 420);
      }
    }
    const target = SurvivalSys.enabled() && this.raining ? 1 : 0;
    this.wet += Util.clamp(target - this.wet, -dt / 6, dt / 6);
  },
  nightLevel: 0,
  timeOverride: null,
  skyGroup: null,

  /* Himmel: Shader-Kuppel mit Farbverlauf (Zenit → Horizont = Nebelfarbe),
     Sonnenscheibe + Halo und prozeduralen, langsam ziehenden Wolken.
     Die Kuppel folgt der Kamera (updateEnv) → nie vom Far-Plane abgeschnitten.
     Farben werden wie die Nebelfarbe behandelt (gleicher Tone-Mapping-Pfad),
     damit der Horizont nahtlos in den Nebel übergeht. */
  _buildSky(root, map) {
    const horizon = new THREE.Color(map.fog !== undefined ? map.fog : (map.sky !== undefined ? map.sky : 0x9db9d6));
    const zenith = new THREE.Color(map.zenith !== undefined ? map.zenith : 0x3f6fa8);
    this._daySkyColors = {
      horizon: horizon.clone(), zenith: zenith.clone(),
      sun: new THREE.Color(map.sunGlow !== undefined ? map.sunGlow : 0xfff1d0),
    };
    const group = new THREE.Group();
    group.name = "sky";
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: zenith },
        uHorizon: { value: horizon },
        uSunColor: { value: new THREE.Color(map.sunGlow !== undefined ? map.sunGlow : 0xfff1d0) },
        uSunDir: { value: this.SUN_DIR.clone() },
        uTime: { value: 0 },
        uClouds: { value: map.clouds === undefined ? .35 : map.clouds },
        uCloudTint: { value: new THREE.Color(map.cloudTint !== undefined ? map.cloudTint : 0xffffff) },
      },
      vertexShader:
        "varying vec3 vDir;\n" +
        "void main() {\n" +
        "  vDir = position;\n" +
        "  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );\n" +
        "}\n",
      fragmentShader:
        "uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunColor; uniform vec3 uSunDir;\n" +
        "uniform vec3 uCloudTint; uniform float uTime; uniform float uClouds;\n" +
        "varying vec3 vDir;\n" +
        "float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }\n" +
        "float noise( vec2 p ) {\n" +
        "  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );\n" +
        "  return mix( mix( hash( i ), hash( i + vec2( 1.0, 0.0 ) ), f.x ),\n" +
        "              mix( hash( i + vec2( 0.0, 1.0 ) ), hash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );\n" +
        "}\n" +
        "float fbm( vec2 p ) { float v = 0.0, a = 0.5; for ( int i = 0; i < 5; i++ ) { v += a * noise( p ); p = p * 2.03 + 7.1; a *= 0.5; } return v; }\n" +
        "void main() {\n" +
        "  vec3 d = normalize( vDir );\n" +
        "  float h = d.y;\n" +
        "  vec3 col = mix( uHorizon, uZenith, pow( clamp( h, 0.0, 1.0 ), 0.5 ) );\n" +
        "  float sd = max( dot( d, uSunDir ), 0.0 );\n" +
        "  col += uSunColor * ( pow( sd, 5.0 ) * 0.18 + pow( sd, 60.0 ) * 0.45 );\n" +
        "  if ( h > 0.0 ) {\n" +
        "    vec2 uv = d.xz / ( h + 0.08 ) * 1.3 + vec2( uTime * 0.006, uTime * 0.003 );\n" +
        "    float n = fbm( uv );\n" +
        "    float lo = 0.66 - uClouds * 0.32;\n" +
        "    float c = smoothstep( lo, lo + 0.2, n ) * smoothstep( 0.0, 0.22, h );\n" +
        "    float shade = fbm( uv * 1.7 + 3.0 );\n" +
        "    vec3 cc = uCloudTint * ( 0.78 + 0.32 * shade );\n" +
        "    cc = mix( cc, uHorizon, 0.25 ) + uSunColor * pow( sd, 6.0 ) * 0.35;\n" +
        "    col = mix( col, cc, c * 0.92 );\n" +
        "  }\n" +
        "  col = mix( col, uSunColor * 2.2, smoothstep( 0.99955, 0.9998, sd ) );\n" +
        "  gl_FragColor = vec4( col, 1.0 );\n" +
        "  #include <tonemapping_fragment>\n" +
        "  #include <encodings_fragment>\n" +
        "}\n",
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(360, 32, 20), mat);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    group.add(dome);
    this._skyMat = mat;

    // Ferne Silhouetten (Hügel/Berge/Skyline) – ebenfalls kamerafest
    const ring = this._buildHorizonRing(map, horizon);
    if (ring) group.add(ring);

    root.add(group);
    this.skyGroup = group;
  },

  /* Ring aus fernen Silhouetten rund um den Spieler. Zwei Ebenen (hinten
     heller/höher, vorn dunkler/niedriger) – Farben laufen unten in die
     Nebelfarbe aus. type: hills | mountains | skyline */
  _buildHorizonRing(map, horizon) {
    const hz = map.horizon;
    if (!hz) return null;
    const positions = [], colors = [], indices = [];
    const tint = new THREE.Color(hz.color !== undefined ? hz.color : 0x5a6e6a);
    const snow = new THREE.Color(0xffffff);
    const tmp = new THREE.Color();
    const push = (x, y, z, c) => { positions.push(x, y, z); colors.push(c.r, c.g, c.b); return positions.length / 3 - 1; };
    const quad = (a0, a1, R, y0, y1a, y1b, cTopA, cTopB, cBot) => {
      const i0 = push(Math.cos(a0) * R, y0, Math.sin(a0) * R, cBot);
      const i1 = push(Math.cos(a1) * R, y0, Math.sin(a1) * R, cBot);
      const i2 = push(Math.cos(a1) * R, y1b, Math.sin(a1) * R, cTopB);
      const i3 = push(Math.cos(a0) * R, y1a, Math.sin(a0) * R, cTopA);
      indices.push(i0, i2, i1, i0, i3, i2);
    };
    const seed = (map.id || "x").length * 13.7;
    const layers = hz.type === "skyline"
      ? [{ R: 335, k: .45, hMul: 1.0 }, { R: 300, k: .7, hMul: .7 }]
      : [{ R: 335, k: .4, hMul: 1.0 }, { R: 305, k: .68, hMul: .55 }];
    for (const L of layers) {
      const cTop = horizon.clone().lerp(tint, L.k);
      const cBot = horizon.clone().lerp(tint, L.k * .25);
      const y0 = -40;
      if (hz.type === "skyline") {
        // Hochhaus-Silhouetten: Blöcke unterschiedlicher Breite/Höhe, mit Lücken
        let a = 0;
        while (a < Math.PI * 2) {
          const wA = .012 + Math.random() * .03;
          if (Math.random() < .82) {
            const hgt = (hz.h || 30) * L.hMul * (.25 + Math.pow(Math.random(), 1.8) * 1.1);
            const c = cTop.clone().lerp(horizon, Math.random() * .2);
            quad(a, Math.min(a + wA, Math.PI * 2), L.R, y0, hgt, hgt, c, c, cBot);
          }
          a += wA + (Math.random() < .3 ? .004 : 0);
        }
      } else {
        const N = 240;
        const hAt = (t) => {
          const a = t * Math.PI * 2;
          let v = 0;
          v += Math.sin(a * 3 + seed + L.R) * .35 + Math.sin(a * 7 + seed * 2) * .22 + Math.sin(a * 13 + L.R * .1) * .12;
          if (hz.type === "mountains") v += Math.abs(Math.sin(a * 11 + seed)) * .55 + Math.abs(Math.sin(a * 23 + L.R)) * .22;
          return (hz.h || 20) * L.hMul * (.55 + v * .55);
        };
        for (let i = 0; i < N; i++) {
          const t0 = i / N, t1 = (i + 1) / N;
          const h0 = hAt(t0), h1 = hAt(t1);
          const colFor = (hh) => {
            tmp.copy(cTop);
            if (hz.type === "mountains" && hh > (hz.snowH || 30) * L.hMul) tmp.lerp(snow, L.k * .55);
            return tmp.clone();
          };
          quad(t0 * Math.PI * 2, t1 * Math.PI * 2, L.R, y0, h0, h1, colFor(h0), colFor(h1), cBot);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = -9;
    m.frustumCulled = false;
    return m;
  },

  /* Pro Frame: Himmel folgt der Kamera, Wolken/Wasser animieren */
  updateEnv(dt, cam) {
    if (this._stream) this.streamUpdate();
    this.updateFalling(dt);
    this.updateWater(dt);
    this._envTime += dt;
    if (SurvivalSys.enabled() && Game.state.started && Game.state.playing
        && (!NetSys.active || NetSys.isHost)) {
      const next = this.dayTime + dt / 240;
      if (next >= 1) this.day++;
      this.dayTime = next % 1;
    }
    this._tickWeather(dt, SurvivalSys.enabled() && Game.state.started && Game.state.playing && (!NetSys.active || NetSys.isHost));
    const survivalMap = SurvivalSys.enabled();
    const shown = survivalMap ? this.dayTime : this.timeOverride;   // Karten ohne Tageslauf: Wunsch-Tageszeit
    const daylight = typeof shown === "number"
      ? Util.clamp((Math.sin(shown * Math.PI * 2) + .08) / 1.08, 0, 1)
      : 1;
    this.nightLevel = 1 - daylight;
    const wet = this.wet;
    if (Game.sun) Game.sun.intensity = (.12 + daylight * 1.98) * (1 - .6 * wet);   // Nacht richtig dunkel – dafür die Lampe
    if (Game.hemi) Game.hemi.intensity = (.17 + daylight * .45) * (1 - .12 * wet)
      + (WeaponSys.nightVision ? (1 - daylight) * .4 : 0);     // Restlichtverstärker
    const uniforms = this._skyMat && this._skyMat.uniforms;
    if (uniforms && this._daySkyColors) {
      const tint = new THREE.Color(this.day % 4 === 0 ? 0x1c0204 : 0x060b18);   // Vollmondnächte schimmern rot
      if (uniforms.uZenith) uniforms.uZenith.value.copy(this._daySkyColors.zenith).lerp(tint, this.nightLevel * .98);
      if (uniforms.uHorizon) uniforms.uHorizon.value.copy(this._daySkyColors.horizon).lerp(tint, this.nightLevel * .96);
      if (uniforms.uSunColor) uniforms.uSunColor.value.copy(this._daySkyColors.sun).lerp(tint, this.nightLevel * .9);
      if (wet > 0) {                                              // Wolkendecke zieht zu
        const grey = new THREE.Color(0x6d7884).multiplyScalar(1 - this.nightLevel * .85);
        if (uniforms.uZenith) uniforms.uZenith.value.lerp(grey, wet * .8);
        if (uniforms.uHorizon) uniforms.uHorizon.value.lerp(grey, wet * .7);
        if (uniforms.uSunColor) uniforms.uSunColor.value.lerp(grey, wet * .9);
      }
    }
    if (uniforms && uniforms.uCloudTint) {                        // Wolken und Dunst dunkeln mit ab
      if (this._envSky !== this._skyMat) {
        this._envSky = this._skyMat;
        this._dayCloud = uniforms.uCloudTint.value.clone();
        this._dayFog = Game.scene && Game.scene.fog ? Game.scene.fog.color.clone() : null;
      }
      uniforms.uCloudTint.value.copy(this._dayCloud).multiplyScalar((1 - this.nightLevel * .97) * (1 - .4 * wet));
      if (this._dayFog && Game.scene.fog) Game.scene.fog.color.copy(this._dayFog).multiplyScalar((1 - this.nightLevel * .82) * (1 - .25 * wet));
    }
    if (this._skyMat) this._skyMat.uniforms.uTime.value = this._envTime;
    if (this.skyGroup && cam) this.skyGroup.position.set(cam.position.x, 0, cam.position.z);
  },

  /* Ground-Clutter als InstancedMesh (Grasbüschel/Farne/Blumen) – nur Deko,
     ohne Kollision. Wird während des Map-Aufbaus nur vorgemerkt und erst am
     Ende (_flushClutter) gesetzt, wenn ALLE Gebäude ihre Ausschlusszonen
     registriert haben → kein Gras, das durch Fußböden wächst. */
  _clutterQueue: [],
  addClutter(scene, opts) {
    this._clutterQueue.push({ scene, opts });
    return null;
  },

  _flushClutter() {
    const q = this._clutterQueue.splice(0);
    for (const e of q) this._placeClutter(e.scene, e.opts);
  },

  // Geometrie eines Büschels (gecacht, wird nicht disposed): Halme als
  // schmale Dreiecke; Normalen zeigen nach oben → gleich hell wie der Boden
  _clutterGeo(type) {
    const key = "clutter_" + type;
    if (this._geoCache[key]) return this._geoCache[key];
    const pos = [], col = [];
    const blade = (ox, oz, ang, w, h, lean, cBase, cTip) => {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const tx = ox + ca * lean, tz = oz + sa * lean;
      pos.push(ox - sa * w, 0, oz + ca * w,  ox + sa * w, 0, oz - ca * w,  tx, h, tz);
      col.push(cBase, cBase, cBase, cBase, cBase, cBase, cTip, cTip, cTip);
    };
    if (type === "fern") {
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2 + Math.random() * .3;
        // Wedel: zwei Dreiecke (Basis → Mitte hoch → Spitze außen tief)
        const ca = Math.cos(a), sa = Math.sin(a), w = .12;
        pos.push(-sa * w, .02, ca * w,  sa * w, .02, -ca * w,  ca * .45, .45, sa * .45);
        pos.push(ca * .45 - sa * w, .45, sa * .45 + ca * w,  ca * .45 + sa * w, .45, sa * .45 - ca * w,  ca * .95, .2, sa * .95);
        col.push(.55, .55, .55, .55, .55, .55, 1, 1, 1,  1, 1, 1, 1, 1, 1, 1.1, 1.1, 1.1);
      }
    } else if (type === "flower") {
      for (let i = 0; i < 4; i++) blade(Math.random() * .1 - .05, Math.random() * .1 - .05, Math.random() * 6.3, .02, .28, .05, .5, .8);
    } else {   // tuft
      for (let i = 0; i < 9; i++) {
        const r = Math.random() * .22, a = Math.random() * 6.3;
        blade(Math.cos(a) * r, Math.sin(a) * r, Math.random() * 6.3, .035, .28 + Math.random() * .3, .06 + Math.random() * .1, .55, 1.15);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const nrm = new Float32Array(pos.length);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    this._geoCache[key] = geo;
    return geo;
  },

  /* Große Karte: Büschel nach 160-m-Feldern getrennt, damit nur die im Blick gezeichnet werden */
  _cullByField(mesh, pts) {
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (const [x, z] of pts) box.expandByPoint(v.set(x, this.heightAt(x, z), z));
    const geo = mesh.geometry.clone();
    geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    geo.boundingSphere.radius += 2;
    mesh.geometry = geo;
    mesh.frustumCulled = true;                  // three.js schaltet das bei Instanzen sonst ab
  },

  _placeClutter(scene, opts) {
    opts = opts || {};
    const type = opts.type || "tuft";
    const per = type === "flower" ? 4 : 8;            // Büschel pro Gruppe
    const spread = type === "fern" ? 2.2 : 3.0;
    const pts = [];
    let tries = 0;
    const want = opts.count || 100;
    let groups = 0;
    while (groups < want && tries++ < want * 25) {
      const x = Util.rand(opts.minX !== undefined ? opts.minX : -this.HALF + 8,
                         opts.maxX !== undefined ? opts.maxX : this.HALF - 8);
      const z = Util.rand(opts.minZ !== undefined ? opts.minZ : -this.HALF + 8,
                         opts.maxZ !== undefined ? opts.maxZ : this.HALF - 8);
      if (!this._scatterOk(x, z, 1.2)) continue;
      groups++;
      for (let k = 0; k < per; k++) {
        const px = x + (Math.random() - .5) * spread * 2, pz = z + (Math.random() - .5) * spread * 2;
        if (this._scatterOk(px, pz, .6)) pts.push([px, pz]);
      }
    }
    if (!this._grid) return this._clutterMesh(scene, opts, pts, type);
    const fields = new Map();
    for (const p of pts) {
      const k = Math.floor(p[0] / 160) * 1000 + Math.floor(p[1] / 160);
      if (!fields.has(k)) fields.set(k, []);
      fields.get(k).push(p);
    }
    for (const list of fields.values()) this._clutterMesh(scene, opts, list, type);
    return null;
  },

  _clutterMesh(scene, opts, pts, type) {
    if (!pts.length) return null;
    /* alte Karten: je Aufruf neu (jedes Material zieht Zufallszahlen, sonst verschöbe sich dort alles) */
    const make = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const mat = this._grid ? this._clutterMat || (this._clutterMat = make()) : make();
    const im = new THREE.InstancedMesh(this._clutterGeo(type), mat, pts.length);
    const d = new THREE.Object3D();
    const col = new THREE.Color();
    const cols = opts.colors || [0x5d7a38];
    const stemCols = type === "flower" ? [0x4f7a32, 0x5d8a3a] : cols;   // Blumen: grüne Stängel
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i][0], z = pts[i][1];
      const s = type === "flower" ? Util.rand(.8, 1.2) : Util.rand(.7, 1.45);
      d.position.set(x, this.heightAt(x, z) - .02, z);
      d.rotation.set(0, Math.random() * Math.PI * 2, 0);
      d.scale.set(s, s * Util.rand(.8, 1.25), s);
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
      col.setHex(stemCols[Math.floor(Math.random() * stemCols.length)]).convertSRGBToLinear();
      col.multiplyScalar(Util.rand(.85, 1.15));
      im.setColorAt(i, col);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = false;
    im.receiveShadow = true;
    if (this._grid) this._cullByField(im, pts);
    scene.add(im);

    // Blumen: farbige Blüten auf den Stängeln (zweites InstancedMesh)
    if (type === "flower") {
      if (!this._geoCache.flowerHead) this._geoCache.flowerHead = new THREE.IcosahedronGeometry(.06, 0);
      const heads = new THREE.InstancedMesh(this._geoCache.flowerHead,
        this._grid ? this._headMat || (this._headMat = new THREE.MeshLambertMaterial({ color: 0xffffff }))
          : new THREE.MeshLambertMaterial({ color: 0xffffff }), pts.length);
      for (let i = 0; i < pts.length; i++) {
        const x = pts[i][0], z = pts[i][1];
        d.position.set(x, this.heightAt(x, z) + .27 + Math.random() * .06, z);
        d.rotation.set(0, 0, 0);
        d.scale.setScalar(Util.rand(.8, 1.3));
        d.updateMatrix();
        heads.setMatrixAt(i, d.matrix);
        col.setHex(cols[Math.floor(Math.random() * cols.length)]).convertSRGBToLinear();
        heads.setColorAt(i, col);
      }
      heads.instanceMatrix.needsUpdate = true;
      if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
      if (this._grid) this._cullByField(heads, pts);
      scene.add(heads);
    }
    return im;
  },

  /* ---------- Streu-Platzierung mit Ausschlusszonen ---------- */
  _distToSeg(px, pz, x1, z1, x2, z2) {
    const dx = x2 - x1, dz = z2 - z1;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 1e-9 ? ((px - x1) * dx + (pz - z1) * dz) / l2 : 0;
    t = Util.clamp(t, 0, 1);
    return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
  },

  _scatterOk(x, z, margin) {
    if (Math.abs(x) > this.HALF - 4 || Math.abs(z) > this.HALF - 4) return false;
    if (this._grid && this.heightAt(x, z) < this._grid.SEA + .9) return false;
    for (const e of this._excl) {
      if (x > e.minX - margin && x < e.maxX + margin && z > e.minZ - margin && z < e.maxZ + margin) return false;
    }
    // Straßen freihalten
    for (const r of this._grid ? this._roadsNear(x, z) : this._roads) {
      if (this._distToSeg(x, z, r.x1, r.z1, r.x2, r.z2) < r.w / 2 + margin) return false;
    }
    return true;
  },

  _scatter(scene, count, fn, margin) {
    let placed = 0, tries = 0;
    while (placed < count && tries++ < count * 30) {
      const x = Util.rand(-this.HALF + 6, this.HALF - 6);
      const z = Util.rand(-this.HALF + 6, this.HALF - 6);
      if (!this._scatterOk(x, z, margin || 2)) continue;
      fn(x, z);
      placed++;
    }
  },

  /* Gestreute Platzierung innerhalb eines Rechtecks (z. B. Waldgebiete) */
  _scatterIn(scene, count, fn, minX, maxX, minZ, maxZ, margin) {
    let placed = 0, tries = 0;
    while (placed < count && tries++ < count * 30) {
      const x = Util.rand(minX, maxX), z = Util.rand(minZ, maxZ);
      if (!this._scatterOk(x, z, margin || 2)) continue;
      fn(x, z);
      placed++;
    }
  },

  /* ---------- Geländehöhe (Option A: sanfte Hügel) ----------
     Deterministische, glatte Wellen – dieselbe Funktion formt das Mesh und
     treibt die Logik (Spieler/Gegner/Props folgen heightAt). In ebenen Zonen
     (Gebäude, Wege, Zäune, Spawn) wird das Gelände auf 0 geebnet, mit
     sanftem Blend-Rand. */
  _addFlatCircle(x, z, r, blend) { this._flatZones.push({ x, z, r, blend: blend || 12 }); },
  _addFlatRect(minX, maxX, minZ, maxZ, blend) { this._flatZones.push({ minX, maxX, minZ, maxZ, blend: blend || 12 }); },

  /* ---------- Value-Noise (deterministisch, gitterbasiert) ---------- */
  _hash(ix, iz) {
    let n = (ix * 374761393 + iz * 668265263) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;   // [0,1]
  },

  _vnoise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
    const a = this._hash(ix, iz), b = this._hash(ix + 1, iz);
    const c = this._hash(ix, iz + 1), d = this._hash(ix + 1, iz + 1);
    return (Util.lerp(Util.lerp(a, b, ux), Util.lerp(c, d, ux), uz)) * 2 - 1;   // [-1,1]
  },

  /* Signed-Distanz zur nächsten ebenen Zone (negativ = innerhalb) */
  _zoneDist(x, z) {
    let d = Infinity;
    for (const zn of flatZones) {
      let dz;
      if (zn.r !== undefined) {
        dz = Math.hypot(x - zn.x, z - zn.z) - zn.r;
      } else {
        const ox = Math.max(zn.minX - x, x - zn.maxX, 0);
        const oz = Math.max(zn.minZ - z, z - zn.maxZ, 0);
        dz = (ox === 0 && oz === 0) ? -1 : Math.hypot(ox, oz);
      }
      if (dz < d) d = dz;
    }
    return d;
  },

  /* Geländehöhe (Option B: volles Höhenprofil).
     Value-Noise fBm in 4 Oktaven; Amplitude wächst zum Weltrand hin →
     Bergkamm um ein bespielbares Tal. Begehbare Areale (Stadt, Industrie,
     Spawn) werden als Terrassen geebnet. */
  heightAt(x, z) {
    if (this._grid) return this._grid.height(x, z);   // Inselkarte: festes Höhenraster
    if (this._openWorldZones && !this._buildingOpenWorldZone) {
      const zone = this._openWorldZones.find(q =>
        x >= q.ox - q.half && x <= q.ox + q.half && z >= q.oz - q.half && z <= q.oz + q.half);
      if (zone) return this._heightAtLocal(x - zone.ox, z - zone.oz, zone, true) * this._rim(x, z);
    }
    const h = this._wildHeight(x, z);
    if (!this._openWorldZones || this._buildingOpenWorldZone || this._rawEdge) return h;
    return h * this._rim(x, z);
  },

  /* Grenzland: an der Nahtstelle zur Wildnis (±400 m) läuft das Gelände beidseits flach aus */
  _rim(x, z) {
    if (!this.currentMap || this.currentMap.id !== "frontier" || this._rawEdge) return 1;
    const out = Math.max(Math.abs(x), Math.abs(z)) - 400;
    const t = Util.clamp(Math.abs(out) / (out > 0 ? 180 : 110), 0, 1);
    return t * t * (3 - 2 * t);
  },

  _wildHeight(x, z) {
    return this._heightAtLocal(x, z, { tp: this._tp, flatZones: this._flatZones, grades: this._grades, half: this.HALF });
  },

  /* Gelände ohne Übergangsblende: so wurden die Regionen erzeugt (und alte Spielstände gebaut) */
  oldHeightAt(x, z) { return this._legacy(() => this._hardHeight(x, z)); },
  _legacy(fn) { const was = this._legacyGrades; this._legacyGrades = true; const h = fn(); this._legacyGrades = was; return h; },
  _hardHeight(x, z) {
    const zone = this._openWorldZones && this._openWorldZones.find(q =>
      x >= q.ox - q.half && x <= q.ox + q.half && z >= q.oz - q.half && z <= q.oz + q.half);
    return zone ? this._heightAtLocal(x - zone.ox, z - zone.oz, zone) : this._wildHeight(x, z);
  },

  /* Geländestand 2 älterer Spielstände: weiche Regionsgrenzen, aber noch ohne den weichen Wildnisrand */
  midHeightAt(x, z) { return this._legacy(() => this._softHeight(x, z)); },
  _softHeight(x, z) {
    const zone = this._openWorldZones && this._openWorldZones.find(q =>
      x >= q.ox - q.half && x <= q.ox + q.half && z >= q.oz - q.half && z <= q.oz + q.half);
    return zone ? this._heightAtLocal(x - zone.ox, z - zone.oz, zone, true) : this._wildHeight(x, z);
  },

  /* blend: Regionen der Open World laufen an ihren gemeinsamen Grenzen flach ineinander aus */
  _heightAtLocal(x, z, terrain, blend) {
    let soft = 1, softRidge = 1;
    if (blend) {
      const ease = (d, a, b) => { const t = Util.clamp((d - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
      const dx = Math.abs(x + terrain.ox), dz = Math.abs(z + terrain.oz);   // Abstand zu den inneren Grenzen
      soft = ease(dx, 4, 120) * ease(dz, 4, 120);
      softRidge = ease(dx, 20, 190) * ease(dz, 20, 190);
    }
    const tp = terrain.tp || { amp: 1, ridgeStart: .58, ridgeAmp: 17 };
    const flatZones = terrain.flatZones || [];
    const grades = terrain.grades || [];
    const half = terrain.half || 200;
    let h = this._vnoise(x / 130 + 11.3, z / 130 - 7.1) * 12.6
          + this._vnoise(x / 60 - 3.7, z / 60 + 5.2) * 6.3
          + this._vnoise(x / 28 + 1.9, z / 28 - 8.4) * 2.5
          + this._vnoise(x / 13 - 6.6, z / 13 + 2.8) * .9;
    // Amplitude: im Zentrum sanft, zum Rand hin kräftiger (Map-Faktor amp)
    const r = Math.hypot(x, z) / half;
    const t = Util.clamp((r - .35) / .65, 0, 1);
    h *= (.45 + .75 * (t * t * (3 - 2 * t))) * tp.amp;
    // Bergkamm: Ridge-Noise, das erst zum Weltrand hin aufsteigt
    // (natürliche Grenze um das bespielbare Tal; Start/Höhe pro Map)
    const rm = Util.clamp((r - tp.ridgeStart) / (1 - tp.ridgeStart), 0, 1);
    if (rm > 0) {
      const ridge = 1 - Math.abs(this._vnoise(x / 45 + 5.7, z / 45 - 3.1));
      h = h * soft + ridge * ridge * (rm * rm * (3 - 2 * rm)) * tp.ridgeAmp * softRidge;
    } else h *= soft;
    // Terrassen-Maske: innerhalb ebener Zonen 0, außen pro Zone geblendet
    let mask = 1;
    for (const zn of flatZones) {
      let dz;
      if (zn.r !== undefined) dz = Math.hypot(x - zn.x, z - zn.z) - zn.r;
      else {
        const ox = Math.max(zn.minX - x, x - zn.maxX, 0);
        const oz = Math.max(zn.minZ - z, z - zn.maxZ, 0);
        dz = (ox === 0 && oz === 0) ? -1 : Math.hypot(ox, oz);
      }
      if (dz <= 0) { mask = 0; break; }
      const bt = Util.clamp(dz / zn.blend, 0, 1);
      mask = Math.min(mask, bt * bt * (3 - 2 * bt));
    }
    h *= mask;
    // Trassen (z. B. Serpentinen): Gelände auf die Straßenneigung ziehen –
    // nächstgelegenes Segment gewinnt, mit weichem Böschungsübergang
    if (grades.length && !this._legacyGrades) {
      // Alle Trassen überblenden (nah zählt stärker); die Böschung wird mit dem Höhenunterschied breiter
      let sum = 0, gsum = 0, K = 0;
      for (const g of grades) {
        const dx = g.x2 - g.x1, dz = g.z2 - g.z1, l2 = dx * dx + dz * dz;
        const tt = l2 > 1e-9 ? Util.clamp(((x - g.x1) * dx + (z - g.z1) * dz) / l2, 0, 1) : 0;
        const d = Math.hypot(x - (g.x1 + dx * tt), z - (g.z1 + dz * tt));
        const gh = g.h1 + (g.h2 - g.h1) * tt, core = g.w / 2;
        const blend = Math.max(g.blend, Math.abs(gh - h) * 1.5);
        if (d >= core + blend) continue;
        const u = d <= core ? 0 : (d - core) / blend;
        const k = 1 - u * u * (3 - 2 * u), e = Math.max(0, d - core) + .001, wgt = k / e;          // linear zwischen zwei Trassen
        sum += wgt; gsum += wgt * gh; if (k > K) K = k;
      }
      if (sum > 0) {                                    // zum Weltrand hin läuft die Böschung aus, statt abzureißen
        const t = Util.clamp((terrain.half - Math.max(Math.abs(x), Math.abs(z))) / 45, 0, 1);
        h += (gsum / sum - h) * K * t * t * (3 - 2 * t);
      }
    } else if (grades.length) {                       // Stand 3: nur die nächste Trasse (für alte Spielstände)
      let best = null, bd = Infinity, bt = 0;
      for (const g of grades) {
        const dx = g.x2 - g.x1, dz = g.z2 - g.z1, l2 = dx * dx + dz * dz;
        const tt = l2 > 1e-9 ? Util.clamp(((x - g.x1) * dx + (z - g.z1) * dz) / l2, 0, 1) : 0;
        const d = Math.hypot(x - (g.x1 + dx * tt), z - (g.z1 + dz * tt));
        if (d < bd) { bd = d; best = g; bt = tt; }
      }
      const half = best.w / 2;
      if (bd < half + best.blend) {
        const gh = best.h1 + (best.h2 - best.h1) * bt;
        const u = bd <= half ? 0 : (bd - half) / best.blend;
        const k = 1 - u * u * (3 - 2 * u);
        h += (gh - h) * k;
      }
    }
    // Weltrand flach halten: Außenmauern stehen auf ebener Erde
    const edge = half - Math.max(Math.abs(x), Math.abs(z));
    if (edge < 14) h *= Util.clamp(edge / 14, 0, 1);
    return h;
  },

  /* Geländenormal (finite Differenzen) – für Decals und Steilheit */
  normalAt(x, z, out) {
    const e = .6;
    const hx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const hz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return (out || new THREE.Vector3()).set(-hx / (2 * e), 1, -hz / (2 * e)).normalize();
  },

  /* Strahl gegen das Gelände (Höhenfeld): Abstand t des Einschlags oder Infinity.
     Grober Marsch + Bisektion; für Schüsse (lokal und Fernschüsse) – Terrain ist kein Mesh-Ziel. */
  terrainHit(o, d, maxT) {
    const lim = maxT === undefined ? 250 : maxT;
    for (let t = 1.5; t <= lim; t += 1.5) {
      const py = o.y + d.y * t;
      if (py < this.heightAt(o.x + d.x * t, o.z + d.z * t) - .05) {
        let lo = Math.max(0, t - 1.5), hi = t;
        for (let k = 0; k < 6; k++) {
          const mid = (lo + hi) / 2;
          if (o.y + d.y * mid < this.heightAt(o.x + d.x * mid, o.z + d.z * mid) - .05) hi = mid; else lo = mid;
        }
        return hi;
      }
    }
    return Infinity;
  },

  /* Steigung blockiert Bewegung? (rise/run > tan(maxSlope) bergaufwärts) */
  slopeBlocks(x0, z0, x1, z1, maxTan, swim) {
    const rise = swim ? this.footHeight(x1, z1) - this.footHeight(x0, z0) : this.heightAt(x1, z1) - this.heightAt(x0, z0);
    if (rise <= 0) return false;                     // bergab/waagerecht frei
    const run = Math.hypot(x1 - x0, z1 - z0);
    return run > 1e-6 && rise / run > (maxTan || .8);   // ~39°: Felswände blockieren
  },

  /* Wird eine Sichtlinie vom Gelände blockiert? (Raymarching, billig) */
  terrainRayBlocked(from, to) {
    const dist = from.distanceTo(to);
    const steps = Math.max(2, Math.ceil(dist / 2.5));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = Util.lerp(from.x, to.x, t);
      const y = Util.lerp(from.y, to.y, t);
      const z = Util.lerp(from.z, to.z, t);
      if (this.heightAt(x, z) > y + .1) return true;
    }
    return false;
  },

  /* Terrain-Mesh: PlaneGeometry mit verschobenen Vertices. Wird ERST am Ende
     von build() erzeugt, wenn alle Flatten-Zonen registriert sind. */
  _buildTerrain(scene) {
    if (this._stream) {                       // große Insel: die Kacheln entstehen nach und nach
      this._stream.material = new THREE.MeshStandardMaterial({ map: this._grassTexture(this._texVariant || "city"), vertexColors: true, roughness: 1 });
      this.ground = new THREE.Group();
      this.ground.rotation.x = -Math.PI / 2;
      scene.add(this.ground);
      return;
    }
    const size = this.HALF * 2 + 20;
    const seg = this.currentMap.segments || (this.HALF > 200 ? 260 : 130);
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i), ly = pos.getY(i);
      // Nach rotation.x=-90° gilt: world x = lx, world z = -ly, lokale +Z = world +Y
      pos.setZ(i, this.heightAt(lx, -ly));
    }
    geo.computeVertexNormals();

    // Vertex-Farben: Palette der aktiven Map (tief → hoch), Fels bei Steilheit,
    // optional Schnee oberhalb von snowLine (z. B. Alpen)
    const nrm = geo.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const pal = this._palette || { low: 0x74914e, high: 0xa8946a, rock: 0x8f887b };
    const tmpC = new THREE.Color();
    const paletteColors = new Map();
    const getPaletteColors = (palette) => {
      if (!paletteColors.has(palette)) {
        paletteColors.set(palette, {
          low: new THREE.Color(palette.low).convertSRGBToLinear(),
          high: new THREE.Color(palette.high).convertSRGBToLinear(),
          rock: new THREE.Color(palette.rock).convertSRGBToLinear(),
          snow: palette.snow !== undefined ? new THREE.Color(palette.snow).convertSRGBToLinear() : null,
        });
      }
      return paletteColors.get(palette);
    };
    const zones = this._openWorldZones, mixC = new THREE.Color();
    const zoneAt = (x, z) => zones && zones.find(q => x >= q.ox - q.half && x <= q.ox + q.half && z >= q.oz - q.half && z <= q.oz + q.half);
    const shade = (vertexPalette, h, steep, m1, m2) => {
      const palette = getPaletteColors(vertexPalette);
      const snowLine = vertexPalette.snowLine === undefined ? 9 : vertexPalette.snowLine;
      const tRock = Util.clamp((steep - .14) / .16, 0, 1);
      const highT = Util.clamp((h - 9) / 7, 0, 1) * .85;
      tmpC.copy(palette.low).lerp(palette.high, Util.clamp(h / 8 + m1 * .35 + .1, 0, 1) * .65);
      tmpC.multiplyScalar(.9 + m2 * .12);
      tmpC.lerp(palette.rock, Math.max(tRock, highT));
      if (palette.snow && h > snowLine) {
        // Schnee liegt auf sanfteren Hängen; an Steilwänden bleibt Fels
        tmpC.lerp(palette.snow, Util.clamp((h - snowLine) / 5, 0, 1) * (1 - tRock * .75));
      }
      return tmpC;
    };
    /* Gewicht der Seite „x > 0“: weicher Übergang von BLEND Metern beidseits der Regionsgrenze */
    const BLEND = 75, side = d => { const t = Util.clamp(d / BLEND * .5 + .5, 0, 1); return t * t * (3 - 2 * t); };
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getZ(i);                       // lokale +Z = world +Y
      const wx = pos.getX(i), wz = -pos.getY(i);
      const terrainZone = zoneAt(wx, wz);
      const steep = 1 - nrm.getZ(i);               // 0 = flach, →1 = senkrecht (Mesh noch unrotiert: lokale +Z = oben)
      // Großflächige Variation (Wiesenflecken, trockene Stellen) bricht die
      // Kachelung der Grastextur auf
      const m1 = this._vnoise(wx * .021 + 31, wz * .021 - 17);          // [-1,1]
      const m2 = this._vnoise(wx * .075 - 5, wz * .075 + 9);
      let r = 0, g = 0, bl = 0, total = 0;
      if (zones && terrainZone && (Math.abs(wx) < BLEND + 28 || Math.abs(wz) < BLEND + 28)) {
        const fx = side(wx + this._vnoise(wx * .06 + 7, wz * .06) * 28), fz = side(wz + this._vnoise(wx * .06, wz * .06 - 3) * 28);
        for (const [sx, sz, weight] of [[-1, -1, (1 - fx) * (1 - fz)], [1, -1, fx * (1 - fz)], [-1, 1, (1 - fx) * fz], [1, 1, fx * fz]]) {
          const q = weight > 0 && zoneAt(sx * terrainZone.half, sz * terrainZone.half);
          if (!q) continue;
          mixC.copy(shade(q.palette, h, steep, m1, m2));
          r += mixC.r * weight; g += mixC.g * weight; bl += mixC.b * weight; total += weight;
        }
      }
      if (this.currentMap.shade) this.currentMap.shade(tmpC, wx, wz, h, steep, m1, m2);
      if (this.currentMap.shade) { colors[i * 3] = tmpC.r; colors[i * 3 + 1] = tmpC.g; colors[i * 3 + 2] = tmpC.b; }
      else if (total > 0) { colors[i * 3] = r / total; colors[i * 3 + 1] = g / total; colors[i * 3 + 2] = bl / total; }
      else {
        const c = shade(terrainZone ? terrainZone.palette : pal, h, steep, m1, m2);
        colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
      }
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const material = new THREE.MeshStandardMaterial({ map: this._grassTexture(this._texVariant || "city"), vertexColors: true, roughness: 1 });
    /* Große Karten: Gelände in Kacheln, damit nur Sichtbares gezeichnet wird */
    const ground = this.currentMap.tiles ? this._terrainTiles(geo, seg, this.currentMap.tiles, material) : new THREE.Mesh(geo, material);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    this.ground = ground;   // Referenz für Tests
    // Hinweis: Ground ist KEIN shootTarget – Kugeln tasten das Gelände analytisch ab (Performance)
  },

  /* ---------- Map-System ----------
     Mehrere Spielfelder, die zur Laufzeit geladen werden können. Jede Map
     liefert: Spawn-Punkt, Gelände-Parameter (Amplitude/Bergkamm), Himmel/
     Nebel-Farben, Terrain-Palette und ein Layout im Stil der Stadt-Karte.
     Alles wird in eine Root-Group gehängt → Map-Wechsel = dispose + neu bauen. */

  currentMap: null,
  root: null,            // alle Welt-Objekte hängen hier (erleichtert Entsorgen)
  _scene: null,
  _tp: { amp: 1, ridgeStart: .58, ridgeAmp: 17 },   // aktive Gelände-Parameter
  _palette: null,        // aktive Terrain-Farben
  spawnMaxH: 7,          // Gegner-Spawns über dieser Höhe werden abgelehnt

  MAPS: {},              // wird unten befüllt (MAP_DEFS)

  /* Aktive Map bauen/laden – id aus World.MAPS */
  loadMap(scene, id, seed) {
    if (!this.MAT.plaster) this.initShared();   // Materialien/Geometrien einmalig
    this._resetLazy();
    const map = this.MAPS[id] || this.MAPS.stadt;
    this.generationSeed = Number.isInteger(seed) ? seed >>> 0 : this.newSeed();
    this.currentMap = map;
    Game.state.mapId = map.id;
    this.dispose();
    this.HALF = map.half || 200;

    // Gelände-Parameter + Palette der Map übernehmen
    this._tp = Object.assign({ amp: 1, ridgeStart: .58, ridgeAmp: 17 }, map.terrain || {});
    this._palette = map.palette || { low: 0x74914e, high: 0xa8946a, rock: 0x8f887b };
    this.spawnMaxH = map.spawnMaxH === undefined ? 7 : map.spawnMaxH;
    this._texVariant = map.tex || "city";

    // Root-Group für alles, was diese Map erzeugt
    this.root = new THREE.Group();
    scene.add(this.root);
    this._scene = scene;

    // Atmosphäre (Himmel/Nebel) an die Map anpassen
    if (map.sky !== undefined) scene.background = new THREE.Color(map.sky);
    if (map.fog !== undefined && scene.fog) {
      scene.fog.color.setHex(map.fog);
      scene.fog.near = map.fogNear === undefined ? 70 : map.fogNear;
      scene.fog.far = map.fogFar === undefined ? 250 : map.fogFar;
    }

    // Lichtstimmung der Map (Sonne/Himmellicht) – main.js stellt die Referenzen.
    // Immer mit Standardwerten auffüllen, sonst „erbt“ eine Map ohne eigene
    // Werte die Stimmung der zuvor geladenen Karte.
    if (Game.sun) {
      const L = Object.assign({ sun: 0xfff0d8, sunI: 2.1, hemiSky: 0xcfe2ff, hemiGround: 0x4a4a3a, hemiI: .62 }, map.light || {});
      Game.sun.color.setHex(L.sun).convertSRGBToLinear();
      Game.sun.intensity = L.sunI;
      if (Game.hemi) {
        Game.hemi.color.setHex(L.hemiSky).convertSRGBToLinear();
        Game.hemi.groundColor.setHex(L.hemiGround).convertSRGBToLinear();
        Game.hemi.intensity = L.hemiI;
      }
    }

    this.withSeed(this.generationSeed, () => {
      this._clutterQueue.length = 0;
      map.build.call(this, this.root);
      this._buildTacticalCover(this.root, map);
      // Bodendeko erst jetzt: alle Gebäude-Ausschlusszonen sind registriert
      this._flushClutter();

      // Himmelsgewölbe + Sonnen-Scheibe (wird mit der Map disposed)
      this._buildSky(this.root, map);

      // Gelände-Mesh zum Schluss (alle Flatten-Zonen sind registriert)
      this._buildTerrain(this.root);

      // Matrizen aktualisieren: Raycasts brauchen korrekte matrixWorld
      scene.updateMatrixWorld(true);
      this._packStatic(this.root);       // große Insel: feste Teile erst mit ihrer Kachel wieder aufbauen
      // Statische Deko/Gebäude zu wenigen Meshes verschmelzen (Draw-Calls)
      this._batchStatic(this.root);
      if (this.places.length) this._indexBlockers();
      if (this._stream) this.streamUpdate(60, [{ x: map.spawn.x, z: map.spawn.z, load: STREAM_LOAD, drop: STREAM_DROP }]);
      scene.updateMatrixWorld(true);
    });
  },

  _buildTacticalCover(scene, map) {
    const material = map.tex === "jungle" ? this.MAT.woodDark
      : map.tex === "alps" ? this.MAT.rock : this.MAT.concrete;
    for (const [x, z, w, d] of map.cover || []) {
      const y = this.heightAt(x, z);
      const mesh = this.addBox(scene, material, w, 1.8, d, x, y + .9, z,
        { collide: true, blocker: true, shootTarget: true, minimap: map.tex === "jungle" ? "#71684b" : "#6e747b" });
      mesh.userData.tacticalCover = true;
      this.tacticalCover.push(mesh);
    }
  },

  /* ---------- Statisches Batching (Performance) ----------
     Unbewegliche Meshes werden pro Material + 64-m-Zelle zu einem Mesh
     verschmolzen (weniger Draw-Calls, Frustum-Culling bleibt zellweise
     wirksam). Die Original-Meshes bleiben unsichtbar in der Szene: Kugel-/
     Sichtlinien-Raycasts (blockers/shootTargets) laufen unverändert gegen sie. */
  _batchStatic(root) {
    const skip = new Set();
    if (this.skyGroup) this.skyGroup.traverse(o => skip.add(o));
    const groups = new Map();
    const C = 64;
    root.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || skip.has(o) || o === this.ground || (this.ground && o.parent === this.ground) || !o.visible) return;
      const m = o.material, g = o.geometry;
      if (!m || Array.isArray(m) || m.transparent || m.vertexColors || o.renderOrder) return;
      const a = g.attributes;
      if (!a.position || !a.normal || !a.uv) return;
      if (o.matrixWorld.determinant() < 0) return;        // gespiegelte Objekte: Winding würde kippen
      const e = o.matrixWorld.elements;
      const key = m.uuid + "|" + o.castShadow + "|" + o.receiveShadow + "|" + Math.floor(e[12] / C) + "|" + Math.floor(e[14] / C);
      let L = groups.get(key);
      if (!L) groups.set(key, L = []);
      L.push(o);
    });
    const nm = new THREE.Matrix3(), v = new THREE.Vector3();
    let merged = 0, created = 0;
    for (const L of groups.values()) {
      if (L.length < 2) continue;
      let nv = 0, ni = 0;
      for (const o of L) {
        const g = o.geometry;
        nv += g.attributes.position.count;
        ni += g.index ? g.index.count : g.attributes.position.count;
      }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
      const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let vo = 0, io = 0;
      for (const o of L) {
        const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
        const mw = o.matrixWorld;
        nm.getNormalMatrix(mw);
        for (let i = 0; i < P.count; i++) {
          const j = (vo + i) * 3;
          v.fromBufferAttribute(P, i).applyMatrix4(mw);
          pos[j] = v.x; pos[j + 1] = v.y; pos[j + 2] = v.z;
          v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
          nor[j] = v.x; nor[j + 1] = v.y; nor[j + 2] = v.z;
          uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i);
        }
        if (g.index) for (let k = 0; k < g.index.count; k++) idx[io++] = g.index.getX(k) + vo;
        else for (let k = 0; k < P.count; k++) idx[io++] = k + vo;
        vo += P.count;
        o.visible = false;                                   // bleibt für Raycasts erhalten
        merged++;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, L[0].material);
      mesh.castShadow = L[0].castShadow;
      mesh.receiveShadow = L[0].receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.userData.batched = true;
      root.add(mesh);
      created++;
    }
    /* Große Karte: die verdeckten Einzelteile aus der Szene nehmen (Speicher, und three.js rechnet sie sonst
       in jedem Bild mit). Für Treffer und Sichtlinien bleiben sie in ihren Listen – mit fester Weltlage. */
    if (this._grid) {
      const parents = new Set();
      for (const L of groups.values()) for (const o of L) {
        if (o.visible || !o.parent || o.children.length) continue;
        o.matrixWorld.decompose(o.position, o.quaternion, o.scale);
        parents.add(o.parent);
        o.userData.detached = true;
      }
      /* je Elternteil in einem Durchgang: parent.remove() einzeln wäre bei 50 000 Teilen quadratisch */
      for (const p of parents) {
        p.children = p.children.filter(o => { if (!o.userData.detached) return true; o.parent = null; return false; });
      }
      for (const L of groups.values()) for (const o of L) if (o.userData.detached) o.updateMatrixWorld(true);
    }
    this._batchStats = { merged, created };
  },

  /* Alte Map entfernen + alle Zustands-Arrays zurücksetzen */
  dispose() {
    if (this.root && this._scene) {
      this._scene.remove(this.root);
      // Nur nicht-geteilte Geometrien freigeben (UNIT_BOX/_geoCache sind shared;
      // Materialien bleiben, damit ein erneuter Ladevorgang nicht teurer wird)
      const shared = new Set([this.UNIT_BOX]);
      for (const k in this._geoCache) shared.add(this._geoCache[k]);
      this.root.traverse(o => {
        if (o.isMesh && o.geometry && !shared.has(o.geometry)) o.geometry.dispose();
      });
    }
    // Zylinder haben oft zufällige Maße: ohne Leeren wüchse der Cache mit jedem Kartenwechsel
    for (const k in this._geoCache) if (/^c[0-9.]/.test(k)) { this._geoCache[k].dispose(); delete this._geoCache[k]; }
    this.root = null;
    this.colliders.length = 0; this.blockers.length = 0; this.shootTargets.length = 0;
    this.minimapRects.length = 0; this.pickupSpots.length = 0;
    this._excl.length = 0; this._flatZones.length = 0;
    this.house2List.length = 0; this.buildings.length = 0;
    this.tacticalCover.length = 0;
    this.vehicleSpawns.length = 0;
    this.safeZones.length = 0;
    this.traders.length = 0;
    this.openWorldWater.length = 0; this.openWorldBridges.length = 0; this.lighthouses.length = 0;
    this._openWorldZones = null;
    this._grid = null; this.places = []; this._blockerIndex = null; this._stream = null;
    this._helipads.length = 0; this.stiltHuts.length = 0;
    this.furniture.length = 0; this._roads.length = 0; this.treeSpots.length = 0; this.waterRects = [];
    this._clutterQueue.length = 0; this._grades.length = 0;
    this.ground = null;
    this.skyGroup = null;
  },

  /* Abwärtskompatibel: alter Aufruf World.build(scene) lädt die Stadt-Map */
  build(scene) { this.loadMap(scene, "stadt"); },

  _buildOpenWorld(scene) {
    const zones = [
      { map: this.MAPS.stadt, ox: -200, oz: -200 },
      { map: this.MAPS.downtown, ox: 200, oz: -200 },
      { map: this.MAPS.jungle, ox: -200, oz: 200 },
      { map: this.MAPS.alps, ox: 200, oz: 200 },
    ];
    const keys = ["colliders", "blockers", "shootTargets", "minimapRects", "pickupSpots",
      "_excl", "_flatZones", "house2List", "_helipads", "stiltHuts", "buildings",
      "furniture", "tacticalCover", "_roads", "_grades", "treeSpots"];
    const merged = Object.fromEntries(keys.map(key => [key, []]));
    this._openWorldZones = [];

    for (const zone of zones) {
      this.HALF = 200;
      this._tp = zone.map.terrain;
      this._palette = zone.map.palette;
      this._texVariant = zone.map.tex;
      for (const key of keys) this[key] = [];
      for (const riverZ of [-115, 115]) {
        const localX = -zone.ox;
        const localZ = riverZ - zone.oz;
        if (localX >= -200 && localX <= 200 && localZ >= -200 && localZ <= 200) {
          this._addFlatRect(localX - 9, localX + 9, localZ - 15, localZ + 15, 1);
        }
      }
      const region = new THREE.Group();
      region.userData.region = true;
      region.position.set(zone.ox, 0, zone.oz);
      scene.add(region);
      this._buildingOpenWorldZone = true;
      this._legacyGrades = true;                // Verteilung wie bisher erzeugen, danach auf die neuen Höhen nachsetzen
      zone.map.build.call(this, region);
      this._buildTacticalCover(region, zone.map);
      this._flushClutter();
      this._buildingOpenWorldZone = false;
      this._legacyGrades = false;

      const local = Object.fromEntries(keys.map(key => [key, this[key]]));
      this._openWorldZones.push({
        ox: zone.ox, oz: zone.oz, half: 200,
        tp: zone.map.terrain, palette: zone.map.palette,
        flatZones: local._flatZones, grades: local._grades,
      });
      for (const key of keys) {
        merged[key].push(...local[key].map(item => this._offsetZoneItem(key, item, zone.ox, zone.oz)));
      }
    }

    for (const key of keys) this[key] = merged[key];
    this._settleRegions(scene, zones);
    this.HALF = 400;
    this._tp = this.currentMap.terrain;
    this._palette = this.currentMap.palette;
    this._texVariant = this.currentMap.tex;
    this._buildingOpenWorldZone = false;

    this._addOpenWorldOcean(scene);
    for (const riverZ of [-115, 115]) {
      for (const [x, width] of [[-198, 380], [198, 380]]) this._addWaterPlane(scene, x, riverZ, width, 18, .025, this.MAT.water);
      this._addOpenWorldBridge(scene, 0, riverZ);
    }

    // A broad pair of roads joins the four legacy regions at their shared edges.
    this.addRoad(scene, 0, 0, 800, 9, true, .04);
    this.addRoad(scene, 0, 0, 800, 9, false, .04);
    for (const [x, z, s] of [
      [-55, -34, 1.4], [-345, 125, 1.8], [342, 110, 1.5], [260, 320, 2.2],
      [-300, 330, 1.7], [95, -338, 1.6], [355, -320, 2.1], [-70, 355, 1.3],
    ]) this.addRock(scene, x, z, s);
    for (const [x, z] of [[-30, -220], [30, 220], [-220, 30], [220, -30]]) this.addFir(scene, x, z, 1.5);
    for (let i = 0; i < 32; i++) {
      const angle = i * 2.399963 + Util.rand(-.16, .16);
      const radius = Util.rand(275, 350);
      const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
      const region = this._openWorldZones.find(q =>
        x >= q.ox - q.half && x <= q.ox + q.half && z >= q.oz - q.half && z <= q.oz + q.half);
      if (region && region.palette === this.MAPS.jungle.palette) this.addPalm(scene, x, z, Util.rand(.8, 1.5));
      else if (region && region.palette === this.MAPS.alps.palette) this.addFir(scene, x, z, Util.rand(.8, 1.5));
      else if (i % 3 === 0) this.addRock(scene, x, z, Util.rand(.7, 1.8));
      else this.addTree(scene, x, z, Util.rand(.7, 1.4));
    }
    this._addLighthouse(scene, -350, -345);
    this._addLighthouse(scene, 350, 345);

    // Spread driveable vehicles across the connected road network.
    this.vehicleSpawns.push(
      { x: -275, z: -275, yaw: Math.PI / 2 },
      { x: -125, z: -265, yaw: Math.PI / 2 },
      { x: 235, z: -170, yaw: 0 },
      { x: 220, z: 250, yaw: Math.PI },
      { x: -235, z: 270, yaw: -Math.PI / 2 },
      { x: 275, z: 315, yaw: Math.PI }
    );
    this.safeZones.push({ x: -275, z: -235, radius: 24, name: "Waldlager" });
    this.addTrader(scene, -268, -229);
    this.addCampfire(scene, -260, -225);
  },

  /* Die Regionen wurden auf ihrem ursprünglichen Gelände erzeugt (gleiche Zufallsfolge, gleiche Plätze).
     Jetzt wird alles auf die weich auslaufenden Höhen nachgesetzt. */
  _settleRegions(scene, zones) {
    const anchorAt = this._anchorTrees(), m4 = new THREE.Matrix4(), v = new THREE.Vector3();
    const delta = (x, z) => this.heightAt(x, z) - this.oldHeightAt(x, z);
    for (const region of scene.children.filter(c => c.userData.region)) {
      const { x: ox, z: oz } = region.position;
      for (const child of region.children) {
        const g = child.geometry;
        if (child.isInstancedMesh) {
          for (let i = 0; i < child.count; i++) {
            child.getMatrixAt(i, m4); v.setFromMatrixPosition(m4);
            m4.elements[13] += delta(v.x + child.position.x + ox, v.z + child.position.z + oz);
            child.setMatrixAt(i, m4);
          }
          child.instanceMatrix.needsUpdate = true;
        } else if (child.isMesh && g && child.position.x === 0 && child.position.z === 0 && g !== this.UNIT_BOX && g.attributes.position.count > 24) {
          const p = g.attributes.position;                       // Straßenbänder: je Eckpunkt
          for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + delta(p.getX(i) + ox, p.getZ(i) + oz));
          p.needsUpdate = true; g.computeBoundingSphere();
        } else {
          const a = anchorAt(child.position.x + ox, child.position.z + oz);
          const low = g && g.boundingBox !== undefined ? (g.boundingBox || (g.computeBoundingBox(), g.boundingBox)) : null;
          child.position.y += this._shiftFor(a.x, a.z, low ? child.position.y + low.min.y * child.scale.y : null);
        }
      }
    }
    this._settleObjects([], this.colliders, anchorAt);
    scene.updateMatrixWorld(true);
  },

  /* Baumteile gehören zusammen: alle um die Höhenänderung am Stamm verschieben */
  _anchorTrees() {
    const cells = new Map(), key = (x, z) => Math.floor(x / 4) + ":" + Math.floor(z / 4);
    for (const t of this.treeSpots) { const k = key(t.x, t.z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); }
    return (x, z) => {
      let best = null, bd = 1.6;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of cells.get(key(x + i * 4, z + j * 4)) || []) {
        const d = Math.max(Math.abs(t.x - x), Math.abs(t.z - z));
        if (d < bd) { bd = d; best = t; }
      }
      return best || { x, z };
    };
  },

  /* Um wie viel rückt ein Ding mit Unterkante base? Maßgeblich ist der Boden, auf dem es gebaut wurde:
     Liegt seine Mitte über einer früheren Steilwand, zählt die nächste Stelle auf seiner eigenen Höhe. */
  _shiftFor(x, z, base) {
    const delta = (px, pz) => this.heightAt(px, pz) - this.oldHeightAt(px, pz);
    const d = delta(x, z), old = base === null ? 0 : this.oldHeightAt(x, z);
    if (base === null || base - old < 1.5) return d;
    const cliff = [[7, 0], [-7, 0], [0, 7], [0, -7]].some(([dx, dz]) => Math.abs(this.oldHeightAt(x + dx, z + dz) - old) > 10);
    if (!cliff) return d;                                   // Dächer, Seile usw.: hängen zu Recht über dem Boden
    for (let r = 1; r <= 9; r++) for (let a = 0; a < 16; a++) {
      const px = x + Math.cos(a * Math.PI / 8) * r, pz = z + Math.sin(a * Math.PI / 8) * r;
      if (Math.abs(this.oldHeightAt(px, pz) - base) < 1) return delta(px, pz);
    }
    return d;
  },

  _settleObjects(meshes, colliders, anchorAt) {
    const delta = (x, z) => this.heightAt(x, z) - this.oldHeightAt(x, z);
    for (const m of meshes) {
      if (!m.isMesh) continue;
      const a = anchorAt(m.position.x, m.position.z);
      m.position.y += delta(a.x, a.z);
    }
    for (const c of colliders) {
      if (!Number.isFinite(c.minY)) continue;
      const d = this._shiftFor((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2, c.minY);
      c.minY += d; c.maxY += d;
    }
  },

  /* Händlerstand: Tresen (mit Kollision), Person dahinter, Schild */
  addTrader(scene, x, z) {
    const h = this.heightAt(x, z), M = this.MAT, deco = { castShadow: false };
    this.addBox(scene, M.wood, 2.2, 1, .7, x, h + .5, z, { collide: true, blocker: true, shootTarget: true });
    for (const dx of [-1.2, 1.2]) this.addBox(scene, M.woodDark, .12, 2.6, .12, x + dx, h + 1.3, z - 1, deco);
    this.addBox(scene, M.roofRed, 2.8, .12, 1.8, x, h + 2.65, z - .5, deco);
    this.addBox(scene, M.containerG, .6, .85, .35, x, h + 1.05, z - .8, deco);
    this.addBox(scene, M.plaster, .36, .36, .36, x, h + 1.7, z - .8, deco);
    this.addBox(scene, M.hay, .7, .1, .5, x, h + 1.94, z - .8, deco);
    this.traders.push({ x, z });
    this.minimapRects.push({ x, z, w: 6, d: 6, c: "#f2c14e" });
  },

  inSafeZone(x, z) {
    return this.safeZones.some(zone => Math.hypot(x - zone.x, z - zone.z) <= zone.radius);
  },

  _buildFrontier(scene) {
    this._buildOpenWorld(scene);
    const fromMesh = scene.children.length, fromCollider = this.colliders.length;
    this._legacyGrades = true;
    this._rawEdge = true;                       // wie bisher erzeugen (gleiche Zufallsfolge), danach nachsetzen
    this.HALF = 600;
    this._tp = { amp: 1.35, ridgeStart: .72, ridgeAmp: 48 };
    const sites = [
      { x: -495, z: -130, type: "farm" },
      { x: 485, z: -185, type: "port" },
      { x: -500, z: 180, type: "farm" },
      { x: 505, z: 210, type: "port" },
    ];
    for (const site of sites) {
      this._addFlatRect(site.x - 18, site.x + 18, site.z - 18, site.z + 18, 12);
      const y = this.heightAt(site.x, site.z);
      if (site.type === "farm") {
        this.buildHouse(scene, site.x, site.z, 10, 8, { wallMat: this.MAT.wood, chimney: true });
        this.addBox(scene, this.MAT.woodDark, 8, 1.1, .6, site.x + 9, y + .55, site.z + 5, { collide: true });
      } else {
        this.buildWarehouse(scene, site.x, site.z, 13, 10, {});
        this.addBox(scene, this.MAT.wood, 12, .5, 2, site.x, y + .25, site.z + 10, { collide: true });
      }
      this.pickupSpots.push({ x: site.x + 4, z: site.z + 12, type: "supply", source: site.type });
      if (site.type === "port") this.addTrader(scene, site.x - 4, site.z + 13);
      this.minimapRects.push({ x: site.x, z: site.z, w: 18, d: 18, c: site.type === "farm" ? "#8f9458" : "#547785" });
      this.vehicleSpawns.push({ x: site.x - 9, z: site.z + 2, yaw: site.type === "farm" ? 0 : Math.PI / 2 });
    }

    for (let i = 0; i < 180; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 425 + Math.random() * 155;
      const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
      if (this.heightAt(x, z) < 34 && Math.random() < .72) this.addFir(scene, x, z, Util.rand(1.1, 2));
      else this.addRock(scene, x, z, Util.rand(.7, 1.6));
    }
    this.pickupSpots.push(
      { x: -480, z: -140, type: "supply", source: "farm" },
      { x: 480, z: -170, type: "supply", source: "port" },
      { x: -480, z: 180, type: "supply", source: "farm" },
      { x: 480, z: 210, type: "supply", source: "port" }
    );
    this._rawEdge = false;
    this._legacyGrades = false;
    this._settleObjects(scene.children.slice(fromMesh), this.colliders.slice(fromCollider), this._anchorTrees());
  },

  _addWaterPlane(scene, x, z, width, depth, y, material) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    scene.add(mesh);
    this.openWorldWater.push(mesh);
    if (mesh.material === this.MAT.water) this.waterRects.push({ x, z, w: width, d: depth });
    return mesh;
  },

  _addOpenWorldOcean(scene) {
    const half = this.currentMap && this.currentMap.id === "frontier" ? 600 : 400;
    const span = half * 2 + 700;
    const edge = half + 350;
    const oceanTiles = [
      [0, -edge, span, 700], [0, edge, span, 700],
      [-edge, 0, 700, half * 2], [edge, 0, 700, half * 2],
    ];
    for (const [x, z, w, d] of oceanTiles) this._addWaterPlane(scene, x, z, w, d, -.35, this.MAT.water);
    const sand = M(0xd4c19a);
    for (const [x, z, w, d] of [
      [0, -390, 800, 18], [0, 390, 800, 18], [-390, 0, 18, 800], [390, 0, 18, 800],
    ]) {
      const strip = this._addWaterPlane(scene, x, z, w, d, .025, sand);
      if (half > 400) strip.visible = false;       // Grenzland: dort ist kein Ufer, sondern Wiese
    }
  },

  _addLighthouse(scene, x, z) {
    const y = this.heightAt(x, z);
    this.addBox(scene, this.MAT.concrete, 8, .45, 8, x, y + .22, z, { collide: true });
    const tower = new THREE.Mesh(this.cyl(2.5, 15, 14), M(0xe4dfd1));
    tower.position.set(x, y + 7.95, z);
    tower.castShadow = tower.receiveShadow = true;
    scene.add(tower);
    const stripe = new THREE.Mesh(this.cyl(2.54, 1.15, 14), M(0xb7473d));
    stripe.position.set(x, y + 5.2, z);
    scene.add(stripe);
    const upperStripe = stripe.clone();
    upperStripe.position.y = y + 10.1;
    scene.add(upperStripe);
    const gallery = new THREE.Mesh(this.cyl(3.1, .32, 16), this.MAT.metalDark);
    gallery.position.set(x, y + 15.7, z);
    scene.add(gallery);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.9, 2.2, 14), this.MAT.roofRed);
    roof.position.set(x, y + 17, z);
    roof.castShadow = true;
    scene.add(roof);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(.55, 10, 8), this.MAT.lampGlow);
    lamp.position.set(x, y + 15.1, z);
    scene.add(lamp);
    this.colliders.push({ minX: x - 2.6, maxX: x + 2.6, minZ: z - 2.6, maxZ: z + 2.6, minY: y, maxY: y + 15 });
    this.blockers.push(tower, stripe, upperStripe);
    this.shootTargets.push(tower, stripe, upperStripe);
    this.minimapRects.push({ x, z, w: 8, d: 8, c: "#e5d19b" });
    this.lighthouses.push({ x, z, height: 17 });
  },

  _addOpenWorldBridge(scene, x, z) {
    const y = this.heightAt(x, z);
    this.addBox(scene, this.MAT.woodDark, 10, .16, 28, x, y + .08, z, {});
    for (const side of [-1, 1]) this.addBox(scene, this.MAT.metalDark, .18, .8, 26, x + side * 4.8, y + .55, z, {});
    this.colliders.push({
      minX: x - 5, maxX: x + 5, minZ: z - 14, maxZ: z + 14,
      minY: y, maxY: y + .16,
    });
    this.minimapRects.push({ x, z, w: 10, d: 28, c: "#a68a62" });
    this.openWorldBridges.push({ x, z });
  },

  _offsetZoneItem(key, item, ox, oz) {
    if (key === "blockers" || key === "shootTargets" || key === "tacticalCover") return item;
    const out = Object.assign({}, item);
    const offset = (xKey, zKey) => {
      if (Number.isFinite(out[xKey])) out[xKey] += ox;
      if (Number.isFinite(out[zKey])) out[zKey] += oz;
    };
    if (key === "colliders") {
      out.minX += ox; out.maxX += ox; out.minZ += oz; out.maxZ += oz;
    } else if (key === "_roads") {
      out.x1 += ox; out.x2 += ox; out.z1 += oz; out.z2 += oz;
    } else if (key === "_grades") {
      out.x1 += ox; out.x2 += ox; out.z1 += oz; out.z2 += oz;
    } else if (key === "_flatZones" || key === "_excl") {
      offset("x", "z"); offset("minX", "minZ"); offset("maxX", "maxZ");
    } else if (key === "house2List") {
      for (const k of ["cx", "stX", "xB", "coreX0", "roomDoorX"]) if (Number.isFinite(out[k])) out[k] += ox;
      for (const k of ["cz", "stZ1", "doorZ", "wallZ"]) if (Number.isFinite(out[k])) out[k] += oz;
    } else if (key === "stiltHuts" || key === "buildings") offset("cx", "cz");
    else offset("x", "z"); // pickups, minimap entries and helipads
    return out;
  },

  /* ---------- Map: Stadt (bestehende Karte: Wohnen/Laden/Industrie) ---------- */
  _buildStadt(scene) {
    /* ----- Terrasse: Stadt + Industriegebiet (Norden), breiter Blend ins
       Hügelland – so bleibt der Übergang auch an steilen Flanken begehbar ----- */
    this._addFlatRect(-178, 192, -190, -26, 80);

    // Außengrenze
    if (!this._buildingOpenWorldZone) {
      const B = this.HALF + .5, BL = this.HALF * 2 + 2;
      for (const [x, z, w, d] of [[0, -B, BL, 1], [0, B, BL, 1], [-B, 0, 1, BL], [B, 0, 1, BL]]) {
        this.addBox(scene, this.MAT.boundary, w, 5, d, x, 2.5, z, { collide: true, blocker: true, shootTarget: true, minimap: "#5c6470" });
      }
    }

    /* ----- Straßennetz (Stadtgrid) ---- */
    const road = (x1, z1, x2, z2, w) => {
      this._roads.push({ x1, z1, x2, z2, w });
      if (Math.abs(z2 - z1) < Math.abs(x2 - x1)) this.addRoad(scene, (x1 + x2) / 2, z1, Math.abs(x2 - x1), w, true);
      else this.addRoad(scene, x1, (z1 + z2) / 2, Math.abs(z2 - z1), w, false, .03);
    };
    road(-192, -75, 192, -75, 9);     // Hauptallee O-W: Stadt → Industriegebiet
    road(-186, -145, 30, -145, 8);    // Nebenstraße O-W (nördliche Stadt)
    road(-145, -186, -145, -26, 8);   // N-S-Straße West
    road(-75, -186, -75, -26, 8);     // N-S-Allee (Spieler-Spawn am Südende)
    road(15, -186, 15, -26, 8);       // N-S-Straße Ost

    /* ----- Block A: Wohnen (nördlich der Hauptallee) ---- */
    this.buildHouse2(scene, -133, -86, 11, 9, { wallMat: this.MAT.plaster, chimney: true });
    this.buildHouse(scene, -117, -86, 9, 8, { wallMat: this.MAT.brick, roofMat: this.MAT.roofGrey });
    this.buildHouse2(scene, -101, -86, 10, 9, { wallMat: this.MAT.plaster2 });
    this.buildHouse(scene, -87, -86, 8, 8, { wallMat: this.MAT.plaster, roofMat: this.MAT.roofRed });

    this.buildHouse2(scene, -133, -134, 10, 9, { face: "N", wallMat: this.MAT.brick });
    this.buildHouse(scene, -117, -134, 9, 8, { wallMat: this.MAT.plaster2, roofMat: this.MAT.roofGrey });
    this.buildHouse2(scene, -101, -134, 11, 9, { face: "N", wallMat: this.MAT.plaster });
    this.buildHouse(scene, -87, -134, 8, 8, { wallMat: this.MAT.brick, roofMat: this.MAT.roofRed, chimney: true });

    /* ----- Block B: Ladenzeile + Wohnen (südlich der Hauptallee) ---- */
    this.buildShop(scene, -133, -62, 12, 8, { face: "N", accentMat: this.MAT.containerB });
    this.buildHouse2(scene, -117, -62, 10, 9, { face: "N", wallMat: this.MAT.plaster });
    this.buildHouse(scene, -101, -62, 9, 8, { wallMat: this.MAT.plaster, roofMat: this.MAT.roofRed });
    this.buildHouse(scene, -87, -62, 8, 8, { wallMat: this.MAT.plaster2, roofMat: this.MAT.roofGrey, chimney: true });

    /* ----- Block C: Wohnen gemischt (östlich der N-S-Allee) ---- */
    this.buildHouse2(scene, -58, -86, 10, 9, { wallMat: this.MAT.plaster2 });
    this.buildHouse(scene, -42, -86, 9, 8, { wallMat: this.MAT.brick, roofMat: this.MAT.roofGrey });
    this.buildShop(scene, -24, -86, 13, 9, { accentMat: this.MAT.containerG });
    this.buildHouse(scene, -4, -86, 9, 8, { wallMat: this.MAT.plaster, roofMat: this.MAT.roofRed });

    this.buildHouse(scene, -58, -134, 9, 8, { wallMat: this.MAT.plaster2, roofMat: this.MAT.roofGrey });
    this.buildHouse2(scene, -42, -134, 10, 9, { face: "N", wallMat: this.MAT.brick });
    this.buildHouse(scene, -26, -134, 8, 8, { wallMat: this.MAT.plaster, roofMat: this.MAT.roofRed, chimney: true });

    /* ----- Block D: Gewerbe/Wohnen (östlich der N-S-Straße Ost) ---- */
    this.buildShop(scene, 34, -86, 12, 9, { accentMat: this.MAT.containerO });
    this.buildHouse2(scene, 58, -118, 15, 10, { wallMat: this.MAT.plaster2, chimney: true });   // großes Mehrfamilienhaus
    this.buildShop(scene, 78, -86, 12, 9, { accentMat: this.MAT.containerB });

    /* ----- Block E: Stadtpark (Brunnen, Statue, Spielplatz, Bänke) ---- */
    this.addFountain(scene, -30, -50, 2.6);
    this.addStatue(scene, -46, -57);
    this.addPlayground(scene, -14, -42);
    for (const [bx, bz, br] of [[-35, -46, Math.PI / 2], [-25, -46, Math.PI / 2],
                                [-30, -44.5, 0], [-30, -55.5, Math.PI]]) {
      this.addBench(scene, bx, bz, br);
    }
    this.addBin(scene, -26.5, -47.5); this.addBin(scene, -33.5, -52.5);
    this._scatterIn(scene, 8, (x, z) => this.addTree(scene, x, z), -66, 6, -66, -34, 2);
    this.addCrate(scene, -40, -50);

    /* ----- Block F: Marktzeile + Parkplatz (südöstlich) ---- */
    this.buildShop(scene, 40, -62, 12, 8, { face: "N", accentMat: this.MAT.containerR });
    // Marktstände mit Buntmarkisen vor dem Laden + Kisten als Ware
    const stallMats = [this.MAT.containerR, this.MAT.containerG, this.MAT.containerO, this.MAT.containerB];
    for (let i = 0; i < 4; i++) {
      this.addMarketStall(scene, 26 + i * 9, -53, stallMats[i]);
      if (i % 2 === 0) this.addCrate(scene, 27.5 + i * 9, -51);
    }
    this.addBin(scene, 34, -51);

    /* ----- Nördlicher Stadtrand: Schrebergärten (eingezäunte Parzellen) ---- */
    const garden = (x1, z1, x2, z2) => {
      this.addFence(scene, x1, z1, x2, z2);
      this.addFence(scene, x1, z2, x2, z2);
      this.addFence(scene, x1, z1, x1, z2);
      this.addFence(scene, x2, z1, x2, z2);
      // kleines Gartenhaus (geschlossen, als Deckung)
      const gx = x1 + 3.5, gz = z1 + 3;
      this.addBox(scene, this.MAT.wood, 2.4, 2.3, 2.2, gx, 1.15, gz,
        { collide: true, blocker: true, shootTarget: true });
      this.addBox(scene, this.MAT.roofGrey, 2.9, .18, 2.7, gx, 2.4, gz, {});
      this._excl.push({ minX: gx - 3, maxX: gx + 3, minZ: gz - 3, maxZ: gz + 3 });
      this.addCrate(scene, (x1 + x2) / 2 - 3, (z1 + z2) / 2);
      this.addBarrel(scene, (x1 + x2) / 2 + 2.5, (z1 + z2) / 2 + 1);
      if (this._scatterOk((x1 + x2) / 2, (z1 + z2) / 2 - 4, 1)) this.addTree(scene, (x1 + x2) / 2, (z1 + z2) / 2 - 4);
    };
    garden(-180, -178, -155, -156);
    garden(-135, -180, -105, -158);
    garden(-65, -180, -35, -158);

    /* ----- Industriegebiet (Osten) ---- */
    this.buildWarehouse(scene, 150, -95, 24, 15, {});
    this.buildWarehouse(scene, 150, -140, 18, 13, { mat: this.MAT.metalDark });
    this.addWaterTower(scene, 183, -72);

    // Container-Stapel im Freien (Deckungsgeflecht) – folgen dem Gelände
    const yardMats = [this.MAT.containerR, this.MAT.containerB, this.MAT.containerO, this.MAT.containerG];
    let yi = 0;
    for (const [x, z] of [[128, -58], [145, -50], [162, -60], [176, -46], [125, -118], [172, -122]]) {
      const hc = this.heightAt(x, z);
      this.addBox(scene, yardMats[yi++ % 4], 6, 2.6, 2.5, x, 1.3 + hc, z, { collide: true, blocker: true, shootTarget: true, minimap: "#b06a2a" });
      if (Math.random() < .5) this.addBox(scene, yardMats[yi++ % 4], 6, 2.6, 2.5, x + Util.rand(-1, 1), 3.9 + hc, z, {});
    }
    this._scatterIn(scene, 8, (x, z) => this.addBarrel(scene, x, z), 120, 188, -165, -35, 2);

    /* ----- Süden: Felder & Natur ----- */
    // Bauernhof
    this.buildHouse(scene, -70, 55, 10, 8, { wallMat: this.MAT.plaster2, roofMat: this.MAT.roofRed, chimney: true });
    // Scheune (offene Front)
    const sx = -30, sz = 80, sw = 14, sd = 10, sh = 4.5;
    this._addFlatCircle(sx, sz, Math.max(sw, sd) * .75 + 4);               // Grundstück ebnen
    this.buildings.push({ cx: sx, cz: sz, w: sw, d: sd });
    this.minimapRects.push({ x: sx, z: sz, w: sw, d: sd, c: "#8a6f4d" });   // Grundriss für Minimap
    this.buildWallRun(scene, sx - sw / 2, sz - sd / 2, sx + sw / 2, sz - sd / 2, sh, .3, this.MAT.wood, [], {});
    this.buildWallRun(scene, sx - sw / 2, sz + sd / 2, sx + sw / 2, sz + sd / 2, sh, .3, this.MAT.wood, [{ c: sw * .5, w: 4.5, b: 0, top: sh - .8 }], {});
    // Seitenwände über volle Tiefe → Ecken ohne Lücken
    this.buildWallRun(scene, sx - sw / 2, sz - sd / 2, sx - sw / 2, sz + sd / 2, sh, .3, this.MAT.wood, [], {});
    this.buildWallRun(scene, sx + sw / 2, sz - sd / 2, sx + sw / 2, sz + sd / 2, sh, .3, this.MAT.wood, [], {});
    this.addBox(scene, this.MAT.roofGrey, sw + 1.2, .3, sd + 1.2, sx, sh + .15, sz,
      { blocker: true, shootTarget: true });
    for (let i = 0; i < 4; i++) {   // Heuballen
      this.addBox(scene, this.MAT.hay, 1.2, .9, .8, sx + Util.rand(-4, 4), .45, sz + Util.rand(-3, 3), { collide: true, shootTarget: true });
    }
    this._excl.push({ minX: sx - sw / 2 - 4, maxX: sx + sw / 2 + 4, minZ: sz - sd / 2 - 4, maxZ: sz + sd / 2 + 4 });

    // Zäune um die Felder
    this.addFence(scene, -95, 35, -45, 35);
    this.addFence(scene, -95, 35, -95, 78);
    this.addFence(scene, -12, 62, -12, 98);

    /* ----- Wald & Natur (außerhalb der Stadt) ---- */
    this._scatterIn(scene, 26, (x, z) => this.addTree(scene, x, z), -185, -40, 5, 150, 2.5);   // Südwest-Wald
    this._scatterIn(scene, 20, (x, z) => this.addTree(scene, x, z), 120, 190, -20, 130, 2.5);  // Ost-Wald
    this._scatter(scene, 18, (x, z) => this.addTree(scene, x, z), 2.5);                        // Einzelbäume/Gärten
    this._scatterIn(scene, 24, (x, z) => this.addRock(scene, x, z, Util.rand(.8, 2)), -170, 170, 30, 185, 2);

    /* ----- Laternen entlang der Hauptallee und Achsen ---- */
    for (const [x, z] of [
      [-165, -80.5], [-125, -68.5], [-95, -80.5], [-55, -68.5], [-20, -80.5],
      [30, -68.5], [70, -80.5], [110, -68.5], [150, -80.5],
      [-69, -105], [-81, -160], [21, -120]]) this.addLamp(scene, x, z);

    /* ----- Straßenmobiliar: Ampeln, Zebrastreifen, Haltestelle, Zellen ---- */
    for (const x of [-75, 15]) {
      this.addTrafficLight(scene, x - 6, -80.5);
      this.addCrosswalk(scene, x, -75, true);
    }
    this.addBusStop(scene, -95, -69);
    this.addPhoneBooth(scene, -20, -81);
    this.addBillboard(scene, 100, -81, true);
    this.addBin(scene, -70, -70);

    /* ----- Ground-Clutter: Gras + Parkblumen (InstancedMesh) ---- */
    this.addClutter(scene, { count: 240, type: "tuft", colors: [0x5d7a38, 0x6f8a45] });
    this.addClutter(scene, { count: 110, type: "flower", minX: -66, maxX: 6, minZ: -66, maxZ: -34,
      colors: [0xd8b23a, 0xc85a4a, 0xe8e4d8, 0x9a6fc8] });

    /* ----- Parkende Autos & Roller ---- */
    for (const x of [-165, -125, -105, -60, -35, 30, 55, 95, 130, 170]) this.addCar(scene, x, -77, true);
    for (const x of [-160, -115, -55, -25, 45, 85]) this.addCar(scene, x, -72.5, true);
    this.addCar(scene, -77, -100, false); this.addCar(scene, -73, -125, false); this.addCar(scene, -77, -165, false);
    this.addCar(scene, -143, -110, false);
    for (const [x, z] of [[-130, -68.5], [-98, -68.5], [37, -68.5]]) this.addMoped(scene, x, z, true);

    // Kisten & Fässer in den Gassen der Stadt
    this.addCrate(scene, -120, -110); this.addCrate(scene, -50, -112);
    this.addBarrel(scene, -84, -110); this.addBarrel(scene, -85.2, -111);
    this.addCrate(scene, -120, -53); this.addBarrel(scene, -95, -53);

    /* ----- Pickup-Positionen (Munition/Health verteilt) ---- */
    const extraSpots = [
      { x: -30, z: -50, type: "weapon" },     // Stadtpark
      { x: 125, z: -64, type: "ammo" },       // Industrie-Hof
      { x: 170, z: -110, type: "health" },    // Industrie-Norden
      { x: -60, z: 45, type: "ammo" },        // Bauernhof
      { x: -120, z: 95, type: "weapon" },     // Südwest-Wald
      { x: -100, z: -168, type: "ammo" },     // Schrebergärten
      { x: 170, z: -35, type: "health" },     // Industrie-Süden
    ];
    this.pickupSpots.push(...extraSpots);
  },

  /* ---------- Map: Downtown (Wolkenkratzer mit Treppenhäusern) ---------- */
  /* ================= New-York-Bausteine (Downtown) ================= */

  // Material mit Weltkoordinaten-Textur (Textur je Art gecacht)
  _texturedMat(color, kind, meters, rough, metal) {
    const key = "surf_" + kind;
    if (!this._texCache[key]) this._texCache[key] = kind === "facade" || kind === "curtain" ? this._facadeTex(kind) : this._surfaceTex(kind);
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).convertSRGBToLinear(),
      roughness: rough === undefined ? .85 : rough, metalness: metal || 0, map: this._texCache[key] });
    this._worldUV(m, meters);
    return m;
  },

  /* Fassaden-Textur: 2 Fensterachsen × 2 Etagen (Kachel = 6 m). Fenster dunkel
     spiegelnd, einige hell (Licht/Jalousien). "curtain" = Glasvorhangfassade. */
  _facadeTex(kind) {
    return this._canvasTex(256, (g, S) => {
      g.fillStyle = "#f0f0f0"; g.fillRect(0, 0, S, S);
      this._speckle(g, S, 1500, .08, 2);
      for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
        const x0 = bx * 128, y0 = by * 128;
        const lit = Math.random() < .18;
        const wx = kind === "curtain" ? 6 : 26, ww = kind === "curtain" ? 116 : 76;
        const wy = kind === "curtain" ? 8 : 24, wh = kind === "curtain" ? 112 : 74;
        const gr = g.createLinearGradient(x0, y0 + wy, x0 + ww, y0 + wy + wh);
        if (lit) { gr.addColorStop(0, "#d9c79a"); gr.addColorStop(1, "#a8946a"); }
        else if (kind === "curtain") { gr.addColorStop(0, "#b4c8da"); gr.addColorStop(.5, "#6f879c"); gr.addColorStop(1, "#91a9bd"); }
        else { gr.addColorStop(0, "#4a5a6c"); gr.addColorStop(.5, "#26303b"); gr.addColorStop(1, "#3a4756"); }
        g.fillStyle = gr;
        g.fillRect(x0 + wx, y0 + wy, ww, wh);
        g.fillStyle = "rgba(255,255,255,.55)";                // Fensterbank/Sturz
        if (kind !== "curtain") { g.fillRect(x0 + wx - 4, y0 + wy + wh, ww + 8, 5); g.fillRect(x0 + wx - 2, y0 + wy - 4, ww + 4, 4); }
        g.fillStyle = "rgba(20,24,28,.6)";                    // Sprosse
        g.fillRect(x0 + wx + ww / 2 - 1, y0 + wy, 2, wh);
        if (kind === "curtain") g.fillRect(x0 + wx, y0 + wy + wh / 2, ww, 2);
      }
    });
  },

  _nycInit() {
    if (this.MAT.facadeLime) return;
    this.MAT.facadeLime  = this._texturedMat(0xd6ccb8, "facade", 6);
    this.MAT.facadeBrown = this._texturedMat(0x8c5a44, "facade", 6);
    this.MAT.facadeGrey  = this._texturedMat(0xa9adb2, "facade", 6);
    this.MAT.curtain     = this._texturedMat(0xc9d8e4, "curtain", 6, .2, .35);
    this.MAT.brownstone  = this._texturedMat(0x7a4e3c, "brick", 1.6);
    this.MAT.roofTar     = this._texturedMat(0x55585c, "concrete", 4);
    this.MAT.sidewalk    = this._texturedMat(0xb9b6ae, "concrete", 2.5);
    this.MAT.storefront  = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x1d252e).convertSRGBToLinear(), roughness: .2, metalness: .5 });
    this.MAT.fireEscape  = M(0x1f2226);
    this.MAT.nycGreen    = M(0x2f5e45);
    this.MAT.taxi        = M(0xf2bd1d);
  },

  /* Wolkenkratzer (nicht begehbar): bis zu 3 Rückstufungen (Art-déco),
     Ladenzone im EG, Dachaufbau. Ein Collider für den Sockelblock. */
  addSkyscraper(scene, cx, cz, w, d, H, opts) {
    opts = opts || {};
    this._nycInit();
    const fac = opts.mat || this.MAT.facadeLime;
    const mats = [fac, fac, this.MAT.roofTar, this.MAT.roofTar, fac, fac];   // Box-Seiten: ±x, ±y, ±z
    const tiers = H > 55 ? [[1, .58], [.78, .26], [.56, .16]] : H > 32 ? [[1, .7], [.75, .3]] : [[1, 1]];
    let y = 0, tw = w, td = d;
    for (let i = 0; i < tiers.length; i++) {
      const [k, frac] = tiers[i];
      tw = w * k; td = d * k;
      const th = H * frac;
      this.addBox(scene, mats, tw, th, td, cx, y + th / 2, cz,
        { collide: i === 0, blocker: true, shootTarget: true });
      y += th;
    }
    // Ladenzone: dunkle Schaufensterbänder + Gesims
    this.addBox(scene, this.MAT.storefront, w + .12, 3.4, d + .12, cx, 1.7, cz, { castShadow: false });
    this.addBox(scene, this.MAT.roofTar, w + .5, .35, d + .5, cx, 3.6, cz, { castShadow: false });
    // Dachaufbau
    const top = opts.top || Util.pick(["water", "water", "spire", "antenna", "crown"]);
    if (top === "water") this.addRoofWaterTank(scene, cx + tw * .18, y, cz - td * .15);
    else if (top === "spire") {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(Math.min(tw, td) * .32, H * .22, 8), this.MAT.metal);
      sp.position.set(cx, y + H * .11, cz); sp.castShadow = true; scene.add(sp);
    } else if (top === "antenna") {
      this.addBox(scene, this.MAT.metalDark, .4, H * .2, .4, cx, y + H * .1, cz, {});
      this.addBox(scene, this.MAT.metalDark, tw * .4, 2, td * .4, cx, y + 1, cz, {});
    } else {
      this.addBox(scene, this.MAT.metal, tw * .7, 3, td * .7, cx, y + 1.5, cz, {});
      this.addBox(scene, this.MAT.metal, tw * .4, 4, td * .4, cx, y + 5, cz, {});
    }
    this._addFlatRect(cx - w / 2 - 2, cx + w / 2 + 2, cz - d / 2 - 2, cz + d / 2 + 2, 6);
    this._excl.push({ minX: cx - w / 2 - 2, maxX: cx + w / 2 + 2, minZ: cz - d / 2 - 2, maxZ: cz + d / 2 + 2 });
    this.minimapRects.push({ x: cx, z: cz, w, d, c: "#4f5866" });
  },

  // Typischer NYC-Holzwassertank auf Stahlgestell (Dach)
  addRoofWaterTank(scene, x, y, z) {
    this.addBox(scene, this.MAT.fireEscape, 3.2, 2.4, 3.2, x, y + 1.2, z, { castShadow: true });
    const tank = new THREE.Mesh(this.cyl(1.6, 3.2, 12), this.MAT.woodDark);
    tank.position.set(x, y + 4, z); tank.castShadow = true; scene.add(tank);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.75, 1.3, 12), this.MAT.metalDark);
    cap.position.set(x, y + 6.25, z); cap.castShadow = true; scene.add(cap);
  },

  // Gelbes Taxi = Auto in Taxigelb + Dachschild
  addTaxi(scene, x, z, alongX) {
    this._nycInit();
    this.addCar(scene, x, z, alongX, 0xf2bd1d);
    this.addBox(scene, this.MAT.whiteMark, alongX ? .5 : .9, .25, alongX ? .9 : .5, x, this.heightAt(x, z) + 1.62, z, { castShadow: false });
  },

  addHydrant(scene, x, z) {
    const h = this.heightAt(x, z);
    const b = new THREE.Mesh(this.cyl(.16, .7, 8), M(0xb3261e));
    b.position.set(x, h + .35, z); b.castShadow = true; scene.add(b);
    const c = new THREE.Mesh(new THREE.SphereGeometry(.17, 8, 6), M(0xb3261e));
    c.position.set(x, h + .72, z); scene.add(c);
  },

  // U-Bahn-Abgang: grünes Geländer (3 Seiten, Collider), dunkle Treppe, Kugelleuchten
  addSubwayEntrance(scene, x, z, alongX) {
    this._nycInit();
    const h = this.heightAt(x, z);
    const L = 4.2, Wd = 2.2;
    const lx = alongX ? L : Wd, lz = alongX ? Wd : L;
    this.addBox(scene, this.MAT.storefront, lx - .2, .05, lz - .2, x, h + .03, z, { castShadow: false });
    const rail = (rx, rz, rw, rd) => this.addBox(scene, this.MAT.nycGreen, rw, 1.0, rd, rx, h + .5, rz,
      { collide: true, blocker: true, shootTarget: true });
    if (alongX) { rail(x, z - Wd / 2, L, .1); rail(x, z + Wd / 2, L, .1); rail(x - L / 2, z, .1, Wd); }
    else { rail(x - Wd / 2, z, .1, L); rail(x + Wd / 2, z, .1, L); rail(x, z - L / 2, Wd, .1); }
    for (const s of [-1, 1]) {
      const px = x + (alongX ? L / 2 : s * Wd / 2), pz = z + (alongX ? s * Wd / 2 : L / 2);
      const p = new THREE.Mesh(this.cyl(.06, 2.4, 6), this.MAT.nycGreen);
      p.position.set(px, h + 1.2, pz); scene.add(p);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(.22, 10, 8), this.MAT.lampGlow);
      globe.position.set(px, h + 2.5, pz); scene.add(globe);
    }
    this._excl.push({ minX: x - lx / 2 - 1, maxX: x + lx / 2 + 1, minZ: z - lz / 2 - 1, maxZ: z + lz / 2 + 1 });
  },

  // Dampfrohr (orange-weiß gestreift) mit Dampffahne
  addSteamVent(scene, x, z) {
    const h = this.heightAt(x, z);
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Mesh(this.cyl(.38, .45, 12), i % 2 ? this.MAT.whiteMark : M(0xe0661c));
      seg.position.set(x, h + .225 + i * .45, z); seg.castShadow = true; scene.add(seg);
    }
    if (!this.MAT.steam) this.MAT.steam = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .32, depthWrite: false });
    const st = new THREE.Mesh(new THREE.ConeGeometry(1.3, 4.5, 10, 1, true), this.MAT.steam);
    st.position.set(x, h + 4.1, z); st.rotation.x = Math.PI; scene.add(st);
    this.colliders.push({ minX: x - .4, maxX: x + .4, minZ: z - .4, maxZ: z + .4, minY: 0, maxY: 1.8 });
  },

  // Hot-Dog-Wagen mit Sonnenschirm
  addHotdogCart(scene, x, z) {
    const h = this.heightAt(x, z);
    this.addBox(scene, this.MAT.metal, 1.8, 1.0, .9, x, h + .75, z, { collide: true, blocker: true, shootTarget: true });
    this.addBox(scene, M(0xc0392b), 1.82, .2, .92, x, h + 1.0, z, { castShadow: false });
    const pole = new THREE.Mesh(this.cyl(.04, 1.6, 6), this.MAT.metalDark);
    pole.position.set(x, h + 2, z); scene.add(pole);
    const um = new THREE.Mesh(new THREE.ConeGeometry(1.3, .5, 8), M(0xe8c53a));
    um.position.set(x, h + 2.9, z); um.castShadow = true; scene.add(um);
  },

  // Feuertreppe an einer Fassade: pro Etage Podest + Geländer + Leiter
  addFireEscape(scene, x, z, floors, floorH, alongX, outSign) {
    this._nycInit();
    const L = 4.2;
    for (let f = 1; f < floors; f++) {
      const y = f * floorH;
      const ox = alongX ? 0 : outSign * .65, oz = alongX ? outSign * .65 : 0;
      this.addBox(scene, this.MAT.fireEscape, alongX ? L : 1.2, .07, alongX ? 1.2 : L, x + ox, y, z + oz, { castShadow: true });
      this.addBox(scene, this.MAT.fireEscape, alongX ? L : .05, .9, alongX ? .05 : L,
        x + ox * 1.9, y + .45, z + oz * 1.9, { castShadow: false });
      const lad = this.addBox(scene, this.MAT.fireEscape, alongX ? .5 : .08, floorH * 1.15, alongX ? .08 : .5,
        x + ox * 1.3 + (alongX ? .9 : 0), y - floorH / 2, z + oz * 1.3 + (alongX ? 0 : .9), { castShadow: false });
      if (alongX) lad.rotation.z = .5; else lad.rotation.x = .5;
    }
  },

  // Gehweg-Ring um einen Block (nur Optik, 3 m breit, 12 cm hoch)
  _sidewalkRing(scene, x0, x1, z0, z1) {
    this._nycInit();
    const t = 3, h = .12, y = h / 2;
    const o = { castShadow: false };
    this.addBox(scene, this.MAT.sidewalk, x1 - x0, h, t, (x0 + x1) / 2, y, z0 + t / 2, o);
    this.addBox(scene, this.MAT.sidewalk, x1 - x0, h, t, (x0 + x1) / 2, y, z1 - t / 2, o);
    this.addBox(scene, this.MAT.sidewalk, t, h, z1 - z0 - 2 * t, x0 + t / 2, y, (z0 + z1) / 2, o);
    this.addBox(scene, this.MAT.sidewalk, t, h, z1 - z0 - 2 * t, x1 - t / 2, y, (z0 + z1) / 2, o);
  },

  _buildDowntown(scene) {
    this._nycInit();
    // Ganz Manhattan ist flach: ebene Fläche über die ganze Karte
    this._addFlatRect(-196, 196, -196, 196, 6);

    // Außengrenze (wie bei allen Maps)
    if (!this._buildingOpenWorldZone) {
      const B = this.HALF + .5, BL = this.HALF * 2 + 2;
      for (const [x, z, w, d] of [[0, -B, BL, 1], [0, B, BL, 1], [-B, 0, 1, BL], [B, 0, 1, BL]]) {
        this.addBox(scene, this.MAT.boundary, w, 8, d, x, 4, z, { collide: true, blocker: true, shootTarget: true, minimap: "#5c6470" });
      }
    }

    /* ----- Straßenraster: Avenues (N-S) + Streets (O-W) wie in Manhattan ---- */
    const road = (x1, z1, x2, z2, w) => {
      this._roads.push({ x1, z1, x2, z2, w });
      if (Math.abs(z2 - z1) < Math.abs(x2 - x1)) this.addRoad(scene, (x1 + x2) / 2, z1, Math.abs(x2 - x1), w, true);
      else this.addRoad(scene, x1, (z1 + z2) / 2, Math.abs(z2 - z1), w, false, .03);
    };
    const AV = [-150, -95, -30, 35, 100, 155];         // Avenues
    const ST = [-175, -115, -45, 30, 95, 160];         // Streets
    const stW = z => (z === -45 ? 10 : 8);
    for (const z of ST) road(-192, z, 192, z, stW(z));
    for (const x of AV) {
      if (x === -30) { road(x, -192, x, -50, 8); road(x, -6, x, 192, 8); }   // Plaza am Spawn unterbricht die Avenue
      else road(x, -192, x, 192, 8);
    }

    // Blockgrenzen (Innenkanten zwischen den Straßen)
    const xs = [-196], zs = [-196];
    for (const x of AV) xs.push(x - 4, x + 4);
    for (const z of ST) zs.push(z - stW(z) / 2, z + stW(z) / 2);
    xs.push(196); zs.push(196);
    const blocks = [];
    for (let i = 0; i < xs.length; i += 2) for (let j = 0; j < zs.length; j += 2) {
      blocks.push({ x0: xs[i], x1: xs[i + 1], z0: zs[j], z1: zs[j + 1] });
    }
    for (const b of blocks) this._sidewalkRing(scene, b.x0, b.x1, b.z0, b.z1);

    /* ----- Begehbare Hochhäuser (Treppenhäuser) im Kernbereich ---- */
    const towerMats = [this.MAT.brick, this.MAT.brownstone, this.MAT.plaster2, this.MAT.concrete];
    let ti = 0;
    const towers = [
      [-125, -68, 5], [-65, -68, 6], [-5, -68, 4], [65, -68, 7], [125, -68, 5],
      [-125, -92, 4], [-65, -92, 5], [-5, -92, 6], [65, -92, 4], [125, -92, 5],
      [-125, -132, 4], [-65, -132, 5], [-5, -132, 3], [65, -132, 4],
    ];
    for (const [x, z, fl] of towers) {
      const wallMat = towerMats[ti++ % towerMats.length];
      const opts = { floors: fl, wallMat, face: z > -80 ? "S" : "N", light: ti % 3 === 0, glass: wallMat === this.MAT.concrete };
      if (x === 65 && z === -68) { opts.helipad = true; opts.roofAccess = true; }
      else if (fl >= 5) opts.roofGear = true;
      this.buildTower(scene, x, z, 14, 12, opts);
      // Ziegel-/Brownstone-Häuser bekommen die typischen Feuertreppen (Westfassade)
      if (wallMat === this.MAT.brick || wallMat === this.MAT.brownstone) {
        this.addFireEscape(scene, x - 7, z, fl, 3, false, -1);
      }
      if (!opts.helipad && fl >= 4 && ti % 2) this.addRoofWaterTank(scene, x - 3, fl * 3 + .2, z + 2);
    }

    /* ----- Skyline: nicht begehbare Wolkenkratzer in allen übrigen Blöcken ---- */
    const facades = [this.MAT.facadeLime, this.MAT.facadeBrown, this.MAT.facadeGrey, this.MAT.curtain];
    const isCore = b => b.x0 > -150 && b.x1 < 155 && b.z0 > -175 && b.z1 < 30;   // Kern: begehbare Türme/Plaza
    const isPark = b => b.x0 > -31 && b.x1 < 36 && b.z0 > 94 && b.z1 < 161;        // Stadtpark
    for (const b of blocks) {
      if (isCore(b) || isPark(b)) continue;
      const bw = b.x1 - b.x0 - 8, bd = b.z1 - b.z0 - 8;     // innerhalb des Gehwegs + Abstand
      if (bw < 10 || bd < 8) continue;
      const n = bw > 34 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const w = bw / n - (n > 1 ? 4 : 0);
        const cx = b.x0 + 4 + (k + .5) * (bw / n), cz = (b.z0 + b.z1) / 2;
        const centrality = 1 - Math.min(1, Math.hypot(cx, cz - 60) / 220);
        const H = 26 + Math.random() * 40 + centrality * 70;
        this.addSkyscraper(scene, cx, cz, Math.min(w, 30), Math.min(bd, 30), H,
          { mat: facades[Math.floor(Math.random() * facades.length)] });
      }
    }
    /* ----- Niedrigbebauung + Plaza am Spawn ---- */
    this.buildShop(scene, 15, -18, 12, 8, { face: "N", accentMat: this.MAT.containerB });
    this.buildHouse(scene, -70, -16, 9, 8, { wallMat: this.MAT.brownstone, roofMat: this.MAT.roofGrey });
    this.buildShop(scene, -125, -18, 11, 8, { accentMat: this.MAT.containerG });
    this.buildHouse(scene, -62, -156, 9, 8, { face: "N", wallMat: this.MAT.brownstone, roofMat: this.MAT.roofGrey });
    this.buildShop(scene, 10, -156, 12, 8, { face: "N", accentMat: this.MAT.containerO });

    this.addFountain(scene, -30, -33, 2.4);
    for (const [bx, bz, br] of [[-35, -29, Math.PI / 2], [-25, -29, Math.PI / 2],
                                [-30, -27.5, 0], [-30, -38.5, Math.PI]]) {
      this.addBench(scene, bx, bz, br);
    }
    this.addBin(scene, -26, -30); this.addBin(scene, -34, -36);
    this.addHotdogCart(scene, -22, -36);
    this.addSubwayEntrance(scene, -40, -24, false);

    /* ----- Stadtpark (Süden): Bäume, Teich, Wege, Bänke ---- */
    this._addFlatRect(-26, 31, 99, 156, 4);
    this.addWaterPatch(scene, 8, 135, 22, 14, .06);
    this._excl.push({ minX: -4, maxX: 20, minZ: 127, maxZ: 143 });
    this.addRoad(scene, 2.5, 127.5, 57, 3, true, .04);             // Parkwege
    this._roads.push({ x1: -26, z1: 116, x2: 31, z2: 116, w: 3 });
    for (const [bx, bz] of [[-15, 113.5], [-5, 113.5], [15, 113.5]]) this.addBench(scene, bx, bz, 0);
    this._scatterIn(scene, 34, (x, z) => this.addTree(scene, x, z, Util.rand(1.1, 1.6)), -22, 27, 103, 152, 2);
    this.addClutter(scene, { count: 60, type: "tuft", minX: -24, maxX: 29, minZ: 101, maxZ: 154, colors: [0x5d7a38, 0x6f8a45] });
    this.addClutter(scene, { count: 25, type: "flower", minX: -24, maxX: 29, minZ: 101, maxZ: 154, colors: [0xd8b23a, 0xc85a4a, 0xe8e4d8] });

    /* ----- Baustelle (Südosten des Kerns): Kran, Zaun, Container ---- */
    this.addFence(scene, 108, -160, 146, -160);
    this.addFence(scene, 146, -160, 146, -138);
    this.addFence(scene, 108, -138, 146, -138);
    this.addCrane(scene, 124, -150, 30);
    const siteMats = [this.MAT.containerR, this.MAT.containerB, this.MAT.containerG];
    for (let i = 0; i < 3; i++) {
      this.addBox(scene, siteMats[i], 6, 2.6, 2.5, 114 + i * 8, 1.3, -144, { collide: true, blocker: true, shootTarget: true });
    }
    this.addSandbags(scene, 120, -156, 4, true);
    this.addCrate(scene, 136, -155); this.addBarrel(scene, 138, -153);

    /* ----- Straßenmöbel: Ampeln, Zebrastreifen, Laternen, Hydranten, Dampfrohre ---- */
    for (const x of AV) for (const z of ST) {
      if (x === -30 && z > -50 && z < 0) continue;
      this.addTrafficLight(scene, x + 5.6, z + stW(z) / 2 + 1.2);
      if (Math.random() < .6) this.addCrosswalk(scene, x, z, true);
    }
    for (const z of ST) for (let x = -180; x <= 180; x += 30) {
      if (AV.some(a => Math.abs(a - x) < 8)) continue;
      this.addLamp(scene, x, z - stW(z) / 2 - 1.2);
      if (Math.random() < .35) this.addHydrant(scene, x + 6, z + stW(z) / 2 + 1);
    }
    for (const [vx, vz] of [[-95, -10], [35, 60], [100, -150], [-150, 120], [155, 0], [-30, 130]]) this.addSteamVent(scene, vx + 1.5, vz);
    for (const [sx, sz, ax] of [[45, -40, true], [-105, 37, true], [110, 102, true], [-20, -105, false]]) this.addSubwayEntrance(scene, sx, sz, ax);

    /* ----- Verkehr: viele gelbe Taxis + parkende Autos ---- */
    for (const z of ST) for (let x = -175; x <= 175; x += 28) {
      if (AV.some(a => Math.abs(a - x) < 8) || Math.random() < .45) continue;
      if (Math.random() < .55) this.addTaxi(scene, x, z + (Math.random() < .5 ? -2.2 : 2.2), true);
      else this.addCar(scene, x, z + (Math.random() < .5 ? -2.2 : 2.2), true);
    }
    for (const x of AV) for (let z = -170; z <= 180; z += 32) {
      if (ST.some(s => Math.abs(s - z) < 8) || Math.random() < .5 || (x === -30 && z > -55 && z < 0)) continue;
      this.addTaxi(scene, x + (Math.random() < .5 ? -2 : 2), z, false);
    }

    /* ----- Etwas Grün im Kern ---- */
    this._excl.push({ minX: -36, maxX: -24, minZ: -26, maxZ: -12 });   // Spawn frei halten
    this._scatterIn(scene, 7, (x, z) => this.addTree(scene, x, z), -60, 25, -38, -12, 2);
    this._scatterIn(scene, 9, (x, z) => this.addTree(scene, x, z), 45, 95, -158, -122, 2);
    this.addCrate(scene, -50, -30); this.addBarrel(scene, 20, -55);
    // Rasenflächen (Gelände ist in Downtown gepflastert/grau)
    const lawn = this._texturedMat(0x5a8238, "leaves", 1.6, 1);
    for (const [lx0, lx1, lz0, lz1] of [[-23, 28, 102, 153], [-60, -36, -38, -12], [42, 96, -168, -141]]) {
      this.addBox(scene, lawn, lx1 - lx0, .04, lz1 - lz0, (lx0 + lx1) / 2, .02, (lz0 + lz1) / 2, { castShadow: false });
    }
    this.addClutter(scene, { count: 50, type: "tuft", colors: [0x6f7a4a, 0x7c8455] });

    /* ----- Pickup-Positionen ---- */
    this.pickupSpots.push(
      { x: -30, z: -25, type: "weapon" },     // Spawn-Platz
      { x: 70, z: -140, type: "health" },     // Park Nord
      { x: -130, z: -150, type: "ammo" },     // Südwest-Ecke
      { x: 120, z: -30, type: "weapon" },     // Ost-Platz
      { x: 0, z: 110, type: "health" },       // Stadtpark
      { x: -60, z: 95, type: "ammo" },        // Süd-Kreuzung
      { x: 130, z: 160, type: "weapon" },     // Südost
    );
  },

  /* ---------- Urwaldriese (Dschungel): hoher Stamm, Brettwurzeln, mehrlagiges
     Kronendach, herabhängende Lianen. Ein Collider am Stamm. ---------- */
  addJungleTree(scene, x, z, s) {
    s = s || Util.rand(1, 1.6);
    const h = this.heightAt(x, z);
    const H = Util.rand(9, 14) * s;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.28 * s, .5 * s, H, 8), this.MAT.trunk);
    trunk.position.set(x, H / 2 + h, z); trunk.castShadow = true; scene.add(trunk);
    this.blockers.push(trunk); this.shootTargets.push(trunk);
    for (let i = 0; i < 4; i++) {                       // Brettwurzeln
      const a = i / 4 * Math.PI * 2 + Math.random() * .5;
      const fin = this.addBox(scene, this.MAT.trunk, 1.5 * s, 1.3 * s, .14,
        x + Math.cos(a) * .7 * s, .55 * s + h, z + Math.sin(a) * .7 * s, { castShadow: false });
      fin.rotation.y = -a;
    }
    const mats = [this.MAT.foliage, this.MAT.foliage2, this.MAT.pine];
    for (let i = 0; i < 3; i++) {                       // Kronendach: flache Kugeln
      const r = (2.4 + Math.random() * 1.4) * s;
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mats[(i + Math.floor(Math.random() * 3)) % 3]);
      crown.scale.set(Util.rand(.9, 1.2), Util.rand(.5, .7), Util.rand(.9, 1.2));
      crown.position.set(x + Util.rand(-1.6, 1.6) * s, H + h - .4 + i * .7, z + Util.rand(-1.6, 1.6) * s);
      crown.castShadow = true; scene.add(crown);
      if (!this._grid) this.blockers.push(crown);       // auf der großen Insel zählen nur die Stämme (Tempo)
    }
    for (let i = 0; i < 4; i++) {                       // Lianen
      const a = Math.random() * Math.PI * 2, d = Util.rand(1.2, 2.6) * s;
      const len = Util.rand(3, H * .6);
      this.addBox(scene, this.MAT.foliage2, .06, len, .06,
        x + Math.cos(a) * d, H + h - .6 - len / 2, z + Math.sin(a) * d, { castShadow: false });
    }
    this.colliders.push({ minX: x - .55 * s, maxX: x + .55 * s, minZ: z - .55 * s, maxZ: z + .55 * s });
  },

  // Bananenstaude / Großblattpflanze (Unterholz, Sichtschutz, keine Kollision)
  addBananaPlant(scene, x, z) {
    const h = this.heightAt(x, z);
    const st = new THREE.Mesh(this.cyl(.1, 1.6, 6), this.MAT.foliage2);
    st.position.set(x, .8 + h, z); scene.add(st);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2 + Math.random() * .4;
      const leaf = this.addBox(scene, this.MAT.foliage, 1.6, .04, .45,
        x + Math.cos(a) * .7, 1.55 + h, z + Math.sin(a) * .7, { castShadow: false });
      leaf.rotation.y = -a; leaf.rotation.z = -.35;
    }
  },

  /* ---------- Map: Dschungel (Vietnam) ---------- */
  _buildJungle(scene) {
    // Lichtung für Spawn/Dorf ebnen
    this._addFlatCircle(-20, -30, 20);

    if (!this._buildingOpenWorldZone) {
      const B = this.HALF + .5, BL = this.HALF * 2 + 2;
      for (const [x, z, w, d] of [[0, -B, BL, 1], [0, B, BL, 1], [-B, 0, 1, BL], [B, 0, 1, BL]]) {
        this.addBox(scene, this.MAT.boundary, w, 5, d, x, 2.5, z, { collide: true, blocker: true, shootTarget: true, minimap: "#3d5c40" });
      }
    }

    /* ----- Dschungel-dorf: Hütten (Strohdach) um die Lichtung ---- */
    const hutMat = this.MAT.wood, thatch = this.MAT.hay;
    this.buildHouse(scene, -48, -52, 7, 6, { wallMat: hutMat, roofMat: thatch });
    this.buildHouse(scene, 6, -58, 7, 6, { wallMat: hutMat, roofMat: thatch, face: "N" });
    this.buildHouse(scene, -72, -18, 8, 6, { wallMat: hutMat, roofMat: thatch });
    this.buildHouse(scene, 14, -6, 7, 6, { wallMat: hutMat, roofMat: thatch, face: "N" });
    this.buildHouse(scene, -38, 2, 7, 6, { wallMat: hutMat, roofMat: thatch });

    // Dorf-Kern: Lagerfeuer + zwei Stelzenhütten (begehbar über die Treppe)
    this.addCampfire(scene, -14, -32);
    this.buildStiltHut(scene, -8, -44, 6.5, 5.5, { face: "S" });
    this.buildStiltHut(scene, -34, -22, 6.5, 5.5, { face: "N" });

    /* ----- Reisfelder: eingezäunte Parzellen mit Heuballen ---- */
    const field = (x1, z1, x2, z2) => {
      this.addFence(scene, x1, z1, x2, z1);
      this.addFence(scene, x1, z2, x2, z2);
      this.addFence(scene, x1, z1, x1, z2);
      this.addFence(scene, x2, z1, x2, z2);
      // Bewässerte Parzelle: flache Wasserfläche über das geebnte Gelände
      const fy = this.heightAt((x1 + x2) / 2, (z1 + z2) / 2);
      this.addWaterPatch(scene, (x1 + x2) / 2, (z1 + z2) / 2, x2 - x1 - 1.5, z2 - z1 - 1.5, fy + .06);
      for (let i = 0; i < 3; i++) {
        const hx = Util.rand(x1 + 3, x2 - 3), hz = Util.rand(z1 + 3, z2 - 3);
        this.addBox(scene, this.MAT.hay, 1.2, .9, .8, hx, .45 + this.heightAt(hx, hz), hz, { collide: true, shootTarget: true });
      }
    };
    field(-95, -75, -60, -45);
    field(30, -85, 62, -58);

    /* ----- Wachturm (besteigbar: Stufe an Stufe) ---- */
    const tx = -12, tz = -78;
    this._addFlatCircle(tx, tz, 7);
    const platY = 3.4;
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      this.addBox(scene, this.MAT.woodDark, .25, platY, .25,
        tx + sx * 1.4, platY / 2 + this.heightAt(tx + sx * 1.4, tz + sz * 1.4), tz + sz * 1.4,
        { collide: true, blocker: true, shootTarget: true });
    }
    this.addBox(scene, this.MAT.wood, 3.6, .2, 3.6, tx, platY + this.heightAt(tx, tz), tz,
      { collide: true, blocker: true, shootTarget: true });
    // Brüstung (vorne offen für den Schuss) + Treppe (Westseite, steigt von
    // Süden nach Norden bis an die Plattform-Kante)
    this.addBox(scene, this.MAT.woodDark, 3.6, .8, .12, tx, platY + .5 + this.heightAt(tx, tz), tz - 1.74,
      { collide: true, blocker: true, shootTarget: true });
    const twStD = .34;
    for (let i = 0; i < 13; i++) {
      const top = (i + 1) * (platY / 13);
      this.addBox(scene, this.MAT.woodDark, 1.1, top, twStD,
        tx - 2.5, top / 2 + this.heightAt(tx - 2.5, tz), tz + 1.7 - i * twStD,
        { collide: true, blocker: true, shootTarget: true });
    }

    /* ----- Teich im Nordwesten: Wasserfläche + Palmengesäume ---- */
    this._addFlatCircle(-130, -115, 16);
    const pondY = this.heightAt(-130, -115) + .07;
    this.addWaterPatch(scene, -130, -115, 24, 18, pondY);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + .4;
      this.addPalm(scene, -130 + Math.cos(a) * 15, -115 + Math.sin(a) * 12);
    }

    /* ----- Zweiter Wachturm (Südosten, besteigbar wie der erste) ---- */
    const tx2 = 48, tz2 = -30;
    this._addFlatCircle(tx2, tz2, 7);
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      this.addBox(scene, this.MAT.woodDark, .25, platY, .25,
        tx2 + sx * 1.4, platY / 2 + this.heightAt(tx2 + sx * 1.4, tz2 + sz * 1.4), tz2 + sz * 1.4,
        { collide: true, blocker: true, shootTarget: true });
    }
    this.addBox(scene, this.MAT.wood, 3.6, .2, 3.6, tx2, platY + this.heightAt(tx2, tz2), tz2,
      { collide: true, blocker: true, shootTarget: true });
    this.addBox(scene, this.MAT.woodDark, 3.6, .8, .12, tx2, platY + .5 + this.heightAt(tx2, tz2), tz2 - 1.74,
      { collide: true, blocker: true, shootTarget: true });
    for (let i = 0; i < 13; i++) {
      const top = (i + 1) * (platY / 13);
      this.addBox(scene, this.MAT.woodDark, 1.1, top, twStD,
        tx2 - 2.5, top / 2 + this.heightAt(tx2 - 2.5, tz2), tz2 + 1.7 - i * twStD,
        { collide: true, blocker: true, shootTarget: true });
    }

    /* ----- Dichter Urwald: viele Bäume, Felsen, Nachschub ---- */
    // Urwald: Riesenbäume bilden ein Kronendach, darunter normale Bäume,
    // Palmen, Bananenstauden und Bambus – überall außerhalb der Lichtung
    this._excl.push({ minX: -42, maxX: 2, minZ: -52, maxZ: -8 });          // Dorf-Lichtung frei halten
    for (const e of [[-97, -58, -77, -43], [28, 64, -87, -56], [-148, -112, -129, -101],   // Reisfelder, Teich
                     [-20, -4, -86, -70], [40, 56, -38, -22], [86, 104, -69, -51]]) {    // Wachtürme, Tempel
      this._excl.push({ minX: e[0], maxX: e[1], minZ: e[2], maxZ: e[3] });
    }
    this._scatterIn(scene, 240, (x, z) => this.addJungleTree(scene, x, z), -185, 185, -185, 185, 3);
    this._scatterIn(scene, 140, (x, z) => this.addTree(scene, x, z, Util.rand(1.1, 1.7)), -185, 185, -185, 185, 2);
    this._scatterIn(scene, 80, (x, z) => this.addPalm(scene, x, z), -185, 185, -185, 185, 2);
    this._scatterIn(scene, 200, (x, z) => this.addBananaPlant(scene, x, z), -185, 185, -185, 185, 1.2);
    this._scatterIn(scene, 40, (x, z) => this.addBamboo(scene, x, z), -185, 185, -185, 185, 2);
    this._scatterIn(scene, 14, (x, z) => this.addRock(scene, x, z, Util.rand(.7, 1.6)), -170, 170, -160, 120, 2);
    // Bambuscluster + Palmen am Dorfrand
    for (const [x, z] of [[-58, -40], [-2, -50], [-60, -8], [22, -14]]) this.addBamboo(scene, x, z);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      this.addPalm(scene, -20 + Math.cos(a) * 24, -30 + Math.sin(a) * 24);
    }

    /* ----- Ground-Clutter: Farne + Unterwuchs (InstancedMesh) ---- */
    this.addClutter(scene, { count: 520, type: "fern", colors: [0x2f5233, 0x3e6b32, 0x4a7a3a] });
    this.addClutter(scene, { count: 320, type: "tuft", colors: [0x4d7a38, 0x5d8a42] });
    this.addClutter(scene, { count: 40, type: "flower", colors: [0xe0457b, 0xf2a03a, 0xffffff] });

    /* ----- Tempelruine als Deckung (Ost-Dschungel) ---- */
    const rx = 95, rz = -60;
    this._addFlatCircle(rx, rz, 8);
    const ry = this.heightAt(rx, rz);
    this.addBox(scene, this.MAT.rock, 7, .6, 5.5, rx, .3 + ry, rz, { collide: true, blocker: true, shootTarget: true });
    for (const [px, pz] of [[-2.8, -2], [-2.8, 2], [2.8, -2], [2.8, 2]]) {
      this.addBox(scene, this.MAT.rock, .9, 2.6, .9, rx + px, 1.9 + ry, rz + pz,
        { collide: true, blocker: true, shootTarget: true });
    }
    this.addBox(scene, this.MAT.rock, 7.4, .5, 5.9, rx, 3.45 + ry, rz, { blocker: true, shootTarget: true });

    for (const [x, z] of [[-55, -35], [25, -40], [-85, 5], [45, 20]]) {
      this.addCrate(scene, x, z); this.addBarrel(scene, x + 1.6, z + .8);
    }

    /* ----- Pickup-Positionen ---- */
    this.pickupSpots.push(
      { x: -20, z: -34, type: "weapon" },     // Dorf-Lichtung
      { x: -78, z: -60, type: "ammo" },       // Reisfeld West
      { x: 46, z: -71, type: "health" },      // Reisfeld Ost
      { x: 120, z: -30, type: "weapon" },     // Ost-Dschungel
    );
  },

  /* ---------- Map: Alpen (Hochgebirge mit Chalets) ---------- */
  _buildAlps(scene) {
    // Talsohle für Spawn + Chalet-Dorf ebnen
    this._addFlatRect(-70, 70, -150, -30, 45);

    if (!this._buildingOpenWorldZone) {
      const B = this.HALF + .5, BL = this.HALF * 2 + 2;
      for (const [x, z, w, d] of [[0, -B, BL, 1], [0, B, BL, 1], [-B, 0, 1, BL], [B, 0, 1, BL]]) {
        this.addBox(scene, this.MAT.boundary, w, 5, d, x, 2.5, z, { collide: true, blocker: true, shootTarget: true, minimap: "#8b8f94" });
      }
    }

    // Passstraße durchs Tal (N-S)
    this._roads.push({ x1: 0, z1: -150, x2: 0, z2: -30, w: 8 });
    this.addRoad(scene, 0, -90, 120, 8, false, .03);

    /* ----- Serpentinenstraße: vom Dorf in Haarnadelkurven auf den Gipfel ----
       Die Trasse formt das Gelände selbst (_grades): gleichmäßige ~8 %-Steigung,
       Böschungen links/rechts. MUSS vor allen Streu-Props registriert sein. */
    this._buildSerpentine(scene);

    /* ----- Chalet-Dorf ---- */
    const chalet = (x, z, face) => this.buildHouse(scene, x, z, 9, 7.5,
      { wallMat: this.MAT.wood, roofMat: this.MAT.roofRed, chimney: true, face });
    chalet(-32, -60, "S");
    chalet(-34, -95, "N");
    chalet(30, -70, "S");
    chalet(33, -110, "N");
    chalet(-8, -135, "N");

    // Dorf-Kern: Kapelle + Brunnen am Wegkreuz
    this.buildChapel(scene, 24, -92);
    this.addFountain(scene, -6, -92, 1.8);
    for (const [bx, bz, br] of [[-10, -89, Math.PI / 2], [-2, -89, Math.PI / 2]]) {
      this.addBench(scene, bx, bz, br);
    }

    /* ----- Heuschober + Zäune (Alm) ---- */
    this.addFence(scene, 45, -140, 90, -140);
    this.addFence(scene, 90, -140, 90, -100);
    for (let i = 0; i < 3; i++) {
      const hx = Util.rand(52, 84), hz = Util.rand(-134, -106);
      this.addHaystack(scene, hx, hz);
    }
    for (let i = 0; i < 2; i++) {   // alte Heuballen bleiben als Deckung
      const hx = Util.rand(52, 84), hz = Util.rand(-134, -106);
      this.addBox(scene, this.MAT.hay, 1.2, .9, .8, hx, .45 + this.heightAt(hx, hz), hz, { collide: true, shootTarget: true });
    }

    /* ----- LawinenBarrieren an der Passstraße ---- */
    for (const z of [-60, -100, -130]) {
      this.addBox(scene, this.MAT.containerO, .3, 1.6, .3, -5.2, .8 + this.heightAt(-5.2, z), z,
        { collide: true, blocker: true, shootTarget: true });
      const plate = this.addBox(scene, this.MAT.metalDark, 2.4, 1.2, .12, -5.2, 1.5 + this.heightAt(-5.2, z), z, {});
      plate.rotation.x = -.35;
    }

    /* ----- Bergstation (Lagerhalle auf Felsterrasse im Osten) ---- */
    this._addFlatCircle(120, -95, 20);
    this.buildWarehouse(scene, 120, -95, 18, 12, { mat: this.MAT.metalDark });

    /* ----- Zirbenwald + Felsen ---- */
    this._scatterIn(scene, 18, (x, z) => this.addTree(scene, x, z), -170, -60, -160, 20, 2.5);
    this._scatterIn(scene, 14, (x, z) => this.addFir(scene, x, z), -170, -60, -160, 20, 2.5);
    this._scatterIn(scene, 14, (x, z) => this.addTree(scene, x, z), 60, 175, -60, 30, 2.5);
    this._scatterIn(scene, 12, (x, z) => this.addFir(scene, x, z), 60, 175, -60, 30, 2.5);
    // Felsgruppen statt Einzelbrocken
    for (const [fx, fz] of [[-120, -40], [-90, 10], [140, -30], [80, -160]]) {
      for (let i = 0; i < 3; i++) {
        this.addRock(scene, fx + Util.rand(-4, 4), fz + Util.rand(-4, 4), Util.rand(1.2, 2.4));
      }
    }
    this._scatterIn(scene, 16, (x, z) => this.addRock(scene, x, z, Util.rand(.9, 2.2)), -160, 160, -40, 150, 2);

    /* ----- Bergwald entlang der Serpentine (nur unterhalb der Baumgrenze) ---- */
    this._scatterIn(scene, 70, (x, z) => {
      if (this.heightAt(x, z) < 34) this.addFir(scene, x, z, Util.rand(1.1, 1.9));
    }, -150, 150, -15, 175, 3);
    this._scatterIn(scene, 18, (x, z) => this.addRock(scene, x, z, Util.rand(1.2, 3.2)), -150, 150, 0, 175, 3);

    /* ----- Ground-Clutter: Alpengras ---- */
    this.addClutter(scene, { count: 170, type: "tuft", colors: [0x8a9455, 0x9aa062] });

    /* ----- Frostsee im Tal (östlich der Passstraße) ---- */
    this._addFlatCircle(38, -128, 12);
    this.addWaterPatch(scene, 38, -128, 19, 15, this.heightAt(38, -128) + .06);

    /* ----- Bergbahn: Stützpfeiler + Seil bis zur Bergstation ---- */
    const cableTop = (x) => 14 - (x / 120) * 6;   // Tal (≈14 m) → Bergstation (≈8 m)
    for (const px of [3, 30, 60, 90]) {
      const ph = this.heightAt(px, -95);
      const topY = cableTop(px);
      this.addBox(scene, this.MAT.metalDark, .5, topY - ph + .4, .5,
        px, ph + (topY - ph + .4) / 2, -95, { collide: true });
    }
    // Seil: zwei gerade Segmente zwischen Tal und Bergstation
    for (const [x1, x2] of [[0, 60], [60, 120]]) {
      const y1 = cableTop(x1), y2 = cableTop(x2);
      const seg = this.addBox(scene, this.MAT.metalDark,
        Math.hypot(x2 - x1, y2 - y1), .08, .08, (x1 + x2) / 2, (y1 + y2) / 2, -95, { castShadow: false });
      seg.rotation.z = Math.atan2(y2 - y1, x2 - x1);
    }

    /* ----- Laternen + Autos am Dorf ---- */
    for (const [x, z] of [[-4.5, -60], [-4.5, -95], [4.5, -75], [4.5, -120]]) this.addLamp(scene, x, z);
    this.addCar(scene, -6, -80, false); this.addCar(scene, 6, -105, false);

    /* ----- Pickup-Positionen ---- */
    this.pickupSpots.push(
      { x: 0, z: -45, type: "weapon" },       // Tal-Südende
      { x: -32, z: -120, type: "ammo" },      // Chalet-Reihe West
      { x: 120, z: -78, type: "health" },     // Bergstation
      { x: -110, z: -60, type: "weapon" },    // Westwald
      { x: 0, z: 140, type: "weapon" },       // Gipfelplateau (Belohnung für den Aufstieg)
      { x: -55, z: 48, type: "health" },      // Haarnadelkurve
    );
  },

  /* Serpentine: Wegpunkte → geneigte Segmente; Höhe proportional zur Weglänge */
  _buildSerpentine(scene) {
    const P = [[0, -34], [0, -8], [55, -8], [55, 20], [-55, 20], [-55, 48], [55, 48],
               [55, 76], [-55, 76], [-55, 104], [40, 104], [40, 128], [0, 140]];
    const TOP = 52, W = 8;
    let total = 0;
    for (let i = 1; i < P.length; i++) total += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    let acc = 0;
    const hs = [0];
    for (let i = 1; i < P.length; i++) {
      acc += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
      hs.push(TOP * acc / total);
    }
    for (let i = 1; i < P.length; i++) {
      const [x1, z1] = P[i - 1], [x2, z2] = P[i];
      this._grades.push({ x1, z1, x2, z2, h1: hs[i - 1], h2: hs[i], w: W + 1, blend: 9 });
      this._roads.push({ x1, z1, x2, z2, w: W + 3 });
    }
    // Gipfelplateau (Kreis-Trasse) + Kehren-Plätze an jeder Haarnadel
    this._grades.push({ x1: 0, z1: 146, x2: 0, z2: 146, h1: TOP, h2: TOP, w: 26, blend: 12 });
    this._excl.push({ minX: -14, maxX: 14, minZ: 132, maxZ: 160 });

    // Straßenbänder (leicht über die Ecken verlängert → keine Lücken in den Kehren)
    for (let i = 1; i < P.length; i++) {
      const [x1, z1] = P[i - 1], [x2, z2] = P[i];
      const L = Math.hypot(x2 - x1, z2 - z1), ux = (x2 - x1) / L, uz = (z2 - z1) / L;
      const ext = i > 1 ? W / 2 : 0;
      this._addRoadRibbon(scene, x1 - ux * ext, z1 - uz * ext, x2 + ux * W / 2, z2 + uz * W / 2, W, .06 + (i % 2) * .015);
    }

    // Leitpfosten (weiß/rot) an beiden Rändern – ein InstancedMesh, nur Deko
    const posts = [];
    for (let i = 1; i < P.length; i++) {
      const [x1, z1] = P[i - 1], [x2, z2] = P[i];
      const L = Math.hypot(x2 - x1, z2 - z1), ux = (x2 - x1) / L, uz = (z2 - z1) / L;
      for (let d = 4; d < L - 2; d += 9) {
        for (const side of [-1, 1]) {
          posts.push([x1 + ux * d - uz * side * (W / 2 + .7), z1 + uz * d + ux * side * (W / 2 + .7)]);
        }
      }
    }
    const pg = new THREE.BoxGeometry(.16, 1, .16);
    pg.translate(0, .5, 0);
    const pm = new THREE.InstancedMesh(pg, this.MAT.whiteMark, posts.length);
    const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(.18, .18, .18), M(0xc0392b), posts.length);
    const o = new THREE.Object3D();
    posts.forEach(([px, pz], k) => {
      const ph = this.heightAt(px, pz);
      o.position.set(px, ph, pz); o.scale.set(1, 1, 1); o.updateMatrix(); pm.setMatrixAt(k, o.matrix);
      o.position.set(px, ph + .9, pz); o.updateMatrix(); caps.setMatrixAt(k, o.matrix);
    });
    pm.castShadow = true;
    scene.add(pm, caps);

    // Gipfel: Gipfelkreuz, Aussichtsbank, Steinmäuerchen, Fahne
    const sy = this.heightAt(0, 146);
    this.addBox(scene, this.MAT.woodDark, .3, 5.5, .3, 0, sy + 2.75, 156, { collide: true, blocker: true, shootTarget: true });
    this.addBox(scene, this.MAT.woodDark, 2.4, .3, .3, 0, sy + 4.2, 156, { blocker: true, shootTarget: true });
    this.addBench(scene, -5, 150, Math.PI);
    this.addBench(scene, 5, 150, Math.PI);
    for (const [wx, wz, ww, wd] of [[-11, 146, .6, 14], [11, 146, .6, 14]]) {
      this.addBox(scene, this.MAT.rock, ww, .9, wd, wx, sy + .45, wz, { collide: true, blocker: true, shootTarget: true });
    }
    for (const [rx, rz] of [[-8, 138], [9, 154], [-9, 156]]) this.addRock(scene, rx, rz, Util.rand(.8, 1.3));
    this.minimapRects.push({ x: 0, z: 146, w: 26, d: 26, c: "#a9b0b8" });
  },

  /* ---------- Kollision auflösen (Kreis vs. AABBs, höhenabhängig) ----------
     height: Körperhöhe über pos.y – Colliders, die darüber/enden darunter
     liegen (z. B. Sturzbalken über Türen), werden ignoriert. */
  /* Fertiges Geländenetz in n×n Kacheln zerlegen (gleiche Eckpunkte, Normalen und Farben) */
  _terrainTiles(geo, seg, n, material) {
    const group = new THREE.Group(), per = seg / n, row = seg + 1;
    const names = Object.keys(geo.attributes);
    for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
      const part = new THREE.PlaneGeometry(1, 1, per, per);        // gleiche Dreiecksfolge wie das große Netz
      for (const name of names) {
        const from = geo.attributes[name], size = from.itemSize, data = new Float32Array((per + 1) * (per + 1) * size);
        for (let y = 0; y <= per; y++) {
          const start = ((ty * per + y) * row + tx * per) * size;
          data.set(from.array.subarray(start, start + (per + 1) * size), y * (per + 1) * size);
        }
        part.setAttribute(name, new THREE.BufferAttribute(data, size));
      }
      part.computeBoundingSphere();
      const mesh = new THREE.Mesh(part, material);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    geo.dispose();
    return group;
  },

  /* ---------- Schwimmen (Spieler in Survival auf Karten mit Meer) ----------
     Tiefer als die Schwimmlinie sinkt niemand: dort treibt man, brusttief im Wasser. */
  canSwim() { return !!this._grid && typeof SurvivalSys !== "undefined" && SurvivalSys.enabled(); },
  swimLine() { return this._grid.SEA - 1.25; },
  footHeight(x, z) {
    const h = this.heightAt(x, z);
    return this.canSwim() ? Math.max(h, this.swimLine()) : h;
  },
  swimming(pos) {
    return this.canSwim() && pos.y <= this.swimLine() + .15 && this.heightAt(pos.x, pos.z) < this.swimLine() - .05;
  },

  resolve(pos, radius, height, swim) {
    const feet = pos.y || 0;
    const head = feet + (height === undefined ? 1.75 : height);
    for (const o of this.colliders) {
      // weit entfernt: sofort weiter (Tausende Hindernisse, viele Figuren je Bild)
      if (pos.x + radius <= o.minX || pos.x - radius >= o.maxX || pos.z + radius <= o.minZ || pos.z - radius >= o.maxZ) continue;
      if (o.minY !== undefined && (o.minY >= head - .02 || o.maxY <= feet + .08)) continue;
      // Tiefliegende Absätze (Stufen, Bordsteine) nicht wegdrücken → man läuft drauf
      if (o.maxY !== undefined && o.maxY <= feet + .35) continue;
      const cx = Util.clamp(pos.x, o.minX, o.maxX);
      const cz = Util.clamp(pos.z, o.minZ, o.maxZ);
      const dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < radius * radius) {
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2);
          pos.x = cx + dx / d * radius;
          pos.z = cz + dz / d * radius;
        } else {
          const pushL = pos.x - o.minX, pushR = o.maxX - pos.x;
          const pushB = pos.z - o.minZ, pushF = o.maxZ - pos.z;
          const m = Math.min(pushL, pushR, pushB, pushF);
          if (m === pushL) pos.x = o.minX - radius;
          else if (m === pushR) pos.x = o.maxX + radius;
          else if (m === pushB) pos.z = o.minZ - radius;
          else pos.z = o.maxZ + radius;
        }
      }
    }
    if (this._grid && !(swim && this.canSwim())) this._stayAshore(pos, radius, feet);
    const lim = this.HALF - .7;
    pos.x = Util.clamp(pos.x, -lim, lim);
    pos.z = Util.clamp(pos.z, -lim, lim);
  },

  /* Gegner, Tiere und Fahrzeuge schwimmen nicht: aus zu tiefem Wasser zurück ans Ufer (außer auf einem Steg) */
  _stayAshore(pos, radius, feet) {
    const wade = this._grid.WADE;
    for (let i = 0; i < 40; i++) {
      const h = this.heightAt(pos.x, pos.z);
      if (h >= wade - .001 || this.supportHeight(pos.x, pos.z, feet, radius) > wade) return;
      let gx = this.heightAt(pos.x + 4, pos.z) - this.heightAt(pos.x - 4, pos.z);
      let gz = this.heightAt(pos.x, pos.z + 4) - this.heightAt(pos.x, pos.z - 4);
      let len = Math.hypot(gx, gz);
      if (len < 1e-4) { gx = -pos.x; gz = -pos.z; len = Math.hypot(gx, gz) || 1; }   // flacher Meeresgrund: zur Inselmitte
      const step = Util.clamp((wade - h) * 4, .1, 8);
      pos.x += gx / len * step; pos.z += gz / len * step;
    }
  },

  /* ---------- Standfläche über Kollisions-Boxen (Treppen, Balkone, Decken) ----------
     Höchste Oberkante unterhalb von feet+stepH, deren Grundriss die Position
     trifft. -Infinity = keine Stützfläche → Gelände/Fall übernimmt. */
  supportHeight(x, z, feetY, radius) {
    const stepH = .35;
    let best = -Infinity;
    for (const o of this.colliders) {
      if (o.maxY === undefined) continue;
      const top = o.maxY;
      if (top > feetY + stepH || top < feetY - .4) continue;
      const cx = Util.clamp(x, o.minX, o.maxX);
      const cz = Util.clamp(z, o.minZ, o.maxZ);
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < radius * radius && top > best) best = top;
    }
    return best;
  },

  /* ---------- Sichtlinie geprüft? (true = blockiert) ---------- */
  _losRay: null,
  smokeBlocks(from, to) {
    for (const s of this.smokes) {
      const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, len = dx * dx + dy * dy + dz * dz || 1;
      const t = Util.clamp(((s.x - from.x) * dx + (s.y - from.y) * dy + (s.z - from.z) * dz) / len, 0, 1);
      if (Math.hypot(from.x + dx * t - s.x, from.y + dy * t - s.y, from.z + dz * t - s.z) < s.r) return true;
    }
    return false;
  },

  /* Große Karte mit zehntausenden Hindernissen: beim Laden nach 40-m-Feldern sortieren. Was danach
     dazukommt (Bauten), steht hinten in der Liste und wird einfach mitgeprüft. */
  _indexBlockers() {
    this._blockerIndex = new Map();
    this._indexAdd(this.blockers);
    this._staticBlockers = this.blockers.length;
  },
  _indexAdd(list) {
    const C = 40, index = this._blockerIndex, box = new THREE.Box3();
    for (const b of list) {
      b.updateWorldMatrix(true, false);
      box.setFromObject(b);
      for (let i = Math.floor(box.min.x / C); i <= Math.floor(box.max.x / C); i++)
        for (let j = Math.floor(box.min.z / C); j <= Math.floor(box.max.z / C); j++) {
          const k = i * 1000 + j; if (!index.has(k)) index.set(k, []); index.get(k).push(b);
        }
    }
  },
  _blockersAlong(from, to) {
    if (!this._blockerIndex) this._indexBlockers();
    const C = 40, found = new Set(), steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 8) || 1;
    let last = null;
    for (let n = 0; n <= steps; n++) {
      const i = Math.floor((from.x + (to.x - from.x) * n / steps) / C), j = Math.floor((from.z + (to.z - from.z) * n / steps) / C);
      if (i * 1000 + j === last) continue;
      last = i * 1000 + j;
      for (const b of this._blockerIndex.get(last) || []) found.add(b);
    }
    /* Bauten der Spieler stehen hinter den Kartenteilen und werden einfach mitgeprüft */
    for (let k = this._staticBlockers; k < this.blockers.length; k++) found.add(this.blockers[k]);
    return [...found];
  },

  losBlocked(from, to, ignoreSmoke) {
    if (!ignoreSmoke && this.smokes.length && this.smokeBlocks(from, to)) return true;
    // Gelände (Hügel/Berge) blockt Sichtlinien
    if (this.terrainRayBlocked(from, to)) return true;
    if (!this._losRay) this._losRay = new THREE.Raycaster();
    const dir = new THREE.Vector3().subVectors(to, from);
    const dist = dir.length();
    if (dist < .01) return false;
    dir.normalize();
    this._losRay.set(from, dir);
    this._losRay.far = dist - .2;
    const hits = this._losRay.intersectObjects(this.places.length ? this._blockersAlong(from, to) : this.blockers, false);
    return hits.length > 0;
  },

  /* ---------- Spawn-Punkt für Gegner ----------
     Relative Distanz zum Spieler [minDist, minDist+90] – auf der großen Karte
     bleibt der Kampf lokal. Bergen/Steilhängen werden abgelehnt. */
  randomSpawnFar(px, pz, minDist, player) {
    const unsafe = (x, z) => player && SurvivalSys.enabled() && SurvivalSys.inZone({ x, z });   // Spieler nie im Sperrgebiet absetzen
    for (let i = 0; i < 60; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = Util.rand(minDist, minDist + 90);
      let x = px + Math.cos(ang) * dist;
      let z = pz + Math.sin(ang) * dist;
      if (Math.abs(x) > this.HALF - 8 || Math.abs(z) > this.HALF - 8) continue;
      const h = this.heightAt(x, z);
      if (h > this.spawnMaxH || this._wet(x, z)) continue;   // kein Bergspawn, nicht im Meer
      if (this.slopeBlocks(x - 2, z, x + 2, z) || this.slopeBlocks(x, z - 2, x, z + 2)) continue;
      const p = new THREE.Vector3(x, h, z);
      World.resolve(p, .8);
      if (unsafe(p.x, p.z)) continue;
      return { x: p.x, z: p.z };
    }
    // Fallback: irgendwo in gemäßigter Höhe
    for (let i = 0; i < 20; i++) {
      const x = Util.rand(-this.HALF + 15, this.HALF - 15);
      const z = Util.rand(-this.HALF + 15, this.HALF - 15);
      if (Math.hypot(x - px, z - pz) < minDist * .6) continue;
      if (this.heightAt(x, z) > this.spawnMaxH + 1 || this._wet(x, z) || unsafe(x, z)) continue;
      return { x, z };
    }
    if (this._grid) return { x: this.currentMap.spawn.x, z: this.currentMap.spawn.z };
    return { x: px, z: pz + minDist };   // letzter Ausweg
  },
  _wet(x, z) { return !!this._grid && this.heightAt(x, z) < this._grid.SEA + .5; },
  /* Karten mit Survival-Regeln (Infizierte, Beute, Bauen, Fahrzeuge, gespeicherter Stand) */
  isSurvivalMap(id) { const m = this.MAPS[id]; return !!(m && m.survival); },
};

/* ---------- Map-Registry: alle Spielfelder ----------
   Jede Map: Spawn-Punkt, Himmel/Nebel, Gelände-Parameter, Terrain-Palette
   und das Layout. Auswahl im Startmenü → World.loadMap(scene, id). */
World.MAPS = {
  openworld: {
    survival: true,
    id: "openworld", name: "Open World", desc: "Eine zusammenhängende Welt mit Stadt, Downtown, Dschungel und Alpen",
    half: 400,
    spawn: { x: -275, z: -235, yaw: 0 },
    sky: 0x9db9d6, fog: 0x9db9d6, fogNear: 160, fogFar: 650,
    terrain: { amp: 1.15, ridgeStart: .72, ridgeAmp: 36 },
    palette: { low: 0x5e7d3c, high: 0x94885e, rock: 0x8f887b },
    tex: "city", clouds: .38,
    zenith: 0x3a6aa8, horizon: { type: "hills", color: 0x587060, h: 24 },
    light: { sun: 0xfff0d8, sunI: 2.1, hemiSky: 0xcfe2ff, hemiGround: 0x4f4a3a, hemiI: .62 },
    build: World._buildOpenWorld,
  },
  stadt: {
    id: "stadt", name: "Stadt", desc: "Wohnblocks, Läden & Industriegebiet",
    spawn: { x: -75, z: -35, yaw: 0 },
    teamSpawns: { red: { x: -110, z: -35 }, blue: { x: 45, z: -35 } },
    cover: [[-4, -75, 5, .7], [5, -72, .7, 5], [12, -78, 5, .7], [-75, -142, .7, 5], [-69, -138, 5, .7]],
    sky: 0x9db9d6, fog: 0x9db9d6, fogNear: 70, fogFar: 250,
    terrain: { amp: 1, ridgeStart: .58, ridgeAmp: 17 },
    palette: { low: 0x5e7d3c, high: 0x94885e, rock: 0x8f887b },
    tex: "city", clouds: .38,
    zenith: 0x3a6aa8, horizon: { type: "hills", color: 0x587060, h: 24 },
    light: { sun: 0xfff0d8, sunI: 2.1, hemiSky: 0xcfe2ff, hemiGround: 0x4f4a3a, hemiI: .62 },
    build: World._buildStadt,
  },
  downtown: {
    id: "downtown", name: "Downtown", desc: "New York: Wolkenkratzer, Taxis & Treppenhäuser",
    spawn: { x: -30, z: -20, yaw: 0 },
    teamSpawns: { red: { x: -95, z: -45 }, blue: { x: 35, z: -45 } },
    cover: [[-30, 30, 6, .7], [-23, 34, .7, 5], [-37, 26, .7, 5], [35, 95, 5, .7], [41, 91, .7, 5]],
    sky: 0xa8bccf, fog: 0xa8bccf, fogNear: 65, fogFar: 235,
    terrain: { amp: .75, ridgeStart: .62, ridgeAmp: 13 },
    palette: { low: 0x85857f, high: 0x8e8c84, rock: 0x8b8f94 },
    tex: "urban", clouds: .28,
    zenith: 0x4070aa, horizon: { type: "skyline", color: 0x4a5462, h: 95 },
    light: { sun: 0xffeedd, sunI: 2.0, hemiSky: 0xd8e4f2, hemiGround: 0x44474e, hemiI: .6 },
    build: World._buildDowntown,
  },
  jungle: {
    id: "jungle", name: "Dschungel (Vietnam)", desc: "Dichter Urwald, Hütten & Reisfelder",
    spawn: { x: -20, z: -30, yaw: 0 },
    teamSpawns: { red: { x: -52, z: -30 }, blue: { x: 18, z: -30 } },
    cover: [[-25, -65, 5, .7], [-18, -69, .7, 5], [-10, -63, 5, .7], [24, -25, 5, .7]],
    sky: 0x9fb59a, fog: 0x93a88c, fogNear: 22, fogFar: 135,
    terrain: { amp: 1.15, ridgeStart: .62, ridgeAmp: 12 },
    palette: { low: 0x2c5224, high: 0x4f6430, rock: 0x6e6a58 },
    spawnMaxH: 9,
    tex: "jungle", clouds: .55,
    zenith: 0x55849a, cloudTint: 0xf2f4ee, horizon: { type: "hills", color: 0x34502f, h: 34 },
    light: { sun: 0xffe2a8, sunI: 1.85, hemiSky: 0xcfe6c2, hemiGround: 0x33402a, hemiI: .7 },
    build: World._buildJungle,
  },
  alps: {
    id: "alps", name: "Alpen", desc: "Hochgebirge mit Chalets & Bergstation",
    spawn: { x: 0, z: -41, yaw: 0 },
    teamSpawns: { red: { x: -48, z: -45 }, blue: { x: 48, z: -45 } },
    cover: [[-2, -45, 5, .7], [5, -50, .7, 5], [2, -38, 5, .7], [-15, -120, .7, 5]],
    sky: 0xbcd4e8, fog: 0xcfe0ee, fogNear: 60, fogFar: 230,
    terrain: { amp: 1.9, ridgeStart: .36, ridgeAmp: 64 },
    palette: { low: 0x6f8f4a, high: 0x8f957c, rock: 0x7e8288, snow: 0xf2f5f8, snowLine: 24 },
    spawnMaxH: 16,
    tex: "alps", clouds: .4,
    zenith: 0x2c62b4, horizon: { type: "mountains", color: 0x5a6a86, h: 115, snowH: 78 },
    light: { sun: 0xfff6ea, sunI: 2.3, hemiSky: 0xe8f2ff, hemiGround: 0x4c5462, hemiI: .6 },
    build: World._buildAlps,
  },
};

World.MAPS.frontier = Object.assign({}, World.MAPS.openworld, {
  id: "frontier",
  name: "Grenzland",
  desc: "Prozedurale 1.200-m-Welt mit Farmen, Hafenposten und Wildnis",
  half: 600,
  spawn: { x: -275, z: -235, yaw: 0 },
  terrain: { amp: 1.35, ridgeStart: .72, ridgeAmp: 48 },
  build: World._buildFrontier,
});

/* Rundenkarte „Alte Gerberei“: Angreifer im Westen, zwei Zielorte im Osten (Lagerhof A, Brennerei B),
   dazwischen drei Wege: Nordgasse, Mittelhalle, Südhof. */
World._buildDepot = function (scene) {
  this._addFlatRect(-80, 80, -60, 60, 14);
  const wall = (x, z, w, d, h, mat) => this.addBox(scene, mat || this.MAT.brick, w, h || 4, d, x, (h || 4) / 2, z,
    { collide: true, blocker: true, shootTarget: true, minimap: "#6d6258" });
  wall(0, -46, 122, 1, 5); wall(0, 46, 122, 1, 5); wall(-61, 0, 1, 93, 5); wall(61, 0, 1, 93, 5);
  // Trennriegel zwischen den drei Wegen (mit Durchgängen)
  for (const z of [-16, 16]) { wall(-22, z, 30, 2); wall(10, z, 20, 2); wall(34, z, 14, 2); }
  // Startbereiche abschirmen
  wall(-40, -28, 1.5, 16); wall(-40, 28, 1.5, 16); wall(-40, 0, 1.5, 14);
  // Mitte
  wall(-8, -5, 1.2, 10, 3.2, this.MAT.concrete); wall(12, 6, 1.2, 10, 3.2, this.MAT.concrete);
  wall(30, -5, 1.2, 9, 3.2, this.MAT.concrete); wall(30, 9, 1.2, 6, 3.2, this.MAT.concrete);
  // Deckung an den Zielorten und in den Gassen
  for (const [x, z, s] of [[36, -33, 1.7], [46, -28, 1.4], [39, -24, 1.2], [38, 31, 1.7], [47, 26, 1.5], [33, 27, 1.2],
    [2, -31, 1.5], [-14, -37, 1.3], [16, 33, 1.5], [-10, 26, 1.3], [-28, 8, 1.3], [44, 2, 1.6], [-50, -10, 1.2], [-50, 10, 1.2], [53, -10, 1.4], [53, 12, 1.4]]) {
    this.addCrate(scene, x, z, s);
  }
  for (const [x, z] of [[22, -36], [23, -35], [24, 36], [-30, -34], [6, 9], [50, -36], [52, 36]]) this.addBarrel(scene, x, z);
  wall(28, -31, 1.2, 10, 1.3, this.MAT.concrete); wall(24, 29, 1.2, 9, 1.3, this.MAT.concrete);
  // Zwei Häuser als begehbare Stellungen zwischen Start und Gassen
  this.buildHouse(scene, -22, -31, 10, 8, { wallMat: this.MAT.brick, roofMat: this.MAT.roofGrey });
  this.buildHouse(scene, -22, 31, 10, 8, { wallMat: this.MAT.plaster2, roofMat: this.MAT.roofRed });
  this.pickupSpots.length = 0;                          // (im Rundenmodus ausgeblendet)
  for (const [x, z] of [[-52, -20], [-52, 20], [-12, 0], [8, -38], [8, 38], [20, 0], [52, -22], [52, 22]]) this.pickupSpots.push({ x, z, type: "ammo" });
  // Zielorte markieren
  for (const [x, z, color] of [[42, -30, 0xc8553d], [42, 30, 0x3d7fc8]]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.4, 6, 40), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, .06, z); scene.add(ring);
    this.minimapRects.push({ x, z, w: 10, d: 10, c: color === 0xc8553d ? "#a4503c" : "#3c6a9c" });
  }
};
World.MAPS.rounds_depot = Object.assign({}, World.MAPS.stadt, {
  id: "rounds_depot", name: "Alte Gerberei", desc: "Rundenkarte mit zwei Zielorten",
  half: 80, navHalf: { x: 62, z: 47 },
  spawn: { x: -52, z: 0, yaw: -Math.PI / 2 },
  teamSpawns: { red: { x: -52, z: 0 }, blue: { x: 52, z: 0 } },
  bombSites: [{ name: "A", x: 42, z: -30, r: 6 }, { name: "B", x: 42, z: 30, r: 6 }],
  cover: [[-30, -8, 6, 1], [-30, 10, 1, 6], [18, -2, 1, 7], [40, -40, 6, 1]], build: World._buildDepot,
});

/* Zweite Rundenkarte: Containerhafen. Gleiche Maße, andere Wegführung (breite Mitte, enge Außengassen). */
World._buildYard = function (scene) {
  this._addFlatRect(-80, 80, -60, 60, 14);
  const block = (x, z, w, d, h, mat, color) => this.addBox(scene, mat, w, h, d, x, h / 2, z,
    { collide: true, blocker: true, shootTarget: true, minimap: color || "#6d6258" });
  const M = this.MAT, fence = M.metalDark;
  block(0, -46, 122, 1, 5, fence); block(0, 46, 122, 1, 5, fence); block(-61, 0, 1, 93, 5, fence); block(61, 0, 1, 93, 5, fence);
  const box = (x, z, along, mat, color) => block(x, z, along === "x" ? 8 : 2.6, along === "x" ? 2.6 : 8, 2.7, mat, color);
  const red = [M.containerR, "#8a4038"], blue = [M.containerB, "#3c5a80"], green = [M.containerG, "#48704c"], orange = [M.containerO, "#9a6432"];
  // Startbereiche abschirmen
  for (const x of [-41, 41]) { box(x, -8, "z", ...blue); box(x, 8, "z", ...red); }
  box(-41, -28, "z", ...green); box(-41, 28, "z", ...orange);
  // Zwei Containerreihen trennen Mitte und Außengassen
  for (const x of [-26, -18, -2, 6, 22]) { box(x, -17, "x", ...(x < 0 ? green : orange)); box(x, 17, "x", ...(x < 0 ? blue : red)); }
  // Mitte: versetzte Stapel
  box(-14, -4, "z", ...orange); box(0, 7, "z", ...green); box(14, -6, "z", ...blue); box(28, 4, "z", ...red);
  block(6, -2, 2.6, 2.6, 5.4, M.containerB, "#3c5a80");
  // Außengassen und Zielorte
  box(-10, -33, "z", ...red); box(12, -40, "z", ...blue); box(30, -38, "x", ...green); box(46, -22, "x", ...orange);
  box(-6, 38, "z", ...orange); box(16, 30, "z", ...green); box(34, 37, "x", ...blue); box(48, 20, "x", ...red);
  for (const [x, z, s] of [[35, -28, 1.7], [43, -33, 1.4], [36, 31, 1.5], [44, 26, 1.7], [-28, -32, 1.5], [-28, 33, 1.3],
    [4, -30, 1.3], [2, 27, 1.5], [20, 1, 1.4], [-30, 2, 1.6], [52, -12, 1.4], [52, 9, 1.3], [-50, -12, 1.2], [-50, 12, 1.2]]) {
    this.addCrate(scene, x, z, s);
  }
  for (const [x, z] of [[24, -30], [25, -29], [28, 33], [-20, 36], [-18, -38], [8, 11], [-8, 10], [54, 34]]) this.addBarrel(scene, x, z);
  // Zwei Büroschuppen als begehbare Stellungen
  this.buildHouse(scene, -19, -31, 9, 7, { wallMat: this.MAT.plaster, roofMat: this.MAT.roofGrey });
  this.buildHouse(scene, -19, 30, 9, 7, { wallMat: this.MAT.brick, roofMat: this.MAT.roofRed });
  this.pickupSpots.length = 0;                          // (im Rundenmodus ausgeblendet)
  for (const [x, z] of [[-52, -20], [-52, 20], [-7, 0], [8, -34], [8, 34], [21, -9], [52, -22], [52, 22]]) this.pickupSpots.push({ x, z, type: "ammo" });
  for (const [x, z, color] of [[39, -30, 0xc8553d], [40, 30, 0x3d7fc8]]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.4, 6, 40), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, .06, z); scene.add(ring);
    this.minimapRects.push({ x, z, w: 10, d: 10, c: color === 0xc8553d ? "#a4503c" : "#3c6a9c" });
  }
};
World.MAPS.rounds_yard = Object.assign({}, World.MAPS.rounds_depot, {
  id: "rounds_yard", name: "Frachthof", desc: "Rundenkarte zwischen Containern",
  bombSites: [{ name: "A", x: 39, z: -30, r: 6 }, { name: "B", x: 40, z: 30, r: 6 }],
  cover: [[-30, -8, 1, 5], [-22, 26, 6, 1], [20, -24, 1, 5], [30, 18, 5, 1]], build: World._buildYard,
});

/* Dritte Rundenkarte: Steinbruch. Diagonale Führung um einen großen Felsblock in der Mitte,
   Zielort A am Brecherwerk (Nordost), B bei den Loren (Südost). */
World._buildQuarry = function (scene) {
  this._addFlatRect(-80, 80, -60, 60, 14);
  const M = this.MAT;
  const block = (x, z, w, d, h, mat, color) => this.addBox(scene, mat || M.concrete, w, h, d, x, h / 2, z,
    { collide: true, blocker: true, shootTarget: true, minimap: color || "#7a756c" });
  const gravel = new THREE.Mesh(new THREE.PlaneGeometry(121, 92), new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x8d8270).convertSRGBToLinear(), roughness: 1 }));
  gravel.rotation.x = -Math.PI / 2; gravel.position.y = .02; gravel.receiveShadow = true; scene.add(gravel);
  block(0, -46, 122, 1, 5); block(0, 46, 122, 1, 5); block(-61, 0, 1, 93, 5); block(61, 0, 1, 93, 5);
  // Startbereiche: gestaffelte Felsriegel
  block(-42, -20, 3, 14, 3.6); block(-40, 4, 3, 12, 3.6); block(-42, 27, 3, 14, 3.6);
  block(45, -10, 3, 12, 3.6); block(45, 12, 3, 10, 3.6);
  // Mittlerer Felsstock in Stufen: verlangt die Entscheidung Nord oder Süd
  block(0, 0, 16, 14, 5); block(-11, 3, 6, 8, 2.6); block(11, -3, 6, 8, 2.6); block(2, 10, 8, 6, 1.3); block(-2, -10, 8, 6, 1.3);
  // schräge Abfolge kurzer Wände statt gerader Gassen
  for (const [x, z, w, d] of [[-26, -24, 10, 2], [-13, -30, 2, 10], [8, -22, 12, 2], [22, -32, 2, 12],
    [-26, 22, 2, 12], [-10, 30, 12, 2], [12, 26, 2, 10], [24, 18, 10, 2], [26, -8, 2, 12], [-24, -4, 2, 8]]) {
    block(x, z, w, d, 3.2, M.brick, "#6d6258");
  }
  // Brecherwerk bei A: Trichter auf Stützen, darunter Deckung
  for (const [x, z] of [[34, -38], [34, -33], [39, -38], [39, -33]]) block(x, z, .6, .6, 4, M.metalDark, "#4a4f57");
  this.addBox(scene, M.metalDark, 6, 2, 6, 36.5, 5, -35.5, { collide: false, shootTarget: true });
  // Loren bei B
  for (const [x, z] of [[33, 33], [42, 24], [47, 35]]) { block(x, z, 3.4, 2, 1.5, M.containerO, "#9a6432"); }
  for (const [x, z, s] of [[46, -28, 1.6], [33, -24, 1.3], [38, 30, 1.5], [30, 27, 1.2], [-6, -38, 1.5], [4, 37, 1.4],
    [-33, -34, 1.4], [-32, 37, 1.4], [20, -2, 1.6], [-20, 12, 1.3], [-50, -8, 1.2], [-50, 14, 1.2], [53, -26, 1.4], [53, 24, 1.4]]) {
    this.addCrate(scene, x, z, s);
  }
  for (const [x, z] of [[47, -27], [-7, -37], [5, 36], [39, 31], [-19, 13], [21, -3]]) this.addBarrel(scene, x, z);
  this.buildHouse(scene, -30, 9, 9, 8, { wallMat: M.plaster2, roofMat: M.roofGrey });   // Sprengmeister-Baracke
  this.pickupSpots.length = 0;                          // (im Rundenmodus ausgeblendet)
  for (const [x, z] of [[-52, -24], [-52, 24], [-18, -14], [0, -30], [0, 22], [18, 6], [52, -18], [52, 20]]) this.pickupSpots.push({ x, z, type: "ammo" });
  for (const [x, z, color] of [[40, -28, 0xc8553d], [39, 29, 0x3d7fc8]]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.4, 6, 40), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, .06, z); scene.add(ring);
    this.minimapRects.push({ x, z, w: 10, d: 10, c: color === 0xc8553d ? "#a4503c" : "#3c6a9c" });
  }
};
World.MAPS.rounds_quarry = Object.assign({}, World.MAPS.rounds_depot, {
  id: "rounds_quarry", name: "Steinbruch", desc: "Rundenkarte um einen Felsstock",
  bombSites: [{ name: "A", x: 40, z: -28, r: 6 }, { name: "B", x: 39, z: 29, r: 6 }],
  cover: [[-26, -20, 6, 1], [-20, 24, 1, 6], [20, -30, 1, 6], [24, 14, 6, 1]], build: World._buildQuarry,
});

/* kleine Hilfe für Farben in buildHouse (Matratze) */
const _MCACHE = {};
function M(color) {
  // gecacht: sonst erzeugt z. B. jedes Auto 6 neue Materialien (Shader-/Draw-Overhead)
  if (_MCACHE[color]) return _MCACHE[color];
  return _MCACHE[color] = World.withSeed(World._seedFromText("material:" + color), () =>
    new THREE.MeshStandardMaterial({ color: new THREE.Color(color).convertSRGBToLinear(), roughness: .9 }));
}