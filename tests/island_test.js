"use strict";
/* Inselkarte: erreichbare Orte und Beute, nichts im Meer, nichts auf der Straße, Wasser nur am Ufer. */
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Insel");
const { Main, SurvivalSys: S, World, Player, VehicleSys, THREE } = G;
const load = seed => { Main.selectMap("island", seed); G.Game.state.started = true; G.Game.state.dead = false; G.Game.state.playing = true; };
load(4711);
const state = () => JSON.stringify([World.colliders.map(c => [c.minX, c.minZ, c.maxY]), S.loot.map(l => [l.kind, l.x, l.z]), World.treeSpots.length]);
const first = state();
load(99); const other = state(); load(4711);
check(state() === first && other !== first, "gleicher Seed gleiche Welt, anderer Seed anderer Bewuchs");
check(S.enabled() && World.HALF === 1600 && VehicleSys.vehicles.length >= 6, "Survival mit Fahrzeugen");

const ISL = World.places.length && World.places;
const sea = -1.6, wade = -2.6, h = (x, z) => World.heightAt(x, z);
const spawn = World.MAPS.island.spawn;
check(h(spawn.x, spawn.z) > -.2 && World.inSafeZone(spawn.x, spawn.z), "Start an Land im sicheren Lager");
check(h(1590, 1590) < -5 && h(0, -1590) < -5 && h(-1590, 0) < -5, "rundum Meer");

/* Sichtbares Netz und Höhenfunktion stimmen überein (auch zwischen den Eckpunkten) */
World.streamAll();                       // für die Prüfungen der ganzen Karte alle Kacheln aufbauen
const ground = World.ground;
ground.updateMatrixWorld(true);
const ray = new THREE.Raycaster();
let worst = 0;
for (let i = 0; i < 40; i++) {
  const x = -1200 + (i * 397.3) % 2400, z = -1200 + (i * 321.7) % 2400;
  ray.set(new THREE.Vector3(x, 200, z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(ground, true)[0];
  worst = Math.max(worst, hit ? Math.abs(hit.point.y - h(x, z)) : 99);
}
check(worst < .02, "Boden wie gezeichnet (" + worst.toFixed(3) + " m)");

/* Gebäude: eben, trocken, nicht auf der Straße */
const bad = [];
for (const b of World.buildings) {
  for (const dx of [-b.w / 2, 0, b.w / 2]) for (const dz of [-b.d / 2, 0, b.d / 2]) {
    const x = b.cx + dx, z = b.cz + dz;
    if (Math.abs(h(x, z)) > .08) bad.push("uneben " + b.cx + "/" + b.cz + " " + h(x, z).toFixed(2));
    if (World._roads.some(r => World._distToSeg(x, z, r.x1, r.z1, r.x2, r.z2) < r.w / 2)) bad.push("Straße " + b.cx + "/" + b.cz);
  }
}
check(World.buildings.length >= 115 && !bad.length, World.buildings.length + " Gebäude eben und neben der Straße " + [...new Set(bad)].slice(0, 6));

/* Was man sieht, steht auch dort, wo man anstößt: an jedem Gebäude liegen gezeichnete Eckpunkte */
World.root.updateMatrixWorld(true);
const CELL = 16, drawn = new Map(), v = new THREE.Vector3();
World.root.traverse(o => {
  if (!o.isMesh || !o.visible || o === ground || o.parent === ground || o.isInstancedMesh) return;
  const P = o.geometry.attributes.position;
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
    if (v.y < .5 || v.y > 30) continue;                       // Gelände und Straßen zählen nicht
    const k = Math.floor(v.x / CELL) * 1000 + Math.floor(v.z / CELL);
    if (!drawn.has(k)) drawn.set(k, []);
    drawn.get(k).push(v.x, v.z);
  }
});
const unseen = World.buildings.filter(b => {
  let n = 0;
  for (let i = Math.floor((b.cx - b.w / 2 - 1) / CELL); i <= Math.floor((b.cx + b.w / 2 + 1) / CELL); i++)
    for (let j = Math.floor((b.cz - b.d / 2 - 1) / CELL); j <= Math.floor((b.cz + b.d / 2 + 1) / CELL); j++) {
      const L = drawn.get(i * 1000 + j) || [];
      for (let q = 0; q < L.length; q += 2) if (Math.abs(L[q] - b.cx) < b.w / 2 + .5 && Math.abs(L[q + 1] - b.cz) < b.d / 2 + .5) n++;
    }
  return n < 100;
});
check(!unseen.length, "Gebäude werden an ihrer Stelle gezeichnet " + unseen.slice(0, 5).map(b => Math.round(b.cx) + "/" + Math.round(b.cz)));

/* Straßen: über Wasser, frei und befahrbar */
let steep = 0, wet = 0, blocked = [];
for (const r of World._roads) {
  const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1);
  steep = Math.max(steep, Math.abs(h(r.x2, r.z2) - h(r.x1, r.z1)) / len);
  if (h(r.x1, r.z1) < -.4) wet++;
  const x = (r.x1 + r.x2) / 2, z = (r.z1 + r.z2) / 2, y = h(x, z);
  if (World.colliders.some(c => x > c.minX - 1 && x < c.maxX + 1 && z > c.minZ - 1 && z < c.maxZ + 1 && (c.maxY === undefined || c.maxY > y + .4) && (c.minY === undefined || c.minY < y + 1.5))) blocked.push(Math.round(x) + "/" + Math.round(z));
}
check(steep < .6 && !wet, "Straßen befahrbar (Steigung " + steep.toFixed(2) + ") und trocken");
check(!blocked.length, "Straßen frei " + blocked.slice(0, 6));

