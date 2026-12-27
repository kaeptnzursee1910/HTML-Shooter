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
check([...kinds].sort().join() === "brute,infected,runner,sporer,tuber", "Survival-Karten: nur Infizierte, fünf Arten");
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
// Rasterbau
S.reset(); localStorageClear();
const b = S.localState();
for (const k in b.inventory) b.inventory[k] = 0;
Object.assign(b.inventory, { wood: 40, stone: 4, scrap: 4, cloth: 4 });
// ebene, freie Stelle suchen
let spot = null;
for (let r = 40; r < 400 && !spot; r += 8) for (let a = 0; a < 6.3 && !spot; a += .4) {
  const x = Math.round(Math.cos(a) * r / 4) * 4, z = Math.round(Math.sin(a) * r / 4) * 4;
  if (!G.World.inSafeZone(x, z) && Math.abs(G.World.heightAt(x, z) - G.World.heightAt(x, z + 4)) < .05
      && !G.World.colliders.some(c => x + 5 > c.minX && x - 5 < c.maxX && z + 6 > c.minZ && z - 5 < c.maxZ)) spot = { x, z };
}
G.Player.pos.set(spot.x, G.World.heightAt(spot.x, spot.z), spot.z + 2.6);
G.Game.state.yaw = 0; G.Game.state.dead = false;
check(!S.requestAction("build:roof"), "Dach ohne Wand geht nicht");
check(!S.requestAction("build:door"), "Tür ohne Rahmen geht nicht");
check(S.requestAction("build:foundation") && S.structures.length === 1 && S.structures[0].x % 4 === 0 && b.inventory.stone === 2, "Fundament rastet aufs Raster ein");
check(!S.requestAction("build:foundation"), "Kein zweites Fundament an derselben Stelle");
G.Player.pos.z = spot.z + 1.2;
check(S.requestAction("build:doorframe"), "Türrahmen auf der Kante");
const frame = S.structures.find(s => s.type === "doorframe");
check(frame.colliders.length === 3 && Math.abs(Math.abs(frame.z - spot.z) - 2) < .01, "Rahmen: zwei Pfosten + Sturz, auf der Zellenkante");
check(S.requestAction("build:door"), "Tür im Rahmen");
const door = S.structures.find(s => s.type === "door");
G.Player.pos.z = door.z + 1.5;
check(G.World.colliders.includes(door.collider) && S.requestAction("door") && door.opened && !G.World.colliders.includes(door.collider), "Besitzer öffnet die Tür");
door.owner = "fremd";
check(!S.requestAction("door") && door.opened, "Fremde Türen bleiben, wie sie sind");
door.owner = "host";
check(S.requestAction("build:roof"), "Dach auf der Wand");
G.Player.pos.set(spot.x + 3, G.World.heightAt(spot.x + 3, spot.z), spot.z);
G.Game.state.yaw = -Math.PI / 2;
S.requestAction("build:bed");
const bed = S.structures.find(s => s.type === "bed");
check(bed && S.bedOf("local") === bed, "Bett gebaut");
const count = S.structures.length;
S.onDeath("local", G.Player.pos); G.Player.pos.set(0, 0, 0); S.reset();
const bed2 = S.bedOf("local");
check(S.structures.length === count && bed2 && Math.hypot(G.Player.pos.x - bed2.x, G.Player.pos.z - bed2.z) < 2, "Bauten bleiben gespeichert, Neustart am Bett");
const wall = S.structures.find(s => s.type === "doorframe");
S.damageStructure(wall, 100);
check(wall.hp === 50, "Hausteile halten mehr aus");
// Wild, Feuer, Beet, Fertigkeiten
S.reset(); localStorageClear(); E.reset();
const c = S.localState();
for (const k in c.inventory) c.inventory[k] = 0;
const deer = E.spawn("deer", { x: 60, z: 60 });
const kills = G.Game.state.kills, bagsBefore = S.bags.length;
E.applyHit(deer, 999, deer.group.position.clone(), false);
check(deer.state === "dying" && S.bags.length === bagsBefore + 1 && S.bags[S.bags.length - 1].items.rawMeat === 2, "Erlegtes Reh hinterlässt Fleisch und Fell");
check(G.Game.state.kills === kills && c.xp === 8, "Wild zählt nicht als Abschuss, gibt aber Erfahrung");
const deer2 = E.spawn("deer", { x: G.Player.pos.x + 5, z: G.Player.pos.z });
const d0 = deer2.group.position.distanceTo(G.Player.pos);
for (let i = 0; i < 20; i++) E.updateAnimal(deer2, .1, G.Player.pos);
check(deer2.group.position.distanceTo(G.Player.pos) > d0 + 3, "Wild flieht vor Menschen");
E.hear(G.Player.pos, 55); check(!deer2.alerted, "Wild jagt niemanden");

