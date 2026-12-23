"use strict";
/* Alle Karten: Startpunkte frei. Arenen: beide Seiten, Versorgung und Zielorte erreichbar, keine Sicht von Start zu Start. */
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Arenen");
const { World, Main } = G;
const V = (x, z) => new (G.Game.camera.position.constructor)(x, World.heightAt(x, z) + 1.6, z);
const blockedAt = (x, z) => { const y = World.heightAt(x, z); return World.colliders.some(c => x > c.minX - .4 && x < c.maxX + .4 && z > c.minZ - .4 && z < c.maxZ + .4 && c.maxY > y + .4 && c.minY < y + 1.8); };
function reach(from, half) {
  const step = 1, seen = new Set(), key = (i, j) => i + "," + j, open = [[Math.round(from.x), Math.round(from.z)]];
  seen.add(key(...open[0]));
  while (open.length) {
    const [i, j] = open.pop();
    for (const [a, b] of [[i + step, j], [i - step, j], [i, j + step], [i, j - step]]) {
      if (Math.abs(a) > half.x || Math.abs(b) > half.z || seen.has(key(a, b)) || blockedAt(a, b)) continue;
      seen.add(key(a, b)); open.push([a, b]);
    }
  }
  return p => [-1, 0, 1].some(dx => [-1, 0, 1].some(dz => seen.has(key(Math.round(p.x) + dx, Math.round(p.z) + dz))));
}
for (const id of Object.keys(World.MAPS)) {
  Main.selectMap(id, 123456);
  G.Game.scene.updateMatrixWorld && G.Game.scene.updateMatrixWorld(true);
  const m = World.MAPS[id];
  const points = [["Start", m.spawn], ...Object.entries(m.teamSpawns || {})];
  check(points.every(([, p]) => !blockedAt(p.x, p.z)), id + ": Startpunkte frei (" + points.filter(([, p]) => blockedAt(p.x, p.z)).map(p => p[0]) + ")");
  if (!m.navHalf) continue;
  const can = reach(m.teamSpawns.red, m.navHalf);
  check(can(m.teamSpawns.blue), id + ": Gegenseite erreichbar");
  const missed = World.pickupSpots.filter(p => !can(p));
  check(!missed.length, id + ": alle " + World.pickupSpots.length + " Versorgungspunkte erreichbar (" + missed.map(p => p.x + "/" + p.z) + ")");
  check((m.bombSites || []).every(can), id + ": Zielorte erreichbar");
  let seeing = 0;
  for (const dz of [-8, -4, 0, 4, 8]) for (const ez of [-8, -4, 0, 4, 8]) {
    const a = m.teamSpawns.red, b = m.teamSpawns.blue;
    if (!World.losBlocked(V(a.x, a.z + dz), V(b.x, b.z + ez))) seeing++;
  }
  check(seeing <= (/^tdm_/.test(id) ? 0 : 1), id + ": keine Sicht von Start zu Start (" + seeing + ")");
}
done("ARENAS");
