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
const count = k => me().inventory[k] || 0;
const build = (type, x, z) => { put(x, z + 2.6); G.Game.state.yaw = 0; const ok = S.handleAction(id, "build:" + type); return ok ? S.structures[S.structures.length - 1] : null; };
Object.assign(me().inventory, { scrap: 6, wood: 6, stone: 2 });

const gen = build("generator", spot.x, spot.z);
check(!!gen, "Stromerzeuger gebaut");
gen.storage.fuelCan = 3;
const scrap = count("scrap"), stone = count("stone");
put(gen.x, gen.z + 1.5);
check(S.handleAction(id, "dismantle") && !S.structures.length, "abgerissen");
check(count("scrap") === scrap + 3 && count("stone") === stone + 1, "halbes Material zurück");
check(S.bags.length === 1 && S.bags[0].items.fuelCan === 3, "Treibstoff liegt als Beutesack da");
check(!S.handleAction(id, "dismantle"), "ohne Bauteil passiert nichts");

const other = build("generator", spot.x, spot.z) || (Object.assign(me().inventory, { scrap: 6, stone: 2 }), build("generator", spot.x, spot.z));
other.owner = "fremd";
put(other.x, other.z + 1.5);
check(!S.handleAction(id, "dismantle") && S.structures.includes(other), "Fremdes bleibt stehen");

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
put(wall.x, wall.z + .5, wall.y);
check(S.handleAction(id, "dismantle") && !S.structures.includes(wall), "erst die Wand");
put(base.x, base.z, base.y + .3);
check(S.handleAction(id, "dismantle") && !S.structures.length, "dann das Fundament");
done("DISMANTLE");