/* Zu Fuß vom Start: alle Orte und alle Beute */
const cell = 1, N = 3200, seen = new Uint8Array(N * N);
const solid = new Map();
for (const c of World.colliders) {
  for (let i = Math.floor((c.minX - .4 + 1600) / cell); i <= (c.maxX + .4 + 1600) / cell; i++)
    for (let j = Math.floor((c.minZ - .4 + 1600) / cell); j <= (c.maxZ + .4 + 1600) / cell; j++) {
      const k = j * N + i; if (!solid.has(k)) solid.set(k, []); solid.get(k).push(c);
    }
}
const pos = i => -1600 + (i + .5) * cell;
const free = (i, j) => {
  const x = pos(i), z = pos(j), y = h(x, z);
  if (y < wade) return false;
  return !(solid.get(j * N + i) || []).some(c => x > c.minX - .3 && x < c.maxX + .3 && z > c.minZ - .3 && z < c.maxZ + .3
    && (c.maxY === undefined || c.maxY > y + .6) && (c.minY === undefined || c.minY < y + 1.6));
};
const start = [Math.floor(spawn.x + 1600), Math.floor(spawn.z + 1600)], queue = [start];
seen[start[1] * N + start[0]] = 1;
while (queue.length) {
  const [i, j] = queue.pop();
  for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const a = i + di, b = j + dj;
    if (a < 1 || b < 1 || a >= N - 1 || b >= N - 1 || seen[b * N + a]) continue;
    if (h(pos(a), pos(b)) - h(pos(i), pos(j)) > .8 * cell || !free(a, b)) continue;
    seen[b * N + a] = 1; queue.push([a, b]);
  }
}
const near = (x, z, r) => {
  for (let i = Math.floor(x + 1600 - r); i <= x + 1600 + r; i++) for (let j = Math.floor(z + 1600 - r); j <= z + 1600 + r; j++)
    if (seen[j * N + i] && Math.hypot(pos(i) - x, pos(j) - z) <= r) return true;
  return false;
};
const unreached = World.places.filter(p => !near(p.x, p.z, 8)).map(p => p.name);
check(World.places.length >= 90 && !unreached.length, "alle Orte zu Fuß erreichbar " + unreached);
const house = S.loot.filter(l => l.building);
const lost = house.filter(l => !near(l.x, l.z, 1.8));
check(house.length >= 50 && !lost.length, house.length + " Beutestücke erreichbar " + lost.slice(0, 4).map(l => Math.round(l.x) + "/" + Math.round(l.z)));
check(S.loot.every(l => h(l.x, l.z) > sea && Math.abs(l.y - h(l.x, l.z)) < 1), "Beute liegt an Land auf dem Boden");

/* Beute passt zum Ort */
const inPlace = (l, id) => { const p = World.places.find(q => q.id === id); return Math.hypot(l.x - p.x, l.z - p.z) <= p.r + 6; };
check(house.filter(l => inPlace(l, "base")).every(l => l.building === "military" || l.building === "zone"), "Sperrbasis: Militärbeute");
check(house.some(l => l.building === "grocery") && house.some(l => l.building === "clinic") && house.some(l => l.building === "police"), "Laden, Praxis und Wache vorhanden");
check(S.zone && inPlace(S.zone, "base"), "Sperrgebiet liegt auf der Sperrbasis");
check(S.loot.some(l => l.building === "military" && inPlace(l, "checkpoint")), "Kontrollposten bleibt ohne Maske nutzbar");

