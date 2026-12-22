"use strict";

/* MatchSys: Rundenablauf im Multiplayer (host-autoritativ).
   Zustände: none (kein MP) → lobby (Warteraum) → count (3-2-1) → run → end (Ergebnis) → count/lobby …
   Der Host sendet bei jeder Änderung und an jeden Neuankömmling den ganzen Zustand {t:'match', …};
   alle Zeiten sind Netzzeit (Uhr des Hosts, NetSys.netNow()). Modi: Deathmatch (dm) und
   Team-Deathmatch (tdm: zwei Teams, kein Friendly Fire). Ende: Fraglimit oder Zeit. */

const MatchSys = {
  st: "none",
  cfg: { mode: "dm", frag: 20, mins: 5 },
  startAt: 0, endAt: 0, teams: {}, results: [], winner: "", reason: "",
  _appliedStart: 0, _barT: 0, _lobbyT: 0, _lastCount: -1, _flashT: 0,
  TEAMS: [{ n: "ROT", c: 0xd84a3a, css: "#ff7a68" }, { n: "BLAU", c: 0x3a7bd8, css: "#6fa8ff" }],

  $(id) { return document.getElementById(id); },
  reset() {
    this.st = "none"; this.startAt = this.endAt = 0; this.teams = {}; this.results = []; this._appliedStart = 0; this._lastCount = -1;
    const c = this.$("matchCount"); if (c) c.style.display = "none";
    const b = this.$("matchBar"); if (b) b.style.display = "none";
  },

  frozen() { return this.st !== "none" && this.st !== "run"; },          // Lobby, Countdown, Ergebnis: weder Bewegung noch Schaden
  holdsScreen() { return this.st === "lobby" || this.st === "end"; },
  isTeam() { return this.cfg.mode === "tdm"; },
  teamOf(id) { return this.isTeam() && this.teams[id] !== undefined ? this.teams[id] : -1; },
  sameTeam(id) { const a = this.teamOf(id); return a >= 0 && a === this.teamOf(NetSys.peerId); },
  teamColor(id) { const t = this.teamOf(id); return t >= 0 ? this.TEAMS[t].c : null; },
  teamScore(t) {
    let n = 0;
    for (const id in NetSys.stats) if (this.teams[id] === t) n += NetSys.stats[id].k;
    return n;
  },
  _members() { return Object.keys(NetSys.stats).filter(id => !NetSys.stats[id].away); },

  /* ---------- Zustand senden / empfangen ---------- */
  snapshot() {
    return { t: "match", st: this.st, cfg: this.cfg, startAt: this.startAt, endAt: this.endAt, teams: this.teams,
             results: this.results, winner: this.winner, reason: this.reason };
  },
  broadcast() { if (NetSys.isHost && NetSys.connected) NetSys._send(this.snapshot()); },

  onMsg(m) {
    if (NetSys.isHost || !["lobby", "count", "run", "end"].includes(m.st)) return;
    const c = m.cfg || {};
    this.cfg = { mode: c.mode === "tdm" ? "tdm" : "dm", frag: Util.clamp(c.frag | 0 || 20, 1, 200), mins: Util.clamp(c.mins | 0 || 5, 1, 60) };
    this.teams = {};
    if (m.teams && typeof m.teams === "object") for (const id of Object.keys(m.teams).slice(0, 16)) this.teams[id] = m.teams[id] === 1 ? 1 : 0;
    this.results = Array.isArray(m.results) ? m.results.slice(0, 16).map(r => ({
      id: String(r.id || ""), name: NetSys._clean(r.name), k: r.k | 0, d: r.d | 0, team: r.team === 0 || r.team === 1 ? r.team : -1 })) : [];
    this.winner = String(m.winner || "").slice(0, 40); this.reason = String(m.reason || "").slice(0, 12);
    this._apply(m.st, Number(m.startAt) || 0, Number(m.endAt) || 0);
  },

  _apply(st, startAt, endAt) {
    if (st === "lobby") { this.st = "lobby"; this.startAt = this.endAt = 0; this._showLobby(); }
    else if (st === "count" || st === "run") {
      const was = this.st;
      this.startAt = startAt; this.endAt = endAt;
      if (startAt !== this._appliedStart) { this._appliedStart = startAt; this._roundReset(NetSys.netNow() - startAt > 6000); }  // Nachzügler mitten in der Runde behalten die Bilanz
      this.st = NetSys.netNow() >= startAt ? "run" : "count";
      if (was === "lobby" || was === "end" || was === "none" || startAt !== this._appliedStart) this._enterPlay();
      else if (was !== "count" && was !== "run") this._enterPlay();
    } else if (st === "end") { this.st = "end"; this._showEnd(); }
    this._recolor();
  },

  /* ---------- Host: Aktionen ---------- */
  enterLobby() {                                    // beim Start der MP-Sitzung (Host und Gast)
    if (this.st !== "none") return;
    this.st = "lobby";
    if (NetSys.isHost) this.broadcast();
    this._showLobby();
  },
  setCfg(c) {
    if (!NetSys.isHost || this.st !== "lobby") return;
    this.cfg = { mode: c.mode === "tdm" ? "tdm" : "dm", frag: Util.clamp(c.frag | 0 || 20, 1, 200), mins: Util.clamp(c.mins | 0 || 5, 1, 60) };
    this.broadcast(); this._lobbyT = 0;
  },
  _assignTeams() {
    this.teams = {};
    if (!this.isTeam()) return;
    const ids = this._members().sort((a, b) => (a === NetSys.peerId ? -1 : b === NetSys.peerId ? 1 : a < b ? -1 : 1));
    ids.forEach((id, i) => { this.teams[id] = i % 2; });
  },
  startRound() {
    if (!NetSys.isHost || (this.st !== "lobby" && this.st !== "end")) return;
    this._assignTeams();
    this.startAt = NetSys.netNow() + 4000;
    this.endAt = this.startAt + this.cfg.mins * 60000;
    this.results = []; this.winner = ""; this.reason = "";
    this._appliedStart = this.startAt;
    this._roundReset();
    this.st = "count";
    this._enterPlay();
    this.broadcast();
  },
  backToLobby() {
    if (!NetSys.isHost || this.st !== "end") return;
    this.st = "lobby"; this.broadcast(); this._showLobby();
  },
  onJoin(id) {                                      // Host: neuer Spieler in laufender Teamrunde → ausgleichen
    if (!NetSys.isHost || !this.isTeam() || this.teams[id] !== undefined) return;
    const cnt = [0, 0]; for (const k in this.teams) if (!(NetSys.stats[k] && NetSys.stats[k].away)) cnt[this.teams[k]]++;
    this.teams[id] = cnt[0] <= cnt[1] ? 0 : 1;
    this.broadcast(); this._recolor();
  },
  onKill() {                                        // Host: Fraglimit prüfen
    if (!NetSys.isHost || this.st !== "run") return;
    const lim = this.cfg.frag;
    let hit = false;
    if (this.isTeam()) hit = this.teamScore(0) >= lim || this.teamScore(1) >= lim;
    else for (const id in NetSys.stats) if (NetSys.stats[id].k >= lim) hit = true;
    if (hit) this.finish("frag");
  },
  finish(reason) {
    if (!NetSys.isHost || this.st !== "run") return;
    this.results = NetSys.standings().map(r => ({ id: r.id, name: r.rawName, k: r.k, d: r.d, team: this.teamOf(r.id) }));
    if (this.isTeam()) {
      const a = this.teamScore(0), b = this.teamScore(1);
      this.winner = a === b ? "Unentschieden" : "Team " + this.TEAMS[a > b ? 0 : 1].n + " gewinnt";
    } else {
      const r = this.results;
      this.winner = !r.length ? "" : (r.length > 1 && r[0].k === r[1].k && r[0].d === r[1].d) ? "Unentschieden" : r[0].name + " gewinnt";
    }
    this.reason = reason; this.st = "end";
    this.broadcast(); this._showEnd();
  },
  onPromoted(off) {                                 // neuer Host: Zeiten in die eigene Uhr umrechnen
    if (this.startAt) this.startAt -= off;
    if (this.endAt) this.endAt -= off;
    this._appliedStart = this.startAt;
    this.broadcast();
  },

  /* ---------- Tick ---------- */
  update(dt) {
    if (this.st === "none") return;
    const now = NetSys.netNow();
    if (this.st === "count") {
      const left = this.startAt - now, n = Math.ceil(left / 1000);
      if (left <= 0) { this.st = "run"; this._flash("LOS!", 900); AudioSys.hitmarker && AudioSys.hitmarker(true); }
      else if (n !== this._lastCount && n <= 3) { this._lastCount = n; this._flash(String(n), 1100); AudioSys.hitmarker && AudioSys.hitmarker(false); }
    }
    if (this.st === "run" && NetSys.isHost && now >= this.endAt) this.finish("time");
    if (this._flashT > 0 && (this._flashT -= dt) <= 0) { const c = this.$("matchCount"); if (c) c.style.display = "none"; }
    this._barT -= dt;
    if (this._barT <= 0) { this._barT = .25; this._updateBar(); }
    this._lobbyT -= dt;
    if (this._lobbyT <= 0 && this.st === "lobby") { this._lobbyT = .5; this._renderLobby(); }
  },

  _flash(txt, ms) {
    const c = this.$("matchCount"); if (!c) return;
    c.textContent = txt; c.style.display = "block"; this._flashT = ms / 1000;
  },
  _updateBar() {
    const b = this.$("matchBar"); if (!b) return;
    if (this.st !== "run" && this.st !== "count") { b.style.display = "none"; return; }
    const left = Math.max(0, Math.round(((this.st === "count" ? this.endAt - this.startAt : this.endAt - NetSys.netNow())) / 1000));
    const mm = Math.floor(left / 60), ss = left % 60, tm = mm + ":" + (ss < 10 ? "0" : "") + ss;
    b.textContent = this.isTeam()
      ? "ROT " + this.teamScore(0) + " : " + this.teamScore(1) + " BLAU  ·  " + tm + "  ·  Ziel " + this.cfg.frag
      : "Ziel " + this.cfg.frag + " Kills  ·  " + tm;
    b.style.display = "block";
  },

  /* ---------- Runde starten / Bildschirme ---------- */
  _roundReset(keepStats) {
    if (!keepStats) for (const id in NetSys.stats) { NetSys.stats[id].k = 0; NetSys.stats[id].d = 0; }
    if (!keepStats) { Game.state.kills = 0; Game.state.score = 0; }
    Game.state.dead = false; NetSys._respawnTimer = 0; UISys.hideDeath();
    Player.reset(); WeaponSys.reset(); NetSys._placeFair(); NetSys._protect();
    UISys.updateHud();
  },
  _enterPlay() {
    for (const id of ["overlayLobby", "overlayMatch"]) { const e = this.$(id); if (e) e.style.display = "none"; }
    UISys.showScreen(null);
    if (typeof Main !== "undefined") Main.lockPointer();
  },
  _releaseInput() {
    Game.state.playing = false;
    if (typeof Main !== "undefined") Main.mouseDown = false;
    try { document.exitPointerLock(); } catch (e) {}
    if (typeof TouchSys !== "undefined" && TouchSys.enabled) TouchSys.release();
  },
  _showLobby() {
    this._releaseInput();
    UISys.showScreen("overlayLobby");
    const host = NetSys.isHost;
    for (const id of ["mCfgMode", "mCfgFrag", "mCfgMins"]) { const e = this.$(id); if (e) e.disabled = !host; }
    const set = (id, v) => { const e = this.$(id); if (e) e.value = String(v); };
    set("mCfgMode", this.cfg.mode); set("mCfgFrag", this.cfg.frag); set("mCfgMins", this.cfg.mins);
    const bs = this.$("btnMatchStart"); if (bs) bs.style.display = host ? "" : "none";
    const w = this.$("lobbyWait"); if (w) w.style.display = host ? "none" : "block";
    const t = this.$("lobbyTitle"); if (t) t.textContent = "Warteraum" + (NetSys.code ? " · Raum " + NetSys.code : "");
    this._renderLobby();
  },
  _renderLobby() {
    const el = this.$("lobbyList"); if (!el) return;
    while (el.firstChild) el.removeChild(el.firstChild);
    for (const s of NetSys.standings()) {
      const r = document.createElement("div"); r.className = "mtRow" + (s.id === NetSys.peerId ? " sbMe" : "");
      const n = NetSys.netInfo(s.id);
      const cells = [s.name, n.ping == null ? "–" : n.ping + " ms", n.via || "–"];
      for (const c of cells) { const sp = document.createElement("span"); sp.textContent = c; r.appendChild(sp); }
      el.appendChild(r);
    }
  },
  _showEnd() {
    this._releaseInput();
    UISys.showScreen("overlayMatch");
    const t = this.$("matchTitle"); if (t) t.textContent = this.winner || "Runde beendet";
    const why = this.$("matchWhy"); if (why) why.textContent = this.reason === "frag" ? "Fraglimit erreicht" : "Zeit abgelaufen";
    const el = this.$("matchTable");
    if (el) {
      while (el.firstChild) el.removeChild(el.firstChild);
      const row = (cells, cls) => { const r = document.createElement("div"); r.className = "mtRow5" + (cls ? " " + cls : ""); for (const c of cells) { const sp = document.createElement("span"); sp.textContent = c; r.appendChild(sp); } el.appendChild(r); };
      row(["#", "Spieler", "Kills", "Tode", "K/D"], "sbHead");
      this.results.forEach((r, i) => row([String(i + 1), (r.team >= 0 ? "[" + this.TEAMS[r.team].n[0] + "] " : "") + r.name, String(r.k), String(r.d), (r.k / Math.max(1, r.d)).toFixed(2)], r.id === NetSys.peerId ? "sbMe" : ""));
    }
    const host = NetSys.isHost;
    for (const id of ["btnMatchAgain", "btnMatchLobby"]) { const e = this.$(id); if (e) e.style.display = host ? "" : "none"; }
    const w = this.$("matchWait"); if (w) w.style.display = host ? "none" : "block";
  },
  _recolor() {                                      // Avatare in Teamfarbe
    for (const id in NetSys.peers) NetSys._tintAvatar(NetSys.peers[id], id);
  },
  leave() { NetSys.endSession(); UISys.showScreen("overlayStart"); },
};
