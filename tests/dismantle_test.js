"use strict";
/* Abreißen eigener Bauten: halbes Material zurück, Inhalt bleibt als Beutesack. */
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Abriss");
const { Main, SurvivalSys: S, World, Player } = G;
Main.selectMap("openworld", 123456);
G.Game.state.started = true; G.Game.state.dead = false; G.Game.state.playing = true;
const id = S._localId(), me = () => S._ensurePlayer(id);
const camp = World.MAPS.openworld.spawn;
let spot = null;
for (let r = 70; r < 240 && !spot; r += 12) for (let a = 0; a < 6.3 && !spot; a += .5) {
  const x = Math.round((camp.x + Math.cos(a) * r) / 4) * 4, z = Math.round((camp.z + Math.sin(a) * r) / 4) * 4;
  if (World.inSafeZone(x, z) || World.colliders.some(c => Math.hypot((c.minX + c.maxX) / 2 - x, (c.minZ + c.maxZ) / 2 - z) < 24)) continue;
  if (Math.abs(World.heightAt(x + 8, z) - World.heightAt(x, z)) < 1) spot = { x, z };
}
check(!!spot, "freier Bauplatz gefunden");
const put = (x, z, y) => Player.pos.set(x, y === undefined ? World.heightAt(x, z) : y, z);
const scrapIt = (rec) => S.handleAction(id, "dismantle:" + rec.id);
const count = k => me().inventory[k] || 0;
const build = (type, x, z) => { put(x, z + 2.6); G.Game.state.yaw = 0; const ok = S.handleAction(id, "build:" + type); return ok ? S.structures[S.structures.length - 1] : null; };
Object.assign(me().inventory, { scrap: 6, wood: 6, stone: 2 });

const gen = build("generator", spot.x, spot.z);
check(!!gen, "Stromerzeuger gebaut");
gen.storage.fuelCan = 3;
const scrap = count("scrap"), stone = count("stone");
put(gen.x, gen.z + 1.5);
check(scrapIt(gen) && !S.structures.length, "abgerissen");
check(count("scrap") === scrap + 3 && count("stone") === stone + 1, "halbes Material zurück");
check(S.bags.length === 1 && S.bags[0].items.fuelCan === 3, "Treibstoff liegt als Beutesack da");
check(!scrapIt(gen), "ohne Bauteil passiert nichts");

const other = build("generator", spot.x, spot.z) || (Object.assign(me().inventory, { scrap: 6, stone: 2 }), build("generator", spot.x, spot.z));
other.owner = "fremd";
put(other.x, other.z + 1.5);
check(!scrapIt(other) && S.structures.includes(other), "Fremdes bleibt stehen");

other.storage.fuelCan = 2;
const before = S.bags.length;
S.damageStructure(other, 250); S.damageStructure(other, 250);
check(!S.structures.includes(other) && S.bags.length === before + 1 && S.bags[S.bags.length - 1].items.fuelCan === 2, "Zerstört: Inhalt bleibt liegen");

