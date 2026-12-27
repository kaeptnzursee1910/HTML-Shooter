/* Rundenmodus: Kaufen, Sprengsatz, Granaten, Bots, komplette Partie ohne Netz. */
"use strict";
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Sam");
const { RoundSys: R, NetSys: N, MatchSys: M, World, Player, Game, WeaponSys: W } = G;
const step = (seconds, dt = .05) => { for (let t = 0; t < seconds; t += dt) { N.update(dt); R.update(dt); } };
const realNow = Date.now; let skew = 0;

R.startSolo({ size: 3, skill: 1, win: 4 });
check(N.active && N.isHost && R.enabled() && Game.state.mapId === "rounds_depot", "Solo-Partie ohne Netz auf der Rundenkarte");
const ids = Object.keys(N.stats), team = t => ids.filter(i => N.stats[i].team === t);
check(ids.length === 6 && team("red").length === 3 && team("blue").length === 3, "Bots füllen beide Teams (3 gegen 3)");
M.startAt = 0; M.update(.01);
check(M.st === "run" && R.phase === "freeze" && N._frozen(), "Runde beginnt mit Kaufzeit, niemand bewegt sich");

// Karte: Wege von beiden Startpunkten zu beiden Zielorten
const map = World.MAPS.rounds_depot;
for (const from of [map.teamSpawns.red, map.teamSpawns.blue]) for (const site of map.bombSites) {
  const path = R.findPath(from, site);
  check(path.length > 5 && Math.hypot(path[path.length - 1].x - site.x, path[path.length - 1].z - site.z) < 3, "Weg von x=" + from.x + " zu Ziel " + site.name);
}

// Kaufen
const me = R.me();
check(me.money === 800 && W.ownedList().join() === "knife,pistol", "Start mit Messer, Pistole und 800");
check(R.buy(N.peerId, "rifle") !== "", "Zu wenig Geld für das Gewehr");
me.money = 5000;
R.request({ a: "buy", item: "rifle" }); R.request({ a: "buy", item: "vest" });
check(me.primary === "rifle" && me.armor && me.money === 5000 - 2900 - 650 && W.current === "rifle" && W.reserve.rifle === 90, "Gewehr und Weste gekauft");
check(R.damageMod(N.peerId, 40, false) < 40 && R.damageMod(N.peerId, 40, true) === 40, "Weste schützt den Körper, nicht den Kopf");
const spawnPos = Player.pos.clone();
Player.pos.set(0, 0, 0);
check(R.buy(N.peerId, "he") !== "", "Kaufen nur am Startpunkt");
Player.pos.copy(spawnPos);

// Bots kaufen nach dem ersten Sieg
step(8.3);
check(R.phase === "live" && !N._frozen(), "Nach der Kaufzeit geht es los");

// Partie: die Bots spielen; der Mensch steht am Start
let plants = 0, last = "";
const reasons = [];
G.UISys.toast = t => { if (/gewinnt die Runde/.test(t)) reasons.push(t.split("– ")[1]); if (/Sprengsatz liegt/.test(t)) plants++; };
let shots = 0; const orig = N._authoritativeShot.bind(N);
N._authoritativeShot = (a, s) => { shots++; return orig(a, s); };
for (let t = 0; t < 2000 && M.st === "run"; t += .05) { Date.now = () => realNow() + (skew += 50); step(.05); }
Date.now = realNow;
console.log("Runden:", R.round, JSON.stringify(R.score), "Legungen:", plants, "Schüsse:", shots, JSON.stringify(reasons));
check(M.st === "end" && (R.score.red === 4 || R.score.blue === 4), "Partie endet, ein Team erreicht 4 Runden");
check(shots > 30 && reasons.some(r => !/Zeit/.test(r)), "Bots finden und bekämpfen sich");
N.endSession();
check(!R.enabled() && R.phase === "off" && World.smokes.length === 0, "Sitzung sauber beendet");

