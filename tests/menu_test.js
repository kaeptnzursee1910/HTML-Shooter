/* Menüknöpfe sind wirklich verdrahtet: Klicks lösen die Aktionen aus. */
"use strict";
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Menu");
const click = id => { const el = G.els[id]; if (!el || !el.on.click) { check(false, "Knopf " + id + " ohne Klick-Aktion"); return; } el.on.click({ preventDefault() {}, stopPropagation() {} }); };

for (const id of ["openworld", "frontier", "downtown", "jungle", "alps", "stadt"]) {
  click("btnMap_" + id);
  check(G.Game.state.mapId === id, "Kartenwahl " + id);
}
click("btnMap_openworld"); click("btnStart");
check(G.Game.state.started && G.Game.state.mapId === "openworld", "Spielen startet die gewählte Karte");
click("btnRestartPause");
check(G.Game.state.started && !G.RoundSys.enabled(), "Neustart im Einzelspiel");
click("btnMenuPause");
check(!G.Game.state.started && G.UISys.screen === "overlayStart", "Hauptmenü");
const set = (id, v) => { G.document.getElementById(id).value = v; };
set("soloSize", "2"); set("soloSkill", "0"); set("soloWin", "4"); set("soloMap", "rounds_yard");
click("btnSoloRounds");
check(G.RoundSys.enabled() && G.Game.state.mapId === "rounds_yard" && Object.keys(G.NetSys.stats).length === 4, "Einsatz gegen Bots mit Auswahl");
click("btnRestartPause");
check(G.RoundSys.enabled() && G.Game.state.mapId === "rounds_yard", "Neustart im Einsatz startet die Partie neu");
click("btnMenuPause");
check(!G.NetSys.active && G.Game.state.mapId === "openworld", "Hauptmenü stellt die gewählte Karte wieder her");
click("btnSoloDm");
check(G.RoundSys.dm() && Object.keys(G.NetSys.stats).length === 4, "Team-Deathmatch gegen Bots");
click("btnRestartPause");
check(G.RoundSys.dm() && G.Game.state.mapId === "rounds_yard", "Neustart im Deathmatch");
click("btnMenuPause");
const lights = () => G.WeaponSys.torch.intensity;
check(lights() === 0 && G.WeaponSys.toggleTorch() === true && lights() > 0 && G.WeaponSys.toggleTorch() === false && lights() === 0, "Taschenlampe an und aus");
G.WeaponSys.toggleTorch(); G.WeaponSys.reset();
check(lights() === 0, "Neue Partie: Lampe aus");
{
  const W = G.WeaponSys, st = G.Game.state, realNow = performance.now;
  let t = 100000; performance.now = () => t;
  const burst = () => { W.reset(); st.pitch = 0; W.switchTo("pistol"); W.switchAnim = 0; for (let i = 0; i < 5; i++) { t += 200; W.cooldown = 0; W.fire(); } return st.pitch; };
  const settle = () => { for (let i = 0; i < 60; i++) { t += 50; W.update(.05, G.Player.pos, 0); } return st.pitch; };
  const up = burst();
  check(up > .03, "Dauerfeuer zieht das Zielen nach oben (" + up.toFixed(3) + ")");
  check(Math.abs(settle()) < .002, "… und es erholt sich nach der Feuerpause");
  const again = burst(); st.pitch -= again; W.pulled(again);
  check(Math.abs(settle()) < .002, "Selbst ausgeglichen: kein Nachsacken");
  performance.now = realNow;
}
{
  const S = G.SurvivalSys;
  G.Main.selectMap("openworld"); click("btnStart");
  check(/Tagesrucksack.*Stoff 0\/4/.test(S.nextGoal(S.localState())), "Erstes Ziel: Rucksack");
  S.localState().equip.backpack = "packSmall";
  check(/Axt/.test(S.nextGoal(S.localState())), "Danach: Axt");
  S.localState().inventory.wood = 7; S._savePersistentState(); S.reset();
  check(S.localState().inventory.wood === 7, "Stand wird gespeichert");
  const b = G.document.getElementById("btnNewWorld");
  G.UISys.showScreen("overlayPause");
  check(b.style.display === "", "Knopf im Survival sichtbar");
  click("btnNewWorld"); check(S.localState().inventory.wood === 7, "Erster Klick fragt nur nach");
  click("btnNewWorld"); check(!S.localState().inventory.wood && !S.localState().equip.backpack, "Zweiter Klick: Welt beginnt neu");
}
{
  const fire = (bag, type, ev) => (bag[type] || []).forEach(f => f(ev));
  check(typeof G.windowListeners === "object" && typeof G.documentListeners === "object", "Ereignisse im Test erreichbar");
  let stopped = false; const key = target => ({ code: "Space", target, preventDefault() { stopped = true; }, repeat: false });
  G.Game.keys.Space = false; fire(G.documentListeners, "keydown", key({ tagName: "INPUT" }));
  check(!stopped && !G.Game.keys.Space, "Leertaste bleibt im Eingabefeld beim Feld");
  fire(G.documentListeners, "keydown", key({ tagName: "BODY" }));
  check(stopped && G.Game.keys.Space, "Im Spiel zählt sie");
  G.Game.keys.KeyW = true; fire(G.windowListeners, "blur", {});
  check(!G.Game.keys.KeyW && !G.Game.keys.Space, "Fensterwechsel lässt alle Tasten los");
}
// Netzwerkpartie: Pausenmenü bietet keinen Neustart, der den Raum schließen würde
G.NetSys.init(); G.NetSys.isHost = true; G.NetSys.connected = true; G.NetSys.code = "1234"; G.NetSys.startSession("ffa");
G.UISys.showScreen("overlayPause");
check(G.els.btnRestartPause.style.display === "none", "Netzwerk: Neustart-Knopf ausgeblendet");
click("btnRestartPause");
check(G.NetSys.active && G.NetSys.code === "1234", "Netzwerk: Neustart beendet die Sitzung nicht");
click("btnMenuPause");
check(!G.NetSys.active, "Netzwerk: Hauptmenü verlässt die Partie");
G.UISys.showScreen("overlayPause");
check(G.els.btnRestartPause.style.display === "", "Danach ist Neustart wieder da");
done("MENU");
