"use strict";

/* MatchSys: Rundenablauf für Deathmatch und Team-Deathmatch (host-autoritativ; Koop bleibt außen vor).
   Zustände: none → lobby (Warteraum) → count (3-2-1) → run → end (Ergebnis) → count/lobby …
   Der Host sendet bei jeder Änderung und an jeden Neuankömmling {t:'match', …}. Zeiten gehen als
   Restdauer über die Leitung, jeder rechnet sie in seine eigene Uhr um. Modus und Teams kommen aus
   NetSys (matchMode, stats[id].team). Sperren und Spawn-Schutz setzt der Host durch (net.js). */

const MatchSys = {
  st: "none",
  cfg: { frag: 20, mins: 5 },
  startAt: 0, endAt: 0, results: [], winner: "", reason: "",
  _round: 0, _appliedRound: 0, _barT: 0, _lobbyT: 0, _lastCount: -1, _flashT: 0,
  TEAMS: { red: "ROT", blue: "BLAU" },

  $(id) { return document.getElementById(id); },
  reset() {
    this.st = "none"; this.startAt = this.endAt = 0; this.results = []; this._round = this._appliedRound = 0; this._lastCount = -1;
    const c = this.$("matchCount"); if (c) c.style.display = "none";
    const b = this.$("matchBar"); if (b) b.style.display = "none";
  },

  frozen() { return this.st !== "none" && this.st !== "run"; },          // Lobby, Countdown, Ergebnis: weder Bewegung noch Schaden
  holdsScreen() { return this.st === "lobby" || this.st === "end"; },
  isTeam() { return NetSys.isTeamMode(); },
  isRounds() { return NetSys.matchMode === "rounds"; },
  teamScore(team) {
    let n = 0;
    for (const id in NetSys.stats) if (NetSys.stats[id].team === team) n += NetSys.stats[id].k;
    return n;
  },

  /* ---------- Zustand senden / empfangen ---------- */
  snapshot() {
    const now = Date.now();
    return { t: "match", st: this.st, cfg: this.cfg, round: this._round, startIn: this.startAt - now, endIn: this.endAt - now,
             results: this.results, winner: this.winner, reason: this.reason };
  },
  broadcast() { if (NetSys.isHost && this.st !== "none") NetSys._send(this.snapshot()); },

  onMsg(m) {
    if (NetSys.isHost || !["lobby", "count", "run", "end"].includes(m.st)) return;
    const c = m.cfg || {};
    this.cfg = { frag: Util.clamp(c.frag | 0 || 20, 1, 200), mins: Util.clamp(c.mins | 0 || 5, 1, 60) };
    this.results = Array.isArray(m.results) ? m.results.slice(0, 8).map(r => ({
      id: String(r.id || ""), name: NetSys._clean(r.name), k: r.k | 0, d: r.d | 0, team: this.TEAMS[r.team] ? r.team : null })) : [];
    this.winner = String(m.winner || "").slice(0, 40); this.reason = String(m.reason || "").slice(0, 12);
    if (m.st === "lobby") { this.st = "lobby"; this.startAt = this.endAt = 0; this._showLobby(); return; }
    if (m.st === "end") { this.st = "end"; this._showEnd(); return; }
    const now = Date.now(), was = this.st, round = m.round | 0;
    this.startAt = now + (Number(m.startIn) || 0); this.endAt = now + (Number(m.endIn) || 0);
    this.st = now >= this.startAt ? "run" : "count";
    const fresh = round !== this._appliedRound;
    if (fresh) { this._appliedRound = round; this._roundReset(); }
    if (fresh || (was !== "count" && was !== "run")) this._enterPlay();
  },

  /* ---------- Host: Aktionen ---------- */
  enterLobby() {                                    // Host, beim Start der MP-Sitzung
    if (this.st !== "none") return;
    this.st = "lobby";
    this.broadcast();
    this._showLobby();
  },
  setCfg(c) {
    if (!NetSys.isHost || this.st !== "lobby") return;
    this.cfg = { frag: Util.clamp(c.frag | 0 || 20, 1, 200), mins: Util.clamp(c.mins | 0 || 5, 1, 60) };
    this.broadcast(); this._lobbyT = 0;
  },
  startRound() {
    if (!NetSys.isHost || (this.st !== "lobby" && this.st !== "end")) return;
    this.startAt = Date.now() + 4000;
    this.endAt = this.startAt + this.cfg.mins * 60000;
    this.results = []; this.winner = ""; this.reason = "";
    this._appliedRound = ++this._round;
    this.st = "count";
    this.broadcast();                               // zuerst der Zustand, dann die neuen Positionen
    this._roundReset();
    this._enterPlay();
  },
  backToLobby() {
    if (!NetSys.isHost || this.st !== "end") return;
    this.st = "lobby"; this.broadcast(); this._showLobby();
  },
  onKill() {                                        // Host: Fraglimit prüfen
    if (!NetSys.isHost || this.st !== "run" || this.isRounds()) return;
    const lim = this.cfg.frag;
    const hit = this.isTeam() ? this.teamScore("red") >= lim || this.teamScore("blue") >= lim
                              : Object.values(NetSys.stats).some(s => s.k >= lim);
    if (hit) this.finish("frag");
  },
  finish(reason) {
    if (!NetSys.isHost || this.st !== "run") return;
    this.results = NetSys.standings().map(r => ({ id: r.id, name: r.name, k: r.k, d: r.d, team: r.team }));
    if (this.isTeam()) {
      const a = this.isRounds() ? RoundSys.score.red : this.teamScore("red"), b = this.isRounds() ? RoundSys.score.blue : this.teamScore("blue");
      this.winner = a === b ? "Unentschieden" : "Team " + this.TEAMS[a > b ? "red" : "blue"] + " gewinnt";
    } else {
      const r = this.results;
      this.winner = !r.length ? "" : (r.length > 1 && r[0].k === r[1].k && r[0].d === r[1].d) ? "Unentschieden" : r[0].name + " gewinnt";
    }
    this.reason = reason; this.st = "end";
    this.broadcast(); this._showEnd();
  },

  /* ---------- Tick ---------- */
  update(dt) {
    if (this.st === "none") return;
    const now = Date.now();
    if (this.st === "count") {
      const left = this.startAt - now, n = Math.ceil(left / 1000);
      if (left <= 0) { this.st = "run"; this._flash("LOS!", 900); AudioSys.hitmarker && AudioSys.hitmarker(true); }
      else if (n !== this._lastCount && n <= 3) { this._lastCount = n; this._flash(String(n), 1100); AudioSys.hitmarker && AudioSys.hitmarker(false); }
    }
    if (this.st === "run" && NetSys.isHost && now >= this.endAt && !this.isRounds()) this.finish("time");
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
    if ((this.st !== "run" && this.st !== "count") || this.isRounds()) { b.style.display = "none"; return; }
    const left = Math.max(0, Math.round(((this.st === "count" ? this.endAt - this.startAt : this.endAt - Date.now())) / 1000));
    const mm = Math.floor(left / 60), ss = left % 60, tm = mm + ":" + (ss < 10 ? "0" : "") + ss;
    b.textContent = this.isTeam()
      ? "ROT " + this.teamScore("red") + " : " + this.teamScore("blue") + " BLAU  ·  " + tm + "  ·  Ziel " + this.cfg.frag
      : "Ziel " + this.cfg.frag + " Kills  ·  " + tm;
    b.style.display = "block";
  },

  /* ---------- Runde starten / Bildschirme ---------- */
  /* Neue Runde: eigene Waffen/Zähler zurück; Host setzt zusätzlich Bilanz, Leben und Positionen aller */
  _roundReset() {
    Game.state.kills = 0; Game.state.score = 0;
    WeaponSys.reset();
    UISys.hideDeath();
    if (NetSys.isHost) {
      if (this.isRounds()) RoundSys.startMatch();
      else { if (RoundSys.dm()) RoundSys.startDmMatch(); NetSys.resetRound(); }
    }
    if (RoundSys.dm()) RoundSys.armAll();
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
    for (const id of ["mCfgFrag", "mCfgMins", "mCfgBots", "mCfgWin", "mCfgSize", "mCfgSkill"]) { const e = this.$(id); if (e) e.disabled = !host; }
    const rows = [["cfgDm", !this.isRounds()], ["cfgRounds", this.isRounds()]];
    for (const [id, on] of rows) { const e = this.$(id); if (e) e.style.display = on ? "" : "none"; }
    const bots = this.$("mCfgBotsLabel"); if (bots) bots.style.display = RoundSys.dm() ? "" : "none";
    const set = (id, v) => { const e = this.$(id); if (e) e.value = String(v); };
    set("mCfgFrag", this.cfg.frag); set("mCfgMins", this.cfg.mins);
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
      const cells = [s.name, this.isTeam() && this.TEAMS[s.team] ? this.TEAMS[s.team] : "", s.id === NetSys.hostId || (NetSys.isHost && s.id === NetSys.peerId) ? "Host" : ""];
      for (const c of cells) { const sp = document.createElement("span"); sp.textContent = c; r.appendChild(sp); }
      el.appendChild(r);
    }
  },
  _showEnd() {
    this._releaseInput();
    UISys.showScreen("overlayMatch");
    const t = this.$("matchTitle"); if (t) t.textContent = this.winner || "Runde beendet";
    const why = this.$("matchWhy"); if (why) why.textContent = this.reason === "frag" ? "Fraglimit erreicht" : this.reason === "rounds" ? "Endstand ROT " + RoundSys.score.red + " : " + RoundSys.score.blue + " BLAU" : "Zeit abgelaufen";
    const el = this.$("matchTable");
    if (el) {
      while (el.firstChild) el.removeChild(el.firstChild);
      const row = (cells, cls) => { const r = document.createElement("div"); r.className = "mtRow5" + (cls ? " " + cls : ""); for (const c of cells) { const sp = document.createElement("span"); sp.textContent = c; r.appendChild(sp); } el.appendChild(r); };
      row(["#", "Spieler", "Kills", "Tode", "K/D"], "sbHead");
      this.results.forEach((r, i) => row([String(i + 1), (this.isTeam() && this.TEAMS[r.team] ? "[" + this.TEAMS[r.team][0] + "] " : "") + r.name, String(r.k), String(r.d), (r.k / Math.max(1, r.d)).toFixed(2)], r.id === NetSys.peerId ? "sbMe" : ""));
    }
    const host = NetSys.isHost;
    for (const id of ["btnMatchAgain", "btnMatchLobby"]) { const e = this.$(id); if (e) e.style.display = host ? "" : "none"; }
    const w = this.$("matchWait"); if (w) w.style.display = host ? "none" : "block";
  },
  leave() { NetSys.endSession(); UISys.showScreen("overlayStart"); },
};
