"use strict";
/* Basistechnik: ohne Treibstoff oder Munition keine Wirkung; Speichern und Laden. */
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Basis");
const { Main, SurvivalSys: S, World, Player, EnemySys } = G;
Main.selectMap("openworld", 123456);
G.Game.state.started = true; G.Game.state.dead = false; G.Game.state.playing = true;
const id = S._localId(), me = () => S._ensurePlayer(id);
const camp = World.MAPS.openworld.spawn;
let spot = null;
for (let r = 70; r < 240 && !spot; r += 12) for (let a = 0; a < 6.3 && !spot; a += .5) {
  const x = camp.x + Math.cos(a) * r, z = camp.z + Math.sin(a) * r;
  if (World.inSafeZone(x, z) || World.colliders.some(c => Math.hypot((c.minX + c.maxX) / 2 - x, (c.minZ + c.maxZ) / 2 - z) < 24)) continue;
  if (Math.abs(World.heightAt(x + 8, z) - World.heightAt(x, z)) < 1) spot = { x, z };
}
check(!!spot, "freier Bauplatz gefunden");
const put = (x, z) => Player.pos.set(x, World.heightAt(x, z), z);
Object.assign(me().inventory, { scrap: 20, stone: 4, wood: 8, fuelCan: 2, ammo_rifle: 40 });
const build = (type, dx) => { put(spot.x + dx, spot.z + 2.6); G.Game.state.yaw = 0; const ok = S.handleAction(id, "build:" + type); return ok && S.structures.find(s => s.type === type); };
const gen = build("generator", 0), lamp = build("lamp", 3), turret = build("turret", -3);
check(gen && lamp && turret, "Erzeuger, Flutlicht und Anlage gebaut");
EnemySys.enemies.slice().forEach(e => EnemySys.removeEnemy(e));
const zombie = () => { const e = EnemySys.spawn("infected", { x: spot.x - 3, z: spot.z - 8 }); G.Game.scene.updateMatrixWorld(true); return e; };
const run = sec => { for (let i = 0; i < sec * 10; i++) S.updateBase(.1); };
let z = zombie(); const full = z.hp;
run(3);
check(!S.litAt(lamp) && z.hp === full, "ohne Treibstoff keine Wirkung");
put(gen.x, gen.z + 1.5);
check(S.useGenerator(id, gen).includes("1/5") && me().inventory.fuelCan === 1, "Kanister eingefüllt");
run(3);
check(S.litAt(lamp) && !S.litAt({ x: lamp.x + 60, z: lamp.z }) && z.hp === full, "Licht an, Anlage ohne Munition schweigt");
put(turret.x, turret.z + 1.5);
S.useTurret(id, turret);
check(turret.storage.ammo_rifle === 30 && me().inventory.ammo_rifle === 10, "Munition geladen");
run(4);
check(z.hp < full && turret.storage.ammo_rifle < 30, "Anlage trifft und verbraucht Munition (" + turret.storage.ammo_rifle + ")");
/* Abschuss durch die Anlage: zählt für niemanden, legt keinen Geisterspieler an */
const kills = G.Game.state.kills, xp = me().xp, names = Object.keys(S.players).join();
z.hp = 5; run(1);
check(z.state === "dying" && G.Game.state.kills === kills && me().xp === xp && Object.keys(S.players).join() === names, "Abschuss der Anlage ohne Punkte und Geisterspieler");
/* Anzeige folgt dem Strom sofort */
const lamp2 = build("lamp", 6);
check(lamp2 && lamp2.pool.visible, "neues Flutlicht neben laufendem Erzeuger leuchtet sofort");
S.damageStructure(gen, 1000);
check(!lamp.pool.visible && !lamp2.pool.visible && !S.litAt(lamp), "ohne Erzeuger gehen die Lichter aus");
const gen2 = (me().inventory.scrap = 20, me().inventory.stone = 4, me().inventory.fuelCan = 1, build("generator", 0));
put(gen2.x, gen2.z + 1.5); S.useGenerator(id, gen2);
put(spot.x, spot.z); World.nightLevel = 1; S.updateLamp();
check(S._lampLight.intensity > 2 && S._lampLight.parent, "echtes Licht in der Nacht");
/* Horden formieren sich nicht im Licht */
const far = World.randomSpawnFar; World.randomSpawnFar = () => ({ x: lamp.x, z: lamp.z });
const before = EnemySys.enemies.length; S._hordeTimer = 0; S.updateHordes(.1);
check(EnemySys.enemies.length === before, "keine Horde im Flutlicht");
World.randomSpawnFar = far;
const left = turret.storage.ammo_rifle;
S._savePersistentState();
const saved = G.localStorageGet(S._storageKey());
Main.selectMap("openworld", 123456); G.localStorageSet(S._storageKey(), saved); S._loadPersistentState();
const g2 = S.structures.find(s => s.type === "generator"), t2 = S.structures.find(s => s.type === "turret");
check(g2 && g2.storage.fuelCan > 0 && t2 && t2.storage.ammo_rifle === left, "Tank und Munition bleiben gespeichert");
run(1300);
check(!(g2.storage.fuelCan > 0) && !S.litAt(S.structures.find(s => s.type === "lamp")), "Kanister brennt ab, dann ist es dunkel");
done("BASE");
