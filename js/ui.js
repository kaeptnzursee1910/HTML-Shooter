"use strict";

const STREET_NAMES = ["Hauptstraße", "Bahnhofstraße", "Gartenweg", "Ringstraße", "Mühlenweg", "Lindenallee",
  "Schulstraße", "Bergstraße", "Hafenstraße", "Kirchgasse", "Waldweg", "Marktstraße"];

/* UI: HUD (Leben, Munition, Waffe, Punkte), Minimap, Kill-Feed, Toasts,
   Treffermarker, Schadensrichtungs-Anzeige, Zielfernrohr-Overlay, Menüs,
   Einstellungen und Highscore (localStorage mit Fallback). */

const UISys = {
  el: {}, minimapCtx: null, _lastHud: {}, _feedCount: 0, _toastTimer: null,
  highScore: 0, settingsAvailable: true,

  init() {
    const $ = id => document.getElementById(id);
    this.el = {
      hud: $("hud"), healthBar: $("healthBar"), healthValue: $("healthValue"),
      weaponName: $("weaponName"), ammoCount: $("ammoCount"), reserveCount: $("reserveCount"),
      reloadHint: $("reloadHint"), scoreValue: $("scoreValue"), killValue: $("killValue"), timeValue: $("timeValue"),
      modeValue: $("modeValue"),
      hitmarker: $("hitmarker"), killFeed: $("killFeed"), toast: $("toast"),
      dmgIndicator: $("dmgIndicator"), damageFlash: $("damageFlash"), scope: $("scopeOverlay"),
      minimap: $("minimapCanvas"), bestScore: $("bestScore"), finalStats: $("finalStats"), newRecord: $("newRecord"),
    };
    this.minimapCtx = this.el.minimap.getContext("2d");

    // Highscore laden
    try { this.highScore = parseInt(localStorage.getItem("htmlshooter_highscore") || "0", 10) || 0; } catch (e) { this.settingsAvailable = false; }
    if (this.el.bestScore) this.el.bestScore.textContent = this.highScore > 0 ? ("Bestleistung: " + this.highScore) : "";

    // Einstellungen laden + Slider binden
    try {
      const s = JSON.parse(localStorage.getItem("htmlshooter_settings") || "null");
      if (s && typeof s === "object") Object.assign(Game.settings, s);
    } catch (e) { /* Fallback: Standardwerte */ }

    const bindSlider = (id, key, fmt) => {
      const slider = $(id), label = $(id + "Value");
      if (!slider) return;
      slider.value = Game.settings[key];
      if (label) label.textContent = fmt ? fmt(Game.settings[key]) : Game.settings[key];
      slider.addEventListener("input", () => {
        Game.settings[key] = parseFloat(slider.value);
        if (label) label.textContent = fmt ? fmt(Game.settings[key]) : slider.value;
        if (key === "volume") AudioSys.setVolume(Game.settings.volume);
        if (key === "sfxVolume" || key === "ambientVolume") AudioSys.applyMix();
        this.saveSettings();
      });
    };
    bindSlider("setSens", "sens", v => Math.round(v * 100) + "%");
    bindSlider("setFov", "fov", v => Math.round(v) + "°");
    bindSlider("setVolume", "volume", v => Math.round(v * 100) + "%");
    bindSlider("setSfx", "sfxVolume", v => Math.round(v * 100) + "%");
    bindSlider("setAmbient", "ambientVolume", v => Math.round(v * 100) + "%");

    this.updateHud();
    this.updateWeaponHud();
  },

  saveSettings() {
    if (!this.settingsAvailable) return;
    try { localStorage.setItem("htmlshooter_settings", JSON.stringify(Game.settings)); } catch (e) { /* egal */ }
  },

  getHighScore() { return this.highScore; },

  submitScore(score) {
    const isNew = score > this.highScore;
    if (isNew) {
      this.highScore = score;
      try { localStorage.setItem("htmlshooter_highscore", String(score)); } catch (e) { /* egal */ }
    }
    return isNew;
  },

  /* ---------- HUD ---------- */
  updateHud() {
    if (!this.el.healthBar) return;   // noch nicht initialisiert
    const hp = Math.max(0, Math.round(Player.hp));
    if (this._lastHud.hp !== hp) {
      this.el.healthBar.style.width = hp + "%";
      this.el.healthValue.textContent = hp;
      this.el.healthBar.style.background = hp > 50
        ? "linear-gradient(90deg,#37d67a,#8fe388)"
        : hp > 25 ? "linear-gradient(90deg,#e6b93c,#ffd24d)"
        : "linear-gradient(90deg,#d63737,#ff6b6b)";
      this._lastHud.hp = hp;
    }
    this.el.scoreValue.textContent = Game.state.score;
    this.el.killValue.textContent = Game.state.kills;
    if (this.el.modeValue) {
      if (NetSys.active && NetSys.matchMode === "rounds") {
        this.el.modeValue.textContent = "EINSATZ";
      } else if (NetSys.active && NetSys.isTeamMode()) {
        const red = Object.values(NetSys.stats).filter(s => s.team === "red").reduce((n, s) => n + s.k, 0);
        const blue = Object.values(NetSys.stats).filter(s => s.team === "blue").reduce((n, s) => n + s.k, 0);
        const me = NetSys.stats[NetSys.peerId];
        this.el.modeValue.textContent = "TEAM-DEATHMATCH · " + (me && me.team === "red" ? "ROT" : me && me.team === "blue" ? "BLAU" : "TEAM?") +
          " · " + red + " : " + blue;
      } else {
        this.el.modeValue.textContent = NetSys.active ? "FREI FÜR ALLE" : "";
      }
    }
    if (typeof SurvivalSys !== "undefined") SurvivalSys.updateHud();
  },

  /* Schnellleiste: getragene Waffen mit ihrer Zifferntaste, dahinter die Verbrauchsgüter */
  updateHotbar() {
    const bar = document.getElementById("hotbar");
    if (!bar) return;
    const show = WeaponSys.survival();
    const state = show ? SurvivalSys.localState() : null;
    const slots = !show ? [] : WeaponSys.ownedList().map((id, i) => {
      const kind = Object.keys(ITEM_DEFS).find(k => ITEM_DEFS[k].weapon === id);
      return { key: i < 9 ? String(i + 1) : "", kind, name: WEAPON_DEFS[id].name, on: id === WeaponSys.current,
        note: kind && SurvivalSys.qualityOf(state, kind) < 100 ? Math.ceil(SurvivalSys.qualityOf(state, kind)) + "%" : "" };
    });
    if (show) for (const [key, kinds] of [["G", ["cannedFood", "berries"]], ["T", ["water"]], ["C", ["bandage"]], ["H", ["medkit"]]]) {
      const kind = kinds.find(k => state.inventory[k] > 0);
      if (kind) slots.push({ key, kind, name: ITEM_DEFS[kind].name, note: "×" + state.inventory[kind], use: true });
    }
    const nade = show && SurvivalSys.throwable(state);
    if (nade) slots.push({ key: ".", kind: nade, name: ITEM_DEFS[nade].name, note: "×" + state.inventory[nade], use: true });
    const sig = JSON.stringify(slots);
    if (sig === this._hotbarSig) return;
    this._hotbarSig = sig;
    while (bar.firstChild) bar.removeChild(bar.firstChild);
    for (const s of slots) {
      const el = document.createElement("div"); el.className = "slot" + (s.on ? " on" : "") + (s.use ? " use" : "");
      el.title = s.name;
      const src = s.kind && ItemModels.icon(s.kind);
      if (src) { const img = document.createElement("img"); img.src = src; img.alt = ""; el.appendChild(img); }
      else { const t = document.createElement("span"); t.textContent = s.name; el.appendChild(t); }
      const k = document.createElement("b"); k.textContent = s.key; el.appendChild(k);
      if (s.note) { const n = document.createElement("i"); n.textContent = s.note; el.appendChild(n); }
      bar.appendChild(el);
    }
  },

  /* Kompass oben in der Mitte (Survival): Himmelsrichtungen, dazu Lager, eigenes Bett und
     die Kartenmarke mit Entfernung. Norden ist oben auf der Karte (-z), Grad im Uhrzeigersinn. */
  compassEntries(pos, yaw, targets) {
    const heading = ((-yaw * 180 / Math.PI) % 360 + 360) % 360;
    const at = bearing => ((bearing - heading + 540) % 360) - 180;          // -180 … 180, 0 = geradeaus
    const out = [["N", 0], ["NO", 45], ["O", 90], ["SO", 135], ["S", 180], ["SW", 225], ["W", 270], ["NW", 315]]
      .map(([label, bearing]) => ({ label, off: at(bearing), kind: "dir" }));
    for (const t of targets) {
      const dist = Math.hypot(t.x - pos.x, t.z - pos.z);
      if (dist < 6) continue;
      out.push({ label: t.label + " " + Math.round(dist) + " m", off: at(Math.atan2(t.x - pos.x, pos.z - t.z) * 180 / Math.PI), kind: t.kind });
    }
    return out.filter(e => Math.abs(e.off) <= 65);
  },

  updateCompass() {
    const bar = document.getElementById("compass");
    if (!bar || !SurvivalSys.enabled()) return;
    const targets = [];
    const camp = World.safeZones[0];
    if (camp) targets.push({ x: camp.x, z: camp.z, label: "⛺", kind: "camp" });
    const bed = SurvivalSys.bedOf(SurvivalSys._localId());
    if (bed) targets.push({ x: bed.x, z: bed.z, label: "🛏", kind: "bed" });
    const grave = SurvivalSys.graveOf(SurvivalSys._localId());
    if (grave) targets.push({ x: grave.x, z: grave.z, label: "☠", kind: "grave" });
    if (typeof MapUI !== "undefined" && MapUI.waypoint) targets.push({ x: MapUI.waypoint.x, z: MapUI.waypoint.z, label: "◆", kind: "mark" });
    if (NetSys.active) for (const id in NetSys.marks) targets.push({ x: NetSys.marks[id].x, z: NetSys.marks[id].z, label: "◆ " + NetSys.marks[id].name, kind: "mark" });
    const list = this.compassEntries(Player.pos, Game.state.yaw, targets);
    const sig = list.map(e => e.label + Math.round(e.off)).join();
    if (sig === this._compassSig) return;
    this._compassSig = sig;
    while (bar.firstChild) bar.removeChild(bar.firstChild);
    for (const e of list) {
      const el = document.createElement("span");
      el.className = e.kind; el.textContent = e.label;
      el.style.left = (50 + e.off / 65 * 48) + "%";
      bar.appendChild(el);
    }
  },

  updateWeaponHud() {
    if (!this.el.weaponName) return;   // noch nicht initialisiert
    this.updateHotbar();
    const info = WeaponSys.ammoInfo();
    this.el.weaponName.textContent = info.name;
    this.el.ammoCount.textContent = info.ammo;
    this.el.reserveCount.textContent = info.reserve === "" ? "" : "/ " + info.reserve;
    this._lastHud.ammo = -1;   // erzwingt Update bei nächstem Schuss
  },

  updateTime() {
    const t = Math.floor(Game.state.elapsed);
    const mm = String(Math.floor(t / 60)).padStart(2, "0");
    const ss = String(t % 60).padStart(2, "0");
    this.el.timeValue.textContent = mm + ":" + ss;
  },

  /* ---------- Treffermarker ---------- */
  showHitmarker(kill) {
    const hm = this.el.hitmarker;
    hm.classList.remove("show", "kill");
    void hm.offsetWidth;               // Reflow → Animation neu starten
    hm.classList.add("show");
    if (kill) hm.classList.add("kill");
  },

  /* ---------- Schadenszahl an einer Weltposition ---------- */
  damageNumber(pos, dmg, head, kill) {
    if (!pos || !(dmg > 0)) return;
    const v = new THREE.Vector3(pos.x, pos.y, pos.z).project(Game.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return;      // hinter uns / außerhalb
    const el = document.createElement("div");
    el.className = "dmgNum" + (head ? " head" : "") + (kill ? " kill" : "");
    el.textContent = String(Math.round(dmg));
    el.style.left = ((v.x * .5 + .5) * window.innerWidth + (Math.random() * 24 - 12)) + "px";
    el.style.top = ((-v.y * .5 + .5) * window.innerHeight) + "px";
    document.body.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.remove(); }, 950);
  },

  /* ---------- Todesinfo (MP): wer, womit, Respawn-Zeit ---------- */
  showDeath(who, detail) {
    const box = document.getElementById("deathInfo"); if (!box) return;
    document.getElementById("deathWho").textContent = who;
    document.getElementById("deathDetail").textContent = detail;
    box.style.display = "block";
  },
  setDeathDetail(detail) { const d = document.getElementById("deathDetail"); if (d) d.textContent = detail; },
  hideDeath() { const box = document.getElementById("deathInfo"); if (box) box.style.display = "none"; },

  /* ---------- Kill-Feed ---------- */
  killFeed(text) {
    const div = document.createElement("div");
    div.className = "feedItem";
    div.textContent = text;
    this.el.killFeed.appendChild(div);
    while (this.el.killFeed.children.length > 6) this.el.killFeed.removeChild(this.el.killFeed.firstChild);
    setTimeout(() => { if (div.parentNode) div.remove(); }, 3800);
  },

  /* ---------- Toast ---------- */
  toast(text) {
    const t = this.el.toast;
    t.textContent = text;
    t.classList.add("show");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove("show"), Math.max(1800, String(text).length * 45));   // lange Sätze länger
  },

  /* ---------- Schadensrichtungs-Anzeige ---------- */
  damageIndicator(angleRad) {
    const d = this.el.dmgIndicator;
    d.style.transform = "translate(-50%,-50%) rotate(" + (angleRad * 180 / Math.PI) + "deg)";
    d.classList.remove("show");
    void d.offsetWidth;
    d.classList.add("show");
    setTimeout(() => d.classList.remove("show"), 90);   // danach ausgeblendet (CSS-Transition)
    // roter Bildschirmblitz
    const f = this.el.damageFlash;
    f.style.opacity = ".9";
    setTimeout(() => f.style.opacity = "0", 130);
  },

  /* ---------- Zielfernrohr ---------- */
  setScope(on) {
    this.el.scope.classList.toggle("visible", on);
    document.getElementById("crosshair").style.display = on ? "none" : "";
  },

  /* ---------- Screens ---------- */
  showScreen(name) {
    this.screen = name;
    const restart = document.getElementById("btnRestartPause");
    if (restart) restart.style.display = NetSys.active && NetSys.code ? "none" : "";
    const wipe = document.getElementById("btnNewWorld");
    if (wipe) {
      wipe.style.display = SurvivalSys.enabled() && !(NetSys.active && NetSys.code) ? "" : "none";
      wipe.textContent = "Welt neu beginnen";
    }
    for (const id of ["overlayStart", "overlayPause", "overlayGameOver", "overlaySettings", "overlayNet", "overlayLobby", "overlayMatch"]) {
      const el = document.getElementById(id);
      if (el) { el.style.display = (id === name) ? "flex" : "none"; if (id === name) el.scrollTop = 0; }   // oben beginnen
    }
    this.el.hud.style.display = (name === null && Game.state.started && (!Game.state.dead || RoundSys.enabled())) ? "block" : "none";
  },

  /* ---------- Minimap ---------- */
  onRoad(r, p) {
    const dx = r.x2 - r.x1, dz = r.z2 - r.z1, len = dx * dx + dz * dz || 1;
    const t = Util.clamp(((p.x - r.x1) * dx + (p.z - r.z1) * dz) / len, 0, 1);
    return Math.hypot(p.x - r.x1 - dx * t, p.z - r.z1 - dz * t) <= r.w / 2 + 1;
  },

  minimapUpdate(playerPos, yaw) {
    const ctx = this.minimapCtx;
    const S = this.el.minimap.width;          // Canvas ist quadratisch
    const viewMeters = 150;                   // sichtbarer Bereich in Metern
    const scale = S / viewMeters;
    const px = x => (x - playerPos.x) * scale + S / 2;
    const pz = z => (z - playerPos.z) * scale + S / 2;

    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = "rgba(16,20,26,.82)";
    ctx.fillRect(0, 0, S, S);

    const chart = World.places.length ? ISLAND.chart() : null;
    if (chart) {                               // nur den sichtbaren Ausschnitt: die ganze Karte zu skalieren ist teuer
      const k = chart.width / ISLAND.SIZE, side = viewMeters * k;
      const sx = Util.clamp((playerPos.x + ISLAND.SIZE / 2) * k - side / 2, 0, chart.width - side);
      const sz = Util.clamp((playerPos.z + ISLAND.SIZE / 2) * k - side / 2, 0, chart.width - side);
      ctx.drawImage(chart, sx, sz, side, side, px(sx / k - ISLAND.SIZE / 2), pz(sz / k - ISLAND.SIZE / 2), S, S);
    }

    // Straßen (mit Namen der Straße, auf der man steht)
    ctx.strokeStyle = "#3a414d";
    let street = "";
    World._roads.forEach((r, i) => {
      if (Math.abs(r.x1 - playerPos.x) > viewMeters || Math.abs(r.z1 - playerPos.z) > viewMeters) { if (!this.onRoad(r, playerPos)) return; }
      ctx.lineWidth = Math.max(2, r.w * scale);
      ctx.beginPath(); ctx.moveTo(px(r.x1), pz(r.z1)); ctx.lineTo(px(r.x2), pz(r.z2)); ctx.stroke();
      if (!street && this.onRoad(r, playerPos)) street = STREET_NAMES[i % STREET_NAMES.length];
    });
    if (World.places.length) {                       // Inselkarte: Name des Ortes statt Straßennamen
      const place = World.places.find(p => !p.minor && Math.hypot(playerPos.x - p.x, playerPos.z - p.z) <= p.r);
      street = place ? place.name : "";
    }
    if (street !== this._street) {
      this._street = street;
      const label = document.getElementById("streetName");
      if (label) label.textContent = street;
    }

    // Gebäude/Strukturen
    for (const r of World.minimapRects) {
      const x0 = px(r.x - r.w / 2), z0 = pz(r.z - r.d / 2);
      const w = r.w * scale, h = r.d * scale;
      if (x0 > S || z0 > S || x0 + w < 0 || z0 + h < 0) continue;
      ctx.fillStyle = r.c || "#7c848e";
      ctx.globalAlpha = .75;
      ctx.fillRect(x0, z0, Math.max(1.5, w), Math.max(1.5, h));
    }
    ctx.globalAlpha = 1;

    // Sperrgebiet
    if (SurvivalSys.enabled() && SurvivalSys.zone) {
      const z = SurvivalSys.zone;
      ctx.fillStyle = "rgba(184,216,32,.22)"; ctx.strokeStyle = "#b8d820"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(px(z.x), pz(z.z), z.r * scale, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Pickups
    for (const p of WeaponSys.pickups) {
      if (!p.active) continue;
      const x = px(p.group.position.x), y = pz(p.group.position.z);
      if (x < -4 || y < -4 || x > S + 4 || y > S + 4) continue;
      ctx.fillStyle = p.kind === "weapon" ? "#ffc94d" : p.kind === "ammo" ? "#8fd66a" : "#ff6b6b";
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // eigener Nachlass: rotes Kreuz, außerhalb am Rand (am Handy gibt es keinen Kompass)
    const grave = SurvivalSys.enabled() && SurvivalSys.graveOf(SurvivalSys._localId());
    if (grave) {
      const x = Util.clamp(px(grave.x), 6, S - 6), y = Util.clamp(pz(grave.z), 6, S - 6);
      for (const [color, width] of [["#1a1a1a", 4.5], [MapUI.COLORS.grave, 2.5]]) {
        ctx.strokeStyle = color; ctx.lineWidth = width;
        ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke();
      }
    }

    // Versorgungsabwurf: außerhalb des Ausschnitts am Rand
    if (SurvivalSys.enabled()) for (const b of SurvivalSys.bags) {
      if (!b.id.startsWith("air-")) continue;
      const x = Util.clamp(px(b.x), 6, S - 6), y = Util.clamp(pz(b.z), 6, S - 6);
      ctx.fillStyle = "#ffc93c"; ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 1.5;
      ctx.fillRect(x - 4, y - 4, 8, 8); ctx.strokeRect(x - 4, y - 4, 8, 8);
    }

    // Gegner (nur wenn gesichtet oder nah)
    for (const e of EnemySys.enemies) {
      if (e.state !== "alive") continue;
      const dx = e.group.position.x - playerPos.x, dz = e.group.position.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (!e.alerted && d2 > 45 * 45) continue;
      const x = px(e.group.position.x), y = pz(e.group.position.z);
      ctx.fillStyle = e.typeId === "heavy" ? "#ff8c3a" : "#ff4d4d";
      ctx.beginPath();
      ctx.arc(x, y, e.typeId === "heavy" ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Mitspieler im eigenen Team (Gegner werden nicht verraten)
    if (typeof NetSys !== "undefined" && NetSys.active) {
      ctx.fillStyle = "#4db8ff";
      for (const id in NetSys.peers) {
        const p = NetSys.peers[id];
        if (p.hp <= 0 || !NetSys._sameTeam(NetSys.peerId, id) && NetSys.matchMode !== "coop") continue;
        ctx.beginPath(); ctx.arc(px(p.group.position.x), pz(p.group.position.z), 3.4, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Marken der Mitspieler: in deren Farbe, außerhalb am Rand
    if (typeof NetSys !== "undefined" && NetSys.active) for (const id in NetSys.marks) {
      const m = NetSys.marks[id];
      ctx.fillStyle = "#" + NetSys.colorOf(id).getHexString(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(Util.clamp(px(m.x), 6, S - 6), Util.clamp(pz(m.z), 6, S - 6), 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Wegpunkt: außerhalb des Ausschnitts am Rand
    if (typeof MapUI !== "undefined" && MapUI.waypoint) {
      const x = Util.clamp(px(MapUI.waypoint.x), 6, S - 6), y = Util.clamp(pz(MapUI.waypoint.z), 6, S - 6);
      ctx.fillStyle = MapUI.COLORS.way; ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Spieler (Dreieck in Blickrichtung)
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(Math.atan2(fz, fx));
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(7, 0); ctx.lineTo(-5, -4.5); ctx.lineTo(-5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Rahmen
    ctx.strokeStyle = "rgba(255,255,255,.25)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, S - 2, S - 2);
  },
};