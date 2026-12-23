/* Team-Deathmatch gegen Bots: Wiedereinstieg, Abschusslimit, freie Waffen. */
"use strict";
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Sam");
const { RoundSys: R, NetSys: N, MatchSys: M, Game, WeaponSys: W, Player } = G;
const realNow = Date.now; let skew = 0; Date.now = () => realNow() + skew;
const step = (seconds, dt = .05) => { for (let t = 0; t < seconds; t += dt) { skew += dt * 1000; N.update(dt); R.update(dt); } };

for (const map of ["rounds_depot", "rounds_yard"]) {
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
R.startDm({ dmSize: 2, skill: 1, map: "rounds_depot" }); step(4.5);
R._botThink = () => {};
W.ammo.rifle = 0; N._protectUntil = 0;
Player.damage(500, null, true); step(4);
check(!Game.state.dead && W.ammo.rifle === 24, "Wiedereinstieg mit voller Waffe");
N.endSession();
check(Object.keys(R.bots).length === 0 && !R.dm(), "Sitzung sauber beendet");
done("DM");
