/* Durchspielen ab leeren Händen: nur echte Spielaktionen (hinstellen, sammeln, abbauen,
   herstellen, bauen, jagen, handeln). Findet Sackgassen, die gesetzte Inventare verstecken. */
"use strict";
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Neuling");
const { SurvivalSys: S, World, Player, EnemySys: E, ITEM_DEFS, RECIPES, ORDERS, Game } = G;
G.Main.selectMap("openworld"); Game.state.started = true; Game.state.dead = false;
const me = () => S.localState(), have = k => me().inventory[k] || 0;
const go = (x, z, y) => Player.pos.set(x, y === undefined ? World.heightAt(x, z) : y, z);
const restore = keep => { for (const k in me().inventory) me().inventory[k] = 0; Object.assign(me().inventory, keep); };
const act = a => { S._harvestAt = {}; return S.requestAction(a); };

check(Object.values(me().inventory).every(n => !n) && !me().equip.backpack, "Start mit leeren Händen");

/* Sammeln: alle Funde der gewünschten Art abklappern */
function loot(kind, want) {
  for (let round = 0; round < 4 && have(kind) < want; round++) {
    for (const l of S.loot) {
      if (have(kind) >= want) break;
      if (!l.active || l.kind !== kind) continue;
      go(l.x, l.z, l.y); act("loot");
    }
    for (const l of S.loot) if (l.kind === kind && !l.active) l.active = true;     // Zeit vergeht: es liegt wieder etwas da
  }
  return have(kind) >= want;
}
function harvest(nodeKind, item, want) {
  for (const n of S.nodes.filter(n => n.kind === nodeKind)) {
    if (have(item) >= want) break;
    go(n.x - 1.6, n.z);
    for (let i = 0; i < 8 && have(item) < want && !(n.respawn > 0); i++) if (!act("harvest:" + n.id)) break;
  }
  return have(item) >= want;
}

check(loot("cloth", 4) && act("craft:packSmall") && act("equip:packSmall"), "Rucksack aus gefundenem Stoff");
check(harvest("tree", "wood", 8), "Holz mit bloßen Händen (" + have("wood") + ")");
check(loot("scrap", 5), "Metall in Gebäuden (" + have("scrap") + ")");
check(act("craft:axe") && act("craft:pickaxe"), "Axt und Spitzhacke");
check(harvest("tree", "wood", 8) && harvest("rock", "stone", 4), "Holz und Stein mit Werkzeug innerhalb der Traglast");

/* Lager bauen: eine freie ebene Stelle */
let spot = null;
for (const m of [26, 20, 14]) for (let r = 60; r < 340 && !spot; r += 8) for (let a = 0; a < 6.3 && !spot; a += .4) {
  const x = Math.round(Math.cos(a) * r / 4) * 4, z = Math.round(Math.sin(a) * r / 4) * 4;
  if (!World.inSafeZone(x, z) && Math.abs(World.heightAt(x, z) - World.heightAt(x, z + 4)) < .05
      && !World.colliders.some(c => x + m > c.minX && x - m < c.maxX && z + m > c.minZ && z - m < c.maxZ)
      && [[0, 16], [16, 0], [16, 16], [-20, 12], [-14, 0], [12, 0]].every(([dx, dz]) => Math.abs(World.heightAt(x, z) - World.heightAt(x + dx, z + dz)) < .6)) spot = { x, z };
}
const home = (dx, dz, yaw) => { go(spot.x + dx, spot.z + dz); Game.state.yaw = yaw; };
loot("scrap", 2); harvest("tree", "wood", 6); home(0, 0, 0);
check(act("buildStation"), "Werkbank (" + have("wood") + " Holz, " + have("scrap") + " Metall)");
harvest("tree", "wood", 3); harvest("rock", "stone", 2); home(0, 0, Math.PI);
check(act("build:campfire"), "Lagerfeuer");
harvest("tree", "wood", 4); harvest("rock", "stone", 2); home(12, 0, 0);
check(act("build:foundation"), "Fundament");

