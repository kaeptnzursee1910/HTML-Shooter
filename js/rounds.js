"use strict";

/* RoundSys: Rundenmodus „Einsatz“ – zwei Teams, kein Respawn, Geld und Kaufzeit, Granaten,
   Sprengsatz an zwei Zielorten, Bots füllen die Teams. Host-autoritativ; MatchSys liefert
   Warteraum und Ergebnis, NetSys Bewegung und Treffer. Bots sind gewöhnliche Actors des Hosts,
   deren Eingaben hier erzeugt werden – Gäste sehen sie wie Mitspieler. */

const ROUND_SHOP = {
  smg:     { name: "Maschinenpistole", price: 1500, weapon: true },
  shotgun: { name: "Schrotflinte",     price: 1200, weapon: true },
  rifle:   { name: "Sturmgewehr",      price: 2900, weapon: true },
  sniper:  { name: "Scharfschützengewehr", price: 4500, weapon: true },
  vest:    { name: "Schutzweste",      price: 650 },
  helmet:  { name: "Helm",             price: 350 },
  he:      { name: "Sprenggranate",    price: 300, nade: true, max: 1 },
  flash:   { name: "Blendgranate",     price: 200, nade: true, max: 2 },
  smoke:   { name: "Rauchgranate",     price: 300, nade: true, max: 1 },
  kit:     { name: "Entschärfset (Verteidiger)", price: 400 },
  magnum:  { name: "Revolver",         price: 900,  weapon: true, key: "Q" },
  dmr:     { name: "Präzisionsgewehr", price: 2200, weapon: true, key: "E" },
  lmg:     { name: "Leichtes MG",      price: 3700, weapon: true, key: "R" },
};
const ROUND_AMMO = { pistol: 36, smg: 90, rifle: 90, shotgun: 32, sniper: 20, magnum: 24, dmr: 48, lmg: 150 };
const ECON = { start: 800, max: 12000, kill: 300, win: 3000, lossBase: 1500, lossStep: 500, lossMax: 3000, plant: 300, defuse: 300 };
const ROUND_TIME = { freeze: 8, buyLive: 12, live: 115, over: 5, bomb: 40, plant: 3, defuse: 8, defuseKit: 4 };
const BOT_NAMES = ["Kiesel", "Funke", "Moos", "Distel", "Krähe", "Flint", "Birke", "Zunder", "Quarz", "Nessel"];
const BOT_SKILL = [
  { react: .75, err: .075, fire: 1.7 },   // leicht
  { react: .45, err: .042, fire: 1.3 },   // normal
  { react: .26, err: .022, fire: 1.05 },  // schwer
];