c.inventory.wood = 5; c.inventory.stone = 2; c.inventory.rawMeat = 1;
G.Player.pos.set(spot.x, G.World.heightAt(spot.x, spot.z), spot.z); G.Game.state.yaw = 0;
check(!S.requestAction("craft:cookedMeat"), "Braten nur am Feuer");
check(S.requestAction("build:campfire") && S.requestAction("craft:cookedMeat") && c.inventory.cookedMeat === 1, "Lagerfeuer gebaut, Fleisch gebraten");
G.Game.state.yaw = Math.PI;
c.inventory.seeds = 1;
check(S.requestAction("build:plot"), "Beet angelegt");
const plot = S.structures.find(s => s.type === "plot");
G.Player.pos.set(plot.x + 1.2, G.World.heightAt(plot.x, plot.z), plot.z);
for (const l of S.loot) l.active = false;
check(S.requestAction("loot") && c.inventory.seeds === 0 && plot.plantedAt > 0, "F pflanzt ein");
check(!S.requestAction("loot"), "Noch nicht reif");
plot.plantedAt -= 200000; S.updateLife(.1);
check(S.requestAction("loot") && c.inventory.carrot === 2 && c.inventory.seeds === 1, "Ernte bringt Möhren und Saatgut");

c.xp = 40; const kg = S.limits(c).weight;
check(S.requestAction("skill:strength") && c.xp === 10 && S.limits(c).weight === kg + 3 && S.meleeBonus("local") > 1.1, "Stärke lernen: trägt mehr, schlägt härter");
check(!S.requestAction("skill:strength"), "Ohne Erfahrung kein Aufstieg");
S._savePersistentState(); S.reset();
check(S.localState().skills.strength === 1, "Fertigkeiten bleiben gespeichert");
/* D3: Händler */
{
  G.Main.selectMap("openworld");
  const W = G.World, st = S.localState(), t = W.traders[0];
  check(W.traders.length >= 1 && W.inSafeZone(t.x, t.z), "Händler steht im sicheren Lager");
  st.inventory = { wood: 8, hide: 2 }; G.Game.state.dead = false; G.Game.state.started = true;
  G.Player.pos.set(0, 0, 0);
  check(!S.requestAction("sell:wood") && st.inventory.wood === 8, "Fern vom Händler kein Handel");
  G.Player.pos.set(t.x, W.heightAt(t.x, t.z), t.z + 1.5);
  check(S.requestAction("sell:wood") && st.inventory.wood === 3 && st.inventory.token === 5, "Verkaufen: bis zu 5 Stück gegen Marken");
  check(!S.requestAction("buy:medkit") && !S.requestAction("buy:token") && !S.requestAction("sell:token"), "Zu teuer oder nicht im Angebot");
  check(S.requestAction("sell:hide") && S.requestAction("buy:bandage") && st.inventory.bandage === 1 && st.inventory.token === 9, "Kaufen zieht den Preis ab");
  for (const kind in G.TRADE_BUY) {
    const [n, price] = G.TRADE_BUY[kind];
    if (price <= n * (G.TRADE_SELL[kind] || 0)) check(false, "Endlos-Gewinn mit " + kind);
  }
  /* E1: Aufträge */
  const me2 = S.localState();
  me2.quest = null; me2.orders = 0; me2.inventory = { herbs: 2 };
  check(S.requestAction("quest") && me2.quest.index === 0, "Auftrag annehmen");
  check(!S.requestAction("quest") && me2.inventory.herbs === 2, "Zu wenig Ware: kein Lohn");
  me2.inventory.herbs = 4;
  check(S.requestAction("quest") && me2.inventory.herbs === 1 && me2.inventory.token === 14 && !me2.quest && me2.orders === 1, "Abgeben: Ware weg, Marken da");
  check(S.requestAction("quest") && G.ORDERS[me2.quest.index].kind === "wood", "Der nächste Auftrag ist ein anderer");
  S._savePersistentState(); G.Main.selectMap("stadt"); G.Main.selectMap("openworld");
  check(S.localState().orders === 1 && S.localState().quest.index === 1, "Aufträge bleiben gespeichert");
  for (const o of G.ORDERS) if (o.tokens <= o.required * G.TRADE_SELL[o.kind] || G.TRADE_BUY[o.kind]) check(false, "Auftrag " + o.kind + " lohnt nicht oder ist käuflich");
  for (const o of G.ORDERS) {
    const d = G.ITEM_DEFS[o.kind];
    check(o.required * d.weight + 6 <= S.limits({ equip: {}, skills: {} }).weight && Math.ceil(o.required / S.stackOf(o.kind)) <= 10,
      "Auftrag " + o.kind + " ist ohne Rucksack tragbar (" + (o.required * d.weight).toFixed(1) + " kg)");
  }
  S.localState().inventory = { token: 620 }; S._savePersistentState(); G.Main.selectMap("stadt"); G.Main.selectMap("openworld");
  check(S.localState().inventory.token === 620, "Marken überleben Speichern und Laden (" + S.localState().inventory.token + ")");
  G.Main.selectMap("frontier");
  check(W.traders.length === 3, "Grenzland: Lager und zwei Häfen haben Händler");
}