/* Volle Traglast: ein Stapel wird teilweise genommen, der Rest bleibt (auch nach Abgleich) */
{
  const pile = S.loot.find(l => l.active && l.amount >= 3);
  const saved = Object.assign({}, me().inventory), size = pile.amount, w = ITEM_DEFS[pile.kind].weight;
  for (const k in me().inventory) me().inventory[k] = 0;
  let fill = 0; while (S.canCarry(me().inventory, pile.kind, fill + 1, me())) fill++;
  me().inventory[pile.kind] = fill - 1;
  go(pile.x, pile.z, pile.y);
  const near = S.loot.filter(l => l.active && Math.hypot(l.x - pile.x, l.z - pile.z) < 2.2);
  near.forEach(l => { if (l !== pile) l.active = false; });
  check(act("loot") && me().inventory[pile.kind] === fill && pile.active && pile.amount === size - 1, "Teilaufheben bei voller Traglast (" + w + " kg je Stück)");
  const snap = JSON.parse(JSON.stringify(S.networkState()));
  pile.amount = size; S.applyNetworkState(snap);
  check(pile.amount === size - 1, "Rest bleibt nach Abgleich erhalten");
  for (const k in me().inventory) me().inventory[k] = 0;
  go(pile.x, pile.z, pile.y); act("loot");
  check(!pile.active && pile.amount === size, "Rest aufgehoben, wächst später voll nach");
  restore(saved);
  near.forEach(l => { if (l !== pile) l.active = true; });
}

/* Versorgungsabwurf */
{
  let sent = 0; const bc = S._broadcastState; S._broadcastState = function () { sent++; return bc.apply(this, arguments); };
  go(0, 0); S._airTimer = .1; S.updateAirdrop(.2); S._broadcastState = bc;
  check(sent === 1, "Abwurf wird an die Gäste verschickt");
  const air = S.bags.find(b => b.id.startsWith("air-"));
  check(air && !World.inSafeZone(air.x, air.z) && !World.colliders.some(c => air.x > c.minX && air.x < c.maxX && air.z > c.minZ && air.z < c.maxZ && c.maxY > air.y + .25 && c.minY < air.y + 1.2), "Abwurf auf begehbarer Stelle");
  check(air && air.items.ammo_rifle === 30 && ["w_rifle", "w_sniper", "w_smg", "w_dmr", "w_lmg", "vest", "packLarge"].some(k => air.items[k]), "… mit seltener Ausrüstung");
  S.airdrop(); check(S.bags.filter(b => b.id.startsWith("air-")).length === 1, "Immer nur eine Kiste");
  const snap = JSON.parse(JSON.stringify(S.networkState()));
  S._removeBag(S.bags.find(b => b.id.startsWith("air-"))); S.applyNetworkState(snap);
  check(S.bags.some(b => b.id.startsWith("air-") && b.group.children.length === 4), "Gast sieht Kiste und Rauch");
  const box = S.bags.find(b => b.id.startsWith("air-")), had = have("medkit");
  go(box.x, box.z); check(act("loot") && have("medkit") > had, "Kiste plündern");
  S.bags.slice().filter(b => b.id.startsWith("air-")).forEach(b => S._removeBag(b));
  for (const k in me().inventory) if (["medkit", "antibiotics", "cannedFood", "water", "ammo_rifle", "ammo_heavy", "w_rifle", "w_sniper", "w_smg", "vest"].includes(k)) me().inventory[k] = 0;
}