const RoundSys = {
  cfg: { win: 8, size: 3, skill: 1, map: "rounds_depot", dmSize: 3 },
  phase: "off", left: 0, round: 0, score: { red: 0, blue: 0 }, swapped: false,
  bomb: null, data: {}, drops: [], nades: [], bots: {},
  buyOpen: false, _sync: 0, _loadoutKey: "", _lossStreak: { red: 0, blue: 0 }, _meshes: {},

  $(id) { return document.getElementById(id); },
  enabled() { return NetSys.active && NetSys.matchMode === "rounds"; },
  host() { return this.enabled() && NetSys.isHost; },
  frozen() { return this.enabled() && this.phase === "freeze"; },
  attackers() { return this.swapped ? "blue" : "red"; },
  defenders() { return this.swapped ? "red" : "blue"; },
  teamOf(id) { return NetSys.stats[id] && NetSys.stats[id].team; },
  me() { return this._data(NetSys.peerId); },

  _data(id) {
    if (!this.data[id]) this.data[id] = { money: ECON.start, primary: null, armor: false, helmet: false, kit: false, he: 0, flash: 0, smoke: 0 };
    return this.data[id];
  },
  _map() { return World.MAPS[Game.state.mapId]; },
  sites() { const m = this._map(); return (m && m.bombSites) || []; },

  /* ---------- Start / Ende ---------- */
  mapId(dm) {                                 // Einsatz braucht Zielorte, Team-Deathmatch nur Bot-Wege
    const m = World.MAPS[this.cfg.map];
    return m && (dm ? m.navHalf : m.bombSites) ? m.id : "rounds_depot";
  },
  startSolo(cfg) {
    Object.assign(this.cfg, cfg || {});
    NetSys.startLocal("rounds");
    MatchSys.startRound();
  },
  _bodyMode(on) {                                // Punktetafel weicht der Rundenanzeige
    const c = document.body && document.body.classList;
    if (c) c.toggle("rounds", on);
  },
  reset() {
    this._bodyMode(false);
    if (typeof WeaponSys !== "undefined" && WeaponSys.gunGroup) WeaponSys.gunGroup.visible = true;
    this.phase = "off"; this.round = 0; this.score = { red: 0, blue: 0 }; this.swapped = false;
    this.data = {}; this.bots = {}; this._lossStreak = { red: 0, blue: 0 }; this._loadoutKey = ""; this.bomb = null;
    this.clearField();
    this.closeBuy();
    for (const id of ["roundHud", "flash"]) { const e = this.$(id); if (e) e.style.display = "none"; }
  },
  clearField() {
    this.drops = []; this.nades = [];
    for (const key in this._meshes) { const m = this._meshes[key]; Game.scene.remove(m); Util.disposeGroup(m); }
    this._meshes = {};
    World.smokes.length = 0;
  },

  /* Host: beim Start einer Partie (vor NetSys.resetRound) */
  startMatch() {
    this.score = { red: 0, blue: 0 }; this.swapped = false; this.round = 0;
    this.data = {}; this._lossStreak = { red: 0, blue: 0 };
    this._fillBots();
    this.nextRound();
  },

  /* ---------- Team-Deathmatch auf den Rundenkarten (Wiedereinstieg, Abschusslimit) ---------- */
  dm() {
    const m = World.MAPS[Game.state.mapId];
    return NetSys.active && NetSys.matchMode === "tdm" && !!(m && m.navHalf);
  },
  startDm(cfg) {
    Object.assign(this.cfg, cfg || {});
    NetSys.startLocal("tdm");
    MatchSys.cfg = { frag: (cfg && cfg.frag) || 30, mins: (cfg && cfg.mins) || 10 };
    MatchSys.startRound();
  },
  armAll() {                                       // freie Waffenwahl: alles geladen
    for (const w of ["pistol", "smg", "rifle", "shotgun", "sniper", "magnum", "dmr", "lmg"]) {
      WeaponSys.owned[w] = true;
      WeaponSys.ammo[w] = WEAPON_DEFS[w].mag;
      WeaponSys.reserve[w] = WEAPON_DEFS[w].reserveMax;
    }
    UISys.updateWeaponHud();
  },
  _armBot(id) {
    const kit = ["smg", "rifle", "rifle", "shotgun", "sniper", "dmr", "lmg"];
    this._data(id).primary = kit[Math.floor(Math.random() * kit.length)];
  },
  startDmMatch() {                                 // Host, vor NetSys.resetRound
    this.data = {};
    this._fillBots(this.cfg.dmSize);
    for (const id in this.bots) this._armBot(id);
  },
  _dmUpdate(dt) {
    if (!NetSys.isHost || MatchSys.st !== "run") return;
    if ((this._dmBalance = (this._dmBalance || 0) - dt) <= 0) {   // Beitritte und Abgänge ausgleichen
      this._dmBalance = 1;
      const before = Object.keys(this.bots);
      if (this.cfg.dmSize > 0) this._balanceBots(this.cfg.dmSize);
      for (const id in this.bots) if (!before.includes(id)) { this._armBot(id); NetSys._respawnActor(id, NetSys._actors[id]); }
    }
    for (const id in this.bots) {
      const bot = this.bots[id], a = NetSys._actors[id];
      if (!a || a.hp <= 0) { bot.path = []; bot.goal = null; bot.target = null; continue; }
      this._botThink(id, dt);
    }
  },

  _fillBots(size = this.cfg.size) {
    for (const id in this.bots) this._removeBot(id);
    this.bots = {};
    const humans = Object.keys(NetSys.stats);
    humans.forEach(id => { NetSys.stats[id].team = null; });
    NetSys._assignTeams();
    let n = 0;
    for (const team of ["red", "blue"]) {
      let have = humans.filter(id => NetSys.stats[id].team === team).length;
      while (have < size && n < BOT_NAMES.length) {
        const id = "bot-" + (n + 1);
        NetSys.stats[id] = { name: "[Bot] " + BOT_NAMES[n], k: 0, d: 0, team };
        this.bots[id] = { think: 0, target: null, seen: 0, path: [], goal: null, shot: 0, blind: 0, offset: Math.random() * 6.28 };
        NetSys._ensureActor(id);
        n++; have++;
      }
    }
    NetSys._sendTeams();
  },
  _addBot(team) {
    let n = 1;
    while (n <= BOT_NAMES.length && NetSys.stats["bot-" + n]) n++;
    if (n > BOT_NAMES.length) return;
    const id = "bot-" + n;
    NetSys.stats[id] = { name: "[Bot] " + BOT_NAMES[n - 1], k: 0, d: 0, team };
    this.bots[id] = { think: 0, target: null, seen: 0, path: [], goal: null, shot: 0, blind: 0, offset: Math.random() * 6.28 };
    NetSys._ensureActor(id);
  },
  /* Vor jeder Runde: Bots füllen Lücken auf und machen Menschen Platz */
  _balanceBots(size = this.cfg.size) {
    let changed = false;
    for (const team of ["red", "blue"]) {
      const members = Object.keys(NetSys.stats).filter(id => this.teamOf(id) === team
        && !(NetSys._actors[id] && NetSys._actors[id].disconnectedAt));
      const bots = members.filter(id => this.bots[id]);
      for (let n = members.length; n > size && bots.length; n--) { const id = bots.pop(); this._removeBot(id); delete this.bots[id]; changed = true; }
      for (let n = members.length; n < size; n++) { this._addBot(team); changed = true; }
    }
    if (changed) NetSys._sendTeams();
  },

  /* Host: Neuzugang während der Partie bekommt ein Team und ersetzt einen Bot */
  _running() { return this.host() && this.enabled() && this.phase !== "off" && MatchSys.st === "run"; },
  onJoin(id) {
    if (!this._running()) return;
    const count = (team, humansOnly) => Object.keys(NetSys.stats)
      .filter(k => k !== id && this.teamOf(k) === team && !(humansOnly && this.bots[k])).length;
    const team = count("red", true) <= count("blue", true) ? "red" : "blue";
    NetSys.stats[id].team = team;
    const late = this.phase !== "freeze";
    if (count(team) >= this.cfg.size) {
      // Läuft die Runde schon, weicht nur ein toter Bot; sonst gleicht die nächste Runde aus
      const bot = Object.keys(this.bots).find(k => this.teamOf(k) === team && (!late || !this._alive(k)));
      if (bot) {
        this._removeBot(bot); delete this.bots[bot];
        if (this.bomb && this.bomb.carrier === bot) this.bomb.carrier = id;
      }
    }
    const actor = NetSys._actors[id];
    if (late) actor.hp = 0;
    else NetSys._respawnActor(id, actor);
  },
  /* nach dem Voll-Snapshot: Toten den Tod mitteilen, Stand senden */
  afterJoin(id) {
    if (!this._running()) return;
    const actor = NetSys._actors[id];
    if (actor && actor.hp <= 0) {
      NetSys._sendToPeer(id, { t: "playerDamage", to: id, fseq: NetSys._fastSeq, hp: 0, dmg: 100, source: null, by: null, wid: null, head: false, respawnIn: 0 });
    }
    this._sendState(id);
  },
  _removeBot(id) {
    delete NetSys.stats[id]; delete NetSys._actors[id];
    const p = NetSys.peers[id];
    if (p) { Game.scene.remove(p.group); Util.disposeGroup(p.group); delete NetSys.peers[id]; }
    NetSys._send({ t: "peerExpired", id });
  },

  nextRound() {
    this.clearField();
    const swapAt = this.cfg.win - 1;
    this.swapped = this.round >= swapAt;
    if (this.round === swapAt && swapAt > 0) {               // Seitenwechsel: Geld und Ausrüstung von vorn
      this.data = {}; this._lossStreak = { red: 0, blue: 0 };
      UISys.killFeed("Seitenwechsel");
    }
    this.round++;
    if (this.round > 1) this._balanceBots();
    this.phase = "freeze"; this.left = ROUND_TIME.freeze;
    this.roundKills = {};
    for (const id in NetSys.stats) this._data(id);
    NetSys.resetRound(true);                                  // alle leben wieder, an ihren Startpunkten
    const carriers = Object.keys(NetSys.stats).filter(id => this.teamOf(id) === this.attackers());
    this.bomb = { state: "carried", carrier: carriers[Math.floor(Math.random() * carriers.length)] || null,
      x: 0, z: 0, site: -1, left: 0, progress: 0, by: null };
    const plan = Math.floor(Math.random() * Math.max(1, this.sites().length));
    let d = 0;
    for (const id in this.bots) {
      const b = this.bots[id];
      b.path = []; b.goal = null; b.target = null; b.seen = 0; b.blind = 0; b.nade = 0;
      b.site = this.teamOf(id) === this.attackers() ? plan : d++ % Math.max(1, this.sites().length);
      this._botBuy(id);
    }
    this.syncLoadout(true);
    this._broadcast();
  },

  _endRound(winner, why) {
    if (this.phase === "over" || this.phase === "off") return;
    this.phase = "over"; this.left = ROUND_TIME.over;
    for (const id in this.bots) {                              // Bots bleiben stehen
      const a = NetSys._actors[id];
      if (a) a.input = Object.assign({}, a.input, { x: 0, z: 0, use: false });
    }
    this.score[winner]++;
    const loser = winner === "red" ? "blue" : "red";
    this._lossStreak[winner] = 0;
    const loss = Math.min(ECON.lossMax, ECON.lossBase + ECON.lossStep * this._lossStreak[loser]);
    this._lossStreak[loser]++;
    for (const id in NetSys.stats) {
      this._pay(id, this.teamOf(id) === winner ? ECON.win : loss);
      if (!this._alive(id)) Object.assign(this._data(id), { primary: null, armor: false, helmet: false, kit: false, he: 0, flash: 0, smoke: 0 });
    }
    const best = this.bestOfRound(winner);
    this.announce("Team " + MatchSys.TEAMS[winner] + " gewinnt die Runde – " + why
      + (best ? " · Rundenbester: " + NetSys.nameOf(best.id) + " (" + best.kills + (best.kills === 1 ? " Abschuss)" : " Abschüsse)") : ""));
  },

  /* Wie bei CS: wer im Siegerteam die meisten Gegner erwischt hat */
  bestOfRound(winner) {
    let best = null;
    for (const id in this.roundKills || {})
      if (this.teamOf(id) === winner && (!best || this.roundKills[id] > best.kills)) best = { id, kills: this.roundKills[id] };
    return best;
  },
  announce(text) {
    UISys.toast(text);
    NetSys._send({ t: "note", text });
  },
  _pay(id, amount) { const d = this._data(id); d.money = Math.min(ECON.max, d.money + amount); },

  _alive(id) {
    if (id === NetSys.peerId) return !Game.state.dead && Player.hp > 0;
    const a = NetSys._actors[id];
    return !!a && a.hp > 0 && !a.disconnectedAt;
  },
  _pos(id) { return id === NetSys.peerId ? Player.pos : NetSys._actors[id]; },
  _aliveCount(team) { return Object.keys(NetSys.stats).filter(id => this.teamOf(id) === team && this._alive(id)).length; },
  _using(id) {
    if (id === NetSys.peerId) return !!Game.keys.KeyE && !this.buyOpen;
    const a = NetSys._actors[id];
    return !!(a && a.input && a.input.use);
  },

  spawnFor(team) {
    const m = this._map();
    if (!m || !m.teamSpawns || !team) return null;
    return m.teamSpawns[team === this.attackers() ? "red" : "blue"];   // Karte: „red“ = Angreiferseite
  },

  /* ---------- Treffer, Tod ---------- */
  hasWeapon(id, wid) {
    const d = this._data(id);
    return wid === "knife" || wid === "pistol" || d.primary === wid;
  },
  damageMod(id, damage, head) {
    const d = this._data(id);
    if (head) return d.helmet ? damage * .65 : damage;
    return d.armor ? damage * .65 : damage;
  },
  /* Schaden ohne Schuss (Granate, Sprengsatz) */
  hurt(victim, damage, attacker, wid, from) {
    if (!this._alive(victim) || NetSys._protected(victim)) return;
    damage = Math.round(damage);
    if (damage <= 0) return;
    if (victim === NetSys.peerId) {
      NetSys._lastHitBy = attacker ? { id: attacker, wid, head: false } : null;
      Player.damage(damage, from, true);
    } else {
      const a = NetSys._actors[victim];
      a.hp = Math.max(0, a.hp - damage);
      NetSys._sendToPeer(victim, { t: "playerDamage", to: victim, fseq: NetSys._fastSeq, hp: a.hp, dmg: damage,
        source: from ? [from.x, from.y, from.z] : null, by: attacker, wid, head: false, respawnIn: 0 });
      if (a.hp <= 0) NetSys._finalizeKill(victim, attacker, wid, false);
    }
    if (attacker && attacker !== victim && this.teamOf(attacker) !== this.teamOf(victim)) {
      const hit = { t: "hi", to: attacker, dmg: damage, head: false, victim, hp: this._alive(victim) ? 1 : 0 };
      NetSys._send(Object.assign({}, hit));
      if (attacker === NetSys.peerId) NetSys._onHitConfirm(hit);
    }
  },
  onKill(victim, attacker) {
    if (!this.host()) return;
    if (attacker && attacker !== victim && this.teamOf(attacker) !== this.teamOf(victim)) {
      this._pay(attacker, ECON.kill);
      this.roundKills = this.roundKills || {};
      this.roundKills[attacker] = (this.roundKills[attacker] || 0) + 1;
    }
    const d = this._data(victim), pos = this._pos(victim);
    if (pos && d.primary) this.drops.push({ id: "d" + Math.random().toString(36).slice(2, 7), wid: d.primary, x: pos.x, z: pos.z });
    Object.assign(d, { primary: null, armor: false, helmet: false, kit: false, he: 0, flash: 0, smoke: 0 });
    if (this.bomb && this.bomb.state === "carried" && this.bomb.carrier === victim && pos) {
      Object.assign(this.bomb, { state: "dropped", carrier: null, x: pos.x, z: pos.z });
    }
    this._broadcast();
  },

  /* ---------- Kaufen ---------- */
  canBuyNow(id) {
    if (!this.enabled() || !this._alive(id)) return false;
    const early = this.phase === "freeze" || (this.phase === "live" && ROUND_TIME.live - this.left < ROUND_TIME.buyLive);
    const spawn = this.spawnFor(this.teamOf(id)), pos = this._pos(id);
    return early && !!spawn && !!pos && Math.hypot(pos.x - spawn.x, pos.z - spawn.z) < 24;
  },
  buy(id, item) {
    const shop = ROUND_SHOP[item], d = this._data(id);
    if (!shop) return "";
    if (!this.canBuyNow(id)) return "Kaufen nur zu Rundenbeginn am Startpunkt";
    if (item === "kit" && this.teamOf(id) !== this.defenders()) return "Nur für Verteidiger";
    if (shop.weapon && d.primary === item) return "Schon dabei";
    if (shop.nade && d[item] >= shop.max) return "Mehr kannst du nicht tragen";
    if ((item === "vest" && d.armor) || (item === "helmet" && d.helmet) || (item === "kit" && d.kit)) return "Schon dabei";
    if (d.money < shop.price) return "Nicht genug Geld";
    d.money -= shop.price;
    if (shop.weapon) d.primary = item;
    else if (shop.nade) d[item]++;
    else if (item === "vest") d.armor = true;
    else d[item] = true;
    return "";
  },
  request(msg) {
    if (!this.enabled()) return;
    if (!NetSys.isHost) { NetSys._send(Object.assign({ t: "roundAction" }, msg)); return; }
    this.handle(NetSys.peerId, msg);
  },
  handle(id, msg) {
    if (!this.host() || !msg) return;
    let text = "";
    if (msg.a === "buy" && typeof msg.item === "string") text = this.buy(id, msg.item);
    else if (msg.a === "throw") this.throwNade(id, msg.kind, +msg.yaw, +msg.pitch);
    else if (msg.a === "drop") this.dropWeapon(id);
    else return;
    if (text) { if (id === NetSys.peerId) UISys.toast(text); else NetSys._sendToPeer(id, { t: "note", text }); }
    this.syncLoadout();
    this._sendState(id);
  },
  /* Waffe vor die Füße legen; der Werfer nimmt sie erst nach kurzer Zeit wieder */
  dropWeapon(id) {
    const d = this._data(id);
    if (!d.primary || !this._alive(id) || (this.phase !== "live" && this.phase !== "freeze")) return false;
    const p = this._pos(id), yaw = id === NetSys.peerId ? Game.state.yaw : NetSys._actors[id].yaw;
    const at = { x: p.x - Math.sin(yaw) * 1.6, z: p.z - Math.cos(yaw) * 1.6 };
    if (this._solid(at.x, World.heightAt(at.x, at.z) + .5, at.z)) { at.x = p.x; at.z = p.z; }
    this.drops.push({ id: "d" + Math.random().toString(36).slice(2, 7), wid: d.primary, x: at.x, z: at.z, by: id, wait: 1.5 });
    d.primary = null;
    this._broadcast();
    return true;
  },
  _botBuy(id) {
    const d = this._data(id);
    if (!d.primary) {
      if (d.money >= 4500 + 650 && Math.random() < .2) this.buy(id, "sniper");
      if (!d.primary && d.money >= 2900 + 650) this.buy(id, "rifle");
      if (!d.primary && d.money >= 1500 + 650) this.buy(id, Math.random() < .7 ? "smg" : "shotgun");
    }
    if (d.money >= 650) this.buy(id, "vest");
    if (d.money >= 1500) this.buy(id, "helmet");
    if (d.money >= 900 && Math.random() < .5) this.buy(id, Math.random() < .5 ? "he" : "flash");
    if (this.teamOf(id) === this.defenders() && d.money >= 1200) this.buy(id, "kit");
  },

  /* ---------- Ausrüstung des eigenen Spielers ---------- */
  syncLoadout(force) {
    if (!this.enabled()) return;
    const d = this.me(), key = this.round + "|" + d.primary;
    if (!force && key === this._loadoutKey) return;
    const newRound = this._loadoutKey.split("|")[0] !== String(this.round);
    this._loadoutKey = key;
    const owned = { knife: true, pistol: true };
    if (d.primary) owned[d.primary] = true;
    for (const w in owned) {
      if (!ROUND_AMMO[w]) continue;
      if (newRound || !WeaponSys.owned[w]) { WeaponSys.ammo[w] = WEAPON_DEFS[w].mag; WeaponSys.reserve[w] = ROUND_AMMO[w]; }
    }
    WeaponSys.owned = owned;
    WeaponSys.reloading = false;
    const want = d.primary || (owned[WeaponSys.current] ? WeaponSys.current : "pistol");
    for (const id in WeaponSys.models) WeaponSys.models[id].visible = false;
    WeaponSys.current = want;
    WeaponSys.models[want].visible = true;
    UISys.updateWeaponHud();
  },

  /* ---------- Granaten ---------- */
  throwKey(kind) {
    if (!this.enabled() || !this._alive(NetSys.peerId) || this.phase !== "live") return;
    const d = this.me();
    kind = kind || ["he", "flash", "smoke"].find(k => d[k] > 0);
    if (!kind || !(d[kind] > 0)) return;
    this.request({ a: "throw", kind, yaw: Game.state.yaw, pitch: Game.state.pitch });
  },
  throwNade(id, kind, yaw, pitch) {
    const d = this._data(id);
    if (!["he", "flash", "smoke"].includes(kind) || !(d[kind] > 0) || this.phase !== "live" || !this._alive(id)
        || !Number.isFinite(yaw) || !Number.isFinite(pitch)) return false;
    d[kind]--;
    const p = this._pos(id), cp = Math.cos(Util.clamp(pitch, -1.3, 1.3)), speed = 17;
    const nade = { kind, by: id, x: p.x, y: p.y + 1.5, z: p.z,
      vx: -Math.sin(yaw) * cp * speed, vy: Math.sin(Util.clamp(pitch, -1.3, 1.3)) * speed + 3.5, vz: -Math.cos(yaw) * cp * speed,
      t: kind === "he" ? 2.2 : kind === "flash" ? 1.6 : 2 };
    this._spawnNade(nade);
    NetSys._send({ t: "nade", n: nade });
    return true;
  },
  _spawnNade(n) {
    const nade = Object.assign({ key: "n" + Math.random() }, n);
    this.nades.push(nade);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(.12, 8, 6), new THREE.MeshStandardMaterial({
      color: n.kind === "he" ? 0x3f5a2c : n.kind === "flash" ? 0xd8d8d0 : 0x777f8a }));
    mesh.position.set(n.x, n.y, n.z);
    Game.scene.add(mesh);
    this._meshes[nade.key] = mesh;
  },
  onNade(n) {
    if (!n || !["he", "flash", "smoke"].includes(n.kind) || ![n.x, n.y, n.z, n.vx, n.vy, n.vz, n.t].every(Number.isFinite)) return;
    this._spawnNade(n);
  },
  _solid(x, y, z) {
    return World.colliders.some(c => x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ
      && y > (c.minY === undefined ? -1e9 : c.minY) && y < (c.maxY === undefined ? 1e9 : c.maxY));
  },
  _stepNades(dt) {
    for (const n of this.nades.slice()) {
      for (let left = dt; left > 0; left -= 1 / 60) {
        const h = Math.min(left, 1 / 60);
        n.vy -= 18 * h;
        const x = n.x + n.vx * h, y = n.y + n.vy * h, z = n.z + n.vz * h;
        if (this._solid(x, n.y, n.z)) n.vx *= -.45; else n.x = x;
        if (this._solid(n.x, n.y, z)) n.vz *= -.45; else n.z = z;
        const ground = World.heightAt(n.x, n.z) + .1;
        if (y <= ground) { n.y = ground; n.vy = Math.abs(n.vy) * .35; n.vx *= .7; n.vz *= .7; }
        else if (this._solid(n.x, y, n.z)) n.vy *= -.35;
        else n.y = y;
      }
      const mesh = this._meshes[n.key];
      if (mesh) mesh.position.set(n.x, n.y, n.z);
      n.t -= dt;
      if (n.t <= 0) {
        this.nades.splice(this.nades.indexOf(n), 1);
        if (mesh) { Game.scene.remove(mesh); Util.disposeGroup(mesh); delete this._meshes[n.key]; }
        this._detonate(n);
      }
    }
  },
  _detonate(n) {
    const at = new THREE.Vector3(n.x, n.y + .3, n.z);
    if (n.kind === "smoke") {
      const smoke = { x: n.x, y: n.y + 1.6, z: n.z, r: 4.2, left: 15, key: "s" + Math.random() };
      World.smokes.push(smoke);
      const group = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: 0xb9bdc2, transparent: true, opacity: .93, depthWrite: false, side: THREE.DoubleSide });
      for (let i = 0; i < 9; i++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(2.3 + (i % 3) * .3, 10, 8), mat);
        puff.position.set(i ? Math.cos(i * .8) * 2.4 : 0, i ? (i % 3 - 1) * .8 : .4, i ? Math.sin(i * .8) * 2.4 : 0);
        group.add(puff);
      }
      group.position.set(smoke.x, smoke.y, smoke.z);
      Game.scene.add(group);
      this._meshes[smoke.key] = group;
      AudioSys.spatial(at, () => AudioSys.swing(), 60);
      return;
    }
    Effects.spawnBurst(at, n.kind === "he" ? 0xff9030 : 0xffffff, n.kind === "he" ? 40 : 24, n.kind === "he" ? 11 : 7);
    AudioSys.spatial(at, () => AudioSys.shoot("shotgun"), 160);
    if (!this.host()) return;
    for (const id in NetSys.stats) {
      if (!this._alive(id)) continue;
      const p = this._pos(id), eye = new THREE.Vector3(p.x, p.y + 1.5, p.z), dist = eye.distanceTo(at);
      if (n.kind === "he") {
        if (dist > 9 || World.losBlocked(at, eye, true) || (id !== n.by && this.teamOf(id) === this.teamOf(n.by))) continue;
        this.hurt(id, this.damageMod(id, 105 * (1 - dist / 9.5), false), n.by, "he", at);
      } else {
        if (dist > 30 || World.losBlocked(at, eye)) continue;
        const yaw = id === NetSys.peerId ? Game.state.yaw : NetSys._actors[id].yaw;
        const facing = (-Math.sin(yaw) * (at.x - eye.x) - Math.cos(yaw) * (at.z - eye.z)) / (Math.hypot(at.x - eye.x, at.z - eye.z) || 1);
        const dur = (facing > .2 ? 3.2 : 1) * (1 - dist / 45);
        if (this.bots[id]) this.bots[id].blind = dur;
        else if (id === NetSys.peerId) this.flash(dur);
        else NetSys._sendToPeer(id, { t: "flash", dur });
      }
    }
  },
  flash(dur) {
    const el = this.$("flash");
    this._flash = Util.clamp(+dur || 0, 0, 5);
    if (el) el.style.display = "block";
  },

  /* ---------- Tick (aus Main.frame) ---------- */
  update(dt) {
    if (this.dm()) return this._dmUpdate(dt);
    if (!this.enabled()) return;
    if (this._flash > 0) {
      this._flash -= dt;
      const el = this.$("flash");
      if (el) { el.style.opacity = String(Util.clamp(this._flash / 1.2, 0, 1)); if (this._flash <= 0) el.style.display = "none"; }
    }
    this._stepNades(dt);
    this._beepBomb(dt);
    for (const s of World.smokes.slice()) {
      if ((s.left -= dt) > 0) continue;
      World.smokes.splice(World.smokes.indexOf(s), 1);
      const m = this._meshes[s.key];
      if (m) { Game.scene.remove(m); Util.disposeGroup(m); delete this._meshes[s.key]; }
    }
    if (MatchSys.st === "run") {
      if (NetSys.isHost) this._hostTick(dt);
      else if (this.left > 0) this.left = Math.max(0, this.left - dt);
    }
    this._spectate(dt);
    this._syncMarkers();
    this._updateHud();
  },

  _hostTick(dt) {
    if (this.phase === "off") return;
    this.left -= dt;
    if (this.phase === "freeze") {
      if (this.left <= 0) { this.phase = "live"; this.left = ROUND_TIME.live; this._broadcast(); }
    } else if (this.phase === "live") {
      for (const id in this.bots) this._botThink(id, dt);
      this._tickBomb(dt);
      this._tickDrops(dt);
      if (this.phase === "live") this._checkElimination();
      if (this.phase === "live" && this.left <= 0 && this.bomb.state !== "planted") this._endRound(this.defenders(), "Zeit abgelaufen");
    } else if (this.phase === "over" && this.left <= 0) {
      const winner = ["red", "blue"].find(t => this.score[t] >= this.cfg.win);
      if (winner) {
        this.phase = "off";
        this._broadcast();
        MatchSys.finish("rounds");
      } else this.nextRound();
      return;
    }
    this._sync -= dt;
    if (this._sync <= 0) { this._sync = .25; this._broadcast(); }
  },

  _checkElimination() {
    const att = this._aliveCount(this.attackers()), def = this._aliveCount(this.defenders());
    if (!def) this._endRound(this.attackers(), "Verteidiger ausgeschaltet");
    else if (!att && this.bomb.state !== "planted") this._endRound(this.defenders(), "Angreifer ausgeschaltet");
  },

  _tickBomb(dt) {
    const b = this.bomb;
    if (b.state === "dropped") {
      const id = Object.keys(NetSys.stats).find(k => this.teamOf(k) === this.attackers() && this._alive(k)
        && Math.hypot(this._pos(k).x - b.x, this._pos(k).z - b.z) < 1.6);
      if (id) { b.state = "carried"; b.carrier = id; b.progress = 0; }
    } else if (b.state === "carried" && b.carrier) {
      if (!this._alive(b.carrier)) {
        const at = this._pos(b.carrier) || this.spawnFor(this.attackers());
        Object.assign(b, { state: "dropped", carrier: null, x: at.x, z: at.z, progress: 0 });
        return;
      }
      const p = this._pos(b.carrier), site = this.sites().findIndex(s => Math.hypot(p.x - s.x, p.z - s.z) < s.r);
      if (site >= 0 && this._using(b.carrier)) {
        b.by = b.carrier;
        if ((b.progress += dt) >= ROUND_TIME.plant) {
          Object.assign(b, { state: "planted", x: p.x, z: p.z, site, left: ROUND_TIME.bomb, progress: 0, carrier: null });
          this._pay(b.by, ECON.plant);
          this.announce("Der Sprengsatz liegt an " + this.sites()[site].name + "!");
        }
      } else b.progress = 0;
    } else if (b.state === "planted") {
      const defuser = Object.keys(NetSys.stats).find(k => this.teamOf(k) === this.defenders() && this._alive(k) && this._using(k)
        && Math.hypot(this._pos(k).x - b.x, this._pos(k).z - b.z) < 2.6);
      if (defuser) {
        if (b.by !== defuser) { b.by = defuser; b.progress = 0; }
        if ((b.progress += dt) >= (this._data(defuser).kit ? ROUND_TIME.defuseKit : ROUND_TIME.defuse)) {
          b.state = "defused"; this._pay(defuser, ECON.defuse);
          this._endRound(this.defenders(), "Sprengsatz entschärft");
          return;
        }
      } else b.progress = 0;
      if ((b.left -= dt) <= 0) {
        b.state = "exploded";
        const at = new THREE.Vector3(b.x, World.heightAt(b.x, b.z) + 1, b.z);
        Effects.spawnBurst(at, 0xff9030, 80, 16);
        AudioSys.spatial(at, () => AudioSys.shoot("sniper"), 400);
        for (const id in NetSys.stats) {
          if (!this._alive(id)) continue;
          const d = Math.hypot(this._pos(id).x - b.x, this._pos(id).z - b.z);
          if (d < 18) this.hurt(id, 220 * (1 - d / 19), null, "bomb", at);
        }
        this._endRound(this.attackers(), "Sprengsatz gezündet");
      }
    }
  },

  /* Sprengsatz piept, je näher die Zündung, desto schneller (bei Host und Gast) */
  _beepBomb(dt) {
    const b = this.bomb;
    if (!b || b.state !== "planted" || this.phase !== "live") { this._beep = 0; return; }
    if (!NetSys.isHost) b.left = Math.max(0, b.left - dt);
    if ((this._beep = (this._beep || 0) - dt) > 0) return;
    this._beep = Util.clamp(b.left / 30, .12, 1.1);
    AudioSys.spatial(new THREE.Vector3(b.x, World.heightAt(b.x, b.z) + .3, b.z), () => AudioSys.beep(), 90);
  },
  _tickDrops(dt) {
    for (const drop of this.drops.slice()) {
      if (drop.wait > 0) drop.wait -= dt || 0;
      const id = Object.keys(NetSys.stats).find(k => this._alive(k) && !this._data(k).primary && !(drop.wait > 0 && k === drop.by)
        && Math.hypot(this._pos(k).x - drop.x, this._pos(k).z - drop.z) < 1.3);
      if (!id) continue;
      this._data(id).primary = drop.wid;
      this.drops.splice(this.drops.indexOf(drop), 1);
      this.syncLoadout();
      this._broadcast();
    }
  },

  /* ---------- Bots ---------- */
  _grid() {
    const key = Game.state.mapId + "|" + World.generationSeed;
    if (this._nav && this._nav.key === key) return this._nav;
    const cell = 2, half = World.navHalf(), w = Math.ceil(half.x * 2 / cell), h = Math.ceil(half.z * 2 / cell);
    const blocked = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = -half.x + (i + .5) * cell, z = -half.z + (j + .5) * cell, y = World.heightAt(x, z);
      if (World.colliders.some(c => x > c.minX - .55 && x < c.maxX + .55 && z > c.minZ - .55 && z < c.maxZ + .55
          && (c.minY === undefined || (c.minY < y + 1.7 && c.maxY > y + .4)))) blocked[j * w + i] = 1;
    }
    return this._nav = { key, cell, half, w, h, blocked };
  },
  _cellOf(g, x, z) {
    return Util.clamp(Math.floor((z + g.half.z) / g.cell), 0, g.h - 1) * g.w + Util.clamp(Math.floor((x + g.half.x) / g.cell), 0, g.w - 1);
  },
  /* A* auf dem Raster; Ergebnis: Wegpunkte bis zum Ziel (leer, wenn keiner existiert) */
  findPath(from, to) {
    const g = this._grid(), start = this._cellOf(g, from.x, from.z);
    let goal = this._cellOf(g, to.x, to.z);
    if (g.blocked[goal]) goal = this._nearestFree(g, goal);
    const cost = new Float32Array(g.w * g.h).fill(Infinity), prev = new Int32Array(g.w * g.h).fill(-1);
    const hx = goal % g.w, hz = Math.floor(goal / g.w);
    const open = [[0, start]];
    cost[start] = 0;
    const push = item => {
      open.push(item);
      let i = open.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; }
    };
    const pop = () => {
      const top = open[0], last = open.pop();
      if (open.length) {
        open[0] = last;
        for (let i = 0; ;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < open.length && open[l][0] < open[m][0]) m = l;
          if (r < open.length && open[r][0] < open[m][0]) m = r;
          if (m === i) break;
          [open[m], open[i]] = [open[i], open[m]]; i = m;
        }
      }
      return top;
    };
    while (open.length) {
      const cur = pop()[1];
      if (cur === goal) break;
      const cx = cur % g.w, cz = Math.floor(cur / g.w);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, nz = cz + dz;
        if ((!dx && !dz) || nx < 0 || nz < 0 || nx >= g.w || nz >= g.h) continue;
        const next = nz * g.w + nx;
        if (g.blocked[next] || (dx && dz && (g.blocked[cz * g.w + nx] || g.blocked[nz * g.w + cx]))) continue;
        const c = cost[cur] + (dx && dz ? 1.414 : 1);
        if (c >= cost[next]) continue;
        cost[next] = c; prev[next] = cur;
        push([c + Math.hypot(nx - hx, nz - hz), next]);
      }
    }
    if (goal !== start && prev[goal] < 0) return [];
    const path = [];
    for (let c = goal; c !== start && c >= 0; c = prev[c]) {
      path.push({ x: -g.half.x + (c % g.w + .5) * g.cell, z: -g.half.z + (Math.floor(c / g.w) + .5) * g.cell });
    }
    return path.reverse();
  },
  _nearestFree(g, c) {
    const cx = c % g.w, cz = Math.floor(c / g.w);
    for (let r = 1; r < 8; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const x = cx + dx, z = cz + dz;
      if (x >= 0 && z >= 0 && x < g.w && z < g.h && !g.blocked[z * g.w + x]) return z * g.w + x;
    }
    return c;
  },

  _botGoal(id, bot) {
    if (!this.enabled()) {                                     // Deathmatch: zum nächsten Gegner
      const a = NetSys._actors[id];
      let best = null, bestD = Infinity;
      for (const k in NetSys.stats) {
        if (this.teamOf(k) === this.teamOf(id) || !this._alive(k)) continue;
        const p = this._pos(k), d = Math.hypot(p.x - a.x, p.z - a.z);
        if (d < bestD) { best = p; bestD = d; }
      }
      return best ? { x: best.x, z: best.z } : { x: 0, z: 0 };
    }
    const b = this.bomb, sites = this.sites(), att = this.teamOf(id) === this.attackers();
    const around = (p, r) => ({ x: p.x + Math.cos(bot.offset) * r, z: p.z + Math.sin(bot.offset) * r });
    if (b.state === "planted") return att ? around(b, 6) : { x: b.x, z: b.z };
    if (att) {
      if (b.state === "dropped") return { x: b.x, z: b.z };
      const site = sites[bot.site] || { x: 0, z: 0 };
      return b.carrier === id ? { x: site.x, z: site.z } : around(site, 4);
    }
    return around(sites[bot.site] || { x: 0, z: 0 }, 4);
  },

  _botSees(id, actor, bot) {
    if (bot.blind > 0) return null;
    const eye = new THREE.Vector3(actor.x, actor.y + 1.55, actor.z), other = new THREE.Vector3();
    let best = null, bestD = 75;
    for (const k in NetSys.stats) {
      if (this.teamOf(k) === this.teamOf(id) || !this._alive(k)) continue;
      const p = this._pos(k), d = Math.hypot(p.x - actor.x, p.z - actor.z);
      if (d >= bestD) continue;
      const facing = (-Math.sin(actor.yaw) * (p.x - actor.x) - Math.cos(actor.yaw) * (p.z - actor.z)) / (d || 1);
      if (facing < .25 && d > 7 && bot.target !== k && !(actor.lastHitBy && actor.lastHitBy.id === k)) continue;
      other.set(p.x, p.y + 1.35, p.z);
      if (World.losBlocked(eye, other)) continue;
      best = k; bestD = d;
    }
    return best;
  },

  /* Granate auf mittlere Entfernung; nie, wenn ein Mitspieler am Ziel oder man selbst zu nah steht */
  _botNade(id, actor, bot, target, yaw, dist, dt) {
    bot.nade = Math.max(0, (bot.nade || 0) - dt);
    const d = this._data(id), kind = d.he > 0 ? "he" : d.flash > 0 ? "flash" : null;
    if (!kind || bot.nade > 0 || dist < 11 || dist > 24) return false;
    bot.nade = 4;
    const friendNear = Object.keys(NetSys.stats).some(k => k !== id && this.teamOf(k) === this.teamOf(id) && this._alive(k)
      && Math.hypot(this._pos(k).x - target.x, this._pos(k).z - target.z) < 8);
    if (friendNear || Math.random() < .35) return false;
    return this.throwNade(id, kind, yaw, this._lobPitch(dist - 1.5));
  },
  /* Wurfwinkel, dessen erster Aufschlag der Entfernung am nächsten kommt (Werte wie in throwNade) */
  _lobPitch(dist) {
    let best = 0, miss = Infinity;
    for (let p = -.2; p <= .75; p += .05) {
      const vy = Math.sin(p) * 17 + 3.5, t = (vy + Math.sqrt(vy * vy + 2 * 18 * 1.4)) / 18;
      const off = Math.abs(Math.cos(p) * 17 * t - dist);
      if (off < miss) { miss = off; best = p; }
    }
    return best;
  },

  _botThink(id, dt) {
    const bot = this.bots[id], actor = NetSys._actors[id];
    if (!actor || actor.hp <= 0) return;
    const skill = BOT_SKILL[this.cfg.skill] || BOT_SKILL[1];
    bot.blind = Math.max(0, bot.blind - dt);
    bot.clock = (bot.clock || 0) + dt;
    bot.think -= dt;
    if (bot.think <= 0) {
      bot.think = .12;
      const seen = this._botSees(id, actor, bot);
      if (seen !== bot.target) { bot.target = seen; bot.seen = 0; }
    }
    const input = { x: 0, z: 0, yaw: actor.yaw, pitch: 0, sprint: false, jump: false, crouch: false, use: false, vehicle: null, throttle: 0, steer: 0, w: actor.w };
    const d = this._data(id), target = bot.target && this._alive(bot.target) && this._pos(bot.target);
    input.w = d.primary || "pistol";
    const b = this.bomb || {};
    const onBomb = b.state === "planted" && this.teamOf(id) === this.defenders() && Math.hypot(actor.x - b.x, actor.z - b.z) < 2.2;
    const site = this.sites()[bot.site];
    const onSite = b.state === "carried" && b.carrier === id && site && Math.hypot(actor.x - site.x, actor.z - site.z) < site.r * .7;

    // Patt auflösen: wer lange feuert, ohne zu treffen, wechselt die Stellung
    if (target) {
      const hp = bot.target === NetSys.peerId ? Player.hp : (NetSys._actors[bot.target] || {}).hp;
      bot.dry = bot.dryOn === bot.target && !(hp < bot.dryHp) ? (bot.dry || 0) + dt : 0;
      bot.dryOn = bot.target; bot.dryHp = hp;
      if (bot.dry > 4) { bot.dry = 0; bot.push = 2; bot.path = this.findPath(actor, target); bot.goal = null; }
    }
    bot.push = Math.max(0, (bot.push || 0) - dt);

    if (bot.push > 0 && !onBomb && !onSite) {
      while (bot.path.length && Math.hypot(bot.path[0].x - actor.x, bot.path[0].z - actor.z) < 1.1) bot.path.shift();
      const next = bot.path[0] || target;
      if (next) { input.yaw = Math.atan2(-(next.x - actor.x), -(next.z - actor.z)); input.z = 1; }
    } else if (target && !(onBomb && b.progress > 1)) {
      bot.seen += dt;
      const dx = target.x - actor.x, dz = target.z - actor.z, dist = Math.hypot(dx, dz);
      input.yaw = Math.atan2(-dx, -dz);
      input.pitch = Math.atan2(target.y + 1.25 - (actor.y + Player.EYE), dist);
      if (dist > 22 && input.w !== "sniper") input.z = .6;                 // nachrücken
      else if (input.w !== "sniper") input.x = Math.sin(bot.offset + bot.clock * 2) * .7;   // seitlich ausweichen
      bot.shot -= dt;
      const threw = bot.seen > skill.react && this._botNade(id, actor, bot, target, input.yaw, dist, dt);
      if (!threw && bot.seen > skill.react && bot.shot <= 0) this._botShoot(id, actor, bot, input, skill, dist);
    } else if (onBomb || onSite) {
      input.use = true;
    } else {
      const goal = this._botGoal(id, bot);
      if (!bot.goal || Math.hypot(goal.x - bot.goal.x, goal.z - bot.goal.z) > 2 || (!bot.path.length && Math.hypot(goal.x - actor.x, goal.z - actor.z) > 3)) {
        bot.goal = goal; bot.path = this.findPath(actor, goal);
      }
      while (bot.path.length && Math.hypot(bot.path[0].x - actor.x, bot.path[0].z - actor.z) < 1.1) bot.path.shift();
      const next = bot.path[0] || (Math.hypot(goal.x - actor.x, goal.z - actor.z) > 1.2 ? goal : null);
      if (next) {
        input.yaw = Math.atan2(-(next.x - actor.x), -(next.z - actor.z));
        input.z = 1;
        // Festgelaufen (z. B. Gegner direkt hinter einem Stamm): ein Stück zur Seite
        if (!bot.mark || bot.clock - bot.mark.t > 1.5) {
          if (bot.mark && bot.clock - bot.mark.t < 1.8 && Math.hypot(actor.x - bot.mark.x, actor.z - bot.mark.z) < .8) {
            bot.side = bot.clock + .9; bot.sideDir = Math.random() < .5 ? -1 : 1;
          }
          bot.mark = { t: bot.clock, x: actor.x, z: actor.z };
        }
        if (bot.side > bot.clock) { input.x = bot.sideDir; input.z = .2; }
      } else if (this.enabled() && this.teamOf(id) === this.defenders()) {
        const foe = this.spawnFor(this.attackers());                       // Stellung halten, Blick zum Gegner
        if (foe) input.yaw = Math.atan2(-(foe.x - actor.x), -(foe.z - actor.z)) + Math.sin(bot.offset + this.left * .6) * .8;
      }
    }
    actor.input = input;
    actor.yaw = input.yaw;
    actor.lastInputAt = Date.now();
    if (NetSys.peers[id]) NetSys.peers[id].weapon = input.w;
  },
  _botShoot(id, actor, bot, input, skill, dist) {
    const def = WEAPON_DEFS[input.w];
    bot.shot = Math.max(def.rate, .14) * skill.fire * (.8 + Math.random() * .5);
    const err = skill.err * (.6 + Math.min(1.2, dist / 40)) * (input.w === "sniper" ? .3 : 1);   // Zielfernrohr
    const yaw = input.yaw + (Math.random() - .5) * 2 * err, pitch = input.pitch + (Math.random() - .5) * 2 * err;
    const cp = Math.cos(pitch);
    const shot = { wid: input.w, f: 1.2, origin: [actor.x, actor.y + Player.EYE, actor.z],
      direction: [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp] };
    const hit = NetSys._authoritativeShot(id, shot);                    // Fehlschüsse zeigt der Host darin schon an
    NetSys._send({ t: "shotFx", by: id, wid: shot.wid, o: shot.origin, d: shot.direction });
    if (hit) NetSys._shotVisuals(id, shot.wid, new THREE.Vector3(...shot.origin), new THREE.Vector3(...shot.direction));
  },

  /* ---------- Netz ---------- */
  _state(id) {
    const b = this.bomb || {};
    return { t: "rounds", phase: this.phase, left: this.left, round: this.round, score: this.score, swapped: this.swapped,
      win: this.cfg.win, bomb: { state: b.state, x: b.x, z: b.z, site: b.site, left: b.left, progress: b.progress, carrier: b.carrier, by: b.by },
      drops: this.drops, me: this._data(id) };
  },
  _sendState(id) { if (id !== NetSys.peerId) NetSys._sendToPeer(id, this._state(id)); },
  _broadcast() {
    if (!this.host()) return;
    for (const g of NetSys._guests) if (g.pid) NetSys._sendToPeer(g.pid, this._state(g.pid));
  },
  onState(m) {
    if (NetSys.isHost || !["off", "freeze", "live", "over"].includes(m.phase)) return;
    if ((m.round | 0) !== this.round) this.clearField();
    this.phase = m.phase; this.left = +m.left || 0; this.round = m.round | 0;
    this.score = { red: (m.score && m.score.red) | 0, blue: (m.score && m.score.blue) | 0 };
    this.swapped = m.swapped === true; this.cfg.win = Util.clamp(m.win | 0 || 8, 1, 30);
    const b = m.bomb || {};
    this.bomb = { state: String(b.state || ""), x: +b.x || 0, z: +b.z || 0, site: b.site | 0, left: +b.left || 0, progress: +b.progress || 0,
      carrier: b.carrier ? String(b.carrier) : null, by: b.by ? String(b.by) : null };
    this.drops = Array.isArray(m.drops) ? m.drops.slice(0, 16).filter(d => d && WEAPON_DEFS[d.wid] && Number.isFinite(d.x) && Number.isFinite(d.z)) : [];
    const me = m.me || {}, d = this.me();
    d.money = Util.clamp(me.money | 0, 0, ECON.max);
    d.primary = ROUND_SHOP[me.primary] && ROUND_SHOP[me.primary].weapon ? me.primary : null;
    for (const k of ["armor", "helmet", "kit"]) d[k] = me[k] === true;
    for (const k of ["he", "flash", "smoke"]) d[k] = Util.clamp(me[k] | 0, 0, 2);
    this.syncLoadout();
  },

  /* ---------- Anzeige ---------- */
  /* Tot: Sicht eines lebenden Mitspielers übernehmen */
  _mates() {
    const mine = this.teamOf(NetSys.peerId);
    return Object.keys(NetSys.peers).filter(k => this.teamOf(k) === mine && NetSys.peers[k].hp > 0).sort();
  },
  /* tot: zum nächsten lebenden Mitspieler; false, wenn man selbst noch lebt */
  cycleSpectate() {
    if (!this.enabled() || !Game.state.dead) return false;
    const mates = this._mates();
    if (mates.length) this.specId = mates[(mates.indexOf(this.specId) + 1) % mates.length];
    return true;
  },
  _spectate(dt) {
    if (WeaponSys.gunGroup) WeaponSys.gunGroup.visible = !Game.state.dead;   // Zuschauer halten keine Waffe
    if (!Game.state.dead) { this.specId = null; this._deadFor = 0; return; }
    this._deadFor = (this._deadFor || 0) + (dt || 0);
    if (this._deadFor > 3) UISys.hideDeath();                                // Sicht freigeben
    const mates = this._mates();
    if (!mates.includes(this.specId)) this.specId = mates[0] || null;
    const id = this.specId;
    if (!id) return;
    const g = NetSys.peers[id].group, yaw = g.rotation.y - Math.PI;
    Game.camera.position.set(g.position.x + Math.sin(yaw) * 3, g.position.y + 2.4, g.position.z + Math.cos(yaw) * 3);
    Game.camera.rotation.set(-.22, yaw, 0);
  },

  _marker(key, color, x, z, h) {
    let m = this._meshes[key];
    if (!m) {
      m = new THREE.Mesh(new THREE.BoxGeometry(.45, h, .32), new THREE.MeshBasicMaterial({ color }));
      Game.scene.add(m);
      this._meshes[key] = m;
    }
    m.position.set(x, World.heightAt(x, z) + h / 2, z);
    return key;
  },
  _syncMarkers() {
    const used = new Set();
    const b = this.bomb;
    if (b && (b.state === "planted" || b.state === "dropped")) used.add(this._marker("bomb", b.state === "planted" ? 0xff3b2f : 0xffb020, b.x, b.z, .25));
    for (const d of this.drops) used.add(this._marker("drop-" + d.id, 0x39404a, d.x, d.z, .14));
    for (const key in this._meshes) {
      if ((key === "bomb" || key.startsWith("drop-")) && !used.has(key)) {
        Game.scene.remove(this._meshes[key]); Util.disposeGroup(this._meshes[key]); delete this._meshes[key];
      }
    }
  },

  hint() {
    const b = this.bomb, id = NetSys.peerId;
    if (Game.state.dead && this.specId) return "Du siehst " + NetSys.nameOf(this.specId) + " zu · Klick/Leertaste: weiter";
    if (!b || !this._alive(id)) return "";
    if (b.state === "carried" && b.carrier === id) {
      const p = Player.pos, site = this.sites().find(s => Math.hypot(p.x - s.x, p.z - s.z) < s.r);
      return site ? "E halten: Sprengsatz legen (" + site.name + ")" : "Du trägst den Sprengsatz – bring ihn zu " + this.sites().map(s => s.name).join(" oder ");
    }
    if (b.state === "planted" && this.teamOf(id) === this.defenders() && Math.hypot(Player.pos.x - b.x, Player.pos.z - b.z) < 2.6) return "E halten: entschärfen";
    if (this.canBuyNow(id)) return typeof TouchSys !== "undefined" && TouchSys.enabled ? "KAUF: Ausrüstung holen" : "B: Kaufen";
    return "";
  },
  _updateHud() {
    const hud = this.$("roundHud");
    if (!hud) return;
    const show = MatchSys.st === "run" && this.phase !== "off";
    hud.style.display = show ? "block" : "none";
    this._bodyMode(show);
    if (!show) { this.closeBuy(); return; }
    const d = this.me(), b = this.bomb || {};
    const time = b.state === "planted" ? b.left : this.left, secs = Math.max(0, Math.ceil(time));
    const set = (id, v) => { const e = this.$(id); if (e && e.textContent !== v) e.textContent = v; };
    set("roundScore", "ROT " + this.score.red + " : " + this.score.blue + " BLAU  ·  Runde " + this.round);
    set("roundTime", (b.state === "planted" ? "💣 " : this.phase === "freeze" ? "Kaufzeit " : "") + Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0"));
    set("roundMoney", "$ " + d.money + "  ·  " + (this.teamOf(NetSys.peerId) === this.attackers() ? "Angriff" : "Verteidigung")
      + (d.armor ? " · Weste" : "") + (d.helmet ? " · Helm" : "") + (d.kit ? " · Set" : "")
      + [["he", "Spreng"], ["flash", "Blend"], ["smoke", "Rauch"]].filter(n => d[n[0]]).map(n => " · " + n[1] + " " + d[n[0]]).join(""));
    set("roundHint", this.hint());
    const bar = this.$("roundProgress");
    if (bar) {
      const need = b.state === "planted" ? (d.kit ? ROUND_TIME.defuseKit : ROUND_TIME.defuse) : ROUND_TIME.plant;
      bar.style.display = b.progress > 0 && b.by === NetSys.peerId ? "block" : "none";
      if (bar.firstElementChild) bar.firstElementChild.style.width = Math.round(Util.clamp(b.progress / need, 0, 1) * 100) + "%";
    }
    if (this.buyOpen) { if (!this.canBuyNow(NetSys.peerId)) this.closeBuy(); else this._renderBuy(); }
  },

  openBuy() {
    if (!this.enabled() || !this.canBuyNow(NetSys.peerId)) return false;
    this.buyOpen = true; this._buyKey = "";
    const el = this.$("buyMenu");
    if (el) el.style.display = "flex";
    if (document.exitPointerLock) document.exitPointerLock();
    this._renderBuy();
    return true;
  },
  closeBuy() {
    if (!this.buyOpen) return;
    this.buyOpen = false;
    const el = this.$("buyMenu");
    if (el) el.style.display = "none";
    if (typeof Main !== "undefined" && MatchSys.st === "run" && !Game.state.dead) Main.lockPointer();
  },
  _renderBuy() {
    const list = this.$("buyList");
    if (!list) return;
    const d = this.me(), key = JSON.stringify(d);
    if (key === this._buyKey) return;
    this._buyKey = key;
    while (list.firstChild) list.removeChild(list.firstChild);
    Object.keys(ROUND_SHOP).forEach((item, i) => {
      const s = ROUND_SHOP[item], btn = document.createElement("button");
      const have = s.weapon ? d.primary === item : s.nade ? d[item] >= s.max : item === "vest" ? d.armor : d[item];
      btn.textContent = (s.key || (i + 1) % 10) + "  " + s.name + "  –  $" + s.price + (have ? "  ✓" : "");
      btn.disabled = !!have || d.money < s.price || (item === "kit" && this.teamOf(NetSys.peerId) !== this.defenders());
      btn.addEventListener("click", () => this.request({ a: "buy", item }));
      list.appendChild(btn);
    });
  },
  /* Zifferntasten im Kaufmenü */
  buyKey(code) {
    if (!this.buyOpen) return false;
    const m = /^Digit(\d)$/.exec(code);
    const item = m ? Object.keys(ROUND_SHOP)[(+m[1] + 9) % 10]
      : Object.keys(ROUND_SHOP).find(k => "Key" + ROUND_SHOP[k].key === code);
    if (!m && !item) return false;
    if (item) this.request({ a: "buy", item });
    return true;
  },
};