{ /* Beute liegt als erkennbares Modell da: je Art eigene Form, ein Netz, auf dem Boden */
  const forms = new Set();
  let ok = true;
  for (const kind of ["water", "cannedFood", "w_rifle", "axe", "packSmall", "medkit", "wood"]) {
    const g = S._buildLoot(kind), mesh = g.children[0];
    mesh.geometry.computeBoundingBox();
    ok = ok && g.children.length === 1 && Math.abs(mesh.geometry.boundingBox.min.y) < 1e-6 && S._buildLoot(kind).children[0].geometry === mesh.geometry;
    forms.add(mesh.geometry.attributes.position.count + ":" + mesh.geometry.boundingBox.max.x.toFixed(2));
  }
  check(ok && forms.size === 7, "Beute als eigene, geteilte Modelle am Boden");
}
{ /* Zustand: Fundstücke gebraucht, Gebrauch nutzt ab, schwach unter 50 %, reparierbar, Neuware 100 % */
  const id = S._localId(), me = S.localState();
  me.inventory.w_rifle = 1; me.inventory.vest = 1; me.equip.body = "vest"; me.quality = {};
  const found = [1, 2, 3, 4, 5].map(n => S.lootQuality({ id: "b-" + n, kind: "w_rifle" }));
  check(found.every(q => q >= 30 && q <= 100) && new Set(found).size > 1 && S.lootQuality({ id: "b-1", kind: "water" }) === 100, "Fundwaffen gebraucht (" + found + "), Wasser nicht");
  const full = S.weaponDef(id, "rifle").dmg, shield = S.armorOf(me);
  for (let i = 0; i < 100; i++) S.wearWeapon(id, "rifle");
  check(Math.abs(S.qualityOf(me, "w_rifle") - 88) < .01 && S.weaponDef(id, "rifle").dmg === full, "100 Schuss: 88 %, noch voll wirksam");
  me.quality.w_rifle = 20; me.quality.vest = 50;
  check(S.weaponDef(id, "rifle").dmg < full && Math.abs(S.armorOf(me) - shield / 2) < .001, "abgenutzt: weniger Schaden und Schutz");
  S.wearArmor(me, 30);
  check(S.qualityOf(me, "vest") < 50, "Treffer nutzen die Weste ab");
  me.inventory.scrap = 0;
  check(!S.handleAction(id, "repair:w_rifle") && me.quality.w_rifle === 20, "ohne Material keine Reparatur");
  me.inventory.scrap = 2;
  check(S.handleAction(id, "repair:w_rifle") && S.qualityOf(me, "w_rifle") === 100 && me.inventory.scrap === 0, "Reparatur mit Metallteilen");
  const copy = S._sanitizePlayer(JSON.parse(JSON.stringify(S.networkState().players[id])));
  check(copy.quality.vest === me.quality.vest && S._sanitizePlayer(Object.assign({}, me, { quality: { vest: 900, water: 3 } })).quality.vest === 100, "Zustand übersteht Speichern und Netz");
}
{ /* Schnellleiste: Waffen mit Ziffern, dahinter was man essen, trinken oder verbinden kann */
  const me = S.localState(), bar = G.document.getElementById("hotbar");
  Object.assign(me.inventory, { axe: 1, water: 2, bandage: 0, cannedFood: 0, berries: 0, medkit: 0 });
  G.WeaponSys.syncSurvival ? G.WeaponSys.syncSurvival() : 0;
  G.UISys._hotbarSig = null; G.UISys.updateHotbar();
  const owned = G.WeaponSys.ownedList().length;
  check(bar.children.length === owned + 1 && /slot/.test(bar.children[0].className), "Schnellleiste: " + owned + " Waffen und Wasser (" + bar.children.length + ")");
}
{ /* Kleidung der Infizierten (gleich bei Host und Gast) und angelegte Sachen an Mitspielern */
  const O = G.Outfits, ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const looks = ids.map(i => O.of(i).outfit.id);
  check(new Set(looks).size >= 4 && looks.join() === ids.map(i => O.of(i).outfit.id).join(), "Infizierte verschieden gekleidet, je Kennung fest");
  const enemy = G.EnemySys.spawn("infected", { x: 0, z: 0 }, 4001);
  check(!!enemy.outfit, "Infizierter trägt Kleidung (" + enemy.outfit + ")");
  const parts = O.survivor(0x3366aa), avatar = { parts, group: parts.root };
  const count = () => { let n = 0; parts.root.traverse(o => { if (o.isMesh) n++; }); return n; };
  const bare = count();
  O.dress(avatar, { head: "helmet", body: "vest", backpack: "packLarge" });
  const dressed = count();
  O.dress(avatar, {});
  check(dressed > bare + 3 && count() === bare, "Helm, Weste und Rucksack sichtbar und wieder ablegbar (" + [bare, dressed] + ")");
  check(Object.keys(O.cleanLooks({ a: { head: "vest", body: "vest", legs: "quatsch" } }).a).join() === "body", "fremde Daten werden geprüft");
}
{ /* Regen: kommt und geht, füllt den Sammler schneller, geht an die Gäste */
  const W = G.World;
  W.raining = false; W.wet = 0; W.weatherTimer = 1; W._tickWeather(2, true);
  check(W.raining && W.weatherTimer >= 60 && W.wet > 0 && W.wet < 1, "Schauer beginnt und zieht weich auf");
  const tank = { type: "collector", plantedAt: Date.now(), x: 0, z: 0 };
  S.structures.push(tank); S.updateLife(60); S.structures.pop();
  check(S.collected(tank) === 2, "Regen füllt den Sammler schneller (" + S.collected(tank) + ")");
  const snap = S.networkState();
  W.raining = false; S.applyNetworkState(JSON.parse(JSON.stringify(snap)));
  check(snap.rain === true && W.raining, "Gäste bekommen das Wetter");
  W.raining = false; W.wet = 0;
}
{ /* Haltungen: zweimal X legt hin, Liegen ist flacher, leiser, ruhiger; Leertaste steht auf */
  const P = G.Player, keys = G.Game.keys, step = () => P.update(1 / 30, { x: 0, z: 0 });
  P.prone = false; P.crouching = false; P._xAt = -9; keys.KeyX = false; keys.Space = false; step();
  const tap = () => { keys.KeyX = true; step(); keys.KeyX = false; step(); };
  const stand = G.EnemySys.sightRange({ id: "local" });
  tap(); check(!P.prone, "einmal X: noch nicht liegend");
  tap(); check(P.prone && P.crouching && G.EnemySys.sightRange({ id: "local" }) < stand * .3, "zweimal X: liegend und schwer zu sehen");
  check(P.stature({ prone: true, crouch: true }) < .4 && G.WeaponSys.spreadFactor(0, true, false, true, true) < G.WeaponSys.spreadFactor(0, true, false, true), "flacheres Ziel, ruhigeres Zielen");
  keys.Space = true; step(); step(); const jumped = P.velY > 0; keys.Space = false; step();
  check(!P.prone && !jumped, "Leertaste: aufstehen ohne Sprung");
}
{ /* Ego-Arme wie bei den anderen Figuren: Kästen in denselben Farben */
  const WS = G.WeaponSys, parts = [];
  WS.models.fists.traverse(o => { if (o.isMesh) parts.push(o); });
  const arms = WS.armMaterials(), me = S.localState();
  check(["hand", "forearm", "upperarm"].every(n => parts.some(m => m.name === n)) && parts.length === 6, "Arme aus Hand, Unter- und Oberarm (" + parts.length + ")");
  me.equip.body = ""; arms.sig = ""; WS.updateArmLook();
  check(arms.fore.color.getHex() === 0xc99870, "Survival: nackte Unterarme wie die Figuren");
  me.equip.body = "jacket"; WS.updateArmLook();
  check(arms.upper.color.getHex() === G.ITEM_DEFS.jacket.color, "Jacke sieht man auch am eigenen Arm");
  me.equip.body = "";
}
{ /* Kompass: Blick nach Norden zeigt N in der Mitte; Ziele mit Richtung und Entfernung */
  const list = G.UISys.compassEntries({ x: 0, z: 0 }, 0, [{ x: 0, z: -100, label: "Z", kind: "mark" }, { x: 0, z: 100, label: "H", kind: "camp" }]);
  const get = l => list.find(e => e.label === l);
  check(get("N") && Math.abs(get("N").off) < .01 && get("Z 100 m") && !get("H 100 m") && !get("S"), "Kompass: Norden und Ziel voraus, hinten nichts");
  const east = G.UISys.compassEntries({ x: 0, z: 0 }, -Math.PI / 2, [{ x: 50, z: 0, label: "Z", kind: "mark" }]);
  check(east.some(e => e.label === "O" && Math.abs(e.off) < .01) && east.some(e => e.label === "Z 50 m" && Math.abs(e.off) < .01), "Kompass: nach Osten gedreht");
}
{ /* Wasser holen: schöpfen, roh krank, abgekocht sauber */
  const id = S._localId(), me = S.localState(), W = G.World, was = W.nearWater, P = G.Player, pos = { x: 5000, y: 0, z: 5000 };
  W.nearWater = () => true;
  me.inventory.fishingRod = 1; P.crouching = false;
  const standing = S.useTarget(id, pos).kind; P.crouching = true;
  const crouched = S.useTarget(id, pos).kind; P.crouching = false; me.inventory.fishingRod = 0;
  check(standing === "fish" && crouched === "scoop" && S.useTarget(id, pos).kind === "scoop", "am Wasser: angeln oder schöpfen");
  for (const k in me.inventory) me.inventory[k] = 0;
  S.scoopWater(id); S.scoopWater(id);
  me.thirst = 40; me.infection = 0;
  S.handleAction(id, "use:riverWater");
  check(me.thirst === 70 && me.infection === 12 && me.inventory.riverWater === 1, "rohes Wasser stillt Durst, macht aber krank");
  const fire = S.nearFire; S.nearFire = () => true;
  S.handleAction(id, "craft:boilWater"); S.nearFire = fire;
  check(me.inventory.water === 1 && !me.inventory.riverWater, "am Feuer abgekocht");
  W.nearWater = was;
}
{ /* Motorenlärm: wer fährt, lockt Infizierte in der Nähe an; parken ist still */
  const near = G.EnemySys.spawn("infected", { x: 3030, z: 3000 }, 7001), far = G.EnemySys.spawn("infected", { x: 3200, z: 3000 }, 7002);
  const car = { x: 3000, z: 3000, speed: 15, driverId: null, disabled: false };
  G.VehicleSys.vehicles.push(car);
  near.alerted = far.alerted = false; S._engineT = 0; S.engineNoise(.1);
  const parked = near.alerted;
  car.driverId = "local"; S._engineT = 0; S.engineNoise(.1);
  check(!parked && near.alerted && !far.alerted, "Motorenlärm lockt Nahe an, Ferne nicht");
  G.VehicleSys.vehicles.pop();
}
{ /* Überlebenszeit: zählt in Tagen, wird gespeichert, beginnt nach dem Tod neu */
  const me = S.localState(), id = S._localId();
  me.alive = 500;
  check(S.daysAlive(me) === 3 && /3 Tage \(8:20/.test(S.survivedText(me)), "Überlebt: Tag 3");
  check(S._sanitizePlayer(JSON.parse(JSON.stringify(S.networkState().players[id]))).alive === 500, "Überlebenszeit wird gespeichert");
  S.onDeath(id, { x: 0, y: 0, z: 0 });
  check(me.alive === 0 && S.daysAlive(me) === 1, "nach dem Tod wieder Tag 1");
}
{ /* Böller: herstellen, werfen, Knall lockt dorthin */
  const id = S._localId(), me = S.localState(), P = G.Player;
  for (const k in me.inventory) me.inventory[k] = 0;
  me.inventory.cloth = 1; me.inventory.scrap = 1;
  S.handleAction(id, "craft:firecracker");
  check(me.inventory.firecracker === 2, "Böller hergestellt");
  G.Game.state.yaw = 0; const at = { x: P.pos.x, z: P.pos.z - 16 };
  const z = G.EnemySys.spawn("infected", { x: at.x + 30, z: at.z }, 8001);
  S.crackers.length = 0; S.handleAction(id, "use:firecracker");
  z.alerted = false; S.tickLures(1); const early = z.alerted; S.tickLures(1);
  check(!early && z.alerted && Math.abs(z.lastSeen.x - at.x) < .1 && me.inventory.firecracker === 1 && !S.crackers.length, "Knall nach 1,5 s lockt zur Wurfstelle");
}
{ /* Infizierte hört man stöhnen; Tiere und Söldner nicht */
  const A = G.AudioSys, was = A.spatial; let heard = 0;
  A.spatial = () => heard++;
  const z = G.EnemySys.spawn("infected", { x: 2000, z: 2000 }, 9001), deer = G.EnemySys.spawn("deer", { x: 2010, z: 2000 }, 9002);
  z.moving = deer.moving = false; z.groanT = .05; deer.groanT = .05;
  G.EnemySys.animate(z, .1); G.EnemySys.animate(deer, .1);
  check(heard === 1 && z.groanT > 4, "Infizierte stöhnen, Tiere nicht");
  A.spatial = was;
  A.groan(true);
}
{ /* Erholung: satt heilt man langsam, am Feuer schneller, hungrig oder blutend gar nicht */
  const id = S._localId(), me = S.localState(), P = G.Player, fire = S.nearFire, pos = { x: 4000, y: 0, z: 4000 };
  const run = seconds => { for (let i = 0; i < seconds * 10; i++) S.recover(id, me, pos, .1); };
  Object.assign(me, { hunger: 90, thirst: 90, bleeding: false, infection: 0, healT: 0 });
  S.nearFire = () => false; P.hp = 50; run(12.5);
  check(P.hp === 54, "satt: ein Punkt je 3 s (" + P.hp + ")");
  S.nearFire = () => true; P.hp = 50; me.healT = 0; run(12.5);
  check(P.hp === 62, "am Feuer dreimal so schnell (" + P.hp + ")");
  P.hp = 50; me.bleeding = true; run(10); me.bleeding = false; me.hunger = 30; run(10);
  check(P.hp === 50, "blutend oder hungrig: keine Erholung");
  S.nearFire = fire; me.hunger = 100; P.hp = 100;
}
{ /* Fernglas: zoomt nur ohne Visier an der Waffe, und dabei wird nicht geschossen */
  const W = G.WeaponSys, me = S.localState(), had = me.inventory.binoculars;
  delete me.inventory.binoculars; W.zooming = false;
  const without = W.binoculars();
  me.inventory.binoculars = 1;
  const bare = !W.def().zoomFov && !W.def().aimFov;
  W.zooming = true;
  check(!without && bare && W.canZoom() && W.zoomFov() === 16 && W.glassing() && !W.canFire(), "Fernglas zoomt, solange kein Schuss fällt");
  W.zooming = false; me.inventory.binoculars = had || 0;
}
{ /* Hupe: nur am Steuer, lockt Infizierte an, nicht im Dauerfeuer */
  const id = S._localId(), V = G.VehicleSys, v = V.vehicles[0], was = V.driving;
  V.driving = null; v.driverId = null;
  const walking = S.honk(id);
  V.driving = v; v.disabled = false; S._honkAt = {};
  const first = S.honk(id), again = S.honk(id);
  check(!walking && first && !again, "Hupe nur am Steuer und mit Pause");
  const night = G.World.nightLevel; G.World.nightLevel = 1; S.updateHeadlights();
  const lit = S._headlight.intensity; G.World.nightLevel = 0; S.updateHeadlights();
  check(lit > 0 && S._headlight.intensity === 0, "Scheinwerfer nur nachts");
  V.driving = was; G.World.nightLevel = night;
}
{ /* Handgranate: trifft nach der Zündzeit alles im Umkreis, auch den Werfer */
  const id = S._localId(), me = S.localState(), P = G.Player, E = G.EnemySys;
  P.pos.set(500, G.World.heightAt(500, 500), 500); P.hp = 100; G.Game.state.yaw = 0; G.Game.state.dead = false;
  E.clear ? E.clear() : E.enemies.slice().forEach(e => e.state = "dying");
  S.crackers.length = 0; me.inventory.grenade = 1;
  S.handleAction(id, "use:grenade");
  const c = S.crackers[0];
  check(c && c.blast && !me.inventory.grenade, "Granate geworfen");
  c.x = P.pos.x + 20; c.z = P.pos.z;                       // freies Ziel, unabhängig vom Gelände vor dem Werfer
  const near = E.spawn("infected", { x: c.x + 1, z: c.z }), far = E.spawn("infected", { x: c.x + 30, z: c.z }), hp = far.hp;
  S.tickLures(1); const early = near.state === "alive";
  S.tickLures(1.1);
  check(early && near.state !== "alive" && far.hp === hp && P.hp === 100, "Explosion erst nach 2 s, nur im Umkreis");
  S.explode({ x: P.pos.x, z: P.pos.z, blast: { radius: 7, dmg: 160 }, by: id });
  check(P.hp < 100, "auch der Werfer wird verletzt (" + P.hp + ")");
  P.hp = 100;
}
{ /* Nachtsichtgerät: Lampen-Taste schaltet es, Absetzen beendet es */
  const W = G.WeaponSys, me = S.localState(), head = me.equip.head;
  me.equip.head = "nightVision";
  const on = W.toggleTorch(), off = W.toggleTorch(); W.toggleTorch();
  check(on === true && off === false && W.nightVision, "Lampen-Taste schaltet die Nachtsicht");
  me.equip.head = head; W.update(.05);
  check(!W.nightVision, "ohne Gerät keine Nachtsicht");
}
{ /* ohne Survival bleiben Flutlicht und Scheinwerfer aus der Szene */
  S.updateLamp();
  const on = !!(S._lampLight.parent && S._headlight.parent), enabled = S.enabled;
  S.enabled = () => false; S.updateLamp();
  check(on && !S._lampLight.parent && !S._headlight.parent && !S._headTarget.parent, "Survival-Lichter nur auf Survival-Karten");
  S.enabled = enabled; S.updateLamp();
}
{ /* Besitzerschlüssel beim Gast und eigener Nachlass */
  const N = G.NetSys, old = { active: N.active, isHost: N.isHost, peerId: N.peerId }, players = S.players, structures = S.structures;
  Object.assign(N, { active: true, isHost: false, peerId: "gast1" });
  S.players = { gast1: S._sanitizePlayer(Object.assign(S._newPlayer(), { ownerKey: "gabc" })) };
  S.structures = [{ type: "bed", owner: "host", x: 1, z: 1 }, { type: "bed", owner: "gabc", x: 2, z: 2 }];
  check(S.bedOf("gast1") && S.bedOf("gast1").x === 2, "Gast: eigenes Bett statt dem des Wirts");
  S.syncBags([{ id: "bag-a", x: 3, z: 3, items: { wood: 1 }, owner: "host" }, { id: "bag-b", x: 4, z: 4, items: { wood: 1 }, owner: "gabc" }]);
  check(S.graveOf("gast1") && S.graveOf("gast1").x === 4 && S.bagState()[1].owner === "gabc", "Gast: eigener Nachlass");
  check(S.graveOf("gast1").ttl === 1800, "Nachlass bleibt 30 Minuten");
  S.syncBags([]); Object.assign(N, old); S.players = players; S.structures = structures;
}
{ /* geworfenes Geschoss fliegt sichtbar und verschwindet mit dem Knall */
  const F = G.Effects; F.reset();
  S.throwLure(S._localId(), 7, { radius: 7, dmg: 1 });
  const n = F.throws.length, m = n && F.throws[0].mesh;
  F.updateThrows(.3); const mid = m && m.position.y > F.throws[0].from.y;
  F.updateThrows(2);
  check(n === 1 && mid && F.throws.length === 0, "Wurf ist als Flugbahn zu sehen");
  S.crackers.length = 0;
  F.reset(); S.showThrow([0, 1, 0], [2, 0, 0], 1, true, true); F.updateThrows(1.1);
  check(F.particles.length === 64 && !F.throws.length, "Gast sieht die Explosionswolke");
  F.reset();
}
{ /* Schnellwurf: Granate vor Knaller */
  const inv = S.localState().inventory, lure = Object.keys(G.ITEM_DEFS).find(k => G.ITEM_DEFS[k].lure);
  inv.grenade = 0; inv[lure] = 1; const first = S.throwable();
  inv.grenade = 1; const best = S.throwable();
  S.crackers.length = 0; G.Game.state.dead = false; S.quickThrow();
  check(first === lure && best === "grenade" && inv.grenade === 0 && S.crackers.length === 1 && S.throwable() === lure, "Schnellwurf nimmt zuerst die Granate");
  inv[lure] = 0; S.crackers.length = 0;
}
{ /* Holzbauten mit Metall verstärken */
  const st = S.localState(), P = G.Player, before = S.structures.slice();
  const flat = { id: "v1", type: "housewall", x: P.pos.x + 1, y: P.pos.y, z: P.pos.z, yaw: 0, hp: 100, owner: "host" };
  S.structures.length = 0; S._syncStructures([flat]);
  const piece = S.structures[0];
  st.inventory.scrap = 0; const poor = S.repairStructure("local");
  S._ensurePlayer("local").inventory.scrap = 4; const msg = S.repairStructure(G.NetSys.active ? G.NetSys.peerId : "local");
  S.damageStructure(piece, 50); const hpMetal = piece.hp;
  const data = JSON.parse(JSON.stringify([{ ...flat, hp: hpMetal, metal: true }]));
  S.structures.length = 0; S._syncStructures(data);
  check(poor.startsWith("!") && /verstärkt/.test(msg) && piece.metal && hpMetal > 89 && S.structures[0].metal === true,
    "Verstärkte Wand hält mehr aus und bleibt nach dem Laden verstärkt (" + msg + ", " + hpMetal + ")");
  S.structures.length = 0; S.structures.push(...before);
}
{ /* Kartoffeln: pflanzen, ernten, backen */
  const st = S._ensurePlayer(G.NetSys.active ? G.NetSys.peerId : "local"), id = G.NetSys.active ? G.NetSys.peerId : "local";
  const before = S.structures.slice(); S.structures.length = 0;
  S._syncStructures([{ id: "p1", type: "plot", x: G.Player.pos.x, y: G.Player.pos.y, z: G.Player.pos.z, yaw: 0, hp: 100, owner: "host" }]);
  const plot = S.structures[0]; st.inventory.seeds = 0; st.inventory.potato = 1;
  const planted = S.usePlot(id, plot); plot.plantedAt = Date.now() - 1e8; const got = S.usePlot(id, plot);
  check(/Kartoffel gepflanzt/.test(planted) && /Kartoffeln \+3/.test(got) && st.inventory.potato === 3, "Kartoffel pflanzen und ernten (" + planted + " / " + got + ")");
  plot.plantedAt = 0; S.usePlot(id, plot);
  S.structures.length = 0; S._syncStructures(JSON.parse(JSON.stringify([{ id: "p1", type: "plot", x: 0, y: 0, z: 0, yaw: 0, hp: 100, veg: "potato", plantedAt: Date.now() }])));
  check(S.structures[0].veg === "potato", "Art der Aussaat bleibt nach dem Laden erhalten");
  S.structures.length = 0; S.structures.push(...before);
}
{ /* Leuchtsignal: drei Wellen, dann Beute */
  const id = S._localId(), st = S._ensurePlayer(id), P = G.Player, W = G.World, E = G.EnemySys;
  const at = P.pos.clone(); let x = 300, z = 300; while (W.inSafeZone(x, z)) x += 40;
  P.pos.set(x, W.heightAt(x, z), z); G.Game.state.dead = false; S.beacon = null; E.enemies.length = 0; const bags = S.bags.length;
  st.inventory.beacon = 2; S.useItem(id, st, "beacon"); const again = S.useItem(id, st, "beacon");
  let waves = 0, spawned = 0;
  for (let i = 0; i < 60 && S.beacon; i++) {
    S.updateBeacon(5);
    if (S.beacon && S.beacon.wave > waves) { waves = S.beacon.wave; spawned = S.beacon.spawned.length; }
    if (S.beacon) for (const e of S.beacon.spawned) e.hp = 0;
  }
  check(st.inventory.beacon === 1 && again.startsWith("!") && waves === 3 && spawned === 15 && !S.beacon && S.bags.length === bags + 1,
    "Leuchtsignal: drei Wellen, dann liegt Beute da (" + waves + " Wellen, " + spawned + " Gegner)");
  S.useItem(id, st, "beacon"); P.pos.set(x + 200, P.pos.y, z); S.updateBeacon(1);
  check(!S.beacon && S.bags.length === bags + 1, "Wer wegläuft, bekommt nichts");
  P.pos.copy(at); E.enemies.length = 0;
}
done("ITEMS");
