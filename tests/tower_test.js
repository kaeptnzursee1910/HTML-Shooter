/* Turm-Test: ersteigt JEDER Wolkenkratzer in Downtown die Wendeltreppe von EG
   bis Etage 1 (Flucht A nordwärts → Landing ostwärts → Flucht B südwärts)
   und steht danach auf dem Südstreifen der Decke?
   Nutzt dieselben DOM-Stubs wie smoke_test.js. Aufruf: node tests/tower_test.js */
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
  addEventListener() {}, removeEventListener() {},
  exitPointerLock() {},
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

/* Test: jede Turmtreppe ersteigen */
src += `
;(function towerTest() {
  Main.startGame();
  Game.state.playing = true;
  Game.clock.getDelta = () => 0.05;
  EnemySys.reset();

  let failures = 0;
  const check = (ok, msg) => {
    if (!ok) failures++;
    console.log((ok ? "ok:   " : "FAIL: ") + msg);
  };

  World.loadMap(Game.scene, "downtown");
  Game.state.mapId = "downtown";
  check(World.house2List.length >= 10, "Downtown-Türme vorhanden (" + World.house2List.length + ")");

  let climbed = 0;
  for (const t of World.house2List) {
    // Südlich vor dem Fußende von Flucht A starten; Flucht A steigt nach Norden (-z)
    Player.pos.set(t.stX, 0, t.stZ1 + 1.2);
    Game.state.yaw = 0;                          // Blick nach -z
    Game.keys["KeyW"] = true;

    // Phase 1: Flucht A hinauf bis zur Landing (y ≈ lvl2/2)
    let k = 0;
    for (; k < 400 && Player.pos.y < t.lvl2 / 2 - .05; k++) { Player.hp = 100; Main.frame(); }
    // weiter nach Norden bis auf die Mitte des Podests (Landing liegt nördlich
    // der obersten Stufe: zL0 = stZ1 - 7*0.34, Tiefe 0.95)
    const zLand = t.stZ1 - 7 * .34 - .475;
    for (; k < 450 && Player.pos.z > zLand; k++) { Player.hp = 100; Main.frame(); }
    // Phase 2: über die Landing nach Osten zur Flucht B (Blick +x → yaw=-π/2)
    Game.state.yaw = -Math.PI / 2;
    const xTarget = t.xB;                        // Mitte des Ostbands (Flucht B)
    for (; k < 900 && Player.pos.x < xTarget; k++) { Player.hp = 100; Main.frame(); }
    // Phase 3: Flucht B südwärts hinauf bis Etage 1 (Blick +z → yaw=π)
    Game.state.yaw = Math.PI;
    for (; k < 1400 && Player.pos.y < t.lvl2 - .05; k++) { Player.hp = 100; Main.frame(); }
    // Phase 4: ein paar Schritte südwärts aufs Fußbodenplateau (Südstreifen)
    for (; k < 1500; k++) { Player.hp = 100; Main.frame(); }
    Game.keys["KeyW"] = false;

    const onLvl1 = Math.abs(Player.pos.y - t.lvl2) < .2;
    const outOfHole = Player.pos.z > t.stZ1 + .3 && Math.abs(Player.pos.x - t.cx) < t.w / 2;

    // Phase 5: im Vorraum zur Kerntür (nordwärts bis doorZ), dann westwärts
    // durch die Tür in den Südraum und durch die Trennwandtür in den Nordraum
    Game.keys["KeyW"] = true;
    Game.state.yaw = 0;
    for (k = 0; k < 120 && Player.pos.z > t.doorZ; k++) { Player.hp = 100; Main.frame(); }
    Game.state.yaw = Math.PI / 2;
    for (k = 0; k < 300 && Player.pos.x > t.roomDoorX; k++) { Player.hp = 100; Main.frame(); }
    const inSouthRoom = Player.pos.x < t.coreX0 - 1 && Math.abs(Player.pos.y - t.lvl2) < .2;
    Game.state.yaw = 0;
    for (k = 0; k < 200 && Player.pos.z > t.wallZ - 2; k++) { Player.hp = 100; Main.frame(); }
    Game.keys["KeyW"] = false;
    const inNorthRoom = Player.pos.z < t.wallZ - 1 && Math.abs(Player.pos.y - t.lvl2) < .2;
    check(inSouthRoom && inNorthRoom, "Turm (" + t.cx.toFixed(0) + "," + t.cz.toFixed(0) + ") Räume der Etage 1 vom Treppenhaus erreichbar"
      + (inSouthRoom ? "" : " – Südraum NICHT") + (inNorthRoom ? "" : " – Nordraum NICHT")
      + " pos=(" + Player.pos.x.toFixed(1) + "," + Player.pos.y.toFixed(1) + "," + Player.pos.z.toFixed(1) + ")");
    // Auf dem Südstreifen: südlich der Schacht-Kante (stZ1 = Fußende Flucht A)

    if (onLvl1 && outOfHole) climbed++;
    check(onLvl1, "Turm (" + t.cx.toFixed(0) + "," + t.cz.toFixed(0) + ") Etage 1 erreicht – y="
      + Player.pos.y.toFixed(2) + " Soll≈" + t.lvl2 + ", pos=(" + Player.pos.x.toFixed(1)
      + "," + Player.pos.z.toFixed(1) + "), im Loch: " + (!outOfHole));
  }
  check(climbed === World.house2List.length,
        "Alle Türme ersteigbar (" + climbed + "/" + World.house2List.length + ")");

  console.log(failures === 0 ? "TOWER_OK" : "TOWER_FAIL (" + failures + ")");
  process.exit(failures === 0 ? 0 : 1);
})();
`;

global.__makeCanvas = makeCanvas;
(0, eval)(src);