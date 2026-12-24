/* Gemeinsamer Test-Aufbau: eine komplette Spielinstanz in einer VM (ohne Browser). */
"use strict";
const fs = require("fs");
const vm = require("vm");

function ctxStub() {
  return new Proxy({}, {
    get(t, p) {
      if (p === "canvas") return {};
      if (!(p in t)) t[p] = () => ({ addColorStop() {}, width: 10 });
      return t[p];
    },
    set(t, p, v) { t[p] = v; return true; },
  });
}
function makeEl(id) {
  return {
    id, style: {}, textContent: "", innerHTML: "", value: "", className: "",
    width: 170, height: 170, offsetWidth: 0, children: [], firstChild: null, parentNode: null,
    on: {}, addEventListener(type, fn) { this.on[type] = fn; }, removeEventListener() {}, focus() {},
    appendChild(c) { this.children.push(c); c.parentNode = this; this.firstChild = this.children[0]; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); this.firstChild = this.children[0] || null; c.parentNode = null; },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    classList: { add() {}, remove() {}, toggle() {} },
    getContext() { return ctxStub(); },
    requestPointerLock() { return undefined; },
  };
}

const files = ["vendor/three.min.js", "js/core.js", "js/audio.js", "js/effects.js",
  "js/world.js", "js/island.js", "js/stream.js", "js/arenas.js", "js/weapons.js", "js/enemies.js", "js/vehicles.js", "js/player.js",
  "js/items.js", "js/items3d.js", "js/outfits.js", "js/survival.js", "js/inventory.js", "js/survival_world.js", "js/survival_life.js", "js/ui.js", "js/map.js", "js/chat.js", "js/net.js", "js/rounds.js", "js/match.js"];
let src = files.map(f => fs.readFileSync(f, "utf8")).join("\n;\n");
src += `
;THREE.WebGLRenderer = function () { this.domElement = __makeEl("canvas"); this.shadowMap = {}; };
THREE.WebGLRenderer.prototype.setSize = function(){};
THREE.WebGLRenderer.prototype.setPixelRatio = function(){};
THREE.WebGLRenderer.prototype.render = function(){};
`;
src += "\n;\n" + fs.readFileSync("js/main.js", "utf8");
// top-level const sind nicht am Kontext-Objekt → explizit exportieren
src += "\n;globalThis.__api = { Game, World, Main, NetSys, Player, WeaponSys, UISys, MapUI, ChatSys, VehicleSys, SurvivalSys, MatchSys, RoundSys, InvUI, THREE, ITEM_DEFS, RECIPES, SURVIVAL_STRUCTURE_DEFS, TRADE_BUY, TRADE_SELL, ORDERS, WEAPON_DEFS, ROUND_SHOP, ROUND_AMMO, AMMO_OF, RECOIL, Effects, AudioSys, EnemySys, ISLAND, Outfits, TouchSysStub: (globalThis.TouchSys = { enabled: false, mx: 0, mz: 0, update() {}, init() {}, release() {}, engage() {} }) };";
const script = new vm.Script(src, { filename: "game-bundle.js" });

function makeInstance(name) {
  const els = {};
  const store = {};
  const onDocument = {}, onWindow = {};
  const listen = bag => (type, fn) => { (bag[type] || (bag[type] = [])).push(fn); };
  const sandbox = {
    console, setTimeout: () => 0, clearTimeout() {}, performance, Date, Math, JSON,
    TextEncoder, TextDecoder, btoa, atob,
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    addEventListener: listen(onWindow), requestAnimationFrame: () => 0,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    __makeEl: makeEl,
  };
  sandbox.window = sandbox;
  sandbox.document = {
    getElementById(id) { return els[id] || (els[id] = makeEl(id)); },
    createElement(tag) { return makeEl(tag); },
    addEventListener: listen(onDocument), removeEventListener() {}, exitPointerLock() {},
    body: { appendChild() {} },
  };
  vm.createContext(sandbox);
  sandbox.document.getElementById("netName").value = name;
  script.runInContext(sandbox);
  const api = sandbox.__api;
  api.Game.clock.getDelta = () => 0.05;
  api.els = els;
  api.documentListeners = onDocument;
  api.windowListeners = onWindow;
  api.document = sandbox.document;
  api.localStorageSet = (k, v) => { store[k] = v; };
  api.localStorageGet = k => store[k];
  return api;
}

let failures = 0;
function check(cond, msg) { if (!cond) failures++; console.log((cond ? "ok: " : "FAIL: ") + msg); }
function done(name) { console.log(failures ? name + "_FAIL (" + failures + ")" : name + "_OK"); process.exit(failures ? 1 : 0); }
module.exports = { makeInstance, check, done };