/* Jeder Ort hat draußen etwas zu holen (außer dem Startlager) */
const supplies = S.loot.filter(l => !l.building);
const empty = World.places.filter(p => p.id !== "camp" && !supplies.some(l => Math.hypot(l.x - p.x, l.z - p.z) <= p.r + 6));
check(!empty.length, supplies.length + " Außenfunde, jeder Ort hat welche " + empty.map(p => p.name));
check(supplies.every(l => near(l.x, l.z, 1.8)), "Außenfunde erreichbar " + supplies.filter(l => !near(l.x, l.z, 1.8)).map(l => Math.round(l.x) + "/" + Math.round(l.z)));
check(h(-216, 1224) < sea - 1 && h(-224, 1225) < sea - 1, "Kutter und Stegende stehen wirklich im Wasser");

/* Wasser */
check(!World.nearWater(-440, 160, 3.5) && !World.nearWater(0, 0, 3.5), "im Inland kein Wasser");
check(World.nearWater(-224, 1227, 3.5), "am Steg kann man angeln und trinken");
const p = new THREE.Vector3(1540, -6, 40); World.resolve(p, .5);
check(h(p.x, p.z) >= wade - .05 && p.x < 1540, "kein Schwimmen: aus dem tiefen Wasser zurück ans Ufer (" + h(p.x, p.z).toFixed(2) + ")");
const pier = new THREE.Vector3(-224, -.25, 1224); World.resolve(pier, .5);
check(Math.abs(pier.x + 224) < .01 && Math.abs(pier.z - 1224) < .01, "auf dem Steg bleibt man stehen");
let dry = true;
for (let i = 0; i < 300; i++) { const q = World.randomSpawnFar(-800 + (i % 20) * 80, -800 + (i % 15) * 112, 45); if (h(q.x, q.z) < sea + .4) dry = false; }
check(dry, "niemand erscheint im Meer");
S.createNodes();
check(S.nodes.length > 900 && S.nodes.every(n => h(n.x, n.z) > sea), "keine Vorkommen im Meer");

/* Bauen: an Land ja, im Wasser nein */
const id = S._localId(), me = S._ensurePlayer(id);
Object.assign(me.inventory, { wood: 40, scrap: 10 });
G.Game.state.yaw = 0; Player.pos.set(-224, -.25, 1227);
S.handleAction(id, "build:wall");
check(!S.structures.length, "im Meer wird nicht gebaut");
/* Bauen an Land, speichern, neu laden: alles steht wieder an seinem Platz */
S.clearZone();
Object.assign(me.inventory, { wood: 40, scrap: 10 });
G.Game.state.yaw = 0;
Object.assign(me.inventory, { stone: 10 });
for (let x = 20; x < 120 && !S.structures.length; x += 4) { Player.pos.set(x, h(x, 320), 320); S.handleAction(id, "build:generator"); }
const mine = () => S.structures.map(s => [s.type, s.x, s.z, +s.y.toFixed(2)].join()).join(";");
const built = mine();
S._savePersistentState();
load(99); load(4711);
check(built && mine() === built, "Gebautes übersteht Speichern und Laden (" + built + ")");
/* Spielstand der 1600-m-Insel: die Basis zieht mit ihrem Ort um und steht auf dem Boden */
const key = "htmlshooter_survival_v1_island_" + World.generationSeed;
const old = JSON.parse(G.localStorageGet(key));
delete old.island;
const proto = old.state.structures[0];
old.state.structures = [Object.assign({}, proto, { x: -220, z: 100, y: 0 })];          // früher in Birkfeld
old.state.activeLoot = old.state.activeLoot.slice(0, 100);      // der alte Stand kennt nur wenige Fundstellen
old.state.structures.push(Object.assign({}, proto, { id: "s-old2", x: 180, z: 260, y: 0 }));   // läge jetzt in der Innenstadt
G.localStorageSet(key, JSON.stringify(old));
load(99); load(4711);
const moved = S.structures.slice().sort((a, b) => a.x - b.x)[0], far = S.structures.slice().sort((a, b) => b.x - a.x)[0];
check(S.loot.every(l => l.active), "alte Stände: die Beute der neuen Insel ist vollständig da");
check(S.structures.length === 2 && !G.ISLAND.placeAt(far.x, far.z)
  && !World.colliders.some(c => c.minY === undefined && far.x > c.minX && far.x < c.maxX && far.z > c.minZ && far.z < c.maxZ),
  "Basis landet nicht in der Innenstadt " + [far.x, far.z]);