/* Tragende Teile */
Object.assign(me().inventory, { wood: 20, stone: 20, scrap: 6 });
const base = build("foundation", spot.x + 12, spot.z);
put(base.x, base.z + 2.6, base.y + .3); G.Game.state.yaw = 0;
const wall = S.handleAction(id, "build:housewall") && S.structures[S.structures.length - 1];
check(!!base && !!wall && wall.y > base.y, "Fundament mit Wand darauf");
put(base.x, base.z, base.y + .3);
check(S._carries(base), "Fundament trägt die Wand");
check(!S._carries(wall), "die Wand trägt noch nichts");
/* Ganzes Haus: Türrahmen, Tür und Dach dazu, dann alles wieder abbauen */
const face = (dx, dz, yaw) => { put(base.x + dx, base.z + dz, base.y + .3); G.Game.state.yaw = yaw; };
const add = type => { Object.assign(me().inventory, { wood: 6, scrap: 6, stone: 6 }); return S.handleAction(id, "build:" + type); };
face(0, 0, Math.PI); add("doorframe"); add("door");
face(0, 0, Math.PI / 2); add("housewall");
face(0, 0, -Math.PI / 2); add("windowwall");
face(0, 2.6, 0); add("roof");
const types = S.structures.map(s => s.type).sort().join();
check(types === "door,doorframe,foundation,housewall,housewall,roof,windowwall", "Haus steht (" + types + ")");
{ /* durch die Fensteröffnung geht die Kugel, durch die Brüstung nicht */
  const w = S.structures.find(o => o.type === "windowwall"), THREE = G.THREE;
  const normal = new THREE.Vector3(Math.sin(w.yaw), 0, Math.cos(w.yaw));
  const hits = height => { w.group.updateMatrixWorld(true);
    const from = new THREE.Vector3(w.x, w.y + height, w.z).addScaledVector(normal, -1);
    return new THREE.Raycaster(from, normal, 0, 2).intersectObjects(w.meshes, false).length; };
  check(!hits(1.4) && hits(.5) > 0 && hits(2.3) > 0 && w.colliders.length === 4, "Fensterwand: offen in der Mitte");
}
face(0, 0, 0);
const listed = S.dismantleTargets(Player.pos).map(s => s.type);
check(listed.includes("roof") && listed.includes("door") && !listed.includes("foundation") && !listed.includes("doorframe"), "Dach und Tür wählbar, Tragendes nicht (" + listed.join() + ")");
for (let round = 0; round < 12 && S.structures.length; round++) {
  const next = S.structures.find(s => !S._carries(s));
  put(next.x, next.z + .6, base.y + .3);
  Object.assign(me(), { inventory: Object.assign(me().inventory, { wood: 0, scrap: 0, stone: 0 }) });
  if (!scrapIt(next)) break;
}
check(!S.structures.length, "Haus vollständig abgebaut (" + S.structures.map(s => s.type).join() + ")");

/* Kiste, Werkbank, Tor und Schutzwand: eigener Besitz, auch nach Speichern und Laden */
for (const [action, type] of [["buildStorage", "storage"], ["buildStation", "bench"], ["buildGate", "gate"], ["build", "wall"]]) {
  for (const reload of [false, true]) {
    Object.assign(me().inventory, { wood: 6, scrap: 2 });
    put(spot.x - 16, spot.z); G.Game.state.yaw = 0;
    const built = S.handleAction(id, action) && S.structures[S.structures.length - 1];
    if (!built || built.type !== type) { check(false, type + " gebaut"); continue; }
    if (type === "storage") built.storage = { wood: 72 };
    if (reload) { const data = JSON.parse(JSON.stringify(S.networkState().structures)); S._syncStructures([]); S._syncStructures(data); }
    const rec = S.structures.find(s => s.id === built.id), had = count("wood"), bags = S.bags.length;
    put(rec.x, rec.z + 1.6);
    check(!!rec && scrapIt(rec) && !S.structures.length && count("wood") > had, type + (reload ? " nach Laden" : "") + " abgerissen, Holz zurück");
    if (type === "storage") check(S.bags.length === bags + 1 && S.bags[bags].items.wood === 72, "voller Kisteninhalt als Beutesack");
    me().inventory.wood = 0; me().inventory.scrap = 0;
  }
}

/* Volle Anlage übersteht Speichern und Abgleich */
Object.assign(me().inventory, { wood: 6, scrap: 10 });
const gun = build("turret", spot.x, spot.z);
gun.storage.ammo_rifle = 120;
const saved = JSON.parse(JSON.stringify(S.networkState().structures));
S._syncStructures(saved);
check(S.structures.find(s => s.type === "turret").storage.ammo_rifle === 120, "Abgleich behält 120 Schuss");
S._syncStructures([]); S._syncStructures(saved);
check(S.structures.find(s => s.type === "turret").storage.ammo_rifle === 120, "Laden behält 120 Schuss");

