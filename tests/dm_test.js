/* Team-Deathmatch gegen Bots: Wiedereinstieg, Abschusslimit, freie Waffen. */
"use strict";
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Sam");
const { RoundSys: R, NetSys: N, MatchSys: M, Game, WeaponSys: W, Player } = G;
const realNow = Date.now; let skew = 0; Date.now = () => realNow() + skew;
const step = (seconds, dt = .05) => { for (let t = 0; t < seconds; t += dt) { skew += dt * 1000; N.update(dt); R.update(dt); } };

for (const map of ["rounds_depot", "rounds_yard", "rounds_quarry", "tdm_city", "tdm_downtown", "tdm_jungle", "tdm_alps"]) {
  R.startDm({ dmSize: 3, skill: 1, map, frag: 12, mins: 20 });
  const ids = Object.keys(N.stats), team = t => ids.filter(i => N.stats[i].team === t).length;
  check(R.dm() && Game.state.mapId === map && team("red") === 3 && team("blue") === 3, map + ": 3 gegen 3 ohne Netz");
  check(["pistol", "smg", "rifle", "shotgun", "sniper"].every(w => W.owned[w] && W.ammo[w] > 0), map + ": alle Waffen geladen");
  step(4.5);
  check(M.st === "run", map + ": Partie läuft");
  let respawned = false; const dead = new Set();
  for (let t = 0; t < 900 && M.st === "run"; t += .05) {
    step(.05);
    for (const i in R.bots) { const hp = N._actors[i].hp; if (hp <= 0) dead.add(i); else if (dead.has(i)) respawned = true; }
  }
  const red = M.teamScore("red"), blue = M.teamScore("blue");
  console.log(map, red + ":" + blue);
  check(M.st === "end" && Math.max(red, blue) >= 12, map + ": Abschusslimit beendet die Partie");
  check(respawned, map + ": gefallene Bots steigen wieder ein");
  N.endSession();
}
/* Scharfschützen-Patt auf große Entfernung: nach kurzer Zeit muss sich etwas tun */
for (let run = 0; run < 5; run++) {
  R.startDm({ dmSize: 2, skill: 1, map: "rounds_yard" }); step(4.5);
  Player.hp = 0; Game.state.dead = true; N._respawnTimer = 999;
  const bots = Object.keys(R.bots), one = bots[0], two = bots.find(i => N.stats[i].team !== N.stats[one].team);
  const rest = bots.filter(i => i !== one && i !== two);
  for (const i of rest) delete R.bots[i], N._actors[i].hp = 0, N._actors[i].respawnTimer = 999;
  const a = N._actors[one], b = N._actors[two];
  Object.assign(a, { x: -45, z: 4, y: G.World.heightAt(-45, 4) }); Object.assign(b, { x: 13, z: 0, y: G.World.heightAt(13, 0) });
  for (const i of [one, two]) R._data(i).primary = "sniper";
  const from = [a.x, a.z, b.x, b.z]; let t = 0;
  const still = () => a.hp > 0 && b.hp > 0 && Math.hypot(a.x - from[0], a.z - from[1]) < 3 && Math.hypot(b.x - from[2], b.z - from[3]) < 3;
  while (t < 20 && still()) { step(.1); t += .1; }
  check(t < 12, "Patt löst sich (Lauf " + (run + 1) + ", " + t.toFixed(1) + " s)");
  N.endSession();
}
R.startDm({ dmSize: 2, skill: 1, map: "rounds_depot" }); step(4.5);
R._botThink = () => {};
W.ammo.rifle = 0; N._protectUntil = 0;
Player.damage(500, null, true); step(4);
check(!Game.state.dead && W.ammo.rifle === 24, "Wiedereinstieg mit voller Waffe");
N.endSession();
check(Object.keys(R.bots).length === 0 && !R.dm(), "Sitzung sauber beendet");
done("DM");
