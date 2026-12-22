/* Items, Ausrüstung, Crafting, Beutesäcke, Speicherstand-Migration. */
"use strict";
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Sam");
const S = G.SurvivalSys;
G.Main.selectMap("openworld");
G.Game.state.started = true; G.Game.state.playing = true; G.Game.state.mode = "solo"; G.Game.state.dead = false;
S.reset();
const me = S.localState();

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
done("ITEMS");
