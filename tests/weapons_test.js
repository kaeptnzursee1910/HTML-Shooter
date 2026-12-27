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
{ /* Durchschuss: dünne Wand halbiert, dicke hält auf, Pistole kommt nicht durch */
  const T = G.THREE, mat = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const wall = t => { const m = new T.Mesh(new T.BoxGeometry(1, 1, 1), mat); m.scale.set(4, 3, t); m.position.set(0, 0, -5); m.updateMatrixWorld(true); return m; };
  const o = new T.Vector3(0, 0, 0), d = new T.Vector3(0, 0, -1), P = (t, wid, dist) => G.WeaponSys.pierce(o, d, dist || 10, wid, [wall(t)]);
  check(G.WeaponSys.pierce(o, d, 10, "rifle", []) === 1, "freie Bahn: voller Schaden");
  check(P(.3, "rifle") === .5 && P(.3, "sniper") === .5, "dünne Wand: halber Schaden");
  check(P(1.2, "rifle") === 0 && P(.3, "pistol") === 0 && P(.3, "shotgun") === 0, "dicke Wand und schwache Waffen: aufgehalten");
  check(P(.3, "rifle", 5) === 0, "Ziel in der Wand zählt nicht");
}
{ /* Lauftempo je Waffe nur in den Arena-Modi */
  const N = G.NetSys, W2 = G.WeaponSys, was = [N.active, N.matchMode];
  N.active = true; N.matchMode = "tdm";
  const fast = W2.moveFactor("knife"), slow = W2.moveFactor("sniper"), base = W2.moveFactor("pistol");
  N.matchMode = "coop"; const coop = W2.moveFactor("knife");
  check(fast > 1 && slow < 1 && base === 1 && coop === 1, "Messer schneller, Scharfschütze langsamer, außerhalb der Arena gleich");
  N.active = was[0]; N.matchMode = was[1];
}
done("WEAPONS");
