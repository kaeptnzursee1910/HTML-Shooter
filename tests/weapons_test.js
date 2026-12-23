"use strict";
/* Jede Waffe ist vollständig eingebunden: Modell, Rückstoß, Munition, Gegenstand, Kaufmenü, Schießen. */
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Waffen");
const W = G.WeaponSys, D = G.WEAPON_DEFS;
for (const id of Object.keys(D)) {
  check(!!W.models[id] && !!W.models[id].userData.muzzle, id + ": Modell mit Mündung");
  if (D[id].melee) continue;
  check(!!G.RECOIL[id] && !!G.AMMO_OF[id], id + ": Rückstoß und Munitionsart");
  if (id !== "bow") check(Object.values(G.ITEM_DEFS).some(it => it.weapon === id), id + ": als Gegenstand findbar");
  if (id !== "bow" && id !== "pistol") check(!!G.ROUND_SHOP[id] && G.ROUND_AMMO[id] >= D[id].mag, id + ": im Kaufmenü");
  W.owned[id] = true; W.ammo[id] = D[id].mag; W.reserve[id] = D[id].mag;
  if (W.current !== id) { W.switchAnim = 0; W.switchTo(id); }
  W.switchAnim = 0; W.cooldown = 0; W.reloading = false;
  W.fire();
  check(W.current === id && W.ammo[id] === D[id].mag - 1, id + ": schießt");
}
const found = ["js/survival_world.js", "js/items.js"].map(f => require("fs").readFileSync(f, "utf8").replace(/^\s*w_\w+:.*$/gm, "")).join();
for (const id of Object.keys(G.ITEM_DEFS)) if (G.ITEM_DEFS[id].weapon && !D[G.ITEM_DEFS[id].weapon].melee)
  check(found.includes(id), id + ": kommt in Beute, Abwurf oder Rezept vor");
const keys = Object.values(G.ROUND_SHOP).map(s => s.key).filter(Boolean);
check(new Set(keys).size === keys.length && Object.keys(G.ROUND_SHOP).length <= 10 + keys.length, "Jeder Kaufeintrag hat eine eigene Taste");
for (const id of ["gasMask", "filterCartridge"]) check(found.includes(id), id + ": erhältlich");
done("WEAPONS");