/* Basis: Falle, Sammler, Reparatur, Angriff */
{
  const keep = Object.assign({}, me().inventory);
  for (const k in me().inventory) me().inventory[k] = 0;
  Object.assign(me().inventory, { wood: 12, scrap: 2, cloth: 2 });
  home(-6, 10, 0); check(act("build:spikes"), "Stachelfalle gebaut");
  const trap = S.structures.find(s => s.type === "spikes");
  check(!World.colliders.includes(trap.collider), "Falle ist begehbar");
  const z = E.spawn("infected", { x: trap.x, z: trap.z }), hp = z.hp;
  S.updateTraps(.1); check(z.hp < hp && trap.hp < 100, "Falle verletzt und nutzt sich ab");
  S.updateTraps(.1); check(z.hp === hp - 25, "… nicht in jedem Bild erneut");
  home(-14, 10, 0); check(act("build:collector"), "Regensammler gebaut");
  const tank = S.structures.find(s => s.type === "collector");
  go(tank.x + 1.2, tank.z); check(!act("loot") && !have("water"), "Anfangs leer");
  tank.plantedAt -= 200000; check(act("loot") && have("water") === 2, "Nach 200 s zwei Rationen");
  tank.hp = 40; act("vehicleRepair"); check(tank.hp === 75 && have("wood") === 3, "Reparatur kostet 1 Holz");
  const snap = JSON.parse(JSON.stringify(S.networkState()));
  S._removeStructure(tank); S.structures.splice(S.structures.indexOf(tank), 1); S.applyNetworkState(snap);
  const again = S.structures.find(s => s.id === tank.id), t2 = S.structures.find(s => s.type === "spikes");
  check(again && again.hp === 75 && again.plantedAt === tank.plantedAt && t2 && !World.colliders.includes(t2.collider), "Neue Bauten überstehen den Abgleich");
  /* Infizierter vor dem Sammler, Ziel dahinter */
  const zz = E.spawn("infected", { x: again.x - 1.3, z: again.z });
  const before = again.hp;
  check(S.zombieStructure(zz, { x: again.x + 5, z: again.z }, .1) && again.hp < before, "Infizierte schlagen Bauten ein");
  zz.structCd = 0; check(!S.zombieStructure(zz, { x: again.x - 8, z: again.z }, .1), "… nur was im Weg steht");
  E.reset();
  /* Dicht beieinander: F trifft immer das Naheliegende */
  for (const s of S.structures.slice()) if (s.type === "spikes" || s.type === "collector") { S._removeStructure(s); S.structures.splice(S.structures.indexOf(s), 1); }
  Object.assign(me().inventory, { wood: 8, cloth: 2, water: 0, seeds: 1, fishingRod: 1 });
  home(-20, 12, 0); check(act("build:collector"), "Sammler für die Enge");
  const c = S.structures.find(s => s.type === "collector");
  go(c.x + 5, c.z); Game.state.yaw = Math.PI / 2; check(act("build:plot"), "Beet daneben");
  const pl = S.structures.filter(s => s.type === "plot").pop(); c.plantedAt -= 100000;
  for (const l of S.loot) if (Math.hypot(l.x - pl.x, l.z - pl.z) < 4) l.active = false;
  go(pl.x, pl.z + .3); act("loot"); check(pl.plantedAt > 0 && !have("water"), "Am Beet pflanzt F, obwohl der Sammler nah ist");
  go(c.x - .8, c.z); act("loot"); check(have("water") === 1, "Am Sammler schöpft F");
  c.plantedAt = Date.now(); S.dropBag(c.x - .8, c.z, { herbs: 1 }); const h = have("herbs");
  act("loot"); check(have("herbs") === h + 1, "Beutesack geht vor leerem Sammler");
  restore(keep); me().inventory.fishingRod = 0;
}