// Sprengsatz von Hand
R.startSolo({ size: 3, skill: 0, win: 4 });
M.startAt = 0; M.update(.01);
for (const id in R.bots) R.bots[id].blind = 1e9;
const botThink = R._botThink; R._botThink = () => {};
step(8.3);
const att = R.attackers();
check(N.stats[N.peerId].team === att, "Mensch beginnt als Angreifer");
R.bomb.carrier = N.peerId;
const site = map.bombSites[0];
Player.pos.set(site.x, 0, site.z);
Game.keys.KeyE = true; step(1.5);
check(R.bomb.state === "carried" && R.bomb.progress > 1, "Legen braucht Zeit");
step(2); Game.keys.KeyE = false;
check(R.bomb.state === "planted" && R.bomb.site === 0, "Sprengsatz liegt an A");
const money = R.me().money;
step(41);
check(R.score[att] === 1 && R.phase !== "live" && R.me().money >= money + 3000, "Er zündet: Angreifer gewinnen und kassieren");
step(6);
check(R.round === 2 && R.phase === "freeze" && !Game.state.dead, "Nächste Runde, alle leben wieder");

// Entschärfen durch einen Verteidiger
step(8.3);
const def = Object.keys(N.stats).find(i => N.stats[i].team === R.defenders());
R.bomb.carrier = N.peerId; Player.pos.set(site.x, 0, site.z);
Game.keys.KeyE = true; step(3.5); Game.keys.KeyE = false;
Player.pos.set(-52, 0, 0);
N._actors[def].x = R.bomb.x; N._actors[def].z = R.bomb.z; N._actors[def].input.use = true;
R._data(def).kit = true;
for (let i = 0; i < 100 && R.phase === "live"; i++) { N._actors[def].lastInputAt = Date.now(); step(.05); }
check(R.bomb.state === "defused" && R.score[R.defenders()] === 1, "Mit Set in 4 s entschärft");
step(14);

// Granaten
check(R.round === 3 && R.phase === "live", "Runde 3 läuft");
const foe = Object.keys(N.stats).find(i => N.stats[i].team !== N.stats[N.peerId].team);
Player.pos.set(-50, 0, 0);
const a = N._actors[foe]; a.x = -42; a.z = 6; a.y = 0; a.input = Object.assign({}, a.input, { x: 0, z: 0 });
a.protectUntil = 0;
R.me().he = 1; R.throwNade(N.peerId, "he", 0, 0);
const nade = R.nades[0]; Object.assign(nade, { x: -42, y: .5, z: 7, vx: 0, vy: 0, vz: 0, t: .05 });
step(.1);
check(a.hp < 100 && R.me().he === 0, "Sprenggranate verletzt Gegner (" + a.hp + " LP)");
const eyes = [new G.THREE.Vector3(-50, 1.6, 14), new G.THREE.Vector3(-30, 1.6, 14)];
const before = World.losBlocked(eyes[0], eyes[1]);
R.me().smoke = 1; R.throwNade(N.peerId, "smoke", 0, 0);
Object.assign(R.nades[0], { x: -40, y: .1, z: 14, vx: 0, vy: 0, vz: 0, t: .02 });
step(.1);
check(!before && World.losBlocked(eyes[0], eyes[1]) && !World.losBlocked(eyes[0], eyes[1], true), "Rauch nimmt die Sicht");
step(16);
check(!World.losBlocked(eyes[0], eyes[1]) && World.smokes.length === 0, "Rauch verzieht sich");
Player.pos.set(-50, 0, 0); Game.state.yaw = 0;
R.me().flash = 1; R.throwNade(N.peerId, "flash", 0, 0);
Object.assign(R.nades[0], { x: -50, y: 1, z: -4, vx: 0, vy: 0, vz: 0, t: .02 });
step(.1);
check(R._flash > 1, "Blendgranate blendet");

// Tod: Waffe fällt, Bombe fällt, kein Wiedereinstieg
R.bomb.carrier = N.peerId; R.bomb.state = "carried"; R.me().primary = "rifle";
Player.pos.set(-50, 0, 0); N._protectUntil = 0;
R.hurt(N.peerId, 500, foe, "rifle", null);
check(Game.state.dead && R.drops.length === 1 && R.drops[0].wid === "rifle" && R.bomb.state === "dropped" && R.me().primary === null, "Tod: Waffe und Sprengsatz bleiben liegen");
step(4);
check(Game.state.dead, "Kein Wiedereinstieg in der laufenden Runde");
const mine = R.teamOf(N.peerId), mates = Object.keys(N.peers).filter(k => R.teamOf(k) === mine);
R._spectate();
const first = R.specId;
R.cycleSpectate(); R._spectate();
check(mates.length > 1 && mates.includes(first) && R.specId !== first && R.hint().includes(N.nameOf(R.specId)), "Zuschauen: lebende Mitspieler durchschalten");
N._actors[first].protectUntil = 0; R.hurt(first, 500, null, "bomb", null); step(.1);
const seen = new Set(); for (let i = 0; i < 4; i++) { R.cycleSpectate(); R._spectate(); seen.add(R.specId); }
check(!seen.has(first) && seen.size === mates.length - 1, "Zuschauen überspringt Tote");
R._botThink = botThink;

