"use strict";
/* Sperrgebiet: Lage, Beute, Schaden ohne Schutz, Filterverbrauch, Speichern. */
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Zone");
const { SurvivalSys: S, World, Main, Player, Game } = G;
for (const map of ["openworld", "frontier"]) for (const seed of [123456, 42, 9001]) {
  Main.selectMap(map, seed);
  const z = S.zone, inside = z ? S.loot.filter(i => i.building && S.inZone(i)) : [];
  check(!!z && !World.safeZones.some(s => Math.hypot(s.x - z.x, s.z - z.z) < s.radius + z.r), map + " " + seed + ": Zone abseits sicherer Orte");
  check(inside.length > 0 && inside.every(i => i.source === "Sperrgebiet"), map + " " + seed + ": " + inside.length + " Beutestücke darin");
}
Main.selectMap("openworld", 123456);
const first = JSON.stringify([S.zone, S.loot.map(i => [i.kind, i.amount])]);
Main.selectMap("openworld", 123456);
check(JSON.stringify([S.zone, S.loot.map(i => [i.kind, i.amount])]) === first, "Gleicher Seed, gleiche Zone und Beute");

Game.state.started = true; Game.state.playing = true;
const me = () => S.localState();
const go = (x, z) => Player.pos.set(x, World.heightAt(x, z), z);
const run = seconds => { for (let t = 0; t < seconds - 1e-9; t += .1) S.update(.1); };
const fresh = () => { Player.hp = 100; me().hp = 100; me().damageTimer = 1; me().hunger = me().thirst = 100; };
go(S.zone.x, S.zone.z); fresh(); run(5);
check(Player.hp < 85, "Ohne Maske Schaden (" + Player.hp + ")");
me().equip.head = "gasMask"; fresh(); run(3);
check(Player.hp < 95, "Maske ohne Filter schützt nicht");
me().inventory.filterCartridge = 2; fresh(); run(5);
check(Player.hp === 100 && me().inventory.filterCartridge === 1 && me().filter > 50 && me().filter < 60, "Mit Maske und Filter kein Schaden (" + me().filter + ")");
run(60);
check(Player.hp === 100 && me().inventory.filterCartridge === 0, "Zweiter Filter wird nachgelegt");
S._savePersistentState(); const left = me().filter;
Main.selectMap("openworld", 123456);
check(Math.abs(me().filter - left) < 1 && me().equip.head === "gasMask", "Filterstand bleibt gespeichert (" + me().filter + ")");
go(S.zone.x + S.zone.r + 5, S.zone.z); fresh(); const keep = me().filter; run(3);
check(Player.hp === 100 && me().filter === keep, "Außerhalb kein Schaden und kein Verbrauch");
/* Niemand wird im Sperrgebiet abgesetzt */
{
  const z = S.zone; let inside = 0;
  for (let i = 0; i < 400; i++) if (S.inZone(World.randomSpawnFar(z.x, z.z, 1, true))) inside++;
  check(inside === 0, "Zufällige Spieler-Startpunkte liegen außerhalb (" + inside + ")");
  S.structures.push({ id: "t-bed", type: "bed", owner: S._ownerKey(S._localId()), x: z.x, z: z.z, y: 0 });
  check(!!S.bedOf(S._localId()) && !S.spawnBed(S._localId()), "Bett im Sperrgebiet ist kein Neustartpunkt");
  S.structures.pop();
}
done("ZONE");
