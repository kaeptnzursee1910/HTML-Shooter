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
/* Grenzland: keine Wand an der Nahtstelle zur Wildnis */
Main.selectMap("frontier", 123456);
let step = 0, at = "";
for (let a = -396; a <= 396; a += 6) for (let o = 360; o < 440; o += 5) {
  for (const [x1, z1, x2, z2] of [[o, a, o + 5, a], [-o, a, -o - 5, a], [a, o, a, o + 5], [a, -o, a, -o - 5]]) {
    const d = Math.abs(W.heightAt(x2, z2) - W.heightAt(x1, z1)) / 5;
    const was = Math.abs(W.oldHeightAt(x2, z2) - W.oldHeightAt(x1, z1)) / 5;
    const excess = d - Math.max(.8, was);                 // Gebirgsflanken waren schon immer steil
    if (excess > step) { step = excess; at = x1 + "/" + z1; }
  }
}
check(step < .15, "Grenzland: sanfter Wildnisrand (Überschuss " + step.toFixed(2) + " bei " + at + ")");

/* Echter Ladeweg: alte Spielstände ziehen genau einmal um */
for (const [marker, fn] of [[undefined, "oldHeightAt"], [2, "midHeightAt"]]) {
  Main.selectMap("frontier", 123456);
  let bx = 0, bz = 0, most = 0;
  for (let i = -420; i <= 420; i += 6) for (let j = -60; j <= 420; j += 6) {
    const d = Math.abs(W.heightAt(i, j) - W[fn](i, j));
    if (d > most) { most = d; bx = i; bz = j; }
  }
  const y = W[fn](bx, bz);
  const structures = [["a", "foundation", 0], ["b", "wall", 0], ["c", "roof", 3.2]].map(([id, type, dy]) => ({ id: id + (marker || 0), type, x: bx, y: y + dy, z: bz, yaw: 0, hp: 100 }));
  S._savePersistentState();
  const saved = JSON.parse(G.localStorageGet(S._storageKey()));
  saved.state.structures = structures;
  if (marker === undefined) delete saved.terrain; else saved.terrain = marker;
  G.localStorageSet(S._storageKey(), JSON.stringify(saved));
  const ys = () => structures.map(r => (S.structures.find(q => q.id === r.id) || {}).y);
  S._loadPersistentState();
  const first = ys(), ground = W.heightAt(bx, bz);
  check(most > 2 && first.length === 3 && first.every(Number.isFinite) && Math.abs(first[0] - ground) < .01 && Math.abs(first[2] - ground - 3.2) < .01,
    "Stand " + (marker || "ohne Marke") + " zieht als Ganzes um (" + most.toFixed(1) + " m)");
  S._savePersistentState(); S._loadPersistentState();
  check(ys().every((v, i) => Math.abs(v - first[i]) < .01), "zweites Laden verschiebt nichts");
}
/* Alpenpass: keine senkrechten Wände neben der Serpentine */
Main.selectMap("openworld", 123456);
{
  const z = W._openWorldZones.find(q => q.grades && q.grades.length);
  const slope = (x, dz) => { const h = W.heightAt(z.ox + x, z.oz + dz);
    return Math.max(Math.abs(W.heightAt(z.ox + x + 1, z.oz + dz) - h), Math.abs(W.heightAt(z.ox + x, z.oz + dz + 1) - h)); };
  const spots = [];
  for (let x = -40; x <= 60; x++) for (let dz = 120; dz <= 155; dz++) spots.push([x, dz, slope(x, dz)]);
  const grades = z.grades.splice(0);
  let worst = 0;                                            // steiler als das Naturgelände daneben?
  for (const [x, dz, s] of spots) worst = Math.max(worst, s - Math.max(1.6, slope(x, dz)));
  z.grades.push(...grades);
  check(worst < .5, "Gipfel des Passes ohne künstliche Steilwand (Überschuss " + worst.toFixed(2) + " m je m)");
}
/* Spielstand 3: Bauten am Pass ziehen mit den neuen Böschungen mit */
{
  Main.selectMap("openworld", 123456);
  let bx = 0, bz = 0, most = 0;
  const z = W._openWorldZones.find(q => q.grades && q.grades.length);
  for (let x = -90; x <= 90; x += 3) for (let dz = -10; dz <= 165; dz += 3) {
    const d = Math.abs(W.heightAt(z.ox + x, z.oz + dz) - W._legacy(() => W.heightAt(z.ox + x, z.oz + dz)));
    if (d > most) { most = d; bx = z.ox + x; bz = z.oz + dz; }
  }
  const rec = { id: "p3", type: "foundation", x: bx, y: W._legacy(() => W.heightAt(bx, bz)), z: bz, yaw: 0, hp: 100 };
  S._settleStructures([rec], 3);
  check(most > 5 && Math.abs(rec.y - W.heightAt(bx, bz)) < .01, "Stand 3 zieht am Pass mit (" + most.toFixed(1) + " m)");
}
/* Nach dem Nachsetzen darf nichts schweben, was vorher auf seinem Boden stand (Vergleich mit der alten Geländeform) */
for (const map of ["openworld", "frontier"]) {
  const collect = legacy => {
    const I = makeInstance("Schweben" + legacy + map), R = I.World;
    if (legacy) { const o = R._heightAtLocal; R._heightAtLocal = function (...a) { return this._legacy(() => o.apply(this, a)); }; }
    I.Main.selectMap(map, 123456); I.Game.scene.updateMatrixWorld(true);
    const M = new I.Game.camera.matrix.constructor(), out = [];
    I.Game.scene.traverse(m => {
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox && m.geometry.computeBoundingBox) m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox; if (!bb) return;
      const add = mat => {
        const b = bb.clone().applyMatrix4(mat), x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
        if (b.max.x - b.min.x > 30 || b.max.z - b.min.z > 30) return;
        const ground = [];
        for (const px of [b.min.x, x, b.max.x]) for (const pz of [b.min.z, z, b.max.z]) ground.push(R.heightAt(px, pz));
        out.push({ x, z, gap: b.min.y - Math.max(...ground) });
      };
      if (m.isInstancedMesh) for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, M); add(M.clone().premultiply(m.matrixWorld)); }
      else add(m.matrixWorld);
    });
    return out;
  };
  const before = collect(true), after = collect(false);
  const floating = before.length === after.length ? after.filter((o, i) => o.gap > 1 && before[i].gap <= 1) : null;
  check(floating && floating.length === 0, map + ": nichts schwebt neu (" + (floating ? floating.length + (floating[0] ? " bei " + Math.round(floating[0].x) + "/" + Math.round(floating[0].z) : "") : "Anzahl verschieden") + ")");
}
done("BORDER");