// Seitenwechsel
R.round = 3; R.nextRound();
check(R.swapped && R.attackers() === "blue" && R.me().money === 800, "Seitenwechsel nach Runde 3 (bis 4)");
N.endSession();
// E2: Bots werfen Granaten
R.startSolo({ size: 2, skill: 1, win: 4, map: "rounds_depot" });
M.startAt = 0; M.update(.01);
R._botThink = () => {}; step(8.3); R._botThink = botThink;
{
  const bots = Object.keys(R.bots), thrower = bots.find(i => R.teamOf(i) !== R.teamOf(N.peerId)), a = N._actors[thrower];
  const bot = R.bots[thrower], mate = bots.find(i => i !== thrower && R.teamOf(i) === R.teamOf(thrower));
  Object.assign(a, { x: -30, z: 0 }); Player.pos.set(-14, 0, 0); Object.assign(N._actors[mate], { x: -14, z: 2 });
  const random = Math.random; Math.random = () => .9;
  R._data(thrower).he = 1; bot.nade = 0;
  check(!R._botNade(thrower, a, bot, Player.pos, -Math.PI / 2, 16, .1) && R._data(thrower).he === 1, "Kein Wurf, wenn ein Mitspieler am Ziel steht");
  N._actors[mate].x = -55; bot.nade = 0;
  check(R._botNade(thrower, a, bot, Player.pos, -Math.PI / 2, 16, .1) && R._data(thrower).he === 0 && R.nades.length === 1, "Bot wirft auf mittlere Entfernung");
  Math.random = random;
  R._botThink = () => {};                                   // nur die Granate, keine Kugeln
  Game.state.dead = false; Player.hp = 100; N._protectUntil = 0;
  let landed = null; const det = R._detonate.bind(R);
  R._detonate = n => { landed = Math.hypot(n.x - Player.pos.x, n.z - Player.pos.z); det(n); };
  step(2.5);
  R._detonate = det; R._botThink = botThink;
  check(landed !== null && landed < 8 && Player.hp < 90, "Bot-Granate trifft ein stehendes Ziel (" + (landed === null ? "-" : landed.toFixed(1)) + " m, " + Math.round(Player.hp) + " LP)");
}
N.endSession();

// F3: Waffe ablegen und Piepen
R.startSolo({ size: 2, skill: 1, win: 4, map: "rounds_depot" });
M.startAt = 0; M.update(.01);
R._botThink = () => {}; step(8.3);
{
  R.me().primary = "rifle"; Game.state.dead = false; Player.hp = 100; Player.pos.set(-50, 0, 0); Game.state.yaw = 0;
  for (const i in R.bots) Object.assign(N._actors[i], { x: 40, z: 40 });
  R.request({ a: "drop" });
  check(R.me().primary === null && R.drops.length === 1 && R.drops[0].wid === "rifle", "Waffe abgelegt");
  Player.pos.set(R.drops[0].x, 0, R.drops[0].z); step(.5);
  check(R.drops.length === 1, "Der Werfer nimmt sie nicht sofort zurück");
  step(1.5);
  check(R.drops.length === 0 && R.me().primary === "rifle", "Nach kurzer Zeit wieder aufgehoben");
  let beeps = 0; const sp = G.AudioSys.spatial; G.AudioSys.spatial = () => beeps++;
  Object.assign(R.bomb, { state: "planted", x: 40, z: -30, site: 0, left: 40, carrier: null });
  step(5); const early = beeps; R.bomb.left = 6; beeps = 0; step(5);
  check(early >= 4 && beeps > early * 3, "Piepen wird schneller (" + early + " → " + beeps + " je 5 s)");
  const snap = JSON.parse(JSON.stringify(R._state(N.peerId)));
  R.bomb.left = 0; N.isHost = false; R.onState(snap); beeps = 0; R._beep = 0;
  for (let i = 0; i < 100; i++) R._beepBomb(.05);
  N.isHost = true;
  check(snap.bomb.left > 0 && beeps >= 8 && beeps < 60, "Auch beim Gast piept es im Takt (" + beeps + " je 5 s)");
  G.AudioSys.spatial = sp;
}
R._botThink = botThink; N.endSession();

