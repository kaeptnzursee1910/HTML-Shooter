/* Items, Ausrüstung, Crafting, Beutesäcke, Speicherstand-Migration. */
"use strict";
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Sam");
const S = G.SurvivalSys;
G.Main.selectMap("openworld");
G.Game.state.started = true; G.Game.state.playing = true; G.Game.state.mode = "solo"; G.Game.state.dead = false;
S.reset();
const me = S.localState();
function localStorageClear() { G.localStorageSet(S._storageKey(), ""); S.reset(); }

check(S.enabled(), "Open World ist eine Survival-Karte");
for (const r of G.RECIPES) for (const k of Object.keys(r.needs).concat(Object.keys(r.gives))) if (!G.ITEM_DEFS[k]) check(false, "Rezept " + r.id + " nennt unbekanntes Item " + k);

me.inventory.cloth = 4;
check(S.requestAction("craft:packSmall") && me.inventory.packSmall === 1 && me.inventory.cloth === 0, "Rucksack craften verbraucht Stoff");
const before = S.limits(me);
check(S.requestAction("equip:packSmall") && me.equip.backpack === "packSmall" && S.limits(me).slots === before.slots + 6, "Rucksack erhöht die Kapazität");

me.inventory.scrap = 6; me.inventory.cloth = 4;
check(!S.requestAction("craft:vest") && !me.inventory.vest, "Weste braucht eine Werkbank");
me.inventory.wood = 6; me.inventory.scrap = 8;
G.Game.state.yaw = 0;
S.requestAction("buildStation");
check(S.nearBench(G.Player.pos) && S.requestAction("craft:vest") && S.requestAction("equip:vest"), "An der Werkbank entsteht die Weste");
G.Player.hp = 100; G.Player.damage(20, null);
check(G.Player.hp > 80 && G.Player.hp < 90, "Weste senkt den Schaden (" + (100 - G.Player.hp) + " statt 20)");

me.inventory.wood = 5;
S.requestAction("drop:wood");
check(!me.inventory.wood && S.bags.length === 1, "Ablegen erzeugt einen Beutesack");
for (const item of S.loot) item.active = false;
check(S.requestAction("loot") && me.inventory.wood === 5 && S.bags.length === 0, "F sammelt den Sack wieder ein");

me.inventory.bandage = 1; me.bleeding = true; me.hp = G.Player.hp = 60;
check(S.requestAction("use:bandage") && !me.bleeding && G.Player.hp === 85, "Verband heilt und stoppt Blutung");
check(!S.requestAction("use:bandage") && !S.requestAction("use:gibtsnicht"), "Ohne Vorrat passiert nichts");

me.inventory.herbs = 2; S._savePersistentState(); S.reset();
check(S.localState().equip.body === "vest" && S.localState().inventory.herbs === 2, "Ausrüstung bleibt gespeichert");

// alter Speicherstand (Version 1)
const key = S._storageKey();
G.localStorageSet(key, JSON.stringify({ version: 1, state: { players: { local: { hunger: 50, thirst: 60, hp: 90, inventory: { wood: 7, cannedFood: 2 } } } } }));
S.reset();
const old = S.localState();
check(old.inventory.wood === 7 && old.inventory.cannedFood === 2 && old.equip.head === null && old.hunger === 50, "Speicherstand v1 wird übernommen");

check(S.networkState("local").players.local && Object.keys(S.networkState("niemand").players).length === 0, "Netzstand enthält nur das eigene Inventar");
// Waffen, Munition, Abbau
const W = G.WeaponSys;
S.reset(); localStorageClear();
const st = S.localState();
for (const k in st.inventory) st.inventory[k] = 0;
W.reset(); W.update(.016, G.Player.pos, 0);
check(W.current === "fists" && W.ownedList().join() === "fists", "Survival beginnt mit bloßen Fäusten");
st.inventory.w_pistol = 1; W.switchAnim = 0; W.update(.016, G.Player.pos, 0); W.switchTo("pistol"); W.switchAnim = 0;
W.startReload();
check(!W.reloading && !W.fire(), "Ohne Munition kein Nachladen und kein Schuss");
st.inventory.ammo_light = 15; W.cooldown = 0; W.startReload();
for (let i = 0; i < 100 && W.reloading; i++) W.update(.05, G.Player.pos, 0);
check(W.ammo.pistol === 12 && W.ammoInfo().reserve === 3, "Nachladen aus dem Inventar (12 im Magazin, 3 übrig)");
W.cooldown = 0; W.switchAnim = 0; W.fire();
check(st.inventory.ammo_light === 14 && W.ammo.pistol === 11, "Ein Schuss verbraucht eine Patrone aus dem Inventar");
st.inventory.w_pistol = 0; W.update(.016, G.Player.pos, 0);
check(W.current === "fists", "Abgelegte Waffe ist weg");

const tree = S.nodes.find(n => n.kind === "tree"), rock = S.nodes.find(n => n.kind === "rock");
check(tree && rock, "Bäume und Felsen als Vorkommen (" + S.nodes.length + ")");
G.Player.pos.set(tree.x - 1.5, 0, tree.z);
const dir = { x: 1, y: 0, z: 0 };
check(S.nodeInFront(G.Player.pos, dir, 2.1) === tree, "Vorkommen vor dem Spieler erkannt");
S._harvestAt = {}; S.requestAction("harvest:" + tree.id);
check(st.inventory.wood === 1, "Bloße Hände: 1 Holz");
st.inventory.axe = 1; S._harvestAt = {}; S.requestAction("harvest:" + tree.id);
check(st.inventory.wood === 3, "Mit Axt: 2 Holz");
G.Player.pos.set(rock.x - 1.6, 0, rock.z);
S._harvestAt = {}; check(!S.requestAction("harvest:" + rock.id) && !st.inventory.stone, "Fels ohne Spitzhacke gibt nichts");
st.inventory.pickaxe = 1; st.inventory.wood = 0;
for (let i = 0; i < 6; i++) { S._harvestAt = {}; S.requestAction("harvest:" + rock.id); }
check(st.inventory.stone > 0 && rock.respawn > 0 && !rock.group.visible, "Fels wird abgebaut und verschwindet (" + st.inventory.stone + " Stein)");
S.updateNodes(1000);
check(rock.respawn === 0 && rock.group.visible, "… und wächst nach");
G.Main.selectMap("stadt"); S.reset(); W.reset(); W.update(.016, G.Player.pos, 0);
check(W.current === "pistol" && W.ammoInfo().reserve === "∞" && S.nodes.length === 0, "Arcade-Karten unverändert");
done("ITEMS");
