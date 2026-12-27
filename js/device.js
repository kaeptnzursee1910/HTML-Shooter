"use strict";

/* DeviceSys: Grafikqualität, FPS-Anzeige, Wetter/Tageszeit (nur Optik, pro Gerät),
   Touch-Optionen, Vibration, Vollbild, Wachhalten und Installation als App (PWA). */
const QUALITY = {
  low:    { ratio: 1,    shadows: false, map: 1024 },
  medium: { ratio: 1.25, shadows: true,  map: 1024 },
  high:   { ratio: 1.75, shadows: true,  map: 2048 },
};
const TIME_OF_DAY = { map: null, morning: .6, evening: .42, night: .12 };
const WEATHER = { clear: [1, 1], fog: [.25, .45], rain: [.5, .65] };   // Faktoren für Nebelbeginn/-ende

const DeviceSys = {
  _frames: 0, _time: 0, _fpsEl: null,
  _fogSet: null, _fogBase: null,
  _rain: null, _lock: null, _locking: false,

  settings() { return Game.settings; },

  init() {
    const s = this.settings(), $ = id => document.getElementById(id);
    const bind = (id, key, apply) => {
      const el = $(id);
      if (!el) return;
      if (el.type === "checkbox") el.checked = !!s[key]; else el.value = s[key];
      el.addEventListener("change", () => {
        s[key] = el.type === "checkbox" ? el.checked : el.type === "range" ? parseFloat(el.value) : el.value;
        UISys.saveSettings();
        if (apply) apply.call(this);
      });
    };
    bind("setQuality", "quality", this.applyQuality);
    bind("setFps", "showFps", this.applyFps);
    bind("setWeather", "weather", this.applyWeather);
    bind("setTime", "timeOfDay", this.applyWeather);
    bind("setTouch", "touchMode", () => {                  // nie mitten in einer Partie neu laden
      if (typeof NetSys === "undefined" || !NetSys.active) location.reload();
      else UISys.toast("Touch-Steuerung gilt nach dem Neuladen der Seite");
    });
    bind("setTouchSize", "touchScale", this.applyTouch);
    bind("setLefty", "leftHanded", this.applyTouch);
    bind("setHaptics", "haptics");
    const full = $("btnFullscreen");
    if (full) full.addEventListener("click", () => this.toggleFullscreen());
    this.applyQuality(); this.applyFps(); this.applyWeather(); this.applyTouch();
    document.addEventListener("visibilitychange", () => { if (document.hidden) this._lock = null; });
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol))
      navigator.serviceWorker.register("sw.js").catch(() => {});
  },

  applyQuality() {
    const q = QUALITY[this.settings().quality] || QUALITY.high;
    if (!Game.renderer) return;
    Game.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.ratio));
    Game.renderer.setSize(innerWidth, innerHeight);
    const sun = Game.sun;
    if (!sun) return;
    sun.castShadow = q.shadows;
    if (sun.shadow.mapSize.x !== q.map) {
      sun.shadow.mapSize.set(q.map, q.map);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
  },

  applyFps() {
    this._fpsEl = document.getElementById("fps");
    if (this._fpsEl) this._fpsEl.style.display = this.settings().showFps ? "block" : "none";
  },

  applyWeather() {
    const t = TIME_OF_DAY[this.settings().timeOfDay];
    World.timeOverride = typeof t === "number" ? t : null;
  },

  applyTouch() {
    const s = this.settings(), b = document.body;
    if (!b || !b.classList) return;
    b.classList.toggle("lefty", !!s.leftHanded);
    if (b.style.setProperty) b.style.setProperty("--tscale", String(Util.clamp(+s.touchScale || 1, .7, 1.4)));
    if (typeof TouchSys !== "undefined" && TouchSys.enabled) TouchSys.placeJoystick();
  },

  buzz(ms) {
    if (!this.settings().haptics || typeof TouchSys === "undefined" || !TouchSys.enabled) return;
    if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {}
  },

  toggleFullscreen() {
    try {
      const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  },

  /* Bildschirm bleibt an, solange gespielt wird */
  _keepAwake() {
    if (!navigator.wakeLock) return;
    if (Game.state.playing && !this._lock && !this._locking && !document.hidden) {
      this._locking = true;
      navigator.wakeLock.request("screen").then(l => {
        this._lock = l; this._locking = false;
        l.addEventListener("release", () => { if (this._lock === l) this._lock = null; });
      }).catch(() => { this._locking = false; });
    } else if (!Game.state.playing && this._lock) { this._lock.release().catch(() => {}); this._lock = null; }
  },

  /* Das lauteste besetzte Fahrzeug ist zu hören: das eigene voll, fremde mit der Entfernung leiser */
  engineMix() {
    let best = null, level = 0;
    for (const v of VehicleSys.vehicles) {
      const own = VehicleSys.driving === v || VehicleSys.riding === v;
      if (v.disabled || !(own || v.driverId)) continue;
      const l = own ? 1 : Math.max(0, 1 - Math.hypot(v.x - Game.camera.position.x, v.z - Game.camera.position.z) / 60) * .8;
      if (l > level) { level = l; best = v; }
    }
    return best ? { level, revs: Math.min(1, Math.abs(best.speed) / best.type.max), water: !!best.type.water } : { level: 0, revs: 0, water: false };
  },
  _engineFrame() {
    if (typeof VehicleSys === "undefined") return;
    const m = this.engineMix();
    AudioSys.engine(Game.state.playing ? m.level : 0, m.revs, m.water);
  },

  _weatherFrame(dt) {
    /* Survival: das Wetter gehört zur Welt (World.wet); sonst gilt die Einstellung dieses Geräts */
    const survival = typeof SurvivalSys !== "undefined" && SurvivalSys.enabled();
    const w = survival ? "rain" : WEATHER[this.settings().weather] ? this.settings().weather : "clear";
    const amount = survival ? World.wet : 1;
    const fog = Game.scene && Game.scene.fog;
    if (fog) {
      if (!this._fogSet || fog.near !== this._fogSet[0] || fog.far !== this._fogSet[1]) this._fogBase = [fog.near, fog.far];
      fog.near = this._fogBase[0] * (1 - (1 - WEATHER[w][0]) * amount); fog.far = this._fogBase[1] * (1 - (1 - WEATHER[w][1]) * amount);
      this._fogSet = [fog.near, fog.far];
    }
    const rain = w === "rain" ? amount : 0;
    const cam = Game.camera.position;
    AudioSys.rain(Game.state.playing ? rain * (AudioSys.isIndoor(cam) ? .35 : 1) : 0);
    if (!rain) { if (this._rain) this._rain.visible = false; return; }
    if (!this._rain) {
      const n = 700, pos = new Float32Array(n * 6);
      for (let i = 0; i < n; i++) {
        const x = Util.rand(-18, 18), y = Util.rand(0, 16), z = Util.rand(-18, 18);
        pos.set([x, y, z, x, y - .45, z], i * 6);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      this._rain = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xaecbe8, transparent: true, opacity: .45 }));
      this._rain.frustumCulled = false;
    }
    if (this._rain.parent !== Game.scene) Game.scene.add(this._rain);
    this._rain.visible = true;
    this._rain.material.opacity = .45 * rain;
    /* unter Dächern regnet es nicht: Tropfen über Gebäuden in der Nähe ausblenden */
    const roofs = World.buildings.filter(b => Math.abs(cam.x - b.cx) < 18 + b.w / 2 && Math.abs(cam.z - b.cz) < 18 + b.d / 2);
    const a = this._rain.geometry.attributes.position, p = a.array;
    for (let i = 0; i < p.length; i += 6) {
      let y = p[i + 1] - 22 * dt;
      if (y < .45) y += 16;
      const x = cam.x + p[i], z = cam.z + p[i + 2];
      const dry = roofs.some(b => Math.abs(x - b.cx) < b.w / 2 && Math.abs(z - b.cz) < b.d / 2);
      p[i + 1] = y; p[i + 4] = dry ? y : y - .45;
    }
    a.needsUpdate = true;
    this._rain.position.set(cam.x, cam.y - 7, cam.z);
  },

  frame(dt) {
    this._weatherFrame(dt);
    this._engineFrame();
    this._keepAwake();
    if (!this.settings().showFps || !this._fpsEl) return;
    this._frames++; this._time += dt;
    if (this._time >= .5) {
      this._fpsEl.textContent = Math.round(this._frames / this._time) + " FPS";
      this._frames = 0; this._time = 0;
    }
  },
};