// Zweite Karte: Wege und eine komplette Bot-Partie
R.startSolo({ size: 3, skill: 1, win: 4, map: "rounds_yard" });
check(Game.state.mapId === "rounds_yard", "Frachthof ist wählbar");
const yard = World.MAPS.rounds_yard;
for (const from of [yard.teamSpawns.red, yard.teamSpawns.blue]) for (const site of yard.bombSites) {
  const path = R.findPath(from, site), end = path[path.length - 1];
  check(path.length > 5 && Math.hypot(end.x - site.x, end.z - site.z) < 3, "Frachthof: Weg von x=" + from.x + " zu Ziel " + site.name);
}
M.startAt = 0; M.update(.01);
N._authoritativeShot = orig; reasons.length = 0;
G.UISys.toast = t => { if (/gewinnt die Runde/.test(t)) reasons.push(t.split("– ")[1]); };
for (let t = 0; t < 2000 && M.st === "run"; t += .05) { Date.now = () => realNow() + (skew += 50); step(.05); }
Date.now = realNow;
console.log("Frachthof:", R.round, JSON.stringify(R.score), JSON.stringify(reasons));
check(M.st === "end" && reasons.some(r => !/Zeit/.test(r)), "Frachthof: Bot-Partie endet mit Gefechten");
R.cfg.map = "rounds_depot";
N.endSession();

// Gast über einen simulierten Datenkanal
const H = makeInstance("Hosti"), C = makeInstance("Gasti");
const queue = [];
const send = function (x) { queue.push([this.peer, x]); };
const a1 = { readyState: "open", send, close() {} }, b1 = { readyState: "open", send, close() {} };
a1.peer = b1; b1.peer = a1;
const pump = () => { for (let n = 0; queue.length && n < 20000; n++) { const [dc, x] = queue.shift(); if (dc.onmessage) dc.onmessage({ data: x }); } };
H.NetSys.init(); C.NetSys.init(); H.NetSys.isHost = true; C.NetSys.isHost = false;
H.els.matchMode = Object.assign(H.els.matchMode || {}, {}); H.NetSys.startSession = (o => function (f) { return o.call(this, f || "rounds"); })(H.NetSys.startSession);
H.NetSys._wireDataChannel(a1, "guest1"); C.NetSys._wireDataChannel(b1, "host");
a1.onopen(); b1.onopen(); pump();
check(H.NetSys.matchMode === "rounds" && C.NetSys.matchMode === "rounds" && C.Game.state.mapId === "rounds_depot", "Gast landet im Rundenmodus auf der Rundenkarte");
H.RoundSys.cfg.size = 3; H.RoundSys.cfg.win = 4;
H.MatchSys.startRound(); pump();
for (const X of [H, C]) { X.MatchSys.startAt = 0; X.MatchSys.update(.01); }
const both = (sec, dt = .05) => { for (let t = 0; t < sec; t += dt) { for (const X of [H, C]) { X.NetSys.update(dt); X.RoundSys.update(dt); } pump(); } };
both(.6);
const gid = C.NetSys.peerId;
check(C.RoundSys.phase === "freeze" && C.RoundSys.round === 1 && Object.keys(C.NetSys.stats).length === 6, "Gast kennt Runde und alle sechs Spieler");
check(Object.keys(C.NetSys.peers).length === 5, "Gast sieht fünf Avatare (Host und Bots)");
H.RoundSys._data(gid).money = 4000; H.RoundSys._sendState(gid); pump();
C.RoundSys.request({ a: "buy", item: "rifle" }); pump();
check(H.RoundSys._data(gid).primary === "rifle" && C.RoundSys.me().primary === "rifle" && C.WeaponSys.current === "rifle" && C.RoundSys.me().money === 1100, "Gast kauft, der Host bucht");
check(!H.RoundSys.hasWeapon(gid, "sniper") && H.RoundSys.hasWeapon(gid, "rifle"), "Nur gekaufte Waffen schießen");
H.RoundSys._botThink = () => {};
both(8.3);
C.RoundSys.me().he = 0; H.RoundSys._data(gid).he = 1; H.RoundSys._sendState(gid); pump();
C.RoundSys.throwKey("he"); pump();
check(H.RoundSys.nades.length === 1 && C.RoundSys.nades.length === 1 && H.RoundSys._data(gid).he === 0, "Wurf des Gasts: Granate fliegt bei beiden");
both(3);
H.NetSys._actors[gid].protectUntil = 0;
H.RoundSys.hurt(gid, 500, null, "bomb", null); pump(); both(5);
check(C.Game.state.dead && H.NetSys._actors[gid].hp === 0, "Toter Gast bleibt tot bis zur nächsten Runde");
H.RoundSys.nextRound(); pump(); both(.6);
check(!C.Game.state.dead && H.NetSys._actors[gid].hp === 100, "Neue Runde belebt ihn wieder");

