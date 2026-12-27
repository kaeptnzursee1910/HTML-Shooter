"use strict";

/* Gegenstände und Rezepte der Survival-Karten. cat: res (Rohstoff), food, med, ammo, weapon, gear (Kleidung).
   equip = Ausrüstungsplatz · armor = Anteil, um den Schaden sinkt · slots/kg = zusätzliche Tragfähigkeit. */
const ITEM_DEFS = {
  // Rohstoffe (die ersten Kennungen stammen aus Speicherstand v1 und bleiben gleich)
  sample:     { name: "Erregerprobe", cat: "res", weight: .4, color: 0x9a6ad0, stack: 1 },
  logbook:    { name: "Einsatztagebuch", cat: "res", weight: .3, color: 0xb08a58, stack: 1 },
  token:      { name: "Marken", cat: "res", weight: .01, color: 0xf2c14e, stack: 500 },
  wood:       { name: "Holz", cat: "res", weight: 2, color: 0x9a6b3f },
  scrap:      { name: "Metallteile", cat: "res", weight: 2.5, color: 0x9da7a8 },
  cloth:      { name: "Stoff", cat: "res", weight: .5, color: 0xc3bca5 },
  berries:    { name: "Beeren", cat: "food", weight: .25, color: 0x8e3545, food: 32 },
  water:      { name: "Trinkwasser", cat: "food", weight: 1.5, color: 0x4ca9c4, drink: 40 },
  herbs:      { name: "Heilkräuter", cat: "res", weight: .3, color: 0x79a85b },
  cannedFood: { name: "Dosenproviant", cat: "food", weight: 1.2, color: 0xb98945, food: 48 },
  fuelCan:    { name: "Treibstoffkanister", cat: "res", weight: 5, color: 0xd17a38 },
  emptyCan:   { name: "Leerer Kanister", cat: "res", weight: 1, color: 0x8d8f86 },
  stone:      { name: "Stein", cat: "res", weight: 2, color: 0x8c8c86 },
  seeds:      { name: "Saatgut", cat: "res", weight: .1, color: 0xd9c27a },
  hide:       { name: "Fell", cat: "res", weight: 1, color: 0x8a6a4a },

  rawMeat:    { name: "Rohes Fleisch", cat: "food", weight: .8, color: 0xb4545a, food: 14, sick: true },
  cookedMeat: { name: "Gebratenes Fleisch", cat: "food", weight: .6, color: 0x8a4b2a, food: 60 },
  potato:     { name: "Kartoffel", cat: "food", weight: .3, color: 0xb89058, food: 10 },
  bakedPotato:{ name: "Ofenkartoffel", cat: "food", weight: .25, color: 0x8a5a30, food: 45 },
  carrot:     { name: "Möhre", cat: "food", weight: .2, color: 0xe08030, food: 22, drink: 6 },

  bandage:    { name: "Verband", cat: "med", weight: .2, color: 0xeeeedd, heal: 25, stopsBleeding: true },
  medkit:     { name: "Erste-Hilfe-Set", cat: "med", weight: 1, color: 0xd63737, heal: 70, stopsBleeding: true, stack: 2 },
  splint:     { name: "Schiene", cat: "med", weight: .8, color: 0xb89a6a, fixesLeg: true, stack: 2 },
  antibiotics:{ name: "Antibiotika", cat: "med", weight: .1, color: 0x66c2ff, cures: 60 },

  ammo_light: { name: "Pistolenmunition", cat: "ammo", weight: .02, color: 0xd8b04a, stack: 60 },
  ammo_rifle: { name: "Gewehrmunition", cat: "ammo", weight: .03, color: 0xc88a3a, stack: 60 },
  ammo_shell: { name: "Schrotpatronen", cat: "ammo", weight: .05, color: 0xc0392b, stack: 24 },
  ammo_heavy: { name: "Präzisionsmunition", cat: "ammo", weight: .08, color: 0x9a7a2a, stack: 20 },
  ammo_arrow: { name: "Pfeile", cat: "ammo", weight: .08, color: 0xb59a6a, stack: 24 },

  knife:      { name: "Messer", cat: "weapon", weight: .5, color: 0xcccccc, stack: 1, weapon: "knife" },
  machete:    { name: "Machete", cat: "weapon", weight: 1.2, color: 0x9aa4aa, stack: 1, weapon: "machete" },
  axe:        { name: "Axt", cat: "weapon", weight: 2.5, color: 0x8a5a3a, stack: 1, weapon: "axe" },
  pickaxe:    { name: "Spitzhacke", cat: "weapon", weight: 3, color: 0x666666, stack: 1, weapon: "pickaxe" },
  w_pistol:   { name: "Pistole", cat: "weapon", weight: 1.2, color: 0x333840, stack: 1, weapon: "pistol" },
  w_smg:      { name: "SMG", cat: "weapon", weight: 2.6, color: 0x333840, stack: 1, weapon: "smg" },
  w_rifle:    { name: "Sturmgewehr", cat: "weapon", weight: 3.6, color: 0x333840, stack: 1, weapon: "rifle" },
  w_shotgun:  { name: "Schrotflinte", cat: "weapon", weight: 3.4, color: 0x333840, stack: 1, weapon: "shotgun" },
  w_bow:      { name: "Bogen", cat: "weapon", weight: 1.4, color: 0x8a5a3a, stack: 1, weapon: "bow" },
  grenade:    { name: "Handgranate", cat: "res", weight: .5, color: 0x46553a, stack: 4, blast: { radius: 7, dmg: 160 } },
  beacon:     { name: "Leuchtsignal", cat: "res", weight: .6, color: 0xd8402a, stack: 2, beacon: true },
  firecracker: { name: "Böller", cat: "res", weight: .2, color: 0xc23b34, lure: 45 },
  fishingRod: { name: "Angel", cat: "res", weight: .7, color: 0x8a6a40, stack: 1 },
  riverWater: { name: "Trübes Wasser", cat: "food", weight: .6, color: 0x8a7a4a, drink: 30, sick: true },
  rawFish:    { name: "Roher Fisch", cat: "food", weight: .5, color: 0x8fa9b8, food: 12, sick: true },
  cookedFish: { name: "Gebratener Fisch", cat: "food", weight: .4, color: 0xa9713a, food: 50 },
  w_magnum:   { name: "Revolver", cat: "weapon", weight: 1.5, color: 0x333840, stack: 1, weapon: "magnum" },
  w_dmr:      { name: "Präzisionsgewehr", cat: "weapon", weight: 4.2, color: 0x333840, stack: 1, weapon: "dmr" },
  w_lmg:      { name: "Leichtes MG", cat: "weapon", weight: 6.5, color: 0x333840, stack: 1, weapon: "lmg" },
  w_sniper:   { name: "Scharfschützengewehr", cat: "weapon", weight: 5, color: 0x333840, stack: 1, weapon: "sniper" },

  nightVision: { name: "Nachtsichtgerät", cat: "gear", weight: .8, color: 0x34402c, stack: 1, equip: "head" },
  gasMask:    { name: "Atemschutzmaske", cat: "gear", weight: .7, color: 0x3d4a3a, stack: 1, equip: "head", armor: .03 },
  sight:      { name: "Rotpunktvisier", cat: "gear", weight: .2, color: 0xc04040, stack: 4 },
  binoculars: { name: "Fernglas", cat: "gear", weight: .7, color: 0x2e3830, stack: 1 },
  suppressor: { name: "Schalldämpfer", cat: "gear", weight: .4, color: 0x3a3a3a, stack: 4 },
  extMag:     { name: "Großmagazin", cat: "gear", weight: .5, color: 0x6a6a52, stack: 4 },
  filterCartridge: { name: "Filterpatrone", cat: "res", weight: .3, color: 0xb8d820, stack: 5 },
  cap:        { name: "Mütze", cat: "gear", weight: .2, color: 0x55606e, stack: 1, equip: "head", armor: .03 },
  helmet:     { name: "Schutzhelm", cat: "gear", weight: 1.5, color: 0x4a5a3a, stack: 1, equip: "head", armor: .15 },
  jacket:     { name: "Jacke", cat: "gear", weight: .8, color: 0x6a4a3a, stack: 1, equip: "body", armor: .05, slots: 2, kg: 3 },
  vest:       { name: "Schutzweste", cat: "gear", weight: 4, color: 0x2e3b2e, stack: 1, equip: "body", armor: .3, slots: 2, kg: 2 },
  cargoPants: { name: "Arbeitshose", cat: "gear", weight: .6, color: 0x5a5a44, stack: 1, equip: "legs", armor: .03, slots: 3, kg: 4 },
  packSmall:  { name: "Tagesrucksack", cat: "gear", weight: .8, color: 0x3a5a7a, stack: 1, equip: "backpack", slots: 6, kg: 12 },
  packLarge:  { name: "Trekkingrucksack", cat: "gear", weight: 1.6, color: 0x7a3a3a, stack: 1, equip: "backpack", slots: 12, kg: 25 },
};
const EQUIP_SLOTS = { head: "Kopf", body: "Oberkörper", legs: "Beine", backpack: "Rucksack" };
const DEFAULT_STACK = 6;

