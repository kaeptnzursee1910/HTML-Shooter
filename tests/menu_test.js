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