// Beitritt und Abbruch mitten in der Runde
const count = (team) => Object.keys(H.NetSys.stats).filter(id => H.NetSys.stats[id].team === team).length;
const alive = () => Object.keys(H.NetSys.stats).filter(id => H.RoundSys._alive(id)).length;
both(8.3);
check(H.RoundSys.phase === "live", "Runde läuft wieder");
H.RoundSys.bomb.carrier = gid; H.RoundSys.bomb.state = "carried";
const gx = H.NetSys._actors[gid].x;
b1.send = () => {}; H.NetSys._markPeerDisconnected(gid); both(.2);
check(H.RoundSys.bomb.state === "dropped" && Math.abs(H.RoundSys.bomb.x - gx) < 1, "Abbruch: Sprengsatz liegt dort, wo der Gast stand");
const L = makeInstance("Spaet");
const a2 = { readyState: "open", send, close() {} }, b2 = { readyState: "open", send, close() {} };
a2.peer = b2; b2.peer = a2;
L.NetSys.init(); L.NetSys.isHost = false;
const before2 = alive();
H.NetSys._wireDataChannel(a2, "guest2"); L.NetSys._wireDataChannel(b2, "host"); a2.onopen(); b2.onopen(); pump();
const lid = L.NetSys.peerId;
both(.2); for (const X of [L]) { X.NetSys.update(.05); X.RoundSys.update(.05); } pump();
check(H.NetSys._actors[lid].hp === 0 && L.Game.state.dead && alive() === before2, "Später Beitritt: bis zur nächsten Runde tot, niemand verschwindet");
H.RoundSys.nextRound(); pump(); both(.6); L.NetSys.update(.05); pump();
const connected = id => !(H.NetSys._actors[id] && H.NetSys._actors[id].disconnectedAt);
check(["red", "blue"].every(t => Object.keys(H.NetSys.stats).filter(id => H.NetSys.stats[id].team === t && connected(id)).length === 3), "Nächste Runde: wieder 3 gegen 3");
check(H.NetSys._actors[lid].hp === 100 && !L.Game.state.dead, "Neuzugang spielt mit");

// Solo-Pause und Rückkehr zur gewählten Karte
G.Main.selectMap("stadt");
R.startSolo({ size: 2, skill: 1, win: 4 }); R.startSolo({ size: 2, skill: 1, win: 4 });
G.UISys.showScreen("overlayPause");
check(G.Main.soloPaused(), "Pausenmenü hält die Solo-Partie an");
G.UISys.showScreen(null);
check(!G.Main.soloPaused(), "Weiter beendet die Pause");
N.endSession();
check(Game.state.mapId === "stadt", "Nach der Partie wieder auf der gewählten Karte");
{ /* Rundenbester: meiste Abschüsse im Siegerteam */
  const keepStats = N.stats, red = ["r1"], blue = ["b1"];
  N.stats = { r1: { team: "red", name: "Rot" }, b1: { team: "blue", name: "Blau" } };
  R.roundKills = {}; R.roundKills[blue[0]] = 3; R.roundKills[red[0]] = 1;
  const best = R.bestOfRound("red"), none = (R.roundKills = {}, R.bestOfRound("red"));
  R.phase = "live"; R.roundKills = { [red[0]]: 2 }; let said = ""; const keep = R.announce; R.announce = t => { said = t; };
  R._endRound("red", "Test"); R.announce = keep;
  check(best.id === red[0] && best.kills === 1 && !none && /Rundenbester: .* \(2 Abschüsse\)/.test(said), "Rundenbester wird genannt (" + said + ")");
  N.stats = keepStats;
}
done("ROUNDS");
