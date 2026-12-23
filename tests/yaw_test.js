"use strict";
/* Team-Starts: man blickt zur Kartenmitte, nicht gegen die Außenwand. */
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Blick");
const { Main, NetSys, World, Game } = G;
for (const map of ["tdm_city", "tdm_downtown", "tdm_jungle", "tdm_alps", "rounds_depot", "rounds_yard", "rounds_quarry"]) {
  Main.selectMap(map, 123456);
  NetSys.peerId = "a"; NetSys.matchMode = map.startsWith("rounds") ? "rounds" : "tdm";
  for (const team of ["red", "blue"]) {
    NetSys.stats = { a: { team } };
    const p = NetSys._findTeamSpawn("a", []);
    const toMid = p && (-Math.sin(p.yaw) * -p.x - Math.cos(p.yaw) * -p.z) / Math.hypot(p.x, p.z);
    check(toMid > .9, map + " " + team + ": Blick zur Mitte (" + (toMid || 0).toFixed(2) + ")");
  }
}
done("YAW");
