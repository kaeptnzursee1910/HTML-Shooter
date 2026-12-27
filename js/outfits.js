"use strict";

/* Kleidung, die man sieht: Infizierte tragen, was sie einmal waren (und lassen Passendes fallen),
   Mitspieler sehen auf Survival-Karten wie Menschen aus und zeigen, was sie angelegt haben. */
const ZOMBIE_OUTFITS = [
  { id: "civil", share: 50, shirt: [0x7a5a86, 0x5a7a9a, 0x9a6a4a, 0x6a8a5a, 0x8a8a8a, 0xa04848], loot: ["cloth", "water", "berries"] },
  { id: "worker", share: 14, shirt: [0xd08a2a], hat: 0xe0c030, loot: ["scrap", "cloth"] },
  { id: "police", share: 10, shirt: [0x2c3e66], hat: 0x1c2840, loot: ["ammo_light"] },
  { id: "medic", share: 9, shirt: [0xdfe4e0], band: 0xc23b34, loot: ["bandage"] },
  { id: "military", share: 8, shirt: [0x4f5c38], hat: 0x3b472e, vest: 0x2e3b2e, loot: ["ammo_rifle"] },
  { id: "hiker", share: 9, shirt: [0x2f7a74], pack: 0x8a3a2a, loot: ["cannedFood", "water"] },
];

