/* Tür-Test: Läuft der Spieler durch die Haustüren und Tore in Gebäude?
   Nutzt dieselben DOM-Stubs wie smoke_test.js. Aufruf: node tests/door_test.js */
"use strict";
const fs = require("fs");

function ctxStub() {
  return new Proxy({}, {
    get(t, p) { if (p === "canvas") return {}; if (!(p in t)) t[p] = () => ({ addColorStop() {}, width: 10 }); return t[p]; },
    set(t, p, v) { t[p] = v; return true; },
  });
}
function makeEl(id) {
  return {
    id, style: {}, textContent: "", innerHTML: "", value: "1", width: 170, height: 170, offsetWidth: 0,
    children: [], firstChild: null, parentNode: null,
    addEventListener() {}, removeEventListener() {}, focus() {},
    appendChild(c) { this.children.push(c); c.parentNode = this; this.firstChild = this.children[0]; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); this.firstChild = this.children[0] || null; c.parentNode = null; },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    classList: { add() {}, remove() {}, toggle() {} },
    getContext() { return ctxStub(); },
    requestPointerLock() { return undefined; },
  };
}
function makeCanvas() { const el = makeEl("canvas"); el.width = 256; el.height = 256; return el; }

const els = {};
global.document = {
  getElementById(id) { return els[id] || (els[id] = makeEl(id)); },
  createElement(tag) { return tag === "canvas" ? makeCanvas() : makeEl("dyn"); },
  addEventListener() {}, removeEventListener() {}, exitPointerLock() {},
  body: { appendChild() {} },
};
global.window = global;
global.innerWidth = 1280; global.innerHeight = 720; global.devicePixelRatio = 1;
global.addEventListener = () => {};
global.requestAnimationFrame = () => 0;

const files = ["vendor/three.min.js", "js/core.js", "js/audio.js", "js/effects.js",
  "js/world.js", "js/island.js", "js/stream.js", "js/arenas.js", "js/weapons.js", "js/enemies.js", "js/vehicles.js", "js/player.js",
  "js/items.js", "js/items3d.js", "js/outfits.js", "js/survival.js", "js/inventory.js", "js/survival_world.js", "js/survival_life.js", "js/ui.js", "js/map.js", "js/chat.js", "js/net.js", "js/rounds.js"];
let src = files.map(f => fs.readFileSync(f, "utf8")).join("\n;\n");
src += `
;THREE.WebGLRenderer = function () { this.domElement = __makeCanvas(); this.shadowMap = {}; };
THREE.WebGLRenderer.prototype.setSize = function(){};
THREE.WebGLRenderer.prototype.setPixelRatio = function(){};
THREE.WebGLRenderer.prototype.render = function(){};
`;
src += "\n;\n" + fs.readFileSync("js/main.js", "utf8");

