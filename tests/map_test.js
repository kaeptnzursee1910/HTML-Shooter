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
done("MAP");