check(moved && Math.hypot(moved.x + 440, moved.z - 180) < 5 && Math.abs(moved.y - h(moved.x, moved.z)) < .01,
  "alte Basis zieht mit Birkfeld um " + (moved && [moved.x, moved.z].join("/")));
/* Stadt und Dschungel: eigene Abschnitte mit Inhalt */
const town = World.places.find(p => p.id === "downtown"), J = G.ISLAND.JUNGLE;
check(World.buildings.filter(b => Math.hypot(b.cx - town.x, b.cz - town.z) < 140).length >= 14, "Innenstadt: viele Häuser dicht beieinander");
const share = (cx, cz, r) => World.treeSpots.length && World.colliders.filter(c => Math.abs((c.minX + c.maxX) / 2 - cx) < r && Math.abs((c.minZ + c.maxZ) / 2 - cz) < r && c.maxX - c.minX < 1.6).length / (r * r);
check(share(J.x, J.z, 120) > 3 * share(0, 0, 400), "Dschungel ist viel dichter bewachsen als das Umland");
check(World.places.filter(p => p.minor).length >= 40, "kleine Fundorte abseits der Wege");
/* Nachladen: nur die Umgebung steht, Fernes wird frei, die Spiellogik gilt überall */
load(4711);
const live = () => World._stream.live.size, logic = () => [World.colliders.length, World.treeSpots.length, S.nodes.length].join();
const sweep = (x, z) => { for (let i = 0; i < 80; i++) World.streamUpdate(1000, [{ x, z, load: 430, drop: 600 }]); };
sweep(World.MAPS.island.spawn.x, World.MAPS.island.spawn.z);
const initial = live(), before = logic(), blocks = World.blockers.length;
check(initial > 4 && initial < 60, "beim Start steht nur die Umgebung (" + initial + " von 256 Kacheln)");
sweep(1200, 1200); sweep(-1200, -1200); sweep(World.MAPS.island.spawn.x, World.MAPS.island.spawn.z);
check(live() < 60 && logic() === before && World.blockers.length === blocks,
  "nach einer Fahrt quer über die Insel: gleiche Umgebung, gleiche Hindernisse " + [live(), World.blockers.length, blocks, logic(), before]);
/* ein weit entfernter Mitspieler: dort stehen die Trefferflächen der Bäume, eine Sichtlinie endet am Stamm */
const tree = World.treeSpots.find(t => Math.hypot(t.x - 0, t.z + 900) < 400);
const eye = x => new THREE.Vector3(x, h(tree.x, tree.z) + 1, tree.z);
World.streamUpdate(1000, [{ x: World.MAPS.island.spawn.x, z: World.MAPS.island.spawn.z, load: 430, drop: 600 }, { x: tree.x, z: tree.z, load: 250, drop: 400 }]);
for (let i = 0; i < 20; i++) World.streamUpdate(1000, [{ x: World.MAPS.island.spawn.x, z: World.MAPS.island.spawn.z, load: 430, drop: 600 }, { x: tree.x, z: tree.z, load: 250, drop: 400 }]);
check(World.losBlocked(eye(tree.x - 2), eye(tree.x + 2)), "Baum beim fernen Mitspieler hält Schüsse auf");
/* Gebäude kommen mit der Kachel: dieselben Teile nach Ab- und Neuaufbau, Wände halten Schüsse auf */
const sig = () => [...World._stream.live.keys()].sort((a, b) => a - b).map(k => { const t = World._stream.live.get(k);
  return k + ":" + t.blockers.map(b => [b.position.x, b.position.y, b.position.z].map(Math.round).join()).sort().join(";"); }).join("|");
