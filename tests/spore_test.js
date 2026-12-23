"use strict";
/* Sporenschleuderer und Knollenträger: Wurf, Platzen, Wände schützen. */
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Sporen");
const { EnemySys: E, World, Main, Player, Game } = G;
Main.selectMap("openworld", 123456);
Game.state.started = true; Game.state.playing = true;
const spot = { x: -200, z: -160 };
const place = (x, z) => { Player.pos.set(x, World.heightAt(x, z), z); Game.camera.position.set(x, Player.pos.y + 1.7, z); Player.hp = 100; Game.state.dead = false; };
const clear = () => { for (const e of E.enemies.slice()) E.removeEnemy(e); };
const fly = () => { for (let i = 0; i < 80; i++) E.updatePods(.05); };
const kinds = new Set();
Game.state.mapId = "openworld";
for (let i = 0; i < 600; i++) kinds.add(E.pickType());
check(kinds.has("sporer") && kinds.has("tuber"), "Beide Arten kommen vor (" + [...kinds].join(", ") + ")");

place(spot.x, spot.z); clear();
const thrower = E.spawn("sporer", { x: spot.x + 10, z: spot.z });
for (let i = 0; i < 160 && Player.hp === 100; i++) { E.update(.05, Game.camera.position); E.updatePods(.05); }
check(Player.hp < 100, "Sporenkapsel trifft (" + Player.hp + ")");
check(Math.hypot(thrower.group.position.x - Player.pos.x, thrower.group.position.z - Player.pos.z) > 4, "Werfer bleibt auf Abstand");

clear(); place(spot.x, spot.z);
const tuber = E.spawn("tuber", { x: spot.x + 3, z: spot.z });
E.applyHit(tuber, 999, tuber.group.position.clone(), false);
check(Player.hp === 100 && E.fuses.length === 1, "Erst zischt er, noch kein Schaden");
E.updatePods(.9); check(Player.hp === 100, "Nach 0,9 s noch Zeit zum Wegrennen");
E.updatePods(.5);
check(!E.fuses.length && Player.hp <= 65, "Knollenträger platzt in der Nähe (" + Player.hp + ")");
place(spot.x, spot.z);
const far = E.spawn("tuber", { x: spot.x + 9, z: spot.z });
E.applyHit(far, 999, far.group.position.clone(), false);
E.updatePods(1.5);
check(Player.hp === 100, "Auf Abstand passiert nichts");
clear(); place(spot.x, spot.z);
const runner = E.spawn("tuber", { x: spot.x + 3, z: spot.z });
E.applyHit(runner, 999, runner.group.position.clone(), false);
place(spot.x - 4, spot.z); E.updatePods(1.5);
check(Player.hp === 100, "Wer in der Frist wegrennt, bleibt unverletzt");

/* Wand dazwischen */
clear(); place(spot.x, spot.z);
World.addBox(Game.scene, World.MAT.concrete, .4, 4, 8, spot.x + 1.5, World.heightAt(spot.x, spot.z) + 2, spot.z, { collide: true, blocker: true, shootTarget: true });
Game.scene.updateMatrixWorld(true);
const behind = E.spawn("tuber", { x: spot.x + 3, z: spot.z });
E.applyHit(behind, 999, behind.group.position.clone(), false);
E.updatePods(1.5);
check(Player.hp === 100, "Wand schützt vor dem Platzen");
E.lobSpore(E.spawn("sporer", { x: spot.x + 6, z: spot.z }), Game.camera.position.clone().setY(Player.pos.y + .2));
E.pods[0].from.y = E.pods[0].to.y; fly();
check(Player.hp === 100 && !E.pods.length, "Wand hält die Sporenkapsel auf (" + Player.hp + ")");
/* Erhöht stehendes Ziel */
clear(); place(-240, -160); Player.pos.y += 3; Game.camera.position.y += 3;
E.lobSpore(E.spawn("sporer", { x: -230, z: -160 }), Game.camera.position.clone());
check(E.pods[0].to.y > World.heightAt(-240, -160) + 2.5, "Wurf zielt auf die Höhe des Spielers");
fly();
check(Player.hp < 100, "Auch oben getroffen (" + Player.hp + ")");
done("SPORE");