/* Test: vor jede Tür stellen und hindurchlaufen (alle Gebäude dynamisch) */
src += `
;(function doorTest() {
  Main.startGame();
  Game.state.playing = true;
  Game.clock.getDelta = () => 0.05;
  EnemySys.reset();               // Gegner stören den Lauf-Test nicht

  let failures = 0;
  const check = (ok, msg) => {
    if (!ok) failures++;
    console.log((ok ? "ok:   " : "FAIL: ") + msg);
  };

  /* ----- Jede Tür anlaufen (Türseite je Gebäude beachten) ----- */
  check(World.buildings.length >= 15, "Genug Gebäude in der Welt (" + World.buildings.length + ")");
  let i = 0;
  for (const t of World.buildings) {
    const faceN = t.face === "N";   // Tür an der Nordwand → von Norden starten
    Player.pos.set(t.cx, 0, faceN ? t.cz - t.d / 2 - 3 : t.cz + t.d / 2 + 3);
    Game.state.yaw = faceN ? Math.PI : 0;   // Blick zur Tür (nach +z bzw. -z)
    Game.keys["KeyW"] = true;
    for (let k = 0; k < 160; k++) { Player.hp = 100; Main.frame(); }
    Game.keys["KeyW"] = false;

    const inside = Math.abs(Player.pos.x - t.cx) < t.w / 2 && Math.abs(Player.pos.z - t.cz) < t.d / 2;
    check(inside, "Gebäude " + (++i) + " (" + t.cx.toFixed(0) + "," + t.cz.toFixed(0) + ") begehbar"
      + " – Position (" + Player.pos.x.toFixed(1) + ", " + Player.pos.z.toFixed(1) + ")");
  }

  /* ----- Treppe: erstes zweistöckiges Haus hinauf bis ins Obergeschoss ----- */
  const h2 = World.house2List[0];
  check(!!h2, "Zweistöckiges Haus vorhanden (" + World.house2List.length + ")");
  if (h2) {
    Player.pos.set(h2.stX, 0, h2.stZ1 + 1.2);   // im EG südlich vor der ersten Stufe
    Game.state.yaw = 0;                          // Blick nach -z (Stufen steigen nach Norden)
    Game.keys["KeyW"] = true;
    for (let k = 0; k < 220; k++) { Player.hp = 100; Main.frame(); }
    Game.keys["KeyW"] = false;
    const onOG = Math.abs(Player.pos.y - h2.lvl2) < .15 && Player.pos.z < h2.stZ1 - 3;
    check(onOG, "Treppe hinauf: Obergeschoss erreicht (y=" + Player.pos.y.toFixed(2)
      + " Soll≈" + h2.lvl2 + ", z=" + Player.pos.z.toFixed(1) + ")");

    /* ----- Balkon: von der Tür aufs Balkongeländer laufen, nicht stürzen ---- */
    const doorWX = h2.cx;                        // Balkontür ist mittig
    const fz = (h2.face === "N") ? -1 : 1;       // Balkonseite
    const balcZ = h2.cz + fz * (h2.d / 2 + .85);
    Player.pos.set(doorWX, h2.lvl2, balcZ);
    Game.state.yaw = fz > 0 ? Math.PI : 0;       // Richtung Geländer
    Game.keys["KeyW"] = true;
    for (let k = 0; k < 80; k++) { Player.hp = 100; Main.frame(); }
    Game.keys["KeyW"] = false;
    const onBalcony = Math.abs(Player.pos.y - h2.lvl2) < .15
      && Math.abs(Player.pos.z - balcZ) < 1.6;
    check(onBalcony, "Balkon begehbar + Geländer hält (y=" + Player.pos.y.toFixed(2)
      + ", z=" + Player.pos.z.toFixed(1) + " Soll≈" + balcZ.toFixed(1) + ")");
  }

  /* ----- Alpen: Kapelle begehbar (neues Dorf-Zentrum) ----- */
  World.loadMap(Game.scene, "alps");
  Game.state.mapId = "alps";
  const chapel = World.buildings.find(b => Math.abs(b.cx - 24) < .01 && Math.abs(b.cz + 92) < .01);
  check(!!chapel, "Kapelle in den Alpen vorhanden");
  if (chapel) {
    Player.pos.set(chapel.cx, 0, chapel.cz + chapel.d / 2 + 3);
    Game.state.yaw = 0;                          // Blick nach -z Richtung Tür
    Game.keys["KeyW"] = true;
    for (let k = 0; k < 160; k++) { Player.hp = 100; Main.frame(); }
    Game.keys["KeyW"] = false;
    const inChapel = Math.abs(Player.pos.x - chapel.cx) < chapel.w / 2
      && Math.abs(Player.pos.z - chapel.cz) < chapel.d / 2;
    check(inChapel, "Kapelle begehbar – Position (" + Player.pos.x.toFixed(1)
      + ", " + Player.pos.z.toFixed(1) + ")");
  }

  /* ----- Dschungel: Stelzenhütten-Treppe ersteigbar ----- */
  World.loadMap(Game.scene, "jungle");
  Game.state.mapId = "jungle";
  const hut = World.stiltHuts[0];
  check(!!hut, "Stelzenhütte vorhanden");
  if (hut) {
    // Südlich vor der Treppe starten; Stufen steigen nach Norden zur Plattform
    Player.pos.set(hut.cx + 6.5 * .25, 0, hut.cz + 5.5 / 2 + 2.4);
    Game.state.yaw = 0;
    Game.keys["KeyW"] = true;
    for (let k = 0; k < 160; k++) { Player.hp = 100; Main.frame(); }
    Game.keys["KeyW"] = false;
    check(Player.pos.y > hut.lift - .2,
          "Stelzenhütte-Treppe ersteigbar (y=" + Player.pos.y.toFixed(2) + " Soll≈" + hut.lift + ")");
  }

  console.log(failures === 0 ? "DOOR_OK" : "DOOR_FAIL (" + failures + ")");
  process.exit(failures === 0 ? 0 : 1);
})();
`;

global.__makeCanvas = makeCanvas;
(0, eval)(src);