const home = World.MAPS.island.spawn, here = [{ x: home.x, z: home.z, load: 430, drop: 600 }];
const settle = c => { for (let i = 0; i < 80; i++) World.streamUpdate(1000, c); };
settle(here);
const builtSig = sig(), total = World.blockers.length;
settle([{ x: -1200, z: -1200, load: 430, drop: 600 }]); settle(here);
check(sig() === builtSig && World.blockers.length === total, "nach dem Wiederladen dieselben Trefferflächen (" + total + ")");
const farHouse = World.buildings.reduce((a, b) => Math.hypot(b.cx - home.x, b.cz - home.z) > Math.hypot(a.cx - home.x, a.cz - home.z) ? b : a);
const wallHit = () => { const y = h(farHouse.cx, farHouse.cz) + 1.2; return [1, -1].some(s => World.losBlocked(
  new THREE.Vector3(farHouse.cx + s * 40, y, farHouse.cz), new THREE.Vector3(farHouse.cx - s * 40, y, farHouse.cz))); };
const houseParts = () => [...World._stream.live.values()].flatMap(t => t.blockers).filter(b => Math.hypot(b.position.x - farHouse.cx, b.position.z - farHouse.cz) < 9).length;
check(houseParts() === 0, "fernes Haus ist nicht aufgebaut");
settle([...here, { x: farHouse.cx, z: farHouse.cz, load: 430, drop: 600 }]);
check(houseParts() > 4 && wallHit(), "beim fernen Mitspieler steht das Haus und hält Schüsse auf (" + houseParts() + ")");
{ /* Holzfällen: der Baum verschwindet samt Hindernis, ein Stumpf bleibt, später wächst er nach */
  const S = G.SurvivalSys, W = G.World, P = G.Player;
  const node = S.nodes.find(n => n.kind === "tree" && n.tree);
  P.pos.set(node.x + 1.2, W.heightAt(node.x, node.z), node.z); W.streamAll();
  const solid = () => W.colliders.includes(node.tree.box), shots = W.shootTargets.length, count = W.colliders.length;
  S._deplete(node, 150);
  check(!solid() && W.colliders.length === count - 1 && W._falling.length === 1, "gefällter Baum: kein Hindernis mehr, kippt um");
  W.updateFalling(3);
  check(!W._falling.length, "umgestürzter Baum verschwindet");
  S._restore(node);
  check(solid() && W.colliders.length === count && W.shootTargets.length === shots, "nachgewachsen wie vorher (" + shots + "/" + W.shootTargets.length + ")");
}
{ /* Schwimmen: Spieler treiben an der Schwimmlinie, alle anderen bleiben am Ufer; lange hält das niemand aus */
  load(123456);
  let cx = 1590; while (h(cx, 0) < -4) cx -= 2;          // Küste im Osten, ein Stück draußen
  const deep = () => new THREE.Vector3(cx, World.swimLine(), 0), me = S.localState();
  const swimmer = deep(); World.resolve(swimmer, .5, 1.75, true);
  const walker = deep(); World.resolve(walker, .5, 1.75);
  check(World.swimming(swimmer) && swimmer.x === cx, "im tiefen Wasser wird geschwommen");
  check(!World.swimming(walker) && h(walker.x, walker.z) >= wade - .01, "Gegner bleiben am Ufer");
  check(World.footHeight(cx, 0) === World.swimLine() && !World.swimming(World.MAPS.island.spawn && { x: spawn.x, y: h(spawn.x, spawn.z), z: spawn.z }), "an Land wird nicht geschwommen");
  me.swimT = 0; let hurt = 0, t = 0;
  while (!hurt && t < 90) { hurt = S.swimDamage(me, swimmer, 1); t++; }
  check(hurt > 0 && t > 35, "nach " + t + " s geht die Kraft aus");
  for (let i = 0; i < 20; i++) S.swimDamage(me, { x: spawn.x, y: h(spawn.x, spawn.z), z: spawn.z }, 1);
  check(me.swimT === 0, "an Land erholt man sich");
  Player.pos.copy(swimmer); Player.onGround = true; G.Game.keys.KeyX = true; Player.update(.05, { x: 0, z: 0 });
  check(Player.swimming && !Player.crouching && !G.WeaponSys.canFire(), "beim Schwimmen weder ducken noch schießen");
  G.Game.keys.KeyX = false;
}
{ /* Vollmond: jede vierte Nacht mehr Gegner; der Welttag übersteht den Snapshot */
  load(123456);
  World.day = 3; World.nightLevel = 1; const calm = G.EnemySys.targetCount(), quiet = World.fullMoon();
  World.day = 4; const moon = G.EnemySys.targetCount();
  check(!quiet && World.fullMoon() && moon > calm, "Vollmond bringt mehr Infizierte (" + calm + " → " + moon + ")");
  World.nightLevel = 0; check(!World.fullMoon(), "tags kein Vollmond");
  const snap = S.networkState(S._localId()); World.day = 1; S.applyNetworkState(snap);
  check(snap.day === 4, "Welttag im Snapshot");
  World.day = 1;
}
{ /* Tankstelle: leere Kanister an den Zapfsäulen des Rasthofs füllen */
  load(123456);
  const id = S._localId(), me = S.localState(), p = World.places.find(q => q.id === "fuel");
  const pump = new THREE.Vector3(p.x, h(p.x, p.z + 6), p.z + 6);
  me.inventory.emptyCan = 1; me.inventory.fuelCan = 0;
  Player.pos.set(spawn.x, h(spawn.x, spawn.z), spawn.z);
  const away = S.useTarget(id, Player.pos);
  Player.pos.copy(pump);
  const there = S.useTarget(id, pump);
  S.handleAction(id, "loot");
  check((!away || away.kind !== "pump") && there && there.kind === "pump", "Zapfsäule nur am Rasthof");
  check(me.inventory.fuelCan === 1 && !me.inventory.emptyCan, "Kanister gefüllt");
}
{ /* Geländekarte: zuerst die Zeilen beim Spieler, am Ende alle */
  const I = G.ISLAND;
  I._chartDone = new Uint8Array(800);
  const order = [];
  for (let k = 0; k < 800; k++) { const j = I._chartNext(k < 3 ? 630 : 100); order.push(j); if (j >= 0) I._chartDone[j] = 1; }
  check(order.slice(0, 3).join() === "630,629,631" && Math.abs(order[3] - 100) < 1 && I._chartNext(5) === -1
    && new Set(order).size === 800, "Kartenzeilen: nächste zum Spieler zuerst, keine doppelt");
}
{ /* Hüne: nur bei Vollmond, einmal je Nacht, mit sicherer Beute */
  load(123456);
  const E = G.EnemySys, giants = () => E.enemies.filter(e => e.typeId === "giant" && e.state === "alive");
  Player.pos.set(600, h(600, 300), 300);
  const horde = () => { S._hordeTimer = 0; S.updateHordes(1); };
  World.day = 3; World.nightLevel = 1; horde(); const calm = giants().length;
  World.day = 4; horde(); const first = giants().length; horde(); const again = giants().length;
  check(calm === 0 && first === 1 && again === 1, "ein Hüne je Vollmondnacht (" + [calm, first, again] + ")");
  const boss = giants()[0], bags = S.bags.length;
  E.applyHit(boss, 5000, boss.group.position.clone(), false);
  const bag = S.bags[S.bags.length - 1];
  check(S.bags.length === bags + 1 && bag.items.grenade === 2, "Hüne lässt seltene Beute fallen");
  World.day = 1; World.nightLevel = 0;
}
{ /* Koop: Horden treffen auch Gäste */
  const N = G.NetSys, old = { active: N.active, isHost: N.isHost, actors: N._actors };
  const camp = World.safeZones[0];
  Player.pos.set(600, h(600, 300), 300);
  Object.assign(N, { active: true, isHost: true, _actors: { a: { x: -300, z: -200, hp: 100 }, b: { x: camp.x, z: camp.z, hp: 100 }, c: { x: 1, z: 1, hp: 0 } } });
  const list = S.hordeTargets();
  check(list.length === 2 && list.some(p => p.x === -300), "Horden-Ziele: lebende Spieler außerhalb des Lagers (" + list.length + ")");
  Object.assign(N, { active: old.active, isHost: old.isHost, _actors: old.actors });
}
{ /* Infizierte entstehen um jeden Spieler; was weit weg ist, verschwindet */
  load(123456);
  const E = G.EnemySys, N = G.NetSys, cam = G.Game.camera.position;
  const old = { active: N.active, isHost: N.isHost, matchMode: N.matchMode, peers: N.peers };
  Player.pos.set(600, h(600, 300), 300); cam.set(600, h(600, 300) + 1.7, 300); G.Game.state.dead = false; Player.hp = 100;
  Object.assign(N, { active: true, isHost: true, matchMode: "coop", peers: { g: { hp: 100, lastSeen: performance.now(), group: { position: new G.THREE.Vector3(-400, h(-400, -200), -200) } } } });
  E.reset();
  const near = (x, z) => E.enemies.filter(e => Math.hypot(e.group.position.x - x, e.group.position.z - z) <= 150).length;
  for (let i = 0; i < 80; i++) { E.spawnTimer = 0; E.updatePopulation(.1, cam); }
  const mine = near(600, 300), theirs = near(-400, -200);
  check(mine >= 2 && theirs >= 2 && E.enemies.length <= 32, "Infizierte bei Wirt und Gast (" + mine + " / " + theirs + ")");
  Object.assign(N, old); E._cullTimer = 0; E.updatePopulation(.1, cam);
  check(near(-400, -200) === 0 && near(600, 300) === mine, "weit entfernte Infizierte verschwinden");
  E.reset();
}
{ /* Gegner bei anderen Spielern halten die Horde nicht auf */
  load(123456);
  const E = G.EnemySys; Player.pos.set(600, h(600, 300), 300); G.Game.state.dead = false; E.reset();
  for (let i = 0; i < 22; i++) E.spawn("infected", { x: -400 + i, z: -200 });
  World.day = 3; World.nightLevel = 1; S._hordeTimer = 0; const n = E.enemies.length; S.updateHordes(1);
  check(E.enemies.length >= n + 6, "Horde trotz vieler Gegner anderswo (" + (E.enemies.length - n) + ")");
  E.reset(); World.day = 1; World.nightLevel = 0;
}
{ /* der Hüne dieser Nacht bleibt nach dem Neuladen erledigt */
  load(123456);
  S._giantDay = 4; World.day = 4; S._savePersistentState(); S._giantDay = 0; S._loadPersistentState();
  check(S._giantDay === 4, "Hüne kommt nach dem Neuladen nicht noch einmal");
  S._giantDay = 0; World.day = 1; S._savePersistentState();
}
{ /* Motorboote: auf dem Wasser, fahren, laufen am Ufer auf */
  const boats = VehicleSys.vehicles.filter(v => v.type.water), b = boats[0];
  check(boats.length >= 3 && VehicleSys.vehicles.indexOf(b) === World.vehicleSpawns.length
    && boats.every(v => VehicleSys.deepWater(v.x, v.z) && v.group.position.y < -1)
    && boats.some(v => { const h = World.places.find(p => p.id === "harbor"); return Math.hypot(v.x - h.x, v.z - h.z) < 90; }), "Motorboote liegen im Wasser (" + boats.length + ")");
  b.driverId = "x"; const from = { x: b.x, z: b.z };                                // liegt mit dem Bug zum Meer
  for (let i = 0; i < 120; i++) VehicleSys.simulateRemoteDriver(b, 1 / 30, { throttle: 1, steer: 0 });
  const out = Math.hypot(b.x - from.x, b.z - from.z);
  b.yaw += Math.PI; b.speed = 0;
  for (let i = 0; i < 900; i++) VehicleSys.simulateRemoteDriver(b, 1 / 30, { throttle: 1, steer: 0 });
  check(out > 15 && VehicleSys.deepWater(b.x, b.z), "Boot fährt hinaus und kommt nicht an Land (" + Math.round(out) + " m)");
  b.driverId = null; b.speed = 0; b.fuel = 100;
}
{ /* aus dem Wasser ins Boot: man gilt nicht mehr als schwimmend */
  const b = VehicleSys.vehicles.find(v => v.type.water);
  b.disabled = false; b.driverId = "local"; VehicleSys.driving = b; Player.swimming = true; Player.swimT = 3;
  VehicleSys.update(1, { x: 0, z: 0 }, false);
  check(!Player.swimming && Player.swimT === 0, "Im Boot schwimmt man nicht");
  VehicleSys.driving = null; b.driverId = null;
}
{ /* am Steuer keine Fäuste im Bild, mit Schusswaffe schon */
  const W = G.WeaponSys, shown = id => { W.current = id; W.update(1 / 60, Player.pos, 0); return W.models[id].visible; };
  const was = [W.current, VehicleSys.driving]; VehicleSys.driving = VehicleSys.vehicles[0];
  const fists = shown("fists"), gun = shown("pistol");
  VehicleSys.driving = null; const walking = shown("fists");
  check(!fists && gun && walking, "Am Steuer nur Schusswaffen im Bild");
  W.current = was[0]; VehicleSys.driving = was[1];
}
done("ISLAND");