/* Infizierte brechen wirklich in eine geschlossene Hütte ein (nur normales Spiel-Update) */
{
  const keep = Object.assign({}, me().inventory);
  Object.assign(me().inventory, { wood: 16 });
  const cx = spot.x + 16, cz = spot.z + 16;
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) { go(cx, cz); Game.state.yaw = yaw; act("build:housewall"); }
  const walls = S.structures.filter(s => s.type === "housewall");
  check(walls.length === 4, "Vier Wände um den Spieler (" + walls.length + ")");
  go(cx, cz); E.reset(); const targets = E.targetCount; E.targetCount = () => 0;
  const z = E.spawn("infected", { x: cx + 9, z: cz }); z.alerted = true; z.lastSeen = { x: cx, z: cz };
  const hp = () => walls.reduce((a, w) => a + (S.structures.includes(w) ? w.hp : 0), 0), before = hp();
  for (let i = 0; i < 1200 && hp() === before; i++) E.update(.05, Player.pos);
  check(hp() < before, "Infizierter schlägt von selbst auf die Wand ein (" + before + " → " + Math.round(hp()) + ")");
  E.targetCount = targets; E.reset();
  for (const w of walls) if (S.structures.includes(w)) { S._removeStructure(w); S.structures.splice(S.structures.indexOf(w), 1); }
  restore(keep);
}

/* Bogen und Angeln */
{
  const keep = Object.assign({}, me().inventory), W = G.WeaponSys;
  for (const k in me().inventory) me().inventory[k] = 0;
  Object.assign(me().inventory, { wood: 9, cloth: 3, scrap: 1 });
  check(act("craft:w_bow") && act("craft:ammo_arrow") && act("craft:fishingRod") && have("ammo_arrow") === 6, "Bogen, Pfeile und Angel herstellen");
  W.reset(); W.syncSurvival(); W.switchTo("bow"); W.switchAnim = 0;
  go(0, 0); W.startReload(); for (let i = 0; i < 100 && W.reloading; i++) W.update(.05, Player.pos, 0);
  W.cooldown = 0; W.switchAnim = 0;
  const heard = []; const hear = E.hear; E.hear = (p, r) => heard.push(r);
  check(W.current === "bow" && W.fire() !== false && have("ammo_arrow") === 5 && heard.length === 1 && heard[0] <= 8, "Bogen verschießt einen Pfeil und bleibt leise (" + heard + " m)");
  E.hear = hear;
  check(W.ownedList().includes("bow"), "Bogen ist wählbar");

  check(World.waterRects.length > 0, "Wasserflächen bekannt");
  let bank = null;
  for (const r of World.waterRects) for (let d = 1; d <= 3 && !bank; d += 1) for (const [x, z] of [[r.x + r.w / 2 + d, r.z], [r.x - r.w / 2 - d, r.z], [r.x, r.z + r.d / 2 + d], [r.x, r.z - r.d / 2 - d]]) {
    const y = World.heightAt(x, z);
    if (!bank && Math.abs(x) < World.HALF - 8 && Math.abs(z) < World.HALF - 8 && y > -1 && !World.colliders.some(c => x > c.minX - .4 && x < c.maxX + .4 && z > c.minZ - .4 && z < c.maxZ + .4 && c.maxY > y + .3 && c.minY < y + 1.5)) bank = { x, z };
  }
  check(bank, "Angelplatz am Ufer erreichbar");
  go(bank.x, bank.z);
  const near = S.loot.filter(l => l.active && Math.hypot(l.x - bank.x, l.z - bank.z) < 2); near.forEach(l => { l.active = false; });
  const rnd = Math.random; Math.random = () => .5;
  act("loot"); check(!have("rawFish") && S._casts[S._localId()], "Erst auswerfen");
  act("loot"); check(!have("rawFish"), "Zu früh: noch nichts");
  S._casts[S._localId()].at -= 20000; act("loot"); Math.random = rnd;
  check(have("rawFish") === 1, "Fisch gefangen");
  near.forEach(l => { l.active = true; });
  restore(keep); me().inventory.ammo_arrow = me().inventory.w_bow = me().inventory.fishingRod = me().inventory.rawFish = 0; W.reset();
}

/* Aufträge: am Händlerstand annehmen und abgeben */
const trader = World.traders[0];
const atTrader = () => { go(trader.x, trader.z + 1.5); Game.state.yaw = 0; };
function order(kind, gather) {
  atTrader(); if (!me().quest) act("quest");
  const o = ORDERS[me().quest.index];
  if (o.kind !== kind) return check(false, "Auftrag " + kind + " erwartet, bekam " + o.kind);
  gather(o.required);
  atTrader(); const before = have("token");
  check(act("quest") && have("token") === before + o.tokens, "Auftrag erfüllt: " + o.required + " × " + ITEM_DEFS[kind].name + " (hatte " + have(kind) + " übrig)");
}
/* nicht Gebrauchtes beim Händler loswerden, damit Platz bleibt */
function sellAll(kind) { atTrader(); for (let i = 0; i < 30 && have(kind); i++) if (!act("sell:" + kind)) break; }

order("herbs", n => loot("herbs", n));
order("wood", n => harvest("tree", "wood", n));
function hunt(want, item) {
  for (let i = 0; i < 12 && have(item) < want; i++) {
    home(20, 20, 0);
    const deer = E.spawn("deer", { x: spot.x + 24, z: spot.z + 20 });
    E.applyHit(deer, 999, deer.group.position.clone(), false);
    const bag = S.bags[S.bags.length - 1];
    go(bag.x, bag.z); act("loot");
  }
  return have(item) >= want;
}
order("hide", n => hunt(n, "hide"));
sellAll("wood"); sellAll("rawMeat"); sellAll("scrap"); sellAll("hide");
order("stone", n => harvest("rock", "stone", n));
order("cookedMeat", n => { hunt(n, "rawMeat"); home(0, 0, Math.PI); while (have("cookedMeat") < n && act("craft:cookedMeat")) {} });
sellAll("stone"); sellAll("rawMeat"); sellAll("hide");
order("scrap", n => { if (!loot("scrap", n)) harvest("rock", "scrap", n); });

/* Anbau: Saatgut finden oder kaufen, Beete bestellen, ernten */
atTrader(); if (!have("seeds")) check(act("buy:seeds"), "Saatgut kaufen (" + have("token") + " Marken)");
order("carrot", n => {
  harvest("tree", "wood", 6);
  const plots = [];
  for (const dx of [-6, -10, -14]) { home(dx, 0, 0); if (act("build:plot")) plots.push(S.structures[S.structures.length - 1]); }
  check(plots.length === 3, "Drei Beete");
  for (let round = 0; round < 6 && have("carrot") < n; round++) {
    for (const p of plots) { go(p.x + 1, p.z); act("loot"); }
    for (const p of plots) if (p.plantedAt) p.plantedAt -= 200000;                // Wachstumszeit verstreicht
    S.updateLife(.1);
    for (const p of plots) { go(p.x + 1, p.z); act("loot"); }
  }
});
check(me().orders === ORDERS.length, "Alle " + ORDERS.length + " Aufträge erfüllbar");

/* Statisch: jede Zutat ist beschaffbar und tragbar */
const found = new Set(S.loot.map(l => l.kind));
["wood", "stone", "scrap", "rawMeat", "hide", "carrot", "rawFish", "riverWater"].forEach(k => found.add(k));
Object.keys(G.TRADE_BUY).forEach(k => found.add(k));
for (let changed = true; changed;) {
  changed = false;
  for (const r of RECIPES) if (Object.keys(r.needs).every(k => found.has(k))) for (const k in r.gives) if (!found.has(k)) { found.add(k); changed = true; }
}
const empty = { equip: {}, skills: {} };
const fits = needs => Object.entries(needs).reduce((w, [k, n]) => w + n * ITEM_DEFS[k].weight, 0) <= S.limits(empty).weight - 4;
for (const r of RECIPES) check(Object.keys(r.needs).every(k => found.has(k)) && fits(r.needs), "Rezept " + r.id + " ist erreichbar und tragbar");
for (const [id, def] of Object.entries(G.SURVIVAL_STRUCTURE_DEFS)) if (def.cost)
  check(Object.keys(def.cost).every(k => found.has(k)) && fits(def.cost), "Bauteil " + id + " ist erreichbar und tragbar");
