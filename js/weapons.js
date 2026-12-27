"use strict";

/* Waffensystem: 5 Waffen mit eigenen Modell- und Stats, Dauerfeuer/Semio,
   Nachladen, Streuung, Zoom, Rückstoß, Tracer, Einschläge + sammelbare
   Waffen-/Munitions-/Health-Pickups. */

const WEAPON_DEFS = {
  pistol:  { name: "Pistole",       dmg: 34,  rate: .19,  mag: 12, reload: 1.2, spread: .012,  range: 150, auto: false, pellets: 1, reserveMax: Infinity, recoilKick: .5,  shakeAmt: .06 },
  smg:     { name: "SMG",           dmg: 17,  rate: .078, mag: 32, reload: 1.7, spread: .042,  range: 120, auto: true,  pellets: 1, reserveMax: 288,      recoilKick: .35, shakeAmt: .04 },
  rifle:   { name: "Sturmgewehr",   dmg: 27,  rate: .115, mag: 24, reload: 1.9, spread: .022,  range: 220, auto: true,  pellets: 1, reserveMax: 216,      recoilKick: .5,  shakeAmt: .07 },
  shotgun: { name: "Schrotflinte",  dmg: 11,  rate: .8,   mag: 6,  reload: 2.3, spread: .085,  range: 60,  auto: false, pellets: 8, reserveMax: 48,       recoilKick: 1.2, shakeAmt: .16 },
  fists:   { name: "Fäuste",        dmg: 9,   rate: .45,  mag: 1,  reload: 0,   spread: 0, range: 2.1, auto: false, pellets: 1, reserveMax: 0, recoilKick: 0, shakeAmt: .03, melee: true },
  knife:   { name: "Messer",        dmg: 34,  rate: .42,  mag: 1,  reload: 0,   spread: 0, range: 2.3, auto: false, pellets: 1, reserveMax: 0, recoilKick: 0, shakeAmt: .05, melee: true },
  machete: { name: "Machete",       dmg: 40,  rate: .5,   mag: 1,  reload: 0,   spread: 0, range: 2.6, auto: true,  pellets: 1, reserveMax: 0, recoilKick: 0, shakeAmt: .06, melee: true },
  axe:     { name: "Axt",           dmg: 45,  rate: .75,  mag: 1,  reload: 0,   spread: 0, range: 2.6, auto: true,  pellets: 1, reserveMax: 0, recoilKick: 0, shakeAmt: .08, melee: true },
  pickaxe: { name: "Spitzhacke",    dmg: 38,  rate: .8,   mag: 1,  reload: 0,   spread: 0, range: 2.6, auto: true,  pellets: 1, reserveMax: 0, recoilKick: 0, shakeAmt: .08, melee: true },
  sniper:  { name: "Scharfschütze", dmg: 130, rate: .7,   mag: 5,  reload: 2.6, spread: .0015, range: 500, auto: false, pellets: 1, reserveMax: 40,       recoilKick: 1.5, shakeAmt: .2, zoomFov: 20 },
  magnum:  { name: "Revolver",      dmg: 62,  rate: .42,  mag: 6,  reload: 2.2, spread: .008,  range: 180, auto: false, pellets: 1, reserveMax: 48,       recoilKick: 1.1, shakeAmt: .14 },
  dmr:     { name: "Präzisionsgewehr", dmg: 55, rate: .28, mag: 12, reload: 2.1, spread: .006,  range: 350, auto: false, pellets: 1, reserveMax: 96,       recoilKick: .9,  shakeAmt: .11, zoomFov: 35 },
  lmg:     { name: "Leichtes MG",   dmg: 24,  rate: .095, mag: 75, reload: 4.2, spread: .038,  range: 200, auto: true,  pellets: 1, reserveMax: 225,      recoilKick: .55, shakeAmt: .09 },
  bow:     { name: "Bogen",         dmg: 55,  rate: .5,   mag: 1,  reload: .8,  spread: .008,  range: 80,  auto: false, pellets: 1, reserveMax: 40,       recoilKick: .2,  shakeAmt: .02, silent: true },
};

/* Rückstoß: up = Blick hebt sich je Schuss (rad), side = festes Seitenmuster (erlernbar) */
const RECOIL = {
  pistol:  { up: .009, side: [0, .2, -.2] },
  smg:     { up: .006, side: [0, .3, .5, -.2, -.6, -.4, .3, .6] },
  rifle:   { up: .009, side: [0, .1, .3, .5, .5, .2, -.2, -.5, -.6, -.3] },
  shotgun: { up: .035, side: [.2, -.2] },
  sniper:  { up: .05,  side: [.15, -.15] },
  magnum:  { up: .028, side: [.15, -.15] },
  dmr:     { up: .022, side: [0, .2, -.2, .3, -.3] },
  lmg:     { up: .008, side: [0, .2, .4, .6, .3, -.1, -.4, -.6, -.3, 0] },
  bow:     { up: .012, side: [.2, -.2] },
};
const SPREAD_MAX = 4;                       // größter Streuungsfaktor (auch Obergrenze beim Host)

/* Munitionsart je Waffe auf Survival-Karten */
const AMMO_OF = { pistol: "ammo_light", smg: "ammo_light", rifle: "ammo_rifle", shotgun: "ammo_shell", sniper: "ammo_heavy", bow: "ammo_arrow",
  magnum: "ammo_light", dmr: "ammo_rifle", lmg: "ammo_rifle" };

/* Visier: [Oberkante der Waffe, Höhe der Scheibenmitte (über Kimme und Korn), z] */
const SIGHT_AT = { pistol: [.082, .122, -.03], smg: [.07, .118, -.14], rifle: [.088, .136, -.1], shotgun: [.052, .098, -.04],
  magnum: [.067, .118, -.07], lmg: [.085, .14, -.12] };
/* Verlängertes Magazin: [Breite, Höhe, Tiefe, x, y, z] unter dem vorhandenen */
const EXTMAG_AT = { pistol: [.056, .07, .092, 0, -.258, .054], smg: [.05, .085, .078, 0, -.292, -.138], rifle: [.046, .085, .082, 0, -.315, -.09],
  dmr: [.046, .08, .092, 0, -.185, -.138], lmg: [.138, .06, .148, -.01, -.23, -.14] };

