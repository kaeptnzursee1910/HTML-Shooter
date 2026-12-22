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
// Beute in Gebäuden
G.Main.selectMap("openworld"); G.Game.state.dead = false; S.reset();
const inside = S.loot.filter(l => l.building);
const types = new Set(inside.map(l => l.building));
check(inside.length > 30 && types.size >= 5, "Beute in Gebäuden (" + inside.length + " Funde, " + types.size + " Gebäudetypen)");
check(inside.every(l => G.World.buildings.some(b => Math.abs(l.x - b.cx) < b.w / 2 && Math.abs(l.z - b.cz) < b.d / 2)), "Jeder Fund liegt innerhalb eines Gebäudes");
check(inside.filter(l => l.building === "clinic").every(l => ["bandage", "medkit", "antibiotics", "splint", "water"].includes(l.kind)), "Praxen haben nur Medizin");

// Tod: Nachlass, Neustart
const p = S.localState();
p.inventory.wood = 4; p.equip.head = "cap"; p.bleeding = true;
G.Player.pos.set(5, G.World.heightAt(5, 5), 5);
S.onDeath("local", G.Player.pos);
check(!S.localState().inventory.wood && !S.localState().equip.head && S.bags.length === 1 && S.bags[0].items.wood === 4 && S.bags[0].items.cap === 1, "Tod: alles liegt im Beutesack");
G.Player.pos.set(5, 0, 5); S.reset();
check(S.bags.length === 1 && Math.hypot(G.Player.pos.x - 5, G.Player.pos.z - 5) > 20 && !S.localState().died, "Ohne Bett: Neustart anderswo, der Sack bleibt liegen");

// Zombies
const E = G.EnemySys; E.reset();
G.Player.pos.set(0, 0, 0);
const z = E.spawn("infected", { x: 30, z: 0 });
E.hear({ x: 0, z: 0 }, 7);
check(!z.alerted, "Hieb ist in 30 m nicht zu hören");
E.hear({ x: 0, z: 0 }, 55);
check(z.alerted && z.lastSeen.x === 0, "Ein Schuss lockt Infizierte an");
G.Player.crouching = true; const quiet = E.sightRange({ id: "local" }); G.Player.crouching = false;
check(quiet < E.sightRange({ id: "local" }) / 2, "Geduckt wird man viel später bemerkt");
const kinds = new Set(); for (let i = 0; i < 300; i++) kinds.add(E.pickType());
check([...kinds].sort().join() === "brute,infected,runner", "Survival-Karten: nur Infizierte, drei Arten");
E.reset(); S._hordeTimer = 0; G.World.nightLevel = 1; S.updateHordes(.1);
check(E.enemies.length === 6 && E.enemies.every(e => e.alerted), "Nachts kommt eine Horde");
G.World.nightLevel = 0;

// Zustände
const q = S.localState();
G.Player.hp = 100; q.bleeding = true; q.infection = 60;
check(S.ailmentDamage(q) === 2, "Blutung und Infektion zehren");
S.onFall("local", 10); check(!q.brokenLeg, "Kleiner Sprung ist harmlos");
S.onFall("local", 17); check(q.brokenLeg && G.Player.hp === 80, "Tiefer Sturz: Bein gebrochen, Schaden");
q.inventory.splint = 1; q.inventory.antibiotics = 1; q.inventory.bandage = 1;
S.requestAction("use:splint"); S.requestAction("use:antibiotics"); S.requestAction("use:bandage");
check(!q.brokenLeg && q.infection === 0 && !q.bleeding && S.ailmentDamage(q) === 0, "Schiene, Antibiotika und Verband heilen");
done("ITEMS");