/* Gäste erfahren, warum etwas nicht geht */
const sent = [];
Object.assign(G.NetSys, { active: true, isHost: true, peerId: "host", _actors: { gast: { x: spot.x, y: World.heightAt(spot.x, spot.z), z: spot.z, yaw: 0, hp: 100 } } });
G.NetSys._sendToPeer = (to, m) => { if (to === "gast" && m.t === "note") sent.push(m.text); };
for (const action of ["build", "buildStation", "buildStorage", "buildGate"]) {
  sent.length = 0;
  check(!S.handleAction("gast", action) && sent[0] === "Material fehlt", action + ": Gast erfährt, dass Material fehlt");
}
{ /* Treppe: in Blickrichtung hinauflaufen bis auf Dachhöhe */
  const P = G.Player, W = G.World, x = 400, z = 400;
  G.Game.state.yaw = 0; G.Game.state.dead = false; G.Game.state.playing = true;
  for (const k in G.Game.keys) G.Game.keys[k] = false;
  P.pos.set(x, W.heightAt(x, z + 3), z + 3); P.onGround = true; P.prone = P.crouching = false;
  Object.assign(S.localState().inventory, { wood: 12 });
  S.handleAction(S._localId(), "build:stairs");
  const st = S.structures.find(o => o.type === "stairs");
  let top = 0;
  if (st) {
    P.pos.set(st.x, W.heightAt(st.x, st.z + 2.6), st.z + 2.6);
    for (let i = 0; i < 120 && P.pos.z > st.z - 1.9; i++) { P.update(.03, { x: 0, z: 1 }); top = Math.max(top, P.pos.y - st.y); }
  }
  check(!!st && top > 2.8, "die Treppe führt auf Dachhöhe (" + top.toFixed(2) + " m)");
}
for (const raised of [false, true]) { /* von der Treppe weiter auf das Dach eines Hauses, mit und ohne Fundament */
  const P = G.Player, W = G.World, flat = [];
  for (let fx = -360; fx <= 360 && flat.length < 2; fx += 40) for (let fz = -360; fz <= 360 && flat.length < 2; fz += 40) {   // ebener, freier Bauplatz
    let ok = !W.inSafeZone(fx, fz) && !W._wet(fx, fz) && !W.colliders.some(c => c.minX < fx + 3 && c.maxX > fx - 3 && c.minZ < fz + 4 && c.maxZ > fz - 7);
    for (let dx = -2; dx <= 2; dx += 2) for (let dz = -6; dz <= 4; dz += 1) if (Math.abs(W.heightAt(fx + dx, fz + dz)) > .02) ok = false;
    if (ok) flat.push([fx, fz]);
  }
  const [x, z] = flat[raised ? 1 : 0], own = S._localId();
  for (const o of S.structures.slice()) S._removeStructure(o);
  S.structures = [];
  const place = (type, px, pz) => { P.pos.set(px, W.heightAt(px, pz) + (raised && type !== "foundation" && type !== "stairs" ? .3 : 0), pz);
    G.Game.state.yaw = 0; Object.assign(S.localState().inventory, { wood: 12, stone: 12, scrap: 12 });
    S.handleAction(own, "build:" + type); return S.structures[S.structures.length - 1]; };
  if (raised) place("foundation", x, z - 4 + 2.6);
  const wall = place("housewall", x, z - 2 + 2.6), roof = place("roof", x, z - 4 + 2.6), st = place("stairs", x, z + 2.6);
  P.pos.set(st.x, W.heightAt(st.x, st.z + 2.6), st.z + 2.6); P.onGround = true; P.prone = P.crouching = false; G.Game.state.yaw = 0;
  for (let i = 0; i < 200 && P.pos.z > roof.z; i++) P.update(.03, { x: 0, z: 1 });
  check(wall.type === "housewall" && roof.type === "roof" && st.type === "stairs" && P.pos.z <= roof.z + .2 && Math.abs(P.pos.y - (roof.y + .22)) < .05,
    "von der Treppe aufs Dach" + (raised ? " eines Hauses mit Fundament" : "") + " (" + (P.pos.y - roof.y).toFixed(2) + " über Dachunterkante, z " + (P.pos.z - roof.z).toFixed(1) + ")");
}
done("DISMANTLE");
