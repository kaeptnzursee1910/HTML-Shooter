"use strict";

/* Chat und Funkbefehle im Mehrspieler. Der Host bestimmt Absender und Empfänger;
   Texte werden ausschließlich als Text eingesetzt, nie als HTML. */
const RADIO_CALLS = ["Gegner gesichtet!", "Brauche Hilfe!", "Mir nach!", "Position halten!", "Verstanden.", "Negativ."];
const CHAT_MAX = 100, CHAT_GAP = 800, CHAT_LINES = 7, CHAT_SHOW = 10000;

const ChatSys = {
  open: false, team: false, radio: false, lines: [], _last: {},

  init() {
    const $ = id => document.getElementById(id);
    this.log = $("chatLog"); this.bar = $("chatBar"); this.input = $("chatInput"); this.scope = $("chatScope"); this.calls = $("radioMenu");
    this.input.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); this.submit(); }
      else if (e.key === "Escape") this.close();
      e.stopPropagation();
    });
    this.scope.addEventListener("click", () => { this.team = !this.team; this._label(); this.input.focus(); });
    $("btnChatSend").addEventListener("click", () => this.submit());
    $("btnChatClose").addEventListener("click", () => this.close());
    RADIO_CALLS.forEach((text, i) => {
      const b = document.createElement("button");
      b.textContent = (i + 1) + "  " + text;
      b.addEventListener("click", () => { this.send(text, true); this.close(); });
      this.calls.appendChild(b);
    });
  },

  available() { return typeof NetSys !== "undefined" && NetSys.active; },
  teamPlay() { return NetSys.isTeamMode(); },
  _label() { this.scope.textContent = this.team && this.teamPlay() ? "An: Team" : "An: Alle"; },

  show(team) {
    if (!this.available() || this.open) return false;
    this.open = true; this.team = !!team; this.radio = false;
    for (const code in Game.keys) Game.keys[code] = false;      // nicht weiterlaufen beim Tippen
    this.bar.style.display = "flex"; this.calls.style.display = "flex";
    this.input.value = "";
    this._label();
    this.input.focus();
    this.render();
    return true;
  },
  showRadio() {
    if (!this.available() || this.open) return false;
    this.radio = !this.radio;
    this.calls.style.display = this.radio ? "flex" : "none";
    return true;
  },
  close() {
    this.open = this.radio = false;
    if (!this.bar) return;
    this.bar.style.display = "none"; this.calls.style.display = "none";
    if (this.input.blur) this.input.blur();
    this.render();
  },
  submit() { this.send(this.input.value, this.team); this.close(); },

  /* Ziffern und Esc für das offene Funkmenü; true = Taste verbraucht */
  key(code) {
    if (!this.radio) return false;
    if (code === "Comma" || code === "Escape") { this.close(); return true; }
    const m = /^Digit([1-6])$/.exec(code);
    if (!m) return false;
    this.send(RADIO_CALLS[+m[1] - 1], true);
    this.close();
    return true;
  },

  clean(text) { return String(text || "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, CHAT_MAX); },

  send(text, team) {
    text = this.clean(text);
    if (!text || !this.available()) return false;
    if (NetSys.isHost) return this.relay(NetSys.peerId, text, !!team);
    NetSys._send({ t: "chat", text, team: !!team });
    return true;
  },

  /* Host: prüfen, Tempo begrenzen, an die Berechtigten verteilen */
  relay(from, text, team) {
    text = this.clean(text);
    const now = Date.now();
    if (!NetSys.isHost || !text || now - (this._last[from] || 0) < CHAT_GAP) return false;
    this._last[from] = now;
    const teamOnly = !!team && this.teamPlay(), msg = { t: "chatMsg", name: NetSys.nameOf(from), text, team: teamOnly };
    const gets = id => !teamOnly || id === from || NetSys._sameTeam(from, id);
    for (const g of NetSys._guests) if (g.pid && gets(g.pid)) NetSys._sendToPeer(g.pid, Object.assign({}, msg));
    if (gets(NetSys.peerId)) this.add(msg.name, text, teamOnly);
    return true;
  },

  add(name, text, team) {
    this.lines.push({ text: (team ? "[Team] " : "") + NetSys._clean(name) + ": " + this.clean(text), at: Date.now() });
    if (this.lines.length > CHAT_LINES) this.lines.shift();
    this.render();
  },
  reset() { this.lines.length = 0; this._last = {}; this.close(); this.render(); },

  render() {
    if (!this.log) return;
    const now = Date.now(), visible = this.lines.filter(l => this.open || now - l.at < CHAT_SHOW);
    const key = visible.map(l => l.at + l.text).join("\n");
    if (key === this._key) return;
    this._key = key;
    while (this.log.firstChild) this.log.removeChild(this.log.firstChild);
    for (const l of visible) {
      const div = document.createElement("div");
      div.textContent = l.text;
      this.log.appendChild(div);
    }
  },
  update() {
    if (this.open && (!this.available() || !Game.state.playing)) this.close();
    if (this.lines.length) this.render();
  },
};