const WeaponSys = {
  move: 0, shotIndex: 0, lastShotTime: 0, ejectTimer: 0,

  /* Laufen, Sprinten und Springen vergrößern die Streuung */
  /* Restlichtverstärker: nur mit aufgesetztem Gerät; die Lampen-Taste schaltet dann ihn statt der Lampe */
  nightVision: false,
  setNightVision(on) {
    this.nightVision = !!on;
    const canvas = Game.renderer && Game.renderer.domElement;
    if (canvas && canvas.style) canvas.style.filter = on ? "brightness(1.05) sepia(1) hue-rotate(55deg) saturate(2.2)" : "";
  },
  wearsNightVision() { return this.survival() && SurvivalSys.localState().equip.head === "nightVision"; },
  toggleTorch(on) {
    if (this.wearsNightVision()) {
      this.setNightVision(on === undefined ? !this.nightVision : on);
      if (this.torch) this.torch.intensity = 0;
      AudioSys.reloadDone();
      return this.nightVision;
    }
    if (!this.torch) return false;
    on = on === undefined ? !this.torch.intensity : !!on;
    this.torch.intensity = on ? 2.2 : 0;
    AudioSys.reloadDone();
    return on;
  },
  /* Arena-Modi wie bei CS: mit dem Messer läuft man schneller, mit schwerem Gerät langsamer (Pistole = 1) */
  MOVE: { knife: 1.14, shotgun: .95, magnum: .98, rifle: .92, dmr: .9, sniper: .86, lmg: .84 },
  moveFactor(wid) {
    const arena = typeof NetSys !== "undefined" && NetSys.active && (NetSys.matchMode === "rounds" || NetSys.matchMode === "tdm");
    return arena ? this.MOVE[wid] || 1 : 1;
  },

  spreadFactor(move, onGround, sprint, crouch, prone) {
    const m = Math.min(1, move || 0);
    const f = 1 + .6 * m + (sprint && m > .1 ? .6 : 0) + (onGround === false ? 1.8 : 0);
    return Math.min(SPREAD_MAX, f * (prone ? .5 : crouch ? .7 : 1));       // geduckt und liegend zielt man ruhiger
  },
  camera: null, scene: null,
  gunGroup: null, models: {}, muzzle: null, flashLight: null, flashMesh: null,
  owned: {}, current: "pistol", ammo: {}, reserve: {},
  reloading: false, reloadTimer: 0, cooldown: 0,
  recoil: 0, switchAnim: 0, zooming: false, curFov: 75,
  pickups: [], pickupCycle: 0,
  _ray: null,

  init(camera, scene) {
    this.camera = camera;
    this.scene = scene;
    this._ray = new THREE.Raycaster();

    // Waffe als Untergruppe der Kamera
    this.gunGroup = new THREE.Group();
    camera.add(this.gunGroup);
    // Taschenlampe: immer in der Szene, nur die Stärke wechselt (sonst würden die Shader neu gebaut)
    this.torch = new THREE.SpotLight(0xfff1d0, 0, 60, .55, .55, 1);
    this.torch.position.set(.25, -.2, 0);
    this.torch.target.position.set(0, 0, -12);
    camera.add(this.torch, this.torch.target);

    for (const id of Object.keys(WEAPON_DEFS)) {
      const model = this.buildModel(id);
      model.visible = false;
      this.gunGroup.add(model);
      this.models[id] = model;
    }

    // Mündungsfeuer: Licht + zwei gekreuzte additive Flächen (Sternform).
    // Wird pro Schuss an die tatsächliche Mündung des aktuellen Modells gehängt.
    this.flashLight = new THREE.PointLight(0xffaa33, 0, 6);
    this.gunGroup.add(this.flashLight);
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffcc66, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flashMesh = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(.34, .16), flashMat);
      p.rotation.z = i * Math.PI / 2;
      this.flashMesh.add(p);
    }
    this.gunGroup.add(this.flashMesh);

    this.reset();
  },

  /* Ruhelage des Viewmodells: hoch genug, dass man Hände und Ärmel sieht */
  REST_GUN: { x: .24, y: -.19, z: -.56 },
  REST_MELEE: { x: .23, y: -.14, z: -.68 },

  /* ---------- Armfarben: dieselben, in denen die Mitspieler die eigene Figur sehen ---------- */
  armMaterials() {
    if (!this._arms) {
      const mat = color => new THREE.MeshStandardMaterial({ color, roughness: .85 });
      this._arms = { hand: mat(0x5a5f68), fore: mat(0x23262b), upper: mat(0x3a6ea5), sig: "" };
    }
    return this._arms;
  },
  updateArmLook() {
    const arms = this.armMaterials(), survival = this.survival();
    const id = typeof NetSys !== "undefined" && NetSys.active ? NetSys.peerId : "";
    const jacket = survival && SurvivalSys.localState().equip.body === "jacket";
    const sig = [survival, id, jacket].join();
    if (sig === arms.sig) return;
    arms.sig = sig;
    const shirt = id ? NetSys.colorOf(id) : new THREE.Color(0x3a6ea5);
    arms.hand.color.setHex(survival ? 0xc99870 : 0x5a5f68);
    arms.fore.color.setHex(survival ? 0xc99870 : 0x23262b);
    if (jacket) arms.upper.color.setHex(ITEM_DEFS.jacket.color);
    else arms.upper.color.copy(shirt);
  },

  /* ---------- prozedurale Viewmodelle ---------- */
  buildModel(id) {
    const g = new THREE.Group();
    // Materialien: Waffe + Handschuhe/Unterarme (wie im Referenzbild)
    const gunmetal = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: .35, metalness: .7 });
    const darkPoly  = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: .6,  metalness: .15 });
    const greyMetal = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: .45, metalness: .6 });
    const woodMat   = new THREE.MeshStandardMaterial({ color: 0x6e4f30, roughness: .75 });
    const glove     = new THREE.MeshStandardMaterial({ color: 0x2a2e34, roughness: .85 });
    const sleeve    = new THREE.MeshStandardMaterial({ color: 0x39404a, roughness: .9 });
    const lensMat   = new THREE.MeshStandardMaterial({ color: 0x16324a, roughness: .1, metalness: .8, emissive: 0x0a1e33, emissiveIntensity: .5 });

    const box = (w, h, d, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat || gunmetal);
      m.position.set(x, y, z); g.add(m); return m;
    };
    // Zylinder entlang der Laufachse (-z)
    const tube = (r, len, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), mat || gunmetal);
      m.rotation.x = Math.PI / 2;
      m.position.set(x, y, z); g.add(m); return m;
    };

    /* Arme wie bei den anderen Figuren: Kästen für Hand, Unterarm und Oberarm, gleiche
       Proportionen (auf Sichtweite verkleinert) und gleiche Farben (siehe updateArmLook).
       gripY: Griffachse (vertikal) oder null für die waagerechte Stützhand. */
    const arms = this.armMaterials();
    const addHand = (x, y, z, gripY, mirror, bare) => {      // bare: ohne Waffe davor – Faust etwas größer
      const s = mirror ? -1 : 1, grip = gripY !== null;
      const hand = new THREE.Group();
      const part = (parent, w, h, d, px, py, pz, mat, name) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(px, py, pz); m.name = name; parent.add(m); return m;
      };
      const wrist = grip ? [s * .022, bare ? y + .05 : 0, bare ? 0 : .008] : [s * .045, y - .012, -.02];   // Stützhand: seitlich am Schaft
      if (bare) part(hand, .08, .085, .09, ...wrist, arms.hand, "hand");
      else if (grip) part(hand, .07, .09, .085, ...wrist, arms.hand, "hand");
      else part(hand, .07, .075, .095, ...wrist, arms.hand, "hand");

      const arm = new THREE.Group();                        // lokale y-Achse zeigt zum Körper
      arm.position.set(...wrist);
      arm.rotation.set(Math.PI * (bare ? .56 : .6), 0, mirror ? -.45 : -.5);
      part(arm, .066, .14, .075, 0, .095, 0, arms.fore, "forearm");    // kurz genug, dass der Ärmel ins Bild reicht
      part(arm, .082, .3, .092, 0, .31, 0, arms.upper, "upperarm");
      hand.add(arm);

      hand.position.set(x, y, z);
      g.add(hand);
      if (mirror) g.userData.leftHand = hand;
    };

    let muzzleZ = -.45;
    switch (id) {
      case "fists":
        addHand(0, -.05, -.03, -.05, false, true);
        addHand(-.4, -.07, -.01, -.07, true, true);
        muzzleZ = -.3;
        break;
      case "knife":
        box(.012, .045, .24, 0, .012, -.19, greyMetal);          // Klinge
        box(.008, .022, .06, 0, .0, -.33, greyMetal);            // Spitze
        box(.03, .075, .018, 0, .0, -.065, darkPoly);            // Parierstange
        box(.028, .1, .032, 0, -.03, -.045, woodMat);            // Griff
        muzzleZ = -.34;
        addHand(0, -.04, -.012, -.04, false, true);
        break;
      case "machete": {
        const blade = new THREE.Group(), add = m => { g.remove(m); blade.add(m); return m; };
        add(box(.012, .075, .5, 0, .012, -.26, greyMetal));      // breite, lange Klinge
        add(box(.01, .045, .07, 0, .027, -.54, greyMetal));      // Spitze
        add(box(.03, .09, .02, 0, 0, 0, darkPoly));              // Parierstange
        blade.position.set(0, -.012, -.07);
        blade.rotation.set(.42, 0, .9);                          // schräg nach oben, Fläche sichtbar
        g.add(blade);
        box(.03, .045, .14, 0, -.012, .0, woodMat);              // Griff
        muzzleZ = -.64;
        addHand(0, -.04, -.012, -.04, false, true);
        break;
      }
      case "axe":
      case "pickaxe": {
        const tool = new THREE.Group(), add = m => { g.remove(m); tool.add(m); return m; };
        add(box(.032, .4, .032, 0, .07, 0, woodMat));            // Stiel
        add(box(.04, .03, .04, 0, -.135, 0, darkPoly));          // Knauf
        if (id === "axe") {
          add(box(.034, .1, .09, 0, .23, -.055, greyMetal));
          add(box(.014, .15, .05, 0, .23, -.12, greyMetal));     // Schneide
        } else {
          add(box(.04, .05, .12, 0, .26, 0, greyMetal));
          for (const side of [-1, 1]) add(box(.028, .034, .16, 0, .24, side * .13, greyMetal)).rotation.x = side * .28;
        }
        tool.position.set(0, 0, -.045); tool.rotation.x = -.45; tool.rotation.z = .12;   // Kopf nach vorn
        g.add(tool);
        muzzleZ = -.3;
        addHand(0, -.04, -.012, -.04, false, true);
        break;
      }
      case "pistol":
        box(.062, .075, .34, 0, .045, -.13);                    // Gleitstück
        box(.05, .02, .1, .033, .05, -.02, greyMetal);          // Auswurffenster
        for (let i = 0; i < 4; i++)                              // Serrations hinten
          box(.066, .05, .012, 0, .045, .0 + i * .02 - .03, darkPoly);
        tube(.017, .08, 0, .045, -.32);                          // Laufbüchse
        box(.012, .028, .018, 0, .096, -.28, greyMetal);         // Korn
        box(.05, .022, .02, 0, .094, .03, greyMetal);            // Kimme
        box(.058, .075, .12, 0, -.02, -.06, darkPoly);           // Rahmen/Abzugsbereich
        const guard = box(.016, .014, .1, 0, -.085, -.09, darkPoly); guard.rotation.x = 0;
        box(.016, .05, .014, 0, -.062, -.135, darkPoly);         // Abzugsbügel vorne
        box(.012, .035, .012, 0, -.055, -.075, greyMetal);       // Abzug
        const grip = box(.054, .15, .085, 0, -.135, .015, darkPoly);
        grip.rotation.x = .22;                                    // Griffwinkel
        const pBase = box(.06, .022, .1, 0, -.215, .045, greyMetal); // Magazinsockel
        g.userData.mag = [pBase];
        muzzleZ = -.37;
        addHand(0, -.13, .03, -.13, false);                      // rechte Hand am Griff
        addHand(-.01, -.16, .09, null, true);                    // linke Hand stützt
        break;
      case "smg":
        box(.075, .095, .4, 0, 0, -.16);                         // Gehäuse
        box(.03, .022, .3, 0, .06, -.18, greyMetal);             // Picatinny-Schiene
        box(.02, .035, .02, 0, .09, -.3, greyMetal);             // Korn
        box(.045, .03, .02, 0, .088, -.02, greyMetal);           // Kimme
        box(.068, .075, .18, 0, -.005, -.42, darkPoly);          // Handguard
        box(.02, .025, .09, .04, .01, -.12, greyMetal);          // Auswurffenster
        box(.03, .018, .06, -.045, .03, -.06, greyMetal);        // Ladehebel
        tube(.019, .16, 0, .01, -.56);                           // Lauf
        tube(.027, .06, 0, .01, -.63, greyMetal);                // Mündungsbremse
        const smgMag = box(.048, .2, .075, 0, -.14, -.16, gunmetal);
        smgMag.rotation.x = .1;                                   // leicht schräg
        const smgBase = box(.054, .02, .08, 0, -.245, -.145, greyMetal); // Magazinsockel
        g.userData.mag = [smgMag, smgBase];
        const smgGrip = box(.05, .13, .07, 0, -.11, .02, darkPoly);
        smgGrip.rotation.x = .3;
        box(.06, .085, .18, 0, -.01, .16, darkPoly);             // Kolben
        box(.064, .1, .025, 0, -.01, .26, greyMetal);            // Schulterpolster
        muzzleZ = -.66;
        addHand(0, -.11, .03, -.11, false);
        addHand(.005, -.02, -.42, null, true);                   // linke Hand am Handguard
        break;
      case "rifle":
        box(.07, .085, .3, 0, -.025, -.1);                       // unterer Empfänger
        box(.068, .055, .34, 0, .045, -.14);                     // oberer Empfänger
        box(.02, .025, .09, .037, .045, -.1, greyMetal);         // Auswurffenster
        box(.016, .02, .05, 0, .085, .0, greyMetal);             // Ladehebel
        box(.028, .02, .3, 0, .078, -.2, greyMetal);             // Schiene oben
        box(.064, .07, .26, 0, .005, -.38, darkPoly);            // Handguard
        for (let i = 0; i < 3; i++)                              // Lüftungsschlitze
          box(.068, .014, .05, 0, .02 - i * .02, -.32 - i * .07, gunmetal);
        tube(.017, .22, 0, .015, -.6);                           // Lauf
        box(.026, .06, .026, 0, .09, -.44, greyMetal);           // Frontkimme (Turm)
        tube(.023, .07, 0, .015, -.73, greyMetal);               // Blitzdämpfer
        const rMag1 = box(.044, .13, .085, 0, -.13, -.15, gunmetal);
        rMag1.rotation.x = .12;
        const rMag2 = box(.044, .1, .08, 0, -.235, -.115, gunmetal);
        rMag2.rotation.x = .3;                                    // gebogener Magazinschacht
        g.userData.mag = [rMag1, rMag2];
        const rGrip = box(.05, .13, .07, 0, -.12, .03, darkPoly);
        rGrip.rotation.x = .35;
        tube(.024, .16, 0, .02, .16, greyMetal);                 // Pufferrohr
        box(.055, .095, .18, 0, -.005, .27, darkPoly);           // Kolben
        box(.06, .12, .03, 0, -.02, .37, greyMetal);             // Schulterpolster
        muzzleZ = -.77;
        addHand(0, -.12, .04, -.12, false);
        addHand(.005, .0, -.38, null, true);
        break;
      case "shotgun":
        tube(.027, .72, 0, .035, -.36);                          // Lauf
        box(.01, .014, .01, 0, .068, -.7, greyMetal);            // Perlkorn
        tube(.021, .58, 0, -.02, -.32, darkPoly);                // Magazinstrang
        box(.09, .055, .16, 0, -.02, -.44, woodMat);             // Pumppumpe (Holz)
        for (let i = 0; i < 3; i++)                              // Riffelung an der Pumpe
          box(.094, .058, .015, 0, -.02, -.4 + i * .04 - .04, woodMat);
        box(.078, .105, .3, 0, 0, -.02);                         // Gehäuse
        box(.02, .025, .09, .041, .01, -.06, greyMetal);         // Auswurffenster
        box(.016, .014, .09, 0, -.08, -.07, darkPoly);           // Abzugsbügel
        box(.012, .035, .012, 0, -.055, -.05, greyMetal);        // Abzug
        const shGrip = box(.058, .12, .1, 0, -.09, .13, woodMat);
        shGrip.rotation.x = .45;                                  // Kolchengriff (Holz)
        const shButt = box(.06, .13, .2, 0, -.15, .28, woodMat);
        shButt.rotation.x = .18;
        box(.064, .14, .025, 0, -.19, .37, darkPoly);            // Schaumstoffbacke
        muzzleZ = -.73;
        addHand(0, -.09, .12, -.09, false);
        addHand(.005, -.02, -.44, null, true);                   // linke Hand auf der Pumpe
        break;
      case "bow": {                                              // Wurfarme in vier Stücken, Sehne, Pfeil
        for (const side of [1, -1]) {
          box(.022, .17, .03, 0, side * .09 + .02, -.3, woodMat).rotation.x = -side * .12;
          box(.018, .15, .024, 0, side * .23 + .02, -.262, woodMat).rotation.x = -side * .42;
        }
        box(.032, .09, .045, 0, .02, -.31, darkPoly);            // Griff
        box(.003, .56, .003, 0, .02, -.19, greyMetal);           // Sehne
        box(.007, .007, .44, .022, .03, -.33, woodMat);          // Pfeil
        box(.016, .016, .05, .022, .03, -.57, greyMetal);        // Spitze
        box(.002, .022, .06, .022, .043, -.14, sleeve);          // Befiederung
        box(.022, .002, .06, .034, .03, -.14, sleeve);
        box(.022, .002, .06, .01, .03, -.14, sleeve);
        box(.022, .03, .02, 0, .3, -.205, greyMetal);            // Sehnenkerben
        box(.022, .03, .02, 0, -.26, -.205, greyMetal);
        box(.036, .03, .05, 0, .075, -.31, glove);               // Griffwicklung
        g.userData.mag = [];
        muzzleZ = -.6;
        addHand(0, .0, -.31, -.1, false);
        break;
      }
      case "sniper":
        box(.068, .095, .5, 0, 0, -.18);                         // Empfänger
        box(.02, .025, .09, .037, .01, -.1, greyMetal);          // Auswurffenster
        tube(.016, .5, 0, .015, -.66);                           // langer schwerer Lauf
        tube(.024, .08, 0, .015, -.93, greyMetal);               // Mündungsbremse
        box(.012, .026, .016, 0, .075, -.88, greyMetal);         // Korn
        tube(.042, .34, 0, .105, -.2, gunmetal);                 // Zielfernrohr-Rohr
        tube(.05, .09, 0, .105, -.36, gunmetal);                 // Objektiv
        const lens = new THREE.Mesh(new THREE.CircleGeometry(.042, 16), lensMat);
        lens.position.set(0, .105, -.407); g.add(lens);          // Linsenglas (bläulich)
        tube(.036, .07, 0, .105, -.02, gunmetal);                // Okular
        box(.024, .05, .05, 0, .055, -.12, greyMetal);           // Ringhalterung hinten
        box(.024, .05, .05, 0, .055, -.3, greyMetal);            // Ringhalterung vorne
        const snMag = box(.046, .11, .09, 0, -.1, -.12, gunmetal);
        snMag.rotation.x = .08;
        g.userData.mag = [snMag];
        const snGrip = box(.05, .13, .07, 0, -.11, .04, darkPoly);
        snGrip.rotation.x = .3;
        tube(.026, .2, 0, .0, .18, greyMetal);                   // Kolbenrohr
        box(.058, .11, .22, 0, -.02, .3, darkPoly);              // Kolben mit Wange
        box(.05, .05, .14, 0, .06, .26, darkPoly);
        box(.062, .13, .03, 0, -.04, .42, greyMetal);            // Schulterpolster
        tube(.012, .16, .05, -.08, -.5, greyMetal);              // Bipod (zugeklappt)
        muzzleZ = -.97;
        addHand(0, -.11, .05, -.11, false);
        addHand(.005, -.02, -.3, null, true);                    // linke Hand am Vorderschaft
        break;
      case "magnum": {
        box(.05, .055, .12, 0, .04, -.06);                       // Rahmen
        tube(.038, .085, 0, .035, -.11, greyMetal);              // Trommel
        tube(.02, .2, 0, .05, -.25);                             // schwerer Lauf
        box(.02, .02, .2, 0, .025, -.25, darkPoly);              // Ausstoßerstange
        box(.01, .025, .016, 0, .083, -.33, greyMetal);          // Korn
        box(.03, .03, .025, 0, .075, .005, greyMetal);           // Hahn
        box(.012, .035, .012, 0, -.02, -.06, greyMetal);         // Abzug
        box(.014, .012, .08, 0, -.045, -.07, darkPoly);          // Abzugsbügel
        const mgGrip = box(.052, .14, .075, 0, -.08, .03, woodMat);
        mgGrip.rotation.x = .42;
        box(.035, .016, .014, 0, .082, -.02, greyMetal);         // Kimme
        for (const side of [1, -1]) box(.004, .012, .012, side * .028, -.085, .032, greyMetal);   // Griffschrauben
        g.userData.mag = [];
        muzzleZ = -.36;
        addHand(0, -.09, .035, -.09, false);
        addHand(-.01, -.12, .09, null, true);
        break;
      }
      case "dmr": {
        box(.064, .08, .42, 0, 0, -.14);                         // Gehäuse
        box(.066, .06, .24, 0, -.01, -.44, woodMat);             // Holzvorderschaft
        tube(.016, .34, 0, .015, -.72);                          // Lauf
        tube(.022, .07, 0, .015, -.91, greyMetal);
        box(.012, .035, .016, 0, .065, -.84, greyMetal);         // Korn
        tube(.032, .24, 0, .09, -.14, gunmetal);                 // kurzes Zielfernrohr
        const dLens = new THREE.Mesh(new THREE.CircleGeometry(.027, 14), lensMat);
        dLens.position.set(0, .09, -.262); g.add(dLens);
        box(.022, .04, .04, 0, .052, -.08, greyMetal);
        box(.022, .04, .04, 0, .052, -.22, greyMetal);
        const dMag = box(.044, .12, .09, 0, -.095, -.15, gunmetal);
        dMag.rotation.x = .14;
        g.userData.mag = [dMag];
        const dGrip = box(.05, .12, .07, 0, -.1, .04, woodMat);
        dGrip.rotation.x = .4;
        box(.055, .09, .26, 0, -.035, .24, woodMat);             // Holzschaft
        box(.06, .12, .03, 0, -.045, .38, darkPoly);
        muzzleZ = -.95;
        addHand(0, -.1, .05, -.1, false);
        addHand(.005, -.02, -.42, null, true);
        break;
      }
      case "lmg": {
        box(.085, .11, .42, 0, 0, -.14);                         // breites Gehäuse
        box(.07, .03, .26, 0, .07, -.1, greyMetal);              // Zuführdeckel
        box(.02, .03, .03, 0, .1, -.34, greyMetal);
        tube(.024, .42, 0, .015, -.56);                          // dicker Lauf
        for (let i = 0; i < 5; i++) tube(.033, .018, 0, .015, -.4 - i * .05, greyMetal);   // Kühlrippen
        tube(.03, .07, 0, .015, -.79, greyMetal);
        const drum = box(.13, .14, .14, -.01, -.13, -.14, darkPoly);   // Munitionskasten
        const lid = box(.136, .02, .146, -.01, -.055, -.14, greyMetal);
        g.userData.mag = [drum, lid];
        const lGrip = box(.05, .13, .07, 0, -.12, .06, darkPoly);
        lGrip.rotation.x = .3;
        box(.07, .11, .22, 0, -.01, .23, darkPoly);              // Kolben
        box(.075, .13, .03, 0, -.02, .35, greyMetal);
        tube(.011, .2, .045, -.07, -.56, greyMetal);             // Zweibein (angeklappt)
        tube(.011, .2, -.045, -.07, -.56, greyMetal);
        muzzleZ = -.83;
        addHand(0, -.12, .07, -.12, false);
        addHand(.005, -.02, -.36, null, true);
        break;
      }
    }

    // Mündungspunkt (für Tracer/Mündungsfeuer) – exakt vor dem Laufende
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, id === "magnum" ? .05 : id === "pistol" ? .045 : id === "shotgun" ? .035 : .015, muzzleZ);
    g.add(muzzle);
    g.userData.muzzle = muzzle;
    const port = { pistol: [.04, .06, -.02], smg: [.05, .012, -.12], rifle: [.045, .045, -.1], shotgun: [.05, .012, -.06], sniper: [.045, .012, -.1], bow: [0, 0, 0],
      magnum: [0, 0, 0], dmr: [.042, .02, -.1], lmg: [.055, -.01, -.08] }[id] || [0, 0, 0];
    const eject = new THREE.Object3D(); eject.position.set(...port); g.add(eject); g.userData.eject = eject;
    for (const part of (g.userData.mag || []).concat(g.userData.leftHand || [])) part.userData.base = part.position.clone();

    this._buildAttachments(g, id, box, tube, muzzleZ);

    // Ruhelage unten rechts, leicht nach innen gedreht
    const rest = WEAPON_DEFS[id].melee ? this.REST_MELEE : this.REST_GUN;
    g.position.set(rest.x, rest.y, rest.z);
    g.rotation.y = -.07;
    return g;
  },

  /* Aufsätze sind fertig angebaut und unsichtbar; _showMods blendet sie ein */
  _buildAttachments(g, id, box, tube, muzzleZ) {
    const parts = g.userData.mods = {};
    const fits = item => ATTACHMENTS[item].guns.includes(id);
    const black = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: .55, metalness: .5 });
    const olive = new THREE.MeshStandardMaterial({ color: 0x6a6a52, roughness: .7, metalness: .2 });
    if (fits("sight")) {                                      // offener Rahmen mit klarer Scheibe
      const [top, y, z] = SIGHT_AT[id];
      const glass = new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: .1, depthWrite: false, side: THREE.DoubleSide });
      const lens = new THREE.Mesh(new THREE.PlaneGeometry(.036, .032), glass);
      lens.position.set(0, y, z); g.add(lens);
      parts.sight = [box(.026, Math.max(.008, y - .018 - top), .04, 0, (top + y - .018) / 2, z, black), box(.046, .005, .012, 0, y - .0185, z, black),
        box(.005, .036, .012, -.0205, y, z, black), box(.005, .036, .012, .0205, y, z, black), box(.046, .005, .012, 0, y + .0185, z, black), lens];
      g.userData.sightY = y;
    }
    if (fits("suppressor")) {
      const y = g.userData.muzzle.position.y;
      parts.suppressor = [tube(.028, .17, 0, y, muzzleZ - .075, black), tube(.031, .02, 0, y, muzzleZ + .01, black)];
      g.userData.muzzleBase = muzzleZ;
    }
    if (fits("extMag")) {
      const [bw, bh, bd, x, y, z] = EXTMAG_AT[id];
      const extra = box(bw, bh, bd, x, y, z, olive);
      extra.userData.base = extra.position.clone();
      g.userData.mag.push(extra);                             // wandert beim Nachladen mit
      parts.extMag = [extra];
    }
    for (const item in parts) for (const m of parts[item]) m.visible = false;
  },
  _showMods(model, mounted) {
    const parts = model.userData.mods;
    if (!parts) return;
    for (const item in parts) for (const m of parts[item]) m.visible = mounted.includes(item);
    if (model.userData.muzzleBase !== undefined) {
      model.userData.muzzle.position.z = model.userData.muzzleBase - (mounted.includes("suppressor") ? .16 : 0);
    }
  },

  /* ---------- Zustand ---------- */
  reset() {
    this.owned = { pistol: true };
    this.current = "pistol";
    this.ammo = {}; this.reserve = {};
    for (const id of Object.keys(WEAPON_DEFS)) {
      this.ammo[id] = WEAPON_DEFS[id].mag;
      this.reserve[id] = id === "pistol" ? Infinity : 0;
    }
    this.reloading = false; this.cooldown = 0; this.recoil = 0; this.switchAnim = 0;
    if (this.torch) this.torch.intensity = 0;
    this.shotIndex = 0; this.lastShotTime = 0; this.ejectTimer = 0; this.swingT = 0; this._survivalKey = ""; this.climb = 0;
    this.zooming = false;
    this.curFov = this.camera.fov;
    for (const id of Object.keys(this.models)) this.models[id].visible = (id === "pistol");
    this.placePickups();
    if (typeof UISys !== "undefined") UISys.updateWeaponHud();
  },

  def() {
    return this.survival() ? SurvivalSys.weaponDef(SurvivalSys._localId(), this.current) : WEAPON_DEFS[this.current];
  },

  /* ---------- Survival: Waffen und Munition kommen aus dem Inventar ---------- */
  survival() { return typeof SurvivalSys !== "undefined" && SurvivalSys.enabled(); },
  ammoStock(id) { return AMMO_OF[id] ? SurvivalSys.localState().inventory[AMMO_OF[id]] || 0 : 0; },

  syncSurvival() {
    if (!this.survival()) return;
    const state = SurvivalSys.localState(), inv = state.inventory;
    const owned = { fists: true };
    for (const kind in inv) if (inv[kind] > 0 && ITEM_DEFS[kind] && ITEM_DEFS[kind].weapon) owned[ITEM_DEFS[kind].weapon] = true;
    const key = Object.keys(owned).sort().join() + "|" + Object.values(AMMO_OF).map(a => inv[a] || 0).join();
    if (key === this._survivalKey) return;
    this._survivalKey = key;
    for (const id in AMMO_OF) {
      this.ammo[id] = Math.min(this.ammo[id] || 0, this.ammoStock(id));
      if (!owned[id]) this.ammo[id] = 0;
    }
    this.owned = owned;
    if (!owned[this.current]) {
      if (this.models[this.current]) this.models[this.current].visible = false;
      this.current = "fists";
      this.reloading = false;
      this.models.fists.visible = true;
    }
    if (typeof UISys !== "undefined") UISys.updateWeaponHud();
  },

  /* ---------- Waffen wechseln ---------- */
  switchTo(id) {
    if (!this.owned[id] || id === this.current || this.switchAnim > 0) return;
    this.models[this.current].visible = false;
    this.current = id;
    this.shotIndex = 0; this.ejectTimer = 0;
    this.models[id].visible = true;
    this.reloading = false;
    document.getElementById("reloadHint").textContent = "";
    this.switchAnim = .4;      // runter/raus-Animation
    AudioSys.reload();
    UISys.updateWeaponHud();
  },

  cycle(dir) {
    const ids = this.ownedList();
    if (ids.length < 2) return;
    let i = ids.indexOf(this.current);
    i = (i + dir + ids.length) % ids.length;
    this.switchTo(ids[i]);
  },

  giveWeapon(id, bonusReserve) {
    const def = WEAPON_DEFS[id];
    if (!this.owned[id]) {
      this.owned[id] = true;
      this.ammo[id] = def.mag;
      this.reserve[id] = Math.min(def.reserveMax, (bonusReserve || 0));
      this.switchTo(id);
      return "weapon";
    }
    // Bereits besessen → Munition nachfüllen
    this.addReserves(def.mag * 2);
    return "ammo";
  },

  addReserves(amount) {
    for (const id of Object.keys(this.owned)) {
      if (!this.owned[id]) continue;
      const def = WEAPON_DEFS[id];
      this.reserve[id] = Math.min(def.reserveMax, this.reserve[id] + amount);
    }
  },

  startReload() {
    const def = this.def();
    if (def.melee || this.reloading || this.ammo[this.current] >= def.mag) return;
    const have = this.survival() ? this.ammoStock(this.current) - this.ammo[this.current] : this.reserve[this.current];
    if (have <= 0 && have !== Infinity) return;   // trocken → Notfall-Pistole? Nutzer merkt HUD
    this.reloading = true;
    this.reloadTimer = def.reload;
    document.getElementById("reloadHint").textContent = "Lädt…";
    AudioSys.reload();
  },

  /* ---------- Feuern ---------- */
  canFire() {
    if (typeof MatchSys !== "undefined" && typeof NetSys !== "undefined" && NetSys.active && NetSys._frozen()) return false;   // Lobby/Countdown/Ergebnis
    return !this.reloading && this.cooldown <= 0 && this.switchAnim <= 0 && !Player.swimming && !this.glassing();
  },

  /* ---------- Zoomen: Zielfernrohr, Visier oder – ohne beides – das Fernglas aus dem Gepäck ---------- */
  binoculars() {
    const def = this.def();
    return !def.zoomFov && !def.aimFov && this.survival() && SurvivalSys.localState().inventory.binoculars > 0;
  },
  glassing() { return !!this.zooming && this.binoculars(); },
  zoomFov() { return this.def().zoomFov || (this.binoculars() ? 16 : 0); },
  canZoom() { return !!(this.zoomFov() || this.def().aimFov); },

  fire() {
    const def = this.def();
    if (!this.canFire()) return false;
    if (def.melee) return this._swing(def);
    if (this.ammo[this.current] <= 0) {
      AudioSys.reload();          // trockenes Klicken
      this.startReload();
      return false;
    }
    this.ammo[this.current]--;
    if (this.survival() && (!NetSys.active || NetSys.isHost)) EnemySys.hear(this.camera.position, def.silent ? 6 : def.quiet ? 12 : this.current === "pistol" ? 55 : 95);
    // Survival: die Patrone verlässt das Inventar (bei Gästen bucht der Host sie beim Prüfen des Schusses ab)
    if (this.survival()) { const inv = SurvivalSys.localState().inventory; inv[AMMO_OF[this.current]] = Math.max(0, this.ammoStock(this.current) - 1); }
    this.cooldown = def.rate;
    this.recoil = Math.min(2.5, this.recoil + def.recoilKick);
    AudioSys.shoot(def.quiet ? "quiet" : this.current);
    if (typeof DeviceSys !== "undefined") DeviceSys.buzz(def.auto ? 8 : 18);
    Effects.shake(def.shakeAmt);

    // Automatisch nachladen, sobald das Magazin leer ist (kein R nötig)
    if (this.ammo[this.current] <= 0) this.startReload();

    // Mündungsfeuer: direkt an die tatsächliche Mündung hängen
    const model = this.models[this.current];
    const mz = model.userData.muzzle;
    const muzzlePos = new THREE.Vector3();
    mz.getWorldPosition(muzzlePos);
    mz.add(this.flashLight);
    mz.add(this.flashMesh);
    this.flashLight.position.set(0, 0, 0);
    this.flashLight.intensity = def.silent || def.quiet ? 0 : 5;
    this.flashMesh.position.set(0, 0, -.02);
    this.flashMesh.rotation.z = Math.random() * Math.PI;
    for (const p of this.flashMesh.children) p.material.opacity = def.silent || def.quiet ? 0 : .9;

    // Streuung: Kamera-Vorwärts + zufälliger Versatz im Kegel
    const cam = this.camera;
    const baseDir = new THREE.Vector3();
    cam.getWorldDirection(baseDir);
    const right = new THREE.Vector3().crossVectors(baseDir, cam.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, baseDir).normalize();
    const factor = this.spreadFactor(this.move, Player.onGround, Game.state.sprinting, Player.crouching, Player.prone);
    let aimed = baseDir, sp = null;                  // so wird der Schuss auch an den Host gemeldet

    for (let p = 0; p < def.pellets; p++) {
      const sx = (Math.random() * 2 - 1) * factor, sy = (Math.random() * 2 - 1) * factor;
      const dir = baseDir.clone()
        .addScaledVector(right, sx * def.spread)
        .addScaledVector(up, sy * def.spread)
        .normalize();
      if (def.pellets === 1) { aimed = dir; sp = [sx, sy]; }

      // 1) Gegner prüfen (Treffer sind nach Distanz sortiert → erster Gegentreffer zählt)
      let bestEnemy = null, bestDist = Infinity, bestPoint = null, bestHead = false;
      if (typeof EnemySys !== "undefined" && EnemySys.groups.length) {
        this._ray.set(cam.position, dir);
        this._ray.far = 250;
        const hits = this._ray.intersectObjects(EnemySys.groups, true);
        for (const h of hits) {
          let obj = h.object;
          while (obj && !obj.userData.enemy) obj = obj.parent;
          if (obj && obj.userData.enemy) {
            bestEnemy = obj.userData.enemy;
            bestDist = h.distance;
            bestPoint = h.point.clone();
            bestHead = h.object.name === "head";
            break;
          }
        }
      }

      // 2) Welt-Geometrie prüfen
      this._ray.set(cam.position, dir);
      this._ray.far = 250;
      const worldHits = this._ray.intersectObjects(VehicleSys.targetsFor(VehicleSys.localId()), false);
      const worldHit = worldHits.length ? worldHits[0] : null;

      // 3) Gelände analytisch abtasten (Mesh-Raycast wäre zu teuer):
      //    grober Marsch + Bisektion bis zur Oberfläche
      const terrainT = World.terrainHit(cam.position, dir, Math.min(worldHit ? worldHit.distance : 250, bestDist < Infinity ? bestDist : 250));

      // 4) Nächstes Ziel auswählen: Welt < Gegner < Gelände
      let endPoint;
      const worldFirst = worldHit && (!bestEnemy || worldHit.distance < bestDist);
      if (worldFirst) {
        endPoint = worldHit.point.clone();
        const vehicle = worldHit.object.userData.vehicle;
        if (vehicle && (!NetSys.active || NetSys.isHost)) {
          VehicleSys.applyDamage(vehicle.id, def.dmg, NetSys.active ? NetSys.peerId : "local");
        }
        const structure = worldHit.object.userData.structure;
        if (structure && SurvivalSys.enabled() && (!NetSys.active || NetSys.isHost)) {
          SurvivalSys.damageStructure(structure, def.dmg);
        }
        Effects.decal(endPoint, worldHit.face ? worldHit.face.normal.clone().transformDirection(worldHit.object.matrixWorld) : new THREE.Vector3(0, 1, 0));
        Effects.spawnBurst(endPoint, 0xbba98a, 5, 4);
      } else if (bestEnemy && bestDist <= terrainT) {
        // Gegner getroffen (Kopfschuss: doppelter Schaden)
        endPoint = bestPoint;
        if (!NetSys.active || NetSys.isHost) {
          EnemySys.applyHit(bestEnemy, def.dmg * (bestHead ? 2 : 1), endPoint, bestHead);
        }
      } else if (terrainT < Infinity) {
        // Einschlag in die Erde: Decal + Erdreich-Funk
        endPoint = cam.position.clone().addScaledVector(dir, terrainT);
        Effects.decal(endPoint, World.normalAt(endPoint.x, endPoint.z));
        Effects.spawnBurst(endPoint, 0x8a7a5a, 6, 4.5);
      } else {
        endPoint = cam.position.clone().addScaledVector(dir, 150);
      }

      Effects.tracer(muzzlePos, endPoint, this.current === "sniper" ? 0xaad4ff : 0xffe9a0);
    }

    // MP-Modus: Schuss an alle Peers melden (Empfänger validieren per Hitscan)
    if (typeof NetSys !== "undefined" && NetSys.active) {
      NetSys.notifyShot(this.current, this.camera.position.clone(), aimed.clone(), sp, factor);
    } else if (this.survival()) SurvivalSys.wearWeapon(SurvivalSys._localId(), this.current);   // im Netz bucht es der Host

    this._kick(def);
    // Hülse: bei Pumpgun und Scharfschützengewehr erst beim Durchladen
    if (this.current === "shotgun" || this.current === "sniper") this.ejectTimer = .4;
    else this._ejectShell();

    UISys.updateWeaponHud();
    return true;
  },

  /* Durchschuss (Teamkampf): starke Waffen durchdringen zusammen höchstens 60 cm Wand, mit halbem Schaden.
     Ergebnis: Schadensfaktor bis zum Ziel – 1 frei, .5 durch dünne Deckung, 0 aufgehalten. */
  PIERCING: { rifle: true, sniper: true, dmr: true, lmg: true, magnum: true },
  pierce(origin, direction, distance, wid, targets) {
    const ray = this._pierceRay || (this._pierceRay = new THREE.Raycaster());
    ray.set(origin, direction); ray.far = distance;
    const hits = ray.intersectObjects(targets, false);
    if (!hits.length) return 1;
    if (!this.PIERCING[wid]) return 0;
    const spans = new Map();                            // je Körper: Eintritt und Austritt
    for (const h of hits) {
      if (h.object.userData.vehicle || h.object.userData.structure) return 0;
      const span = spans.get(h.object);
      if (!span) spans.set(h.object, { near: h.distance, far: null });
      else if (h.distance - span.near > 1e-3) span.far = h.distance;   // Kante: dieselbe Fläche zählt nur einmal
    }
    let thickness = 0;
    for (const s of spans.values()) { if (s.far === null) return 0; thickness += s.far - s.near; }
    return thickness <= .6 ? .5 : 0;
  },

  /* Nahkampf: Gegner, Bauteile, Fahrzeuge; an Bäumen und Felsen fallen Rohstoffe ab */
  _swing(def) {
    this.cooldown = def.rate;
    this.swingT = .28;
    AudioSys.swing();
    if (this.survival() && (!NetSys.active || NetSys.isHost)) EnemySys.hear(this.camera.position, 7);
    const cam = this.camera, dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    this._ray.set(cam.position, dir);
    this._ray.far = def.range;
    let enemy = null;
    for (const h of this._ray.intersectObjects(EnemySys.groups, true)) {
      let o = h.object;
      while (o && !o.userData.enemy) o = o.parent;
      if (o) { enemy = { e: o.userData.enemy, point: h.point.clone(), distance: h.distance, head: h.object.name === "head" }; break; }
    }
    const world = this._ray.intersectObjects(VehicleSys.targetsFor(VehicleSys.localId()), false)[0];
    const host = !NetSys.active || NetSys.isHost;
    if (enemy && (!world || enemy.distance < world.distance)) {
      if (host) EnemySys.applyHit(enemy.e, def.dmg * (enemy.head ? 2 : 1) * SurvivalSys.meleeBonus(SurvivalSys._localId()), enemy.point, enemy.head);
      Effects.spawnBurst(enemy.point, 0x8a2f2a, 6, 4);
    } else if (world && host) {
      const vehicle = world.object.userData.vehicle, structure = world.object.userData.structure;
      if (vehicle) VehicleSys.applyDamage(vehicle.id, def.dmg, NetSys.active ? NetSys.peerId : "local");
      if (structure) SurvivalSys.damageStructure(structure, def.dmg);
    }
    if (this.survival() && !enemy) SurvivalSys.swingHarvest(this.current, cam.position, dir, def.range);
    if (NetSys.active) NetSys.notifyShot(this.current, cam.position.clone(), dir);
    else if (this.survival()) SurvivalSys.wearWeapon(SurvivalSys._localId(), this.current);
    UISys.updateWeaponHud();
    return true;
  },

  /* Rückstoß verzieht den Blick nach Muster; nach einer Feuerpause beginnt es von vorn */
  _kick(def) {
    const now = performance.now(), r = RECOIL[this.current];
    if (now - this.lastShotTime > def.rate * 2500) this.shotIndex = 0;
    this.lastShotTime = now;
    const touch = typeof touchOn === "function" && touchOn();
    const up = r.up * (1 + Math.min(this.shotIndex, 5) * .08) * (touch ? .5 : 1);   // Touch: schwerer auszugleichen
    Game.state.pitch = Util.clamp(Game.state.pitch + up, -1.5, 1.5);
    Game.state.yaw += r.side[this.shotIndex % r.side.length] * up;
    this.shotIndex++;
    this.climb = (this.climb || 0) + up;
  },
  /* Wer selbst nach unten zieht, bekommt den Anstieg nicht ein zweites Mal abgezogen */
  pulled(down) { if (down > 0 && this.climb > 0) this.climb = Math.max(0, this.climb - down); },
  /* Nach einer Feuerpause wandert das Zielen zurück */
  _recover(dt) {
    if (!(this.climb > 0) || performance.now() - this.lastShotTime < 180) return;
    const d = Math.min(this.climb, dt * Math.max(.08, this.climb * 6));
    Game.state.pitch = Util.clamp(Game.state.pitch - d, -1.5, 1.5);
    this.climb -= d;
  },

  _ejectShell() {
    const port = this.models[this.current].userData.eject;
    if (!port || (this.zooming && this.def().zoomFov)) return;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    Effects.ejectShell(port.getWorldPosition(new THREE.Vector3()), right, this.current === "shotgun");
  },

  /* Magazin raus, neues rein, linke Hand geht mit. p = 0 stellt die Ruhelage her. */
  _animateReload(model, p) {
    const ease = (a, b) => { const t = Util.clamp((p - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const out = ease(.12, .35) - ease(.5, .75);
    const mag = model.userData.mag || [], hand = model.userData.leftHand;
    for (const part of mag) {
      part.position.copy(part.userData.base); part.position.y -= out * .28;
      part.visible = out < .97;
    }
    if (!hand) return;
    const base = hand.userData.base;
    let reach, tx, ty, tz;
    if (mag.length) {
      reach = ease(0, .12) - ease(.8, 1);
      const m = mag[0].position;
      tx = m.x - .02; ty = m.y - .06; tz = m.z + .03;
    } else {                                       // Schrotflinte: Patronen nachschieben
      reach = p > 0 && p < 1 ? .5 - .5 * Math.cos(p * Math.PI * 8) : 0;
      tx = -.02; ty = -.09; tz = -.08;
    }
    hand.position.set(base.x + (tx - base.x) * reach, base.y + (ty - base.y) * reach, base.z + (tz - base.z) * reach);
  },

  /* ---------- Pickups ---------- */
  placePickups() {
    // alte entfernen + GPU-Speicher freigeben
    for (const p of this.pickups) { this.scene.remove(p.group); Util.disposeGroup(p.group); }
    this.pickups = [];
    this.pickupCycle = 0;          // deterministisch: gleiche Karte → gleiche Pickups (Index = Kennung im Multiplayer)
    const weaponOrder = ["smg", "rifle", "shotgun", "sniper", "magnum", "dmr", "lmg"];

    for (const spot of World.pickupSpots) {
      let group, kind = spot.type, wid = null;
      if (kind === "weapon") {
        wid = weaponOrder[this.pickupCycle % weaponOrder.length];
        this.pickupCycle++;
        group = this.buildWeaponPickup(wid);
      } else if (kind === "ammo") {
        group = this.buildAmmoPickup();
      } else {
        group = this.buildHealthPickup();
      }
      const gy = World.heightAt(spot.x, spot.z) + .9;   // Pickup auf Geländehöhe
      group.position.set(spot.x, gy, spot.z);
      this.scene.add(group);
      this.pickups.push({ group, kind, wid, active: true, respawn: 0, baseY: gy });
    }
  },

  _glowRing(color) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(.55, .045, 8, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .8 })
    );
    ring.rotation.x = Math.PI / 2;
    return ring;
  },

  buildWeaponPickup(wid) {
    const g = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x33383f, roughness: .4, metalness: .5 });
    const accent = new THREE.MeshStandardMaterial({ color: 0xffc94d, emissive: 0xcc8822, emissiveIntensity: .6 });
    if (wid === "shotgun") {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, 1, 8), dark);
      b.rotation.z = Math.PI / 2; g.add(b);
      const st = new THREE.Mesh(new THREE.BoxGeometry(.3, .14, .1), accent);
      st.position.x = -.55; g.add(st);
    } else if (wid === "sniper") {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 1.2, 8), dark);
      b.rotation.z = Math.PI / 2; g.add(b);
      const sc = new THREE.Mesh(new THREE.CylinderGeometry(.07, .07, .35, 8), accent);
      sc.rotation.z = Math.PI / 2; sc.position.set(0, .12, 0); g.add(sc);
    } else {
      const body = new THREE.Mesh(new THREE.BoxGeometry(wid === "smg" ? .5 : .7, .16, .14), dark);
      g.add(body);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(.12, .3, .12), accent);
      mag.position.set(0, -.2, 0); g.add(mag);
    }
    g.add(this._glowRing(0xffc94d));
    return g;
  },

  buildAmmoPickup() {
    const g = new THREE.Group();
    const boxMat = new THREE.MeshStandardMaterial({ color: 0x4a5d3a, roughness: .8 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(.6, .35, .4), boxMat);
    g.add(b);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(.62, .1, .42),
      new THREE.MeshStandardMaterial({ color: 0xd9c34a, emissive: 0x887722, emissiveIntensity: .5 }));
    g.add(stripe);
    g.add(this._glowRing(0xd9c34a));
    return g;
  },

  buildHealthPickup() {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .3),
      new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: .6 }));
    g.add(b);
    const red = new THREE.MeshStandardMaterial({ color: 0xd63737, emissive: 0x881111, emissiveIntensity: .5 });
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(.34, .12, .32), red); g.add(c1);
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(.12, .34, .32), red); g.add(c2);
    g.add(this._glowRing(0xff6b6b));
    return g;
  },

  updatePickups(dt, playerPos) {
    if (this.survival() || RoundSys.enabled()) { for (const p of this.pickups) { p.active = false; p.group.visible = false; p.respawn = 1; } return; }   // dort gibt es nur Beute
    const t = performance.now() / 1000;
    for (const p of this.pickups) {
      if (!p.active) {
        p.respawn -= dt;
        if (p.respawn <= 0) {
          p.active = true;
          p.group.visible = true;
          // Waffenspot bekommt neue Waffe? gleiche bleibt – einfach behalten
        }
        continue;
      }
      p.group.position.y = p.baseY + Math.sin(t * 2.4 + p.group.position.x) * .15;
      p.group.rotation.y += dt * 1.6;

      const dx = playerPos.x - p.group.position.x, dz = playerPos.z - p.group.position.z;
      if (dx * dx + dz * dz < 2.4 && Math.abs(playerPos.y) < 50) {   // ~1.55m Radius
        this.collect(p);
      }
    }
  },

  /* Einsammeln: im Multiplayer entscheidet der Host (verhindert Doppelvergabe) */
  collect(p) {
    if (typeof NetSys !== "undefined" && NetSys.active && NetSys.connected) { NetSys.requestPickup(this.pickups.indexOf(p), p); return; }
    this.applyPickup(p, true);
  },

  /* Pickup als genommen markieren (auch bei Fremden); mine = Wirkung auf diesen Spieler anwenden */
  takePickup(p, mine) {
    if (mine) this.applyPickup(p, true);
    else { p.active = false; p.group.visible = false; p.respawn = 35; }
  },

  applyPickup(p, mine) {
    let msg = "";
    if (p.kind === "weapon") {
      const res = this.giveWeapon(p.wid, WEAPON_DEFS[p.wid].mag * 2);
      msg = res === "weapon"
        ? WEAPON_DEFS[p.wid].name + " aufge hoben!"
        : "Munition für " + WEAPON_DEFS[p.wid].name;
    } else if (p.kind === "ammo") {
      this.addReserves(30);
      msg = "Munition +30";
    } else {
      const healed = Math.min(100, Player.hp + 35) - Player.hp;
      Player.hp += healed;
      msg = "+" + Math.round(healed) + " Leben";
      UISys.updateHud();
    }
    AudioSys.pickup();
    UISys.toast(msg);
    p.active = false;
    p.group.visible = false;
    p.respawn = 35;
  },

  /* ---------- Update pro Frame ---------- */
  update(dt, playerPos, moveAmount) {
    this.updateArmLook();
    this.syncSurvival();
    const def = this.def();

    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.switchAnim > 0) this.switchAnim -= dt;
    this.move = moveAmount || 0;
    if (this.ejectTimer > 0 && (this.ejectTimer -= dt) <= 0) this._ejectShell();

    // Magazin abgenommen: der Überhang liegt wieder lose im Vorrat (Survival zählt nur das Inventar)
    if (this.survival() && !def.melee && this.ammo[this.current] > def.mag) this.ammo[this.current] = def.mag;

    // Nachladen
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const need = def.mag - this.ammo[this.current];
        const survival = this.survival();
        const take = Math.min(need, survival ? Math.max(0, this.ammoStock(this.current) - this.ammo[this.current]) : this.reserve[this.current]);
        this.ammo[this.current] += take;
        if (take !== Infinity && !survival) this.reserve[this.current] -= take;
        this.reloading = false;
        document.getElementById("reloadHint").textContent = "";
        AudioSys.reloadDone();
        UISys.updateWeaponHud();
      }
    }

    // Mündungsfeuer ausblenden + zurück in die gunGroup (Pool-Objekt)
    if (this.flashLight.intensity > 0) {
      this.flashLight.intensity -= dt * 60;
      let op = 0;
      for (const p of this.flashMesh.children) {
        p.material.opacity = Math.max(0, p.material.opacity - dt * 12);
        op = Math.max(op, p.material.opacity);
      }
      if (this.flashLight.intensity <= 0 || op <= 0) {
        this.flashLight.intensity = 0;
        for (const p of this.flashMesh.children) p.material.opacity = 0;
        if (this.flashMesh.parent !== this.gunGroup) {
          this.gunGroup.add(this.flashMesh);
          this.flashMesh.position.set(0, 0, -1);   // unsichtbar, hinter der Waffe
        }
      }
    }

    // Waffen-Animation: Basisposition + Wackeln + Rückstoß + Switch +
    // Nachladen-Kippen + Sprint-Pose + dezentes Idle-Atmen
    const t = performance.now() / 1000;
    const bobX = moveAmount * Math.sin(t * 9) * .014;
    const bobY = moveAmount * Math.abs(Math.cos(t * 9)) * .012;
    this.recoil = Math.max(0, this.recoil - dt * 8);
    this._recover(dt);
    const switchDip = this.switchAnim > 0 ? Math.sin((this.switchAnim / .4) * Math.PI) * .3 : 0;

    // Sprint: Waffe sinkt ab und kippt nach außen (sprintKick 0..5)
    const sprint = Util.clamp(Game.state.sprintKick || 0, 0, 5) / 5;
    // Nachladen: Waffe kippt nach unten/innen
    const reloadTilt = this.reloading ? Math.sin(Math.min(1, (def.reload - this.reloadTimer) / def.reload * 2) * Math.PI) : 0;
    // Idle-Atmen
    const breatheY = Math.sin(t * 1.7) * .0035;
    const breatheX = Math.sin(t * 1.1 + 1.3) * .002;

    const model = this.models[this.current];
    this._animateReload(model, this.reloading ? Util.clamp(1 - this.reloadTimer / def.reload, 0, 1) : 0);
    // Fadenkreuz öffnet sich mit der Streuung
    const gap = Math.round((this.spreadFactor(this.move, Player.onGround, Game.state.sprinting, Player.crouching, Player.prone) - 1) * 6);
    if (gap !== this._gap) {
      this._gap = gap;
      const cross = document.getElementById("crosshair");
      if (cross && cross.style && cross.style.setProperty) cross.style.setProperty("--gap", gap + "px");
    }
    // Beim Zoom (Zielfernrohr) wird das Viewmodel ausgeblendet – nur das
    // Scope-Overlay ist zu sehen, wie bei regulären Scharfschützen-Waffen
    if (this.nightVision && !this.wearsNightVision()) this.setNightVision(false);   // abgesetzt
    const zoomFov = this.zoomFov();
    const scoped = this.zooming && !!zoomFov;
    this._showMods(model, this.survival() ? SurvivalSys.modsOf(SurvivalSys._localId(), this.current) : []);
    if (this.zooming && !this.canZoom()) this.zooming = false;     // Visier abgenommen oder Waffe gewechselt
    const aiming = this.zooming && !!def.aimFov && !(typeof VehicleSys !== "undefined" && (VehicleSys.driving || VehicleSys.riding)) && !this.reloading && this.switchAnim <= 0 && !Game.state.sprinting;
    this.aiming = aiming;

    // Zielansicht: Visier genau auf die Blickachse, ohne Wippen
    const rest = def.melee ? this.REST_MELEE : this.REST_GUN;
    const atWheel = !!(typeof VehicleSys !== "undefined" && VehicleSys.driving) && !!(WEAPON_DEFS[this.current] || {}).melee;
    model.visible = !scoped && !Player.swimming && !atWheel;   // durchs Glas, beim Schwimmen oder mit Fäusten am Steuer: nichts im Bild
    const targetX = aiming ? 0 : rest.x + bobX - sprint * .05 + breatheX - reloadTilt * .04;
    const targetY = aiming ? -model.userData.sightY : rest.y + bobY - switchDip - sprint * .07 + breatheY - reloadTilt * .13;
    const targetZ = aiming ? -.4 + this.recoil * .03 : rest.z + this.recoil * .07 + sprint * .06;
    model.position.x += (targetX - model.position.x) * Math.min(1, dt * 14);
    model.position.y += (targetY - model.position.y) * Math.min(1, dt * 14);
    model.position.z += (targetZ - model.position.z) * Math.min(1, dt * 18);
    model.rotation.x = this.recoil * .06 + reloadTilt * .5;
    model.rotation.y = -.07 + sprint * .3 + reloadTilt * .25;
    model.rotation.z = -sprint * .18;
    if (aiming) model.rotation.set(this.recoil * .015, 0, 0);
    this._setDot(aiming);
    if (this.swingT > 0) {                                   // Hieb: ausholen und durchziehen
      this.swingT -= dt;
      const s = Math.sin(Math.PI * Util.clamp(1 - this.swingT / .28, 0, 1));
      model.rotation.x = -s * 1.1; model.rotation.y = -.07 + s * .5; model.position.z = rest.z - s * .16;
    }

    // FOV: Einstellungen + Sprint-Kick, Zoom überschreibt
    let targetFov = Game.settings.fov + (Game.state.sprintKick || 0);
    if (this.zooming && zoomFov) targetFov = zoomFov;
    else if (aiming) targetFov = def.aimFov;
    if (Math.abs(this.camera.fov - targetFov) > .05) {
      this.curFov += (targetFov - this.curFov) * Math.min(1, dt * 12);
      this.camera.fov = this.curFov;
      this.camera.updateProjectionMatrix();
    } else if (this.curFov !== targetFov) {
      this.curFov = targetFov;
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    this.updatePickups(dt, playerPos);
  },

  /* Rotpunkt liegt fest in der Bildmitte: dorthin gehen die Schüsse */
  _setDot(on) {
    if (on === this._dot) return;
    this._dot = on;
    const dot = document.getElementById("redDot"), cross = document.getElementById("crosshair");
    if (dot) dot.style.display = on ? "block" : "none";
    if (cross) cross.style.display = on ? "none" : "";
  },

  ammoInfo() {
    let def = this.def();
    if (this.survival()) {                        // gebrauchte Waffen nennen ihren Zustand
      const kind = Object.keys(ITEM_DEFS).find(k => ITEM_DEFS[k].weapon === this.current);
      const q = kind ? SurvivalSys.qualityOf(SurvivalSys.localState(), kind) : 100;
      if (q < 100) def = Object.assign({}, def, { name: def.name + " · " + Math.ceil(q) + " %" });
    }
    if (def.melee) return { name: def.name, ammo: "–", mag: 0, reserve: "", reloading: false };
    if (this.survival()) return { name: def.name, ammo: this.ammo[this.current], mag: def.mag,
      reserve: Math.max(0, this.ammoStock(this.current) - this.ammo[this.current]), reloading: this.reloading };
    return {
      name: def.name,
      ammo: this.ammo[this.current],
      mag: def.mag,
      reserve: this.reserve[this.current] === Infinity ? "∞" : this.reserve[this.current],
      reloading: this.reloading,
    };
  },

  ownedList() {
    const order = ["fists", "knife", "machete", "axe", "pickaxe", "pistol", "smg", "rifle", "shotgun", "sniper", "magnum", "dmr", "lmg", "bow"];
    return order.filter(id => this.owned[id]);
  },
};