/* Rezepte: needs = Zutaten, gives = Ergebnis, bench = nur an einer Werkbank */
const RECIPES = [
  { id: "bandage", needs: { cloth: 2 }, gives: { bandage: 1 } },
  { id: "splint", needs: { wood: 2, cloth: 1 }, gives: { splint: 1 } },
  { id: "knife", needs: { scrap: 2, wood: 1 }, gives: { knife: 1 } },
  { id: "machete", needs: { scrap: 5, wood: 1 }, gives: { machete: 1 }, bench: true },
  { id: "axe", needs: { wood: 3, scrap: 2 }, gives: { axe: 1 } },
  { id: "pickaxe", needs: { wood: 3, scrap: 3 }, gives: { pickaxe: 1 } },
  { id: "packSmall", needs: { cloth: 4 }, gives: { packSmall: 1 } },
  { id: "packLarge", needs: { cloth: 6, hide: 3 }, gives: { packLarge: 1 }, bench: true },
  { id: "jacket", needs: { cloth: 3, hide: 1 }, gives: { jacket: 1 } },
  { id: "medkit", needs: { cloth: 2, herbs: 3 }, gives: { medkit: 1 }, bench: true },
  { id: "antibiotics", needs: { herbs: 4, water: 1 }, gives: { antibiotics: 1 }, bench: true },
  { id: "helmet", needs: { scrap: 5, cloth: 1 }, gives: { helmet: 1 }, bench: true },
  { id: "vest", needs: { scrap: 6, cloth: 4 }, gives: { vest: 1 }, bench: true },
  { id: "ammo_light", needs: { scrap: 1 }, gives: { ammo_light: 15 }, bench: true },
  { id: "ammo_rifle", needs: { scrap: 2 }, gives: { ammo_rifle: 15 }, bench: true },
  { id: "ammo_shell", needs: { scrap: 2 }, gives: { ammo_shell: 8 }, bench: true },
  { id: "gasMask", needs: { cloth: 3, scrap: 3 }, gives: { gasMask: 1 }, bench: true },
  { id: "sight", needs: { scrap: 3, cloth: 1 }, gives: { sight: 1 }, bench: true },
  { id: "binoculars", needs: { scrap: 4, cloth: 1 }, gives: { binoculars: 1 }, bench: true },
  { id: "suppressor", needs: { scrap: 5, cloth: 2 }, gives: { suppressor: 1 }, bench: true },
  { id: "extMag", needs: { scrap: 4 }, gives: { extMag: 1 }, bench: true },
  { id: "filterCartridge", needs: { cloth: 2, scrap: 1 }, gives: { filterCartridge: 1 } },
  { id: "w_bow", needs: { wood: 3, cloth: 2 }, gives: { w_bow: 1 } },
  { id: "ammo_arrow", needs: { wood: 2, scrap: 1 }, gives: { ammo_arrow: 6 } },
  { id: "grenade", needs: { scrap: 4, cloth: 1 }, gives: { grenade: 1 }, bench: true },
  { id: "beacon", needs: { scrap: 3, cloth: 2 }, gives: { beacon: 1 }, bench: true },
  { id: "firecracker", needs: { cloth: 1, scrap: 1 }, gives: { firecracker: 2 } },
  { id: "fishingRod", needs: { wood: 2, cloth: 1 }, gives: { fishingRod: 1 } },
  { id: "boilWater", needs: { riverWater: 1 }, gives: { water: 1 }, fire: true },     // Abkochen macht es trinkbar
  { id: "bakedPotato", needs: { potato: 1 }, gives: { bakedPotato: 1 }, fire: true },
  { id: "cookedFish", needs: { rawFish: 1 }, gives: { cookedFish: 1 }, fire: true },
  { id: "cookedMeat", needs: { rawMeat: 1 }, gives: { cookedMeat: 1 }, fire: true },
];

