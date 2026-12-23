/* Die Kartengeneration fester Seeds darf sich nicht ändern: gespeicherte Basen stünden sonst in Häusern. */
"use strict";
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Welt");
G.World.build(G.Game.scene);                              // wie im Spiel: zuerst die Stadt
const hash = v => { const s = JSON.stringify(v, (k, x) => typeof x === "number" ? Math.round(x * 100) / 100 : x); let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; };
const EXPECT = {
  openworld: { colliders: 3638161943, trees: 1086516210, pickups: 2024830738, vehicles: 3662811963 },
  frontier: { colliders: 1638188065, trees: 4288830284, pickups: 2618004292, vehicles: 1617281761 },
};
for (const map of ["openworld", "openworld", "frontier", "openworld", "frontier"]) {   // wiederholt: unabhängig vom Vorher
  G.Main.selectMap(map, 123456);
  const W = G.World;
  const got = { colliders: hash(W.colliders), trees: hash(W.treeSpots), pickups: hash(W.pickupSpots), vehicles: hash(W.vehicleSpawns) };
  console.log(map, JSON.stringify(got));
  for (const part in got) check(EXPECT[map] && got[part] === EXPECT[map][part], map + ": " + part + " unverändert");
}
done("WORLD");