/* Auto, Kiste und beschädigte Wand nebeneinander: alles bleibt bedienbar */
{
  const car = G.VehicleSys.vehicles[0], px = car.x + 2, pz = car.z;
  go(px, pz);
  const wall = { id: "t-wall", type: "wall", x: px, y: Player.pos.y, z: pz + 1.5, yaw: 0, hp: 40, storage: {}, owner: "host" };
  S._createStructureModel(wall);
  const chest = Object.assign({}, wall, { id: "t-chest", type: "storage", z: pz - 1.5, hp: 100 });
  S.structures.push(wall, chest);
  const rows = [], orig = G.InvUI._row;
  G.InvUI._row = (list, label) => rows.push(label);
  G.InvUI.open = true; G.InvUI.render ? G.InvUI.render() : G.InvUI.refresh();
  G.InvUI._row = orig; G.InvUI.open = false;
  check(rows.some(r => /Lagerkiste|Kiste/.test(r) && !/Holz|—/.test(r)) && rows.some(r => /Fahrzeug/.test(r)) && rows.some(r => /beschädigt/.test(r)),
    "Inventar zeigt Kiste, Fahrzeug und Reparatur zugleich (" + rows.filter(r => /▣|✚/.test(r)).join(" | ") + ")");
  restore({ wood: 2, scrap: 4 }); car.hp = car.maxHp - 50;
  S.requestAction("repair");
  check(wall.hp === 75 && have("wood") === 1 && car.hp === car.maxHp - 50, "Reparieren trifft die Wand, nicht das Auto (" + wall.hp + ")");
  S.requestAction("vehicleRepair");
  check(car.hp === car.maxHp && wall.hp === 75, "Fahrzeugreparatur trifft das Auto");
  S.structures.splice(S.structures.indexOf(wall), 2);
}
/* Gast-Profil: Stand und Besitz überleben Neuladen beim Host und eine neue Netz-ID */
{
  const N = G.NetSys, key = "abcdefgh12345678abcdefgh";
  N.active = true; N.isHost = true; N.matchMode = "coop"; N.peerId = "host"; N._guests = [{ pid: "g1" }];
  S.bindGuest("g1", key);
  const p = S._ensurePlayer("g1"); p.inventory.wood = 7; p.xp = 40;
  const owner = S._ownerKey("g1");
  S._savePersistentState();
  N.active = false; S.reset(); N.active = true;
  N._guests = [{ pid: "g2" }]; S.bindGuest("g2", key);
  const back = S._ensurePlayer("g2");
  check(back.inventory.wood === 7 && back.xp === 40 && S._ownerKey("g2") === owner, "Gast erhält Inventar, XP und Besitz zurück (" + back.inventory.wood + ")");
  N._guests = [{ pid: "g2" }, { pid: "g3" }]; S.bindGuest("g3", key);
  check(!S._ensurePlayer("g3").inventory.wood, "Zweiter Tab bekommt nicht denselben Stand");
  check(!JSON.stringify(S.networkState("g2")).includes(key), "Kennung steht in keinem Netz-Zustand");
  N.active = false; N._guests = []; N.isHost = false;
}
/* Speicherstände beim Hosten und Beitreten */
{
  const N = G.NetSys, W = G.World;
  N.active = false; N.isHost = false; N._guests = []; N.init();
  G.Main.selectMap("openworld"); const own = W.generationSeed;
  restore({ wood: 3 }); S._savePersistentState();
  const host = mode => { N.isHost = true; N.connected = true; N.peerId = N.hostId = "host"; N.startSession(mode); };
  host("coop"); check(W.generationSeed === own && have("wood") === 3, "Koop hostet die eigene Welt");
  me().inventory.wood = 9; N.endSession();
  check(W.generationSeed === own && have("wood") === 9, "Nach dem Koop bleibt alles, auch Ungespeichertes (" + have("wood") + ")");
  host("coop"); check(W.generationSeed === own && have("wood") === 9, "Zweites Hosten: dieselbe Welt"); N.endSession();
  host("ffa"); check(W.generationSeed !== own, "Deathmatch nimmt eine frische Welt"); me().inventory.wood = 1; N.endSession();
  check(W.generationSeed === own && have("wood") === 9, "Deathmatch ändert den Speicherstand nicht");
  N.active = true; N.isHost = false; N.peerId = "gast";
  G.Main.selectMap("openworld", 4242); me().inventory.wood = 77; N.endSession();
  check(W.generationSeed === own && have("wood") === 9, "Gast hat danach wieder die eigene Welt (" + W.generationSeed + ")");
  /* Profil nach Weltwechsel neu anlegen */
  const key = "zyxwvuts87654321zyxwvuts";
  N.active = true; N.isHost = true; N._guests = [{ pid: "g9" }];
  S.bindGuest("g9", key); S.profiles = {}; S.bindGuest("g9", key);
  check(!!S.profiles[key], "Gast wird auch nach Weltwechsel gespeichert");
  N.active = false; N.isHost = false; N._guests = [];
}
/* Speicherfallen: Fahrer, Deathmatch, unlesbarer Stand */
{
  const N = G.NetSys, V = G.VehicleSys;
  N.active = false; G.Main.selectMap("openworld");
  V.vehicles[0].driverId = "weg123"; V.vehicles[0].speed = 9; S._savePersistentState();
  G.Main.selectMap("openworld");
  check(V.vehicles[0].driverId === null && V.vehicles[0].speed === 0, "Geladenes Fahrzeug ist frei");
  restore({ wood: 4 }); S._savePersistentState();
  N.active = true; N.isHost = true; N.matchMode = "ffa"; me().inventory.wood = 8; S._savePersistentState();
  N.active = false; G.Main.selectMap("openworld");
  check(have("wood") === 4, "Deathmatch speichert nicht");
  const bytes = G.localStorageGet(S._storageKey());
  G.localStorageSet(S._storageKey(), "{kaputt"); G.Main.selectMap("openworld"); S._savePersistentState();
  check(G.localStorageGet(S._storageKey()) === "{kaputt", "Unlesbarer Stand wird nicht überschrieben");
  G.localStorageSet(S._storageKey(), bytes); G.Main.selectMap("openworld");
  check(have("wood") === 4, "Lesbarer Stand lädt wieder");
}
/* Gezielt umladen */
{
  const V = G.VehicleSys;
  G.Main.selectMap("openworld"); const car = V.vehicles[0];
  go(car.x + 2, car.z);
  const chest = { id: "t-box", type: "storage", x: car.x + 2, y: Player.pos.y, z: car.z + 1.5, yaw: 0, hp: 100, storage: {}, owner: "host" };
  S._createStructureModel(chest); S.structures.push(chest);
  restore({ wood: 25, stone: 3 });
  S.requestAction("chestPut:stone:one");
  check(chest.storage.stone === 1 && have("stone") === 2 && have("wood") === 25, "Genau der gewählte Gegenstand, eins davon");
  S.requestAction("chestPut:wood:all");
  check(chest.storage.wood === 25 && !have("wood"), "Alles Holz eingelagert");
  S.requestAction("chestTake:wood:stack");
  check(have("wood") === S.STACK_SIZE && chest.storage.wood === 25 - S.STACK_SIZE, "Ein Stapel entnommen");
  S.requestAction("vehiclePut:wood:all");
  check(!have("wood") && car.cargo.wood === S.STACK_SIZE, "Ins Fahrzeug geladen");
  S.requestAction("vehicleTake:wood:one");
  check(have("wood") === 1 && car.cargo.wood === S.STACK_SIZE - 1, "Aus dem Fahrzeug entnommen");
  check(!S.requestAction("chestPut:__proto__:all") && !S.requestAction("chestTake:gold:all"), "Unbekanntes wird abgelehnt");
  S.structures.splice(S.structures.indexOf(chest), 1);
}
done("PROGRESS");