/* Händler: Ankauf je Stück, Verkauf als [Menge, Preis] – immer teurer als der Ankaufswert */
const TRADE_SELL = { wood: 1, stone: 1, scrap: 2, cloth: 1, herbs: 2, hide: 5, rawMeat: 2, cookedMeat: 4, carrot: 2, potato: 1, bakedPotato: 4, berries: 1, rawFish: 3, cookedFish: 5 };
const TRADE_BUY = { water: [1, 4], cannedFood: [1, 8], bandage: [1, 6], splint: [1, 12], medkit: [1, 30], antibiotics: [1, 25],
  seeds: [3, 5], fuelCan: [1, 18], ammo_light: [12, 10], ammo_shell: [6, 14], ammo_rifle: [10, 18], ammo_heavy: [5, 20], packSmall: [1, 40], filterCartridge: [1, 10], binoculars: [1, 30],
  sight: [1, 30], suppressor: [1, 45], extMag: [1, 35] };

/* Waffenaufsätze: normale Gegenstände; an der Waffe hängt nur ein Verweis (state.mods) */
const ATTACHMENTS = {
  sight:      { slot: "sight",  label: "Visier: −30 % Streuung",                 guns: ["pistol", "smg", "rifle", "shotgun", "magnum", "lmg"] },
  suppressor: { slot: "muzzle", label: "leise, ohne Mündungsfeuer, −8 % Schaden", guns: ["pistol", "smg", "rifle", "dmr", "sniper"] },
  extMag:     { slot: "mag",    label: "+50 % Magazin",                          guns: ["pistol", "smg", "rifle", "dmr", "lmg"] },
};

