"use strict";

/* Zentrale Spiel-Kontext-Objekte. Alle Module hängen ihre Systeme hier an,
   damit sie sich untereinander kennen (klassische Skripte, kein Modulsystem,
   damit das Spiel per Doppelklick auch offline läuft). */

const Game = {
  scene: null, camera: null, renderer: null, clock: null,
  state: {
    started: false, playing: false, dead: false,
    score: 0, kills: 0, elapsed: 0,
    mode: "single",          // 'single' | 'mp' (P2P)
    mapId: "stadt",          // aktives Spielfeld (World.MAPS)
  },
  settings: { sens: 1.0, fov: 75, volume: 0.8, sfxVolume: 1, ambientVolume: 1,
    quality: "high", showFps: false, weather: "clear", timeOfDay: "map",
    touchMode: "auto", touchScale: 1, leftHanded: false, haptics: true },
};

/* Gemeinsame Hilfsfunktionen */
const Util = {
  clamp(v, a, b) { return Math.max(a, Math.min(b, v)); },
  lerp(a, b, t) { return a + (b - a) * t; },
  rand(a, b) { return a + Math.random() * (b - a); },
  randInt(a, b) { return Math.floor(Util.rand(a, b + 1)); },
  pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; },

  /* GPU-Ressourcen eines Objekts (inkl. Kinder) freigeben */
  disposeGroup(obj) {
    obj.traverse(o => {
      if (!o.isMesh) return;
      if (o.geometry && o.geometry.dispose) o.geometry.dispose();
      const m = o.material;
      if (Array.isArray(m)) m.forEach(x => x && x.dispose());
      else if (m && m.dispose) m.dispose();
    });
  },
};