"use strict";

/* Große Karte: Überblick über die ganze Welt mit Basis, Fahrzeugen, Händler, Abwurf,
   Mitspielern und einem selbst gesetzten Wegpunkt. Gegner werden nie gezeigt. */
const MapUI = {
  open: false, waypoint: null, _timer: 0, _mapId: null,

  init() {
    const $ = id => document.getElementById(id);
    this.el = $("mapScreen"); this.canvas = $("bigMap"); this.ctx = this.canvas.getContext("2d");
    $("btnMapClose").addEventListener("click", () => this.close());
    $("btnMapClear").addEventListener("click", () => { this.waypoint = null; NetSys.shareMark(null); this.draw(); });
    this.canvas.addEventListener("pointerdown", e => {
      const r = this.canvas.getBoundingClientRect();
      if (!r.width) return;
      this.pick((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    });
  },

  show() {
    if (this.open || !Game.state.started || Game.state.dead) return false;
    this.open = true;
    this.el.style.display = "flex";
    Main.mouseDown = false;
    Game.state.playing = false;
    if (typeof TouchSys !== "undefined") TouchSys.release();
    if (document.exitPointerLock) document.exitPointerLock();
    this.draw();
    return true;
  },
  close(noLock) {
    if (!this.open) return;
    this.open = false;
    this.el.style.display = "none";
    if (!noLock && !Game.state.dead && !(typeof MatchSys !== "undefined" && MatchSys.holdsScreen())) Main.lockPointer();
  },

  /* Kartenausschnitt: die ganze spielbare Fläche */
  extent() { const n = World.navHalf(); return Math.max(n.x, n.z) + 8; },

  /* Klick (0..1): Wegpunkt setzen; auf den bestehenden getippt wird er entfernt */
  pick(u, v) {
    const e = this.extent(), x = (u - .5) * 2 * e, z = (v - .5) * 2 * e;
    const old = this.waypoint;
    this.waypoint = old && Math.hypot(old.x - x, old.z - z) < e * .04 ? null : { x, z };
    NetSys.shareMark(this.waypoint);
    this.draw();
  },

  /* Alles, was eingezeichnet wird (auch für Tests) */
  markers() {
    const out = [], add = (kind, x, z, label) => out.push({ kind, x, z, label });
    if (SurvivalSys.enabled()) {
      const z = SurvivalSys.zone;
      if (z) add("zone", z.x, z.z, "Sperrgebiet");
      for (const t of World.traders) add("trader", t.x, t.z, "Händler");
      const mine = SurvivalSys._ownerKey(typeof NetSys !== "undefined" && NetSys.peerId);
      const bed = SurvivalSys.bedOf(SurvivalSys._localId());
      for (const s of SurvivalSys.structures) if (s.type === "bench" || s.type === "storage")
        add(s.type, s.x, s.z, s.type === "bench" ? "Werkbank" : "Kiste");
      if (bed) add("bed", bed.x, bed.z, "Bett");
      const grave = SurvivalSys.graveOf(SurvivalSys._localId());
      if (grave) add("grave", grave.x, grave.z, "Nachlass");
      for (const b of SurvivalSys.bags) if (b.id.startsWith("air-")) add("air", b.x, b.z, "Abwurf");
    }
    for (const v of VehicleSys.vehicles) if (v.hp > 0) add("car", v.x, v.z, v.type.name);
    if (typeof NetSys !== "undefined" && NetSys.active) for (const id in NetSys.peers) {
      const p = NetSys.peers[id];
      if (p.hp > 0 && (NetSys.matchMode === "coop" || NetSys._sameTeam(NetSys.peerId, id)))
        add("mate", p.group.position.x, p.group.position.z, NetSys.nameOf(id));
    }
    if (this.waypoint) add("way", this.waypoint.x, this.waypoint.z,
      "Ziel " + Math.round(Math.hypot(this.waypoint.x - Player.pos.x, this.waypoint.z - Player.pos.z)) + " m");
    return out;
  },

  COLORS: { trader: "#f2c14e", bench: "#c98d52", storage: "#a9825a", bed: "#7fe08a", grave: "#ff6b5e", air: "#ffc93c", car: "#e8edf2", mate: "#4db8ff", way: "#ff5fd2", zone: "#b8d820" },

  draw() {
    if (!this.open) return;
    const c = this.ctx, S = this.canvas.width, e = this.extent(), k = S / (2 * e);
    const px = x => (x + e) * k, pz = z => (z + e) * k;
    c.clearRect(0, 0, S, S);
    c.fillStyle = "#1b222b"; c.fillRect(0, 0, S, S);
    const chart = World.places.length ? ISLAND.chart() : null;
    if (chart) { const h = ISLAND.SIZE / 2; c.drawImage(chart, px(-h), pz(-h), 2 * h * k, 2 * h * k); }
    c.strokeStyle = chart ? "#3a3d42" : "#414a57";
    for (const r of World._roads) {
      c.lineWidth = Math.max(2, r.w * k);
      c.beginPath(); c.moveTo(px(r.x1), pz(r.z1)); c.lineTo(px(r.x2), pz(r.z2)); c.stroke();
    }
    c.globalAlpha = .7;
    for (const r of World.minimapRects) {
      c.fillStyle = r.c || "#7c848e";
      c.fillRect(px(r.x - r.w / 2), pz(r.z - r.d / 2), Math.max(2, r.w * k), Math.max(2, r.d * k));
    }
    c.globalAlpha = 1;
    c.font = "bold " + Math.round(S / 42) + "px sans-serif"; c.textAlign = "center";
    const text = (t, x, y, color) => {
      c.lineWidth = 3; c.strokeStyle = "#10141a"; c.strokeText(t, x, y); c.fillStyle = color; c.fillText(t, x, y);
    };
    const zone = SurvivalSys.enabled() && SurvivalSys.zone;
    if (zone) {
      c.fillStyle = "rgba(184,216,32,.2)"; c.strokeStyle = this.COLORS.zone; c.lineWidth = 2;
      c.beginPath(); c.arc(px(zone.x), pz(zone.z), zone.r * k, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    c.font = "bold " + Math.round(S / (World.places.length > 20 ? 56 : 36)) + "px sans-serif";
    for (const p of World.places) if (!p.minor) text(p.name, px(p.x), pz(p.z) + (p.label || S / 24), "#fff");
    c.font = "bold " + Math.round(S / 42) + "px sans-serif";
    const labelled = {};
    for (const m of this.markers()) {
      const x = px(m.x), y = pz(m.z), color = this.COLORS[m.kind], size = S / 90;
      c.fillStyle = color; c.strokeStyle = "#10141a"; c.lineWidth = 2;
      c.beginPath();
      if (m.kind === "mate" || m.kind === "way") c.arc(x, y, size, 0, Math.PI * 2);
      else c.rect(x - size, y - size, size * 2, size * 2);
      c.fill(); c.stroke();
      /* gleichartige Zeichen dicht beieinander nur einmal beschriften */
      const cell = m.label + "|" + Math.round(x / (S / 8)) + "|" + Math.round(y / (S / 8));
      if (!labelled[cell] && !(m.kind === "car" && World.places.length > 20)) { labelled[cell] = true; text(m.label, x, y - size - 4, color); }   // viele Autos: Namen verdecken sonst die Orte
    }
    const yaw = Game.state.yaw;
    c.save();
    c.translate(px(Player.pos.x), pz(Player.pos.z));
    c.rotate(Math.atan2(-Math.cos(yaw), -Math.sin(yaw)));
    c.fillStyle = "#fff"; c.strokeStyle = "#10141a"; c.lineWidth = 2;
    c.beginPath(); c.moveTo(S / 55, 0); c.lineTo(-S / 80, -S / 100); c.lineTo(-S / 80, S / 100); c.closePath(); c.fill(); c.stroke();
    c.restore();
  },

  /* Pro Frame: offene Karte nachführen, Wegpunkt beim Kartenwechsel verwerfen */
  update(dt) {
    if (this._mapId !== Game.state.mapId) { this._mapId = Game.state.mapId; this.waypoint = null; this.close(true); }
    if (!this.open) return;
    if (Game.state.dead) { this.close(true); return; }
    if ((this._timer -= dt) > 0) return;
    this._timer = .25;
    this.draw();
  },
};