/* Auftragskette beim Händler: führt ins Sperrgebiet und endet dort.
   need wird abgegeben, wear muss angelegt sein, find liegt in der Mitte des Sperrgebiets. */
const MISSIONS = [
  { title: "Vorbereitung", text: "Bring Material für die Ausrüstung", need: { scrap: 4, cloth: 3 }, reward: { gasMask: 1 } },
  { title: "Atemschutz", text: "Setz die Atemschutzmaske auf und hol dir Filter", wear: "gasMask", reward: { filterCartridge: 3 } },
  { title: "Erste Probe", text: "Hol eine Erregerprobe aus der Mitte des Sperrgebiets", find: "sample", need: { sample: 1 }, reward: { ammo_rifle: 30, medkit: 1 } },
  { title: "Gegenmittel", text: "Bring Zutaten für ein Gegenmittel", need: { herbs: 6, antibiotics: 1 }, reward: { filterCartridge: 3, token: 40 } },
  { title: "Das Tagebuch", text: "Finde das Einsatztagebuch im Sperrgebiet", find: "logbook", need: { logbook: 1 }, reward: { token: 200, suppressor: 1, extMag: 1 } },
];
const MISSION_FIND_RADIUS = 6;

/* Aufträge der Reihe nach; der Lohn liegt über dem Ankaufswert der Ware */
const ORDERS = [
  { kind: "herbs", required: 3, tokens: 14 }, { kind: "wood", required: 10, tokens: 16 }, { kind: "hide", required: 3, tokens: 24 },
  { kind: "stone", required: 10, tokens: 16 }, { kind: "cookedMeat", required: 3, tokens: 22 }, { kind: "scrap", required: 8, tokens: 26 },
  { kind: "carrot", required: 5, tokens: 20 },
];