const Outfits = {
  /* Aus der Kennung abgeleitet: Host und Gäste sehen dasselbe, ohne dass es übertragen werden muss */
  of(enemyId) {
    let h = Math.imul((enemyId | 0) + 77, 0x45d9f3b); h ^= h >>> 13; h = (h >>> 0);
    let pick = h % 100;
    const outfit = ZOMBIE_OUTFITS.find(o => (pick -= o.share) < 0) || ZOMBIE_OUTFITS[0];
    return { outfit, color: outfit.shirt[(h >>> 8) % outfit.shirt.length] };
  },

  _box(parent, w, h, d, x, y, z, color) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: .9 }));
    mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh);
    return mesh;
  },

  dressZombie(enemy) {
    if (enemy.typeId !== "infected" && enemy.typeId !== "runner") return;   // Sonderarten behalten ihr Erkennungsbild
    const { outfit, color } = this.of(enemy.id), s = enemy.def.scale, root = enemy.group;
    if (root.userData.mats && root.userData.mats[1]) root.userData.mats[1].color.setHex(color);
    if (outfit.hat) {
      this._box(root, .44 * s, .13 * s, .44 * s, 0, 2.0 * s, 0, outfit.hat);
      this._box(root, .3 * s, .04 * s, .18 * s, 0, 1.95 * s, .27 * s, outfit.hat);
    }
    if (outfit.vest) this._box(root, .64 * s, .48 * s, .4 * s, 0, 1.3 * s, 0, outfit.vest);
    if (outfit.band) {
      this._box(root, .2 * s, .06 * s, .02 * s, 0, 1.38 * s, .18 * s, outfit.band);
      this._box(root, .06 * s, .2 * s, .02 * s, 0, 1.38 * s, .18 * s, outfit.band);
    }
    if (outfit.pack) this._box(root, .4 * s, .48 * s, .24 * s, 0, 1.28 * s, -.29 * s, outfit.pack);
    const pants = new THREE.MeshStandardMaterial({ color: outfit.id === "civil" ? 0x3f4657 : outfit.id === "medic" ? 0xc4cbc6 : 0x343a30, roughness: 1 });
    for (const leg of [enemy.parts.legL, enemy.parts.legR]) leg.hip.children[0].material = pants;   // Hose, nicht Hemdfarbe
    enemy.outfit = outfit.id;
  },

  /* Was ein erlegter Infizierter dabeihatte (beim Host gewürfelt) */
  drop(enemy) {
    if (!enemy.outfit || Math.random() > .3) return null;
    const outfit = ZOMBIE_OUTFITS.find(o => o.id === enemy.outfit);
    const kind = outfit.loot[Math.floor(Math.random() * outfit.loot.length)];
    const amount = kind.startsWith("ammo") ? 4 + Math.floor(Math.random() * 9) : 1;
    return { [kind]: amount };
  },

  /* Mensch statt Roboter: Figur eines Mitspielers auf Survival-Karten */
  survivor(shirtColor) {
    const root = new THREE.Group();
    const shirt = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: .9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xc99870, roughness: .8 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x3f4657, roughness: 1 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: .7 });
    root.userData.mats = [shirt, skin];
    const box = (parent, w, h, d, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
    };
    const joint = (parent, x, y) => { const g = new THREE.Group(); g.position.set(x, y, 0); parent.add(g); return g; };
    box(root, .56, .64, .32, 0, 1.27, 0, shirt);
    box(root, .5, .16, .33, 0, .93, 0, pants);
    const head = box(root, .36, .36, .34, 0, 1.78, 0, skin); head.name = "head";
    box(root, .38, .09, .36, 0, 1.99, -.01, dark);                      // Haare
    for (const x of [-.08, .08]) box(root, .06, .05, .02, x, 1.81, .17, dark);
    const leg = side => {
      const hip = joint(root, side * .15, .92); box(hip, .22, .48, .23, 0, -.24, 0, pants);
      const knee = joint(hip, 0, -.48); box(knee, .2, .44, .21, 0, -.22, 0, pants); box(knee, .23, .11, .31, 0, -.46, .05, dark);
      return { hip, knee };
    };
    const arm = side => {
      const shoulder = joint(root, side * .38, 1.5); box(shoulder, .18, .4, .2, 0, -.18, 0, shirt);
      const elbow = joint(shoulder, 0, -.4); box(elbow, .15, .36, .17, 0, -.17, 0, skin);
      return { shoulder, elbow };
    };
    const legL = leg(-1), legR = leg(1), armL = arm(-1), armR = arm(1);
    const gun = new THREE.Group(); gun.position.set(0, -.36, .1); armR.elbow.add(gun);
    box(gun, .08, .11, .46, 0, 0, .16, dark);
    box(gun, .05, .05, .3, 0, .02, .5, dark);
    return { root, legL, legR, armL, armR, head };
  },

  /* Angelegtes an die Figur hängen; nur neu bauen, wenn sich etwas geändert hat */
  dress(avatar, look) {
    const sig = look ? [look.head, look.body, look.legs, look.backpack].join() : "";
    if (avatar.lookSig === sig) return;
    avatar.lookSig = sig;
    for (const mesh of avatar.gear || []) { mesh.parent.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); }
    const gear = avatar.gear = [], p = avatar.parts, root = avatar.group;
    if (!look) return;
    const color = kind => ITEM_DEFS[kind].color;
    const add = (parent, w, h, d, x, y, z, c) => gear.push(this._box(parent, w, h, d, x, y, z, c));
    if (look.head === "helmet") { add(root, .46, .2, .46, 0, 2.0, 0, color("helmet")); add(root, .5, .05, .5, 0, 1.9, 0, 0x3b472e); }
    if (look.head === "cap") { add(root, .4, .12, .4, 0, 2.02, 0, color("cap")); add(root, .28, .03, .18, 0, 1.98, .26, color("cap")); }
    if (look.head === "nightVision") { add(root, .44, .07, .44, 0, 1.84, 0, 0x23262b); for (const x of [-.08, .08]) add(root, .1, .1, .16, x, 1.77, .24, color("nightVision")); }
    if (look.head === "gasMask") { add(root, .3, .2, .06, 0, 1.73, .19, color("gasMask")); add(root, .1, .1, .1, 0, 1.68, .24, 0x23262b); }
    if (look.body === "vest") add(root, .62, .5, .4, 0, 1.3, 0, color("vest"));
    if (look.body === "jacket") {
      add(root, .6, .66, .36, 0, 1.27, 0, color("jacket"));
      for (const a of [p.armL, p.armR]) add(a.shoulder, .21, .42, .23, 0, -.18, 0, color("jacket"));
    }
    if (look.legs === "cargoPants") for (const l of [p.legL, p.legR]) { add(l.hip, .24, .46, .25, 0, -.24, 0, color("cargoPants")); add(l.knee, .22, .34, .23, 0, -.18, 0, color("cargoPants")); }
    if (look.backpack === "packSmall") add(root, .38, .46, .22, 0, 1.3, -.28, color("packSmall"));
    if (look.backpack === "packLarge") { add(root, .46, .66, .3, 0, 1.3, -.32, color("packLarge")); add(root, .56, .14, .16, 0, 1.68, -.3, 0x55663f); }
  },

  /* Nur gültige Gegenstände am richtigen Platz (Daten aus dem Netz) */
  cleanLooks(looks) {
    const out = {};
    if (!looks || typeof looks !== "object") return out;
    for (const id of Object.keys(looks).slice(0, 8)) {
      const look = {};
      for (const slot in EQUIP_SLOTS) {
        const kind = looks[id] && looks[id][slot];
        if (ITEM_DEFS[kind] && ITEM_DEFS[kind].equip === slot) look[slot] = kind;
      }
      out[id] = look;
    }
    return out;
  },
};
