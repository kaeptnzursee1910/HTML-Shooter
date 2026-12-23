"use strict";
/* Fließende Übergänge: keine Kanten an den Regionsgrenzen, Bäume stehen auf dem Boden, alte Basen ziehen mit. */
const { makeInstance, check, done } = require("./harness");
const G = makeInstance("Grenze");
const { World: W, Main, SurvivalSys: S, Game } = G;
for (const map of ["openworld", "frontier"]) {
  Main.selectMap(map, 123456);
  /* Entlang der Grenzen: sanft. Am Gebirgsrand waren die Hänge schon vorher steil, dort zählt „nicht steiler als zuvor". */
  let worst = 0, where = "";
  const slope = (fn, x, z, dx, dz) => Math.abs(W[fn](x + dx, z + dz) - W[fn](x, z)) / 4;
  for (let along = -380; along <= 380; along += 10) for (let off = -60; off < 60; off += 4) {
    for (const [x, z, dx, dz] of [[off, along, 4, 0], [along, off, 0, 4]]) {
      const now = slope("heightAt", x, z, dx, dz), excess = now - Math.max(.8, slope("oldHeightAt", x, z, dx, dz));
      const graded = W._openWorldZones.some(q => q.grades.some(g => Math.hypot(x - q.ox - g.x1, z - q.oz - g.z1) < 30));
      if (!graded && excess > worst) { worst = excess; where = x + "/" + z; }
    }
  }
  check(worst < .15, map + ": keine Steilkante an den Grenzen (Überschuss " + worst.toFixed(2) + " bei " + where + ")");
  for (let v = -390; v <= 390; v += 30) check(Math.abs(W.heightAt(0, v)) < .01 && Math.abs(W.heightAt(v, 0)) < .01, map + ": Grenzlinie flach bei " + v);
  G.Game.scene.updateMatrixWorld(true);
  const trunks = W.treeSpots.map(t => { const c = W.colliders.find(c => Math.abs((c.minX + c.maxX) / 2 - t.x) < .01 && Math.abs((c.minZ + c.maxZ) / 2 - t.z) < .01); return c && t; }).filter(Boolean);
  let loose = 0, seen = 0;
  for (const m of W.shootTargets) {
    const p = m.geometry && m.geometry.parameters;
    if (!p || p.radiusTop === undefined || p.radiusTop > .4 || !(p.height > 1.2)) continue;       // Baumstämme
    const at = m.getWorldPosition(new (Game.camera.position.constructor)());
    if (!trunks.some(t => Math.abs(t.x - at.x) < .05 && Math.abs(t.z - at.z) < .05)) continue;
    seen++; const base = at.y - p.height / 2;                    // Abstand zum Boden wie vor dem Nachsetzen
    if (Math.abs(base - W.heightAt(at.x, at.z)) > .9) loose++;
  }
  check(seen > 100 && loose === 0, map + ": Bäume stehen auf dem Boden (" + loose + " von " + seen + " nicht)");
}
/* Alter Stand: Basis nahe der Grenze wird als Ganzes versetzt */
Main.selectMap("openworld", 123456);
let x = 0, z = 0, shift = 0;
for (let i = -100; i <= 100; i += 4) for (let j = -100; j <= 100; j += 4) {
  const d = W.heightAt(i, j) - W.oldHeightAt(i, j);
  if (Math.abs(d) > Math.abs(shift)) { shift = d; x = i; z = j; }
}
check(Math.abs(shift) > 2, "Stelle mit deutlicher Geländeänderung (" + shift.toFixed(1) + " bei " + x + "/" + z + ")");
const oldY = W.oldHeightAt(x, z);
const list = [["a", "foundation", 0, 0], ["b", "wall", 2, 0], ["c", "roof", 0, 3.2]].map(([id, type, dx, dy]) => ({ id, type, x: x + dx, y: oldY + dy, z, yaw: 0, hp: 100 }));
const far = { id: "d", type: "foundation", x: -300, y: W.oldHeightAt(-300, -300), z: -300, yaw: 0, hp: 100 };
S._settleStructures(list.concat(far));
check(Math.abs(list[0].y - W.heightAt(x, z)) < .01, "Fundament steht auf dem neuen Boden");
check(Math.abs(list[1].y - list[0].y) < .01 && Math.abs(list[2].y - list[0].y - 3.2) < .01, "Wand und Dach bleiben am Fundament");
check(Math.abs(far.y - W.heightAt(-300, -300)) < .01, "Ferne Basis eigenständig");
done("BORDER");
