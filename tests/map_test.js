"use strict";
/* Große Karte: Zeichen, Wegpunkt, Taste M, Kartenwechsel. */
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Karte");
const { MapUI: M, Game, Main, SurvivalSys: S, Player, World, VehicleSys: V } = G;
Main.selectMap("openworld");
M.init(); Game.state.started = true; Game.state.playing = true; Game.state.dead = false;
const bench = { id: "t-b", type: "bench", x: 10, y: 0, z: 12, owner: "host" };
const bed = { id: "t-bed", type: "bed", x: 14, y: 0, z: 12, owner: "host" };
for (const s of [bench, bed]) { Object.assign(s, { yaw: 0, hp: 100, minimapRect: { x: s.x, z: s.z, w: 1, d: 1 } }); S._createStructureModel(s); S.structures.push(s); }
const kinds = () => M.markers().map(m => m.kind);
check(["bench", "bed", "trader", "car"].every(k => kinds().includes(k)), "Basis, Bett, Händler und Fahrzeuge (" + [...new Set(kinds())] + ")");
check(M.markers().filter(m => m.kind === "car").length === V.vehicles.length, "Jedes Fahrzeug einmal");
M.update(.016);
check(M.show() && M.open && !Game.state.playing, "Karte öffnet und hält die Steuerung an");
M.pick(.75, .25);
const e = M.extent();
check(Math.abs(M.waypoint.x - e / 2) < .01 && Math.abs(M.waypoint.z + e / 2) < .01, "Tippen setzt den Wegpunkt an der richtigen Stelle");
check(M.markers().some(m => m.kind === "way" && /\d+ m$/.test(m.label)), "Wegpunkt mit Entfernung");
M.pick(.752, .252);
check(M.waypoint === null, "Nochmal auf den Wegpunkt tippen entfernt ihn");
M.pick(.5, .5); M.update(1); G.UISys.minimapUpdate(Player.pos, 0);
M.close(true);
check(!M.open && M.waypoint, "Schließen behält den Wegpunkt");
Main.selectMap("frontier"); M.update(.016);
check(M.waypoint === null, "Kartenwechsel verwirft den Wegpunkt");
/* Fahrzeugtypen und Mitfahren ohne Netz */
const types = V.vehicles.map(v => v.kind);
check(["car", "truck", "buggy"].every(k => types.includes(k)), "Alle drei Fahrzeugtypen (" + types + ")");
const truck = V.vehicles[1], buggy = V.vehicles[2];
check(truck.cargoSlots > buggy.cargoSlots && buggy.type.max > truck.type.max, "Laster lädt mehr, Flitzer ist schneller");
Game.state.playing = true;
buggy.driverId = "jemand"; Player.pos.set(buggy.x + 1.5, Player.pos.y, buggy.z);
V.toggle();
check(V.riding === buggy && V.update(.016, { x: 0, z: 1 }, true) === true && buggy.speed === 0, "Mitfahrer lenkt nicht");
const x0 = Player.pos.x; buggy.x += 5; V.update(.016, { x: 0, z: 0 }, true);
check(Math.abs(Player.pos.x - x0 - 5) < .01, "Mitfahrer wird mitgenommen");
V.toggle();
check(!V.riding && !buggy.riders.length && buggy.driverId === "jemand", "Aussteigen");
/* Der Fahrer sieht nach vorn: kein undurchsichtiges eigenes Teil vor den Augen (auch leicht schräg) */
{
  const THREE = G.THREE, ray = new THREE.Raycaster();
  for (const v of V.vehicles.slice(0, 3)) {
    v.group.updateMatrixWorld(true);
    const eye = new THREE.Vector3(v.x, v.group.position.y + 1.55, v.z);
    let blocked = 0;
    for (const [side, up] of [[0, 0], [.25, 0], [-.25, 0], [0, .15], [0, -.1]]) {
      const dir = new THREE.Vector3(side, up, -1).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), v.yaw);
      ray.set(eye, dir); ray.far = 4;
      blocked += ray.intersectObjects(v.group.children, false).filter(h => !h.object.material.transparent).length;
    }
    check(blocked === 0, v.kind + ": freie Sicht vom Fahrersitz (" + blocked + ")");
  }
}
/* Am Steuer umsehen: die Mausdrehung bleibt erhalten und dreht mit dem Fahrzeug */
{
  const car = V.vehicles[0];
  V.exit(true); car.driverId = null; V.enter(car);
  Game.state.yaw += .7; V.update(.016, { x: 0, z: 0 }, true);
  const offset = Game.state.yaw - car.yaw;
  check(Math.abs(offset - car.aimOffset) < 1e-9 && car.aimOffset !== 0, "Blick bleibt gedreht");
  car.yaw += .3; V.update(.016, { x: 0, z: 0 }, true);
  check(Math.abs(Game.state.yaw - car.yaw - offset) < 1e-9, "Blick dreht mit dem Fahrzeug");
  V.exit(true);
}
/* Ältere Host-Meldung direkt nach dem Einsteigen nimmt dem Gast das Steuer nicht weg */
{
  const N = G.NetSys, car = V.vehicles[0];
  car.driverId = null; V.exit(true);
  N.active = true; N.isHost = false; N.peerId = "ich"; const send = N._send; N._send = () => {};
  V.enter(car);
  const state = d => ({ id: 0, x: car.x, z: car.z, yaw: car.yaw, speed: 0, hp: car.hp, driverId: d });
  V.applyNetworkState(state(null), true);
  check(V.driving === car && car.driverId === "ich", "Veraltete Meldung wird abgewartet");
  V.applyNetworkState(state("ich"), true); V.applyNetworkState(state(null), true);
  check(!V.driving, "Nach der Bestätigung gilt, was der Host meldet");
  car.driverId = null; V.enter(car); V.applyNetworkState(state("anderer"), true);
  check(!V.driving && car.driverId === "anderer", "Ist schon jemand anderes Fahrer, gilt das sofort");
  N.active = false; N._send = send; car.driverId = null;
}
done("MAP");
