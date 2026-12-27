"use strict";

/* Herumliegende Gegenstände als kleine, erkennbare Modelle: je Art eine Form aus Grundkörpern,
   zu einem einzigen Netz mit Eckfarben verschmolzen (ein Zeichenaufruf je Gegenstand) und für alle
   gleichen Gegenstände geteilt. Unterkante liegt auf y = 0. */
const ItemModels = {
  _cache: {},
  _mat: null,

  build(kind) {
    if (!this._mat) this._mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, metalness: .08 });
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(this._cache[kind] || (this._cache[kind] = this._geometry(kind)), this._mat);
    mesh.castShadow = true;
    group.add(mesh);
    return group;
  },

  _geometry(kind) {
    const parts = [];
    const put = (geo, color, x, y, z, rx, ry, rz, sx, sy, sz) => parts.push({ geo, color, p: [x, y, z], r: [rx || 0, ry || 0, rz || 0], s: [sx || 1, sy || 1, sz || 1] });
    const box = (w, h, d, c, x, y, z, rx, ry, rz) => put(new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz);
    const cyl = (r, len, c, x, y, z, rx, ry, rz, r2) => put(new THREE.CylinderGeometry(r2 === undefined ? r : r2, r, len, 8), c, x, y, z, rx, ry, rz);
    const ball = (r, c, x, y, z, sx, sy, sz) => put(new THREE.SphereGeometry(r, 8, 6), c, x, y, z, 0, 0, 0, sx, sy, sz);
    const def = ITEM_DEFS[kind] || {};
    const base = def.color || 0xaaaaaa;
    const metal = 0x8d969c, dark = 0x23262b, wood = 0x7a5534, white = 0xe8e6da, red = 0xc23b34, green = 0x5d8a3e;
    const FLAT = Math.PI / 2;
    const pile = (n, fn) => { for (let i = 0; i < n; i++) fn(i); };

    /* Schusswaffen liegen flach: Lauf entlang x, Griff nach +z */
    const gun = (len, body, stock, mag, scope) => {
      box(len * .5, .09, .1, body, 0, .05, 0);                                  // Gehäuse
      cyl(.025, len * .45, dark, len * .45, .055, -.01, 0, 0, FLAT);            // Lauf
      box(.07, .06, .17, stock, -len * .12, .035, .11, 0, -.35, 0);             // Griff
      if (stock !== dark || len > .7) box(len * .3, .08, .12, stock, -len * .36, .045, .03, 0, .18, 0);   // Schaft
      if (mag) box(.08, .055, mag, dark, len * .08, .035, .09 + mag / 4, 0, .2, 0);
      if (scope) { cyl(.035, len * .28, dark, 0, .13, 0, 0, 0, FLAT); box(.04, .05, .04, dark, 0, .1, 0); }
    };
    const ammo = (tip) => {
      box(.22, .12, .16, base, 0, .06, 0);
      box(.222, .03, .162, dark, 0, .075, 0);
      pile(3, i => { cyl(.022, .09, tip, -.06 + i * .06, .03, .15, FLAT, 0, 0); });
    };

    switch (kind) {
      case "cannedFood":
        cyl(.13, .24, metal, 0, .12, 0); cyl(.133, .14, base, 0, .12, 0); cyl(.1, .012, dark, 0, .246, 0); break;
      case "firecracker":
        pile(3, i => { cyl(.05, .26, base, 0, .05, -.11 + i * .11, 0, 0, FLAT); cyl(.012, .07, dark, .16, .06, -.11 + i * .11, 0, 0, FLAT + .5); }); break;
      case "riverWater":
        cyl(.11, .3, 0x8a7a4a, 0, .15, 0); cyl(.11, .07, 0x8a7a4a, 0, .33, 0, 0, 0, 0, .045); cyl(.045, .06, dark, 0, .39, 0); break;
      case "water":
        cyl(.11, .3, 0x6fc3dd, 0, .15, 0); cyl(.11, .07, 0x6fc3dd, 0, .33, 0, 0, 0, 0, .045); cyl(.045, .06, 0x2b62b8, 0, .39, 0); cyl(.113, .09, white, 0, .15, 0); break;
      case "berries":
        pile(7, i => ball(.065, base, Math.cos(i * .9) * (i ? .1 : 0), .065 + (i > 4 ? .08 : 0), Math.sin(i * .9) * (i ? .1 : 0)));
        box(.14, .012, .08, green, .1, .14, -.03, 0, .5, .3); break;
      case "potato": case "bakedPotato":
        pile(3, i => ball(.085, base, -.09 + i * .09, .06, (i % 2) * .1 - .05, 1.3, .8, 1)); break;
      case "carrot":
        pile(3, i => { cyl(.06, .3, base, -.02 + i * .02, .055, -.12 + i * .12, 0, 0, FLAT, .012); cyl(.012, .1, green, .2, .06, -.12 + i * .12, 0, 0, FLAT + .4, .03); }); break;
      case "rawMeat": case "cookedMeat":
        ball(.17, base, 0, .065, 0, 1.3, .4, 1); ball(.05, white, .18, .06, 0); cyl(.025, .12, white, .24, .06, 0, 0, 0, FLAT); break;
      case "rawFish": case "cookedFish":
        ball(.13, base, 0, .06, 0, 1.9, .45, .8); box(.1, .03, .16, base, -.28, .05, 0, 0, .0, 0); ball(.018, dark, .18, .1, .05); break;
      case "wood":
        pile(3, i => { const x = (i < 2 ? -.08 + i * .16 : 0), y = i < 2 ? .075 : .205; cyl(.075, .55, base, x, y, 0, FLAT, 0, 0); cyl(.06, .555, 0xd9b98a, x, y, 0, FLAT, 0, 0); }); break;
      case "stone":
        [[0, .1, 0, .13], [.18, .07, .06, .09], [-.13, .06, .13, .08]].forEach(([x, y, z, r]) => put(new THREE.DodecahedronGeometry(r, 0), base, x, y, z, x * 3, z * 5, 0)); break;
      case "scrap":
        box(.34, .025, .2, base, 0, .02, 0, 0, .4, 0); box(.26, .025, .14, 0x6d767b, .04, .06, .03, .2, -.6, .1);
        cyl(.05, .2, 0x8a5a3a, -.08, .09, -.02, 0, 0, FLAT); box(.1, .1, .025, base, .12, .07, -.08, .5, .3, 0); break;
      case "cloth":
        pile(3, i => box(.34 - i * .02, .045, .26 - i * .02, i % 2 ? 0xd9d3bd : base, 0, .025 + i * .048, 0, 0, i * .09, 0)); break;
      case "hide":
        box(.44, .025, .34, base, 0, .015, 0); pile(4, i => box(.1, .02, .09, 0x6e5238, i % 2 ? .24 : -.24, .012, i < 2 ? .17 : -.17, 0, .7, 0)); break;
      case "herbs":
        pile(7, i => box(.17, .012, .06, i % 2 ? base : 0x5f9046, Math.cos(i) * .07, .03 + i * .012, Math.sin(i) * .07, 0, i * .9, .25)); break;
      case "seeds":
        cyl(.1, .16, base, 0, .08, 0, 0, 0, 0, .075); cyl(.05, .05, 0x8a6a40, 0, .185, 0); ball(.022, green, .13, .02, .05); ball(.022, green, .1, .02, .11); break;
      case "fuelCan": case "emptyCan":
        box(.3, .34, .16, base, 0, .17, 0); box(.14, .05, .05, base, -.04, .37, 0); box(.04, .1, .04, dark, .11, .38, 0, 0, 0, -.5);
        box(.2, .03, .17, dark, 0, .2, 0, 0, 0, .7); break;
      case "bandage":
        cyl(.09, .14, white, 0, .09, 0, FLAT, 0, 0); box(.07, .006, .022, red, 0, .182, 0); box(.022, .007, .07, red, 0, .182, 0); box(.14, .012, .12, white, .12, .008, 0); break;
      case "medkit":
        box(.36, .16, .26, red, 0, .08, 0); box(.16, .012, .05, white, 0, .166, 0); box(.05, .013, .16, white, 0, .166, 0); box(.12, .035, .025, dark, 0, .12, .143); break;
      case "splint":
        box(.46, .025, .05, base, 0, .03, -.05); box(.46, .025, .05, base, 0, .03, .05); box(.05, .045, .17, white, -.12, .035, 0); box(.05, .045, .17, white, .12, .035, 0); break;
      case "antibiotics":
        cyl(.065, .15, 0xe0892e, 0, .075, 0); cyl(.068, .05, white, 0, .08, 0); cyl(.05, .04, white, 0, .17, 0); box(.05, .025, .02, base, .11, .015, .04, 0, .6, 0); break;
      case "filterCartridge":
        cyl(.1, .1, base, 0, .05, 0); cyl(.07, .03, dark, 0, .115, 0); cyl(.104, .02, dark, 0, .02, 0); break;
      case "ammo_light": ammo(0xd8b04a); break;
      case "ammo_rifle": ammo(0xc88a3a); break;
      case "ammo_heavy": ammo(0x9a7a2a); break;
      case "ammo_shell": box(.2, .11, .15, 0x6b2a22, 0, .055, 0); pile(4, i => { cyl(.03, .11, base, -.09 + i * .06, .032, .14, FLAT, 0, 0); cyl(.031, .025, 0xd8b04a, -.09 + i * .06, .032, .19, FLAT, 0, 0); }); break;
      case "ammo_arrow": pile(5, i => { cyl(.012, .6, base, 0, .014 + (i % 2) * .02, -.05 + i * .025, 0, 0, FLAT); box(.07, .006, .03, white, -.27, .02 + (i % 2) * .02, -.05 + i * .025); box(.04, .01, .018, metal, .31, .016 + (i % 2) * .02, -.05 + i * .025); }); break;
      case "knife": box(.2, .012, .045, metal, .09, .02, 0); box(.025, .03, .09, dark, -.02, .022, 0); box(.13, .035, .038, wood, -.095, .022, 0); break;
      case "machete": box(.42, .012, .07, metal, .12, .02, 0); box(.03, .03, .1, dark, -.1, .022, 0); box(.14, .035, .042, wood, -.18, .022, 0); break;
      case "axe": box(.62, .04, .045, wood, 0, .025, 0); box(.11, .05, .17, metal, .27, .03, -.07); box(.16, .025, .04, 0xc7ced3, .27, .03, -.16); break;
      case "pickaxe": box(.62, .04, .045, wood, 0, .025, 0); box(.06, .05, .2, metal, .29, .032, 0); box(.04, .035, .16, metal, .26, .032, -.16, 0, .4, 0); box(.04, .035, .16, metal, .26, .032, .16, 0, -.4, 0); break;
      case "fishingRod": cyl(.018, .9, base, 0, .03, 0, 0, 0, FLAT, .006); cyl(.05, .04, dark, -.3, .05, .04, FLAT, 0, 0); cyl(.022, .16, dark, -.38, .03, 0, 0, 0, FLAT); break;
      case "w_bow": pile(5, i => { const a = (i - 2) * .42; box(.035, .035, .2, base, Math.cos(a) * .3 - .2, .025, Math.sin(a) * .42, 0, -a, 0); }); box(.006, .006, .66, white, -.03, .025, 0); break;
      case "w_pistol": gun(.34, 0x3a4048, dark, .06); break;
      case "w_magnum": gun(.4, 0x8d969c, wood, 0); cyl(.06, .1, metal, 0, .06, .01, 0, 0, FLAT); break;
      case "w_smg": gun(.55, 0x333840, dark, .2); break;
      case "w_rifle": gun(.82, 0x3d4a3a, dark, .18); break;
      case "w_shotgun": gun(.82, dark, wood, 0); box(.2, .07, .09, wood, .24, .05, 0); break;
      case "w_dmr": gun(.95, 0x333840, wood, .12, true); break;
      case "w_sniper": gun(1.05, 0x2f3a2c, 0x2f3a2c, .08, true); break;
      case "w_lmg": gun(.92, 0x333840, dark, 0); box(.14, .09, .14, 0x4a5a3a, .04, .05, .13); break;
      case "sight": box(.12, .03, .07, dark, 0, .015, 0); box(.02, .09, .08, base, .03, .075, 0); box(.022, .05, .05, 0x7fb8d8, .03, .08, 0); break;
      case "beacon": cyl(.06, .34, base, 0, .07, 0, 0, 0, FLAT); cyl(.066, .06, dark, -.19, .07, 0, 0, 0, FLAT); ball(.04, white, .19, .07, 0); break;
      case "grenade": cyl(.09, .16, base, 0, .1, 0); ball(.088, base, 0, .18, 0); cyl(.035, .05, dark, 0, .27, 0); box(.02, .14, .03, dark, .06, .23, 0, 0, 0, .35); break;
      case "binoculars": cyl(.06, .26, base, 0, .07, -.075, 0, 0, FLAT); cyl(.06, .26, base, 0, .07, .075, 0, 0, FLAT); cyl(.072, .06, dark, -.13, .07, -.075, 0, 0, FLAT); cyl(.072, .06, dark, -.13, .07, .075, 0, 0, FLAT); box(.09, .04, .1, dark, 0, .08, 0); break;
      case "suppressor": cyl(.045, .3, base, 0, .046, 0, 0, 0, FLAT); cyl(.025, .06, dark, -.17, .046, 0, 0, 0, FLAT); break;
      case "extMag": box(.09, .04, .26, base, 0, .022, 0, 0, .3, 0); box(.092, .042, .03, dark, .035, .022, -.12, 0, .3, 0); break;
      case "cap": put(new THREE.SphereGeometry(.14, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), base, 0, 0, 0, 0, 0, 0, 1, .8, 1); box(.14, .02, .11, base, 0, .015, .17); break;
      case "helmet": put(new THREE.SphereGeometry(.19, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), base, 0, .02, 0); cyl(.215, .03, 0x3b472e, 0, .02, 0); box(.2, .025, .025, dark, 0, .06, .18); break;
      case "nightVision": box(.3, .1, .12, base, 0, .09, 0); cyl(.045, .12, dark, -.07, .09, .1, FLAT, 0, 0); cyl(.045, .12, dark, .07, .09, .1, FLAT, 0, 0); ball(.028, 0x6dff8a, -.07, .09, .165); ball(.028, 0x6dff8a, .07, .09, .165); box(.34, .03, .03, dark, 0, .11, -.08); break;
      case "gasMask": ball(.14, base, 0, .09, 0, 1, .65, 1.15); ball(.04, 0x8fb8c8, -.06, .17, -.04, 1, .5, 1); ball(.04, 0x8fb8c8, .06, .17, -.04, 1, .5, 1); cyl(.07, .09, dark, 0, .1, .17, FLAT, 0, 0); break;
      case "jacket": case "vest": {
        box(.34, .07, .42, base, 0, .04, 0);
        if (kind === "jacket") for (const s of [-1, 1]) box(.1, .055, .34, base, s * .24, .035, -.01, 0, s * .28, 0);
        else { for (const s of [-1, 1]) box(.09, .08, .14, base, s * .11, .045, -.26); box(.26, .03, .1, 0x1f281f, 0, .085, .08); }
        box(.012, .012, .36, dark, 0, .08, .01);
        break;
      }
      case "cargoPants": box(.32, .06, .14, base, 0, .035, -.2); for (const s of [-1, 1]) { box(.13, .055, .36, base, s * .09, .032, .04, 0, s * .06, 0); box(.1, .02, .1, 0x4a4a38, s * .1, .068, .03); } break;
      case "packSmall": case "packLarge": {
        const k = kind === "packLarge" ? 1.3 : 1;
        box(.34 * k, .2 * k, .42 * k, base, 0, .1 * k, 0); box(.3 * k, .05 * k, .2 * k, base, 0, .22 * k, -.09 * k);
        box(.26 * k, .08 * k, .16 * k, dark, 0, .21 * k, .1 * k);
        for (const s of [-1, 1]) box(.045, .03, .4 * k, dark, s * .1 * k, .205 * k, 0);
        if (kind === "packLarge") cyl(.07, .46, 0x55663f, 0, .07, .34, 0, 0, FLAT);
        break;
      }
      case "token": pile(5, i => cyl(.07, .02, base, i > 2 ? .11 : 0, .012 + (i % 3) * .022, i > 2 ? .04 : 0)); break;
      case "sample": cyl(.045, .2, 0xbfa4e8, 0, .06, 0, 0, 0, FLAT); cyl(.05, .05, metal, .12, .06, 0, 0, 0, FLAT); ball(.045, base, -.1, .06, 0); break;
      case "logbook": box(.26, .06, .34, base, 0, .03, 0); box(.25, .04, .33, white, .012, .03, 0); box(.04, .065, .34, 0x5a3f28, -.12, .03, 0); break;
      default: box(.3, .24, .26, base, 0, .12, 0);
    }
    return this._merge(parts);
  },

  /* Bildsymbol für Schnellleiste und Inventar: das Modell schräg von oben, selbst gezeichnet
     (kein zweiter Grafikkontext nötig). Leerer Text, wenn kein Zeichnen möglich ist. */
  _icons: {},
  icon(kind) {
    if (this._icons[kind] !== undefined) return this._icons[kind];
    const canvas = document.createElement("canvas"), W = 96, H = 64;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx || !canvas.toDataURL) return (this._icons[kind] = "");
    const geo = this._cache[kind] || (this._cache[kind] = this._geometry(kind));
    const P = geo.attributes.position.array, N = geo.attributes.normal.array, C = geo.attributes.color.array;
    const tilt = 1.0, turn = .35, ct = Math.cos(turn), st = Math.sin(turn), cp = Math.cos(tilt), sp = Math.sin(tilt);
    const view = (a, i) => { const x = a[i] * ct - a[i + 2] * st, z = a[i] * st + a[i + 2] * ct, y = a[i + 1]; return [x, y * cp - z * sp, y * sp + z * cp]; };
    const tris = [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < P.length; i += 9) {
      const pts = [view(P, i), view(P, i + 3), view(P, i + 6)];
      for (const [x, y] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
      const n = view(N, i), light = .55 + .55 * Math.max(0, n[1] * .75 + n[2] * .5 - n[0] * .25);
      const rgb = [0, 1, 2].map(k => Math.round(Math.min(1, Math.pow(C[i + k], 1 / 2.2) * light) * 255));
      tris.push({ pts, depth: pts[0][2] + pts[1][2] + pts[2][2], color: "rgb(" + rgb.join() + ")" });
    }
    tris.sort((a, b) => a.depth - b.depth);
    const scale = Math.min((W - 8) / (maxX - minX), (H - 8) / (maxY - minY));
    const ox = W / 2 - (minX + maxX) / 2 * scale, oy = H / 2 + (minY + maxY) / 2 * scale;
    for (const t of tris) {
      ctx.fillStyle = ctx.strokeStyle = t.color;
      ctx.beginPath();
      t.pts.forEach(([x, y], k) => ctx[k ? "lineTo" : "moveTo"](ox + x * scale, oy - y * scale));
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    return (this._icons[kind] = canvas.toDataURL());
  },

  _merge(parts) {
    const pos = [], nor = [], col = [], m = new THREE.Matrix4(), nm = new THREE.Matrix3(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const v = new THREE.Vector3(), c = new THREE.Color();
    for (const part of parts) {
      q.setFromEuler(e.set(part.r[0], part.r[1], part.r[2]));
      m.compose(new THREE.Vector3(...part.p), q, new THREE.Vector3(...part.s));
      nm.getNormalMatrix(m);
      const geo = part.geo.index ? part.geo.toNonIndexed() : part.geo;
      const P = geo.attributes.position, N = geo.attributes.normal;
      c.setHex(part.color).convertSRGBToLinear();
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
        col.push(c.r, c.g, c.b);
      }
    }
    /* Unterkante auf den Boden setzen */
    let low = Infinity;
    for (let i = 1; i < pos.length; i += 3) low = Math.min(low, pos[i]);
    for (let i = 1; i < pos.length; i += 3) pos[i] -= low;
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    out.computeBoundingSphere();
    return out;
  },
};
