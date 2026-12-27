"use strict";

/* NetSys: P2P-Multiplayer (WebRTC), host-autoritativ, Verbindung mit vierstelligem Raumcode.

   - Verbindungsaufbau über PeerJS (vendor/peerjs.min.js): der Code ist Teil der Peer-ID.
     STUN + TURN-Rückfall; Verbindungsweg und eigener TURN-Zugang im MP-Menü.
     Ohne jeden Dienst geht es per Copy & Paste (2 Spieler).
   - Pro Gast zwei Kanäle: zuverlässig/geordnet für Ereignisse, ungeordnet/ohne
     Wiederholung für Eingaben (input) und Positionen (snap), je 60 Hz.
   - Der Host simuliert alle Gäste, prüft Treffer und entscheidet Spielereignisse.
     Rangliste + Fahrzeuge kommen 10× pro Sekunde (snapshot). */

const NET_PREFIX = "htmlshooter-v1-";       // Peer-ID = Präfix + Raumcode
const NET_MAX_PLAYERS = 4;                  // inkl. Host
const NET_MAX_ENTITIES = 14;                // Spieler + Bots im Rundenmodus
const NET_REWIND_MAX = 250;                 // Lag-Kompensation: höchstens so weit zurück (ms)
const NET_KEY_STORE = "htmlshooter_turn";
const NET_MODE_STORE = "htmlshooter_conn_mode";
const NET_PROTOCOL_VERSION = 45;
const NET_WORLD_VERSION = 1;
const NET_SIM_HZ = 60;
const NET_SNAPSHOT_HZ = 60;               // Positionen (unzuverlässiger Kanal)
const NET_STATS_HZ = 10;                  // Rangliste + Fahrzeuge (zuverlässig)

const NetSys = {
  active: false,          // MP-Sitzung läuft
  isHost: false,
  matchMode: "ffa",
  hostId: null,
  code: null,             // vierstelliger Raumcode
  peerId: null,           // zufällige Client-Kennung
  connected: false,
  latency: 0,
  worldSeed: null,

  _rtt: {}, _hist: [],                       // Host: Laufzeit je Gast + Positionsverlauf
  _peer: null, _hostPeerSeq: 0, _joinTimer: 0, _keepAliveT: 0,
  _pc: null, _dc: null, _guests: [],       // Host: eine DC pro Gast (_pc nur für Copy & Paste)
  _pendingIce: [], _pendingIceByPeer: {},
  _statsTimer: 0, _fastSeq: 0, _lastFastSeq: 0,
  _stateTimer: 0, _pingTimer: 0, _respawnTimer: 0, _botSyncTimer: 0,
  _inputTimer: 0, _snapshotTimer: 0, _fixedAccumulator: 0,
  _inputSeq: 0, _snapshotSeq: 0, _serverTick: 0, _lastSnapshotSeq: 0, _shotSeq: 0,
  _lastHostMessageAt: 0, _lastPingAt: 0, _lastPongAt: 0,
  _keyOf: {}, _lastSeenAt: {},   _lastInputSeq: {}, _actors: {}, _inputHistory: [], _actionSeq: 0,
  _actionSeqByPeer: {}, _lastActionAt: {}, _lastShotAt: {}, _reconnectTimer: 0,
  peers: {},                                 // id -> {group, parts, tx,tz,tyaw, hp, lastSeen}
  stats: {},                                 // id -> {name, k, d}  (inkl. eigener Eintrag)
  name: "",
  _lastHitBy: null,                          // letzter Treffer {id, wid, head} → Kill-Meldung
  _ray: null,

  init() {
    this.peerId = Math.random().toString(36).slice(2, 8);
    this.hostId = null;
    this._ray = new THREE.Raycaster();
    const inp = document.getElementById("netName");
    if (inp && !inp.value) { try { inp.value = localStorage.getItem("htmlshooter_name") || ""; } catch (e) {} }
  },

  /* Spielername aus dem MP-Menü (max. 14 Zeichen, keine Steuerzeichen) */
  _readName() {
    const inp = document.getElementById("netName");
    let n = String((inp && inp.value) || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 14);
    if (n === "1") n = "";                                  // Test-Stub-Standardwert
    if (n) { try { localStorage.setItem("htmlshooter_name", n); } catch (e) {} }
    return n || "Spieler-" + this.peerId.slice(0, 3).toUpperCase();
  },
  _clean(n) { return String(n || "?").replace(/[\u0000-\u001f<>]/g, "").slice(0, 14) || "?"; },
  nameOf(id) { return id === this.peerId ? this.name : (this.stats[id] ? this.stats[id].name : id.toUpperCase()); },

  genCode() { return String(Util.randInt(1000, 9999)); },

  /* ================= Direktverbindung ohne Broker (manuelles Signaling) =====
     Reines WebRTC: Verbindungscode (SDP, base64) per Copy & Paste zwischen
     den Geräten austauschen – kein Broker, kein Server. Danach läuft alles
     direkt P2P über den DataChannel.
       Host:   „Code erstellen“  → Code an Gast senden
       Gast:   Code einfügen + „Verbinden“ → Antwort-Code erscheint
               → an Host zurücksenden
       Host:   Antwort-Code einfügen + „Verbinden“ → Verbindung steht */

  _manualRole: null,          // 'hostOffer' | 'guestAnswer' | null
  _manualTimeout: 0,

  /* ----- Verbindungsweg / Relay (TURN) – nur lokal im Browser gespeichert ----- */
  MODES: { auto: "Automatisch", direct: "Nur direkt (P2P)", relay: "Immer über Server" },
  getMode() {
    try { const m = localStorage.getItem(NET_MODE_STORE); return this.MODES[m] ? m : "auto"; } catch (e) { return "auto"; }
  },
  setMode(m) { try { if (this.MODES[m]) localStorage.setItem(NET_MODE_STORE, m); } catch (e) {} },
  getTurnKey() {
    try { return JSON.parse(localStorage.getItem(NET_KEY_STORE) || "null"); } catch (e) { return null; }
  },
  setTurnKey(user, pass) {
    try {
      if (user && pass) localStorage.setItem(NET_KEY_STORE, JSON.stringify({ user, pass }));
      else localStorage.removeItem(NET_KEY_STORE);
    } catch (e) {}
  },

  _iceServers() {
    const mode = this.getMode();
    const ice = mode === "relay" ? [] : [
      { urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" },
      { urls: "stun:stun.relay.metered.ca:80" }];
    if (mode !== "direct") {
      // frei nutzbarer PeerJS-Relay als Rückfall hinter strengem NAT / Mobilfunk
      ice.push({ urls: ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478"], username: "peerjs", credential: "peerjsp" });
      const k = this.getTurnKey();           // eigener TURN-Zugang (z. B. Metered), optional
      if (k) for (const u of ["turn:global.relay.metered.ca:80", "turn:global.relay.metered.ca:80?transport=tcp",
        "turn:global.relay.metered.ca:443", "turns:global.relay.metered.ca:443?transport=tcp"]) {
        ice.push({ urls: u, username: k.user, credential: k.pass });
      }
    }
    return ice;
  },
  _rtcConfig() {
    if (typeof window !== "undefined" && window.HTMLShooterIceServers) return { iceServers: window.HTMLShooterIceServers };
    return { iceServers: this._iceServers(), iceTransportPolicy: this.getMode() === "relay" ? "relay" : "all" };
  },

  _makePeer(id) {
    const opts = Object.assign({ debug: 0, config: this._rtcConfig() }, (typeof window !== "undefined" && window.HTMLSHOOTER_PEER_SERVER) || {});
    return id ? new Peer(id, opts) : new Peer(opts);
  },
  _peerOk() {
    if (typeof Peer === "function") return true;
    this._setStatus("PeerJS konnte nicht geladen werden (vendor/peerjs.min.js).");
    return false;
  },

  /* PeerJS-DataConnection → dasselbe schmale Interface wie ein RTCDataChannel
     (readyState, send, close, onopen/onmessage/onclose), damit das Spielprotokoll
     in _wireDataChannel unverändert bleibt. */
  _wrapConn(conn) {
    const dc = {
      conn, readyState: conn.open ? "open" : "connecting",
      send(s) { conn.send(s); },
      close() {                          // wie RTCDataChannel: onclose folgt asynchron
        if (dc.readyState === "closed") return;
        dc.readyState = "closed"; try { conn.close(); } catch (e) {} if (dc.state) dc.state.close();
        setTimeout(() => { if (dc.onclose) dc.onclose(); }, 0);
      },
    };
    const lost = () => {
      if (dc.readyState === "closed") return;
      dc.readyState = "closed";
      try { conn.close(); } catch (e) {}
      if (dc.state) dc.state.close();
      if (dc.onclose) dc.onclose();
    };
    const opened = () => {
      if (dc.readyState !== "connecting") return;
      dc.readyState = "open";
      const pc = conn.peerConnection;     // ICE-Abbruch (WLAN-Wechsel, Standby) schnell erkennen
      if (pc && pc.addEventListener) pc.addEventListener("iceconnectionstatechange", () => {
        if (pc.iceConnectionState === "failed" || pc.iceConnectionState === "closed") lost();
      });
      if (dc.onopen) dc.onopen();
    };
    conn.on("open", opened);
    conn.on("data", d => { if (dc.onmessage) dc.onmessage({ data: d }); });
    conn.on("close", lost);
    conn.on("error", lost);
    if (conn.open) setTimeout(opened, 0);
    return dc;
  },

  /* Gewählter Weg einer Verbindung: "direkt" oder "Relay" (null = unbekannt) */
  async _connType(conn) {
    const pc = conn && conn.peerConnection;
    if (!pc || !pc.getStats) return null;
    try {
      const st = await pc.getStats();
      let pair = null;
      st.forEach(r => { if (r.type === "transport" && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId); });
      if (!pair) st.forEach(r => { if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded") pair = r; });
      if (!pair) return null;
      const l = st.get(pair.localCandidateId), r = st.get(pair.remoteCandidateId);
      return (l && l.candidateType === "relay") || (r && r.candidateType === "relay") ? "Relay" : "direkt";
    } catch (e) { return null; }
  },

  _errText(e) {
    switch (e && e.type) {
      case "peer-unavailable": return "Kein Raum mit diesem Code gefunden.";
      case "network": case "server-error": case "socket-error": case "socket-closed":
        return "Keine Verbindung zum Vermittlungsserver. Ist das Gerät online?";
      case "browser-incompatible": return "Dieser Browser unterstützt kein WebRTC.";
      default: return "Verbindungsfehler: " + ((e && (e.type || e.message)) || "unbekannt");
    }
  },

  /* Alles Netzwerk (Peer, Verbindungen, manuelles WebRTC) abbauen */
  _closeTransport() {
    clearTimeout(this._joinTimer); clearTimeout(this._keepAliveT); clearTimeout(this._manualTimeout);
    this._hostPeerSeq = (this._hostPeerSeq || 0) + 1;       // laufende Verbindungsversuche verwerfen
    for (const g of this._guests) { try { g.dc.close(); } catch (e) {} }
    this._guests = [];
    try { if (this._dc) this._dc.close(); } catch (e) {}
    try { if (this._pc) this._pc.close(); } catch (e) {}
    try { if (this._peer) this._peer.destroy(); } catch (e) {}
    this._dc = null; this._pc = null; this._peer = null;
  },

  _encB64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = ""; for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  },
  _decB64(b64) {
    const bin = atob(b64.trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  },

  // Wartet, bis alle ICE-Kandidaten gesammelt sind, dann Callback mit SDP.
  // (Non-Trickle: ein einziger Code enthält alles → Copy & Paste reicht.)
  _waitGathered(cb) {
    let done = false;
    const finish = () => {
      if (done || !this._pc) return;
      done = true;
      cb(this._pc.localDescription.sdp);
    };
    this._pc.onicegatheringstatechange = () => {
      if (this._pc.iceGatheringState === "complete") finish();
    };
    // Fallback: manche Browser melden 'complete' nicht zuverlässig
    clearTimeout(this._manualTimeout);
    this._manualTimeout = setTimeout(finish, 6000);
  },

  /* Verlorene Gast-Sitzung aufgeben, bevor eine neue Verbindung beginnt */
  _dropOldGuestSession() { if (this.active && !this.isHost) this.endSession(); },

  manualHost() {
    if (typeof RTCPeerConnection === "undefined") { this._setStatus("WebRTC ist in diesem Browser nicht verfügbar."); return; }
    this._dropOldGuestSession();
    this.isHost = true;
    this.code = null;
    this._pc = new RTCPeerConnection(this._rtcConfig());
    const dc = this._pc.createDataChannel("game", { ordered: true });
    this._wireDataChannel(dc, "manual");
    this._pc.createOffer().then(offer => {
      this._pc.setLocalDescription(offer);
      this._waitGathered(sdp => {
        this._manualRole = "hostOffer";
        this._setStatus("Verbindungscode erstellt – an den Gast senden und dessen Antwort einfügen.");
        const out = document.getElementById("manualOut");
        if (out) out.value = this._encB64(JSON.stringify({ k: "offer", sdp }));
      });
    }).catch(() => this._setStatus("Fehler beim Erstellen des Verbindungs-Codes."));
  },

  // Code aus dem Eingabefeld verarbeiten – Typ wird am Inhalt erkannt
  manualAccept() {
    const inp = document.getElementById("manualIn");
    const raw = inp ? inp.value.trim() : "";
    if (!raw) { this._setStatus("Bitte zuerst einen Verbindungscode einfügen."); return; }
    let msg;
    try { msg = JSON.parse(this._decB64(raw)); } catch (e) {
      this._setStatus("Ungültiger Code – bitte komplett kopieren."); return;
    }
    if (!msg || !msg.sdp) { this._setStatus("Unbekanntes Code-Format."); return; }
    if (typeof RTCPeerConnection === "undefined") { this._setStatus("WebRTC ist in diesem Browser nicht verfügbar."); return; }

    if (msg.k === "offer") {
      // Gast-Seite: Angebot annehmen, Antwort erstellen
      this._dropOldGuestSession();
      this.isHost = false;
      this._pc = new RTCPeerConnection(this._rtcConfig());
      this._pc.ondatachannel = (ev) => this._wireDataChannel(ev.channel, "manual");
      this._pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: msg.sdp }))
        .then(() => this._pc.createAnswer())
        .then(ans => {
          this._pc.setLocalDescription(ans);
          this._waitGathered(sdp => {
            this._manualRole = "guestAnswer";
            this._setStatus("Antwort-Code erstellt – an den Host zurücksenden.");
            const out = document.getElementById("manualOut");
            if (out) out.value = this._encB64(JSON.stringify({ k: "answer", sdp }));
          });
        }).catch(() => this._setStatus("Angebot konnte nicht verarbeitet werden."));
    } else if (msg.k === "answer") {
      // Host-Seite: Antwort übernehmen → Verbindung steht
      if (!this._pc) { this._setStatus("Bitte zuerst „Code erstellen“ (Host) ausführen."); return; }
      this._pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: msg.sdp }))
        .then(() => this._setStatus("Verbindung wird aufgebaut …"))
        .catch(() => this._setStatus("Antwort konnte nicht übernommen werden."));
    } else {
      this._setStatus("Unbekanntes Code-Format.");
    }
  },

  /* ================= Raum eröffnen / beitreten ================= */

  /* Host: eröffnet einen Raum. onCode(code) kommt, sobald der Code beim Vermittler registriert ist. */
  host(onCode) {
    if (!this._peerOk()) return;
    this._dropOldGuestSession();
    this._closeTransport();
    this.isHost = true;
    this.code = null;
    const seq = this._hostPeerSeq;
    this._setStatus("Eröffne Raum …");
    const tryCode = (attempt) => {
      const code = this.genCode();
      const p = this._makePeer(NET_PREFIX + code);
      let opened = false;
      const stale = () => seq !== this._hostPeerSeq;
      p.on("open", () => {
        if (stale()) { try { p.destroy(); } catch (e) {} return; }
        // PeerJS meldet "open" nach jeder Neuanmeldung erneut: nur das erste Mal zählt
        if (opened) { this._setStatus(this._guests.length ? "Spiel läuft." : "Raum " + code + " – wieder erreichbar."); return; }
        opened = true; this._peer = p; this.code = code;
        this._setStatus("Raum " + code + " erstellt – Code an Mitspieler weitergeben (max. " + NET_MAX_PLAYERS + " Spieler).");
        if (typeof UISys !== "undefined") UISys.toast("MP-Raum " + code + " erstellt");
        if (onCode) onCode(code);
      });
      p.on("error", e => {
        if (stale()) return;
        if (!opened && e.type === "unavailable-id" && attempt < 5) { try { p.destroy(); } catch (x) {} tryCode(attempt + 1); return; }
        if (!opened) { this._setStatus("Raum konnte nicht eröffnet werden. " + this._errText(e)); return; }
        if (e.type !== "peer-unavailable") console.warn("Netz", e);
      });
      p.on("disconnected", () => { if (!stale()) this._keepAlive(p); });
      p.on("connection", conn => { if (!stale()) this._acceptConn(conn); });
    };
    tryCode(0);
  },

  // Host muss beim Vermittler angemeldet bleiben, sonst findet niemand mehr den Code
  // (Standby, WLAN-Wechsel): immer wieder neu anmelden.
  _keepAlive(p) {
    clearTimeout(this._keepAliveT);
    if (this._peer !== p || p.destroyed || !p.disconnected) return;
    if (!this._guests.length) this._setStatus("Verbindung zum Vermittler verloren – melde neu an …");
    try { p.reconnect(); } catch (e) {}
    this._keepAliveT = setTimeout(() => this._keepAlive(p), 4000);
  },

  _acceptConn(conn) {
    // Zweite Verbindung eines schon verbundenen Gasts: Kanal nur für Positionsupdates
    if (conn.label === "state") {
      const g = this._guests.find(x => x.id === conn.peer);
      if (g && g.dc.attachState) g.dc.attachState(this._wrapConn(conn));
      else { const c = () => { try { conn.close(); } catch (e) {} }; if (conn.open) c(); else conn.on("open", c); }
      return;
    }
    // Beitritt läuft über open: erst dann ist klar, ob noch Platz ist
    if (this._guests.length >= NET_MAX_PLAYERS * 2) {      // harte Grenze gegen Verbindungsflut
      const reject = () => {
        try { conn.send(JSON.stringify({ t: "full", from: "host", max: NET_MAX_PLAYERS, v: NET_PROTOCOL_VERSION })); } catch (e) {}
        setTimeout(() => { try { conn.close(); } catch (e) {} }, 400);
      };
      if (conn.open) reject(); else conn.on("open", reject);
      return;
    }
    this._wireDataChannel(this._wrapConn(conn), conn.peer);
  },

  join(code, attempt, resume) {
    attempt = attempt || 0;
    if (!this._peerOk()) return;
    code = String(code || "").trim();
    if (!/^\d{4}$/.test(code)) { this._setStatus("Bitte einen vierstelligen Code eingeben."); return; }
    if (!resume) this._dropOldGuestSession();
    this._closeTransport();
    this.isHost = false;
    this.code = code;
    const p = this._makePeer();
    this._peer = p;
    let done = false;
    const fail = (msg) => {
      if (done) return; done = true;
      this._closeTransport();
      if (!resume) this.code = null;               // beim Wiederverbinden den Code behalten
      this._setStatus(msg);
    };
    if (!resume) this._setStatus("Verbinde mit Raum " + code + (attempt ? " (2. Versuch) …" : " …"));
    this._joinTimer = setTimeout(() => fail("Keine Verbindung zum Host. Bitte Code prüfen und erneut versuchen."), resume ? 8000 : 20000);
    p.on("open", () => {
      if (done) return;
      const conn = p.connect(NET_PREFIX + code, { reliable: true, serialization: "raw" });
      const dc = this._wrapConn(conn);
      const prevOpen = () => {
        if (done) return; done = true; clearTimeout(this._joinTimer);
        setTimeout(async () => {                     // Weg (direkt/Relay) im Status zeigen
          const t = await this._connType(conn);
          if (t && this._dc === dc) this._setStatus("Mit Host verbunden (" + t + ") – Spiel läuft!");
        }, 1500);
      };
      conn.on("open", prevOpen);
      this._wireDataChannel(dc, "host");
      // Positionsupdates auf eigenem, ungeordnetem Kanal: ein verlorenes Paket blockiert nichts
      conn.on("open", () => {
        if (this._dc === dc && this._peer && !this._peer.destroyed) {
          dc.attachState(this._wrapConn(p.connect(NET_PREFIX + code, { reliable: false, serialization: "raw", label: "state" })));
        }
      });
    });
    p.on("error", e => {
      if (done) {
        // Nach dem Beitritt läuft das Spiel direkt; Fehler beim Vermittler sind dann unkritisch.
        return;
      }
      clearTimeout(this._joinTimer);
      // Host meldet sich evtl. gerade neu an: einmal nach kurzer Pause nochmal versuchen
      if (e.type === "peer-unavailable" && attempt < 1 && !resume) {
        this._closeTransport();
        this._joinTimer = setTimeout(() => this.join(code, attempt + 1), 2000);
        return;
      }
      fail(this._errText(e));
    });
  },

  _wireDataChannel(dc, guestId) {
    const guest = { id: guestId, dc, pid: null };
    dc.attachState = (sc) => {                  // zweiter, ungeordneter Kanal für Positionen/Eingaben
      dc.state = sc;
      sc.onmessage = (ev) => { if (dc.onmessage) dc.onmessage(ev); };
      sc.onclose = () => { if (dc.state === sc) dc.state = null; };
    };
    dc.onopen = () => {
      this.logNet((this.isHost ? "Gast " + guestId : "Host") + " verbunden");
      this.connected = true;
      if (this.isHost) this._guests.push(guest);
      this._setStatus(this.isHost ? "Verbunden – Spiel läuft!" : "Mit Host verbunden – Spiel läuft!");
      if (!this.active) this.startSession();     // weitere Gäste: Host-Runde läuft weiter
      this._sendHello(false);
      if (this.isHost) this._sendCfg(); else this._resumeAfterLoss();
    };
    dc.onclose = () => {
      this.logNet((this.isHost ? "Gast " + (guest.pid || guestId) : "Host") + " getrennt");
      if (this.isHost) {
        if (guest.replaced) return;             // durch neue Verbindung desselben Spielers ersetzt
        this._guests = this._guests.filter(g => g !== guest);
        delete this._pendingIceByPeer[guestId];
        this.connected = this._guests.length > 0;
        if (guest.pid) this._markPeerDisconnected(guest.pid);
        this._setStatus(this.connected ? "Ein Mitspieler hat das Spiel verlassen." : "Alle Mitspieler haben das Spiel verlassen.");
      } else {
        if (this._dc !== dc) return;            // alte Verbindung nach „Erneut verbinden“
        this.connected = false;
        for (const id of Object.keys(this.peers)) this._removePeer(id, false);
        this._lostHost("Verbindung zum Host getrennt. „Erneut verbinden“ oder zurück.");
      }
    };
    if (!this.isHost) this._dc = dc;
    dc.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!m || typeof m !== "object" || typeof m.from !== "string" || m.from === this.peerId) return;
      if (m.v !== NET_PROTOCOL_VERSION) {
        if (this.isHost && m.t === "hello" && guest.dc.readyState === "open") {
          guest.dc.send(JSON.stringify({ t: "incompatible", to: m.from, from: this.peerId,
            v: NET_PROTOCOL_VERSION }));
        }
        return;
      }
      if (this.isHost) {
        if (!guest.pid) {
          if (m.t !== "hello" || m.from.length > 32 || !/^[a-z0-9_-]+$/i.test(m.from)) return;
          guest.pid = m.from;
          guest.joinedAt = Date.now();
          guest.key = typeof m.key === "string" ? m.key.slice(0, 40) : "";
          // Neu geladener Browser: die stumme Altverbindung weicht sofort (nicht erst nach 15 s)
          if (guest.key) for (const o of this._guests.slice()) {
            if (o === guest || o.key !== guest.key || Date.now() - (this._lastSeenAt[o.pid] || 0) < 2000) continue;
            o.replaced = true; this._guests = this._guests.filter(g => g !== o); try { o.dc.close(); } catch (e) {}
            this._markPeerDisconnected(o.pid);
          }
          // derselbe Browser unter neuer ID: sein alter Eintrag verschwindet sofort
          if (guest.key) {
            if (typeof SurvivalSys !== "undefined") SurvivalSys.bindGuest(guest.pid, guest.key);   // zuerst den Stand übernehmen
            for (const pid in this._keyOf) {
              if (pid !== guest.pid && this._keyOf[pid] === guest.key && !this._guests.some(g => g.pid === pid)) this._expirePeer(pid);
            }
            this._keyOf[guest.pid] = guest.key;
          }
          for (const o of this._guests.slice()) if (o !== guest && o.pid === m.from) {   // hängende Altverbindung ersetzen
            o.replaced = true; this._guests = this._guests.filter(g => g !== o); try { o.dc.close(); } catch (e) {}
          }
          if (this._guests.filter(o => o !== guest && o.pid).length >= NET_MAX_PLAYERS - 1) {
            guest.replaced = true; this._guests = this._guests.filter(g => g !== guest);
            this.connected = this._guests.length > 0;
            this.logNet("Raum voll – " + m.from + " abgewiesen");
            try { guest.dc.send(JSON.stringify({ t: "full", from: this.peerId, max: NET_MAX_PLAYERS, v: NET_PROTOCOL_VERSION })); } catch (e) {}
            setTimeout(() => { try { guest.dc.close(); } catch (e) {} }, 400);
            return;
          }
          this._lastSeenAt = this._lastSeenAt || {};
          this._lastSeenAt[guest.pid] = Date.now();
        }
        if (m.from !== guest.pid || ![
          "hello", "input", "shotReq", "survivalAction", "vehicleIntent",
          "requestSnapshot", "ping", "pong", "pkreq", "roundAction", "chat", "mark",
        ].includes(m.t)) return;
        this._lastSeenAt = this._lastSeenAt || {};
        this._lastSeenAt[guest.pid] = Date.now();
      }
      this._onGameMsg(m, guestId);
    };
  },

  /* Positionen und Eingaben über den ungeordneten Kanal (falls offen), sonst zuverlässig */
  _sendVia(dc, s, fast) {
    const ch = fast && dc.state && dc.state.readyState === "open" ? dc.state : dc;
    if (ch.readyState === "open") { try { ch.send(s); } catch (e) {} }
  },
  _send(obj) {
    obj.from = this.peerId;
    obj.v = NET_PROTOCOL_VERSION;
    const s = JSON.stringify(obj), fast = obj.t === "snap" || obj.t === "input";
    if (this.isHost) {
      for (const g of this._guests) this._sendVia(g.dc, s, fast);
    } else if (this._dc) {
      this._sendVia(this._dc, s, fast);
    }
  },

  _sendToPeer(id, obj) {
    if (!this.isHost) return false;
    const guest = this._guests.find(item => item.pid === id && item.dc.readyState === "open");
    if (!guest) return false;
    obj.from = this.peerId;
    obj.v = NET_PROTOCOL_VERSION;
    guest.dc.send(JSON.stringify(obj));
    return true;
  },

  /* Host: ein getrennter Spieler kommt nicht wieder – Eintrag überall entfernen */
  _expirePeer(id) {
    delete this._actors[id];
    delete this.stats[id];
    delete this._lastInputSeq[id];
    delete this._keyOf[id];
    if (typeof SurvivalSys !== "undefined") SurvivalSys.removePlayer(id);
    this._send({ t: "peerExpired", id });
  },

  _markPeerDisconnected(id) {
    const actor = this._actors[id];
    if (actor) {
      actor.disconnectedAt = Date.now();
      actor.input = Object.assign({}, actor.input, { x: 0, z: 0, sprint: false, jump: false, throttle: 0, steer: 0 });
      for (const vehicle of VehicleSys.vehicles) {
        if (vehicle.driverId !== id) continue;
        vehicle.driverId = null; vehicle.speed = 0;
        this.sendVehicleState(vehicle);
      }
      VehicleSys.dropRider(id);
    }
    this._send({ t: "peerLeft", id });
    this._removePeer(id, false);
    this._sendSnapshot();
  },

  reconnect() {
    if (this.isHost || !this.code || !/^\d{4}$/.test(this.code)) {
      this._setStatus("Automatische Neuverbindung ist nur für Code-Räume verfügbar.");
      return false;
    }
    this.connected = false;
    this._lastSnapshotSeq = 0;
    this._lastFastSeq = 0;
    this._inputHistory = [];
    this._lastPongAt = Date.now();
    this._lastHostMessageAt = Date.now();
    this.join(this.code, 0, true);
    return true;
  },

  /* ================= Spieldaten ================= */

  isTeamMode() { return this.matchMode === "tdm" || this.matchMode === "rounds"; },

  /* Ohne Netz: dieser Browser ist Host ohne Gäste (Rundenmodus gegen Bots) */
  startLocal(mode) {
    if (this.active) this.endSession();
    this.init();
    this.isHost = true; this.connected = true; this.peerId = this.hostId = "host"; this.code = null;
    this._guests = []; this._lastSeenAt = {}; this._keyOf = {};
    this.startSession(mode);
  },

  startSession(forceMode) {
    this.active = true;
    this.name = this._readName();
    const modeSelect = document.getElementById("matchMode");
    const chosen = forceMode || (this.isHost && modeSelect ? modeSelect.value : "ffa");
    this.matchMode = this.isHost && (chosen === "tdm" || chosen === "coop" || chosen === "rounds") ? chosen : "ffa";
    if (this.isHost) {
      const arena = document.getElementById("tdmMap");
      const pick = document.getElementById("roundMap");
      if (this.matchMode === "rounds" && !forceMode && pick) RoundSys.cfg.map = pick.value;
      const coop = document.getElementById("coopMap");
      const mapId = this.matchMode === "coop" ? (coop && World.isSurvivalMap(coop.value) ? coop.value : "openworld")
        : this.matchMode === "rounds" ? RoundSys.mapId()
        : this.matchMode === "tdm" && forceMode ? RoundSys.mapId(true)
        : this.matchMode === "tdm" ? (arena && World.MAPS[arena.value] ? arena.value : "tdm_city")
        : Game.state.mapId;
      // Survival-Karten: die gespeicherte Welt hosten, sonst ginge die Basis verloren
      const persistent = this.matchMode === "coop";   // Deathmatch rührt den Speicherstand nicht an
      this.worldSeed = persistent ? null : World.newSeed();
      if (typeof Main !== "undefined") Main.selectMap(mapId, persistent ? undefined : this.worldSeed);
      if (persistent) this.worldSeed = World.generationSeed;
    }
    this.stats = {};
    this._actors = {};
    this._rtt = {}; this._hist = [];
    this._lastInputSeq = {};
    this._actionSeqByPeer = {};
    this._inputHistory = [];
    this._inputSeq = 0;
    this._shotSeq = 0;
    this._snapshotSeq = 0;
    this._lastSnapshotSeq = 0;
    this._fastSeq = 0;
    this._lastFastSeq = 0;
    this._serverTick = 0;
    this._fixedAccumulator = 0;
    this._inputTimer = 0;
    this._snapshotTimer = 0;
    this._lastPongAt = Date.now();
    this._lastHostMessageAt = Date.now();
    this.stats[this.peerId] = { name: this.name, k: 0, d: 0, team: this.isTeamMode() && this.isHost ? "red" : null };
    Game.state.mode = "mp";
    Game.state.playing = true;
    Game.state.started = true;
    Game.state.dead = false;
    Game.state.score = 0;
    Game.state.kills = 0;
    Game.state.elapsed = 0;
    AudioSys.init();
    AudioSys.setVolume(Game.settings.volume);
    AudioSys.ambientStart();
    EnemySys.reset();
    Player.reset();
    WeaponSys.reset();
    Effects.reset();
    this._placeFair();
    if (!this.isHost && typeof VehicleSys !== "undefined") VehicleSys.loadMap();   // Host: schon geladen, samt Speicherstand
    UISys.showScreen(null);
    UISys.toast(this.isHost ? "MP-Sitzung gestartet (Host)" : "MP-Sitzung verbunden");
    RoundSys.reset();
    if (typeof MatchSys !== "undefined") {
      MatchSys.reset();
      if (this.isHost && this.matchMode !== "coop") MatchSys.enterLobby();   // Gäste folgen der „match“-Nachricht
      if (MatchSys.st !== "none") return;
    }
    // Pointer-Lock versuchen; falls der Browser ohne Geste ablehnt, lockt ein
    // Klick ins Bild nach (Handler in main.js)
    if (typeof Main !== "undefined") Main.lockPointer();
  },

  /* Der Host ist gegangen: nicht herrenlos weiterspielen, sondern zurück ins Menü */
  _hostGone() {
    const text = "Host hat die Sitzung beendet";
    Game.state.started = false; Game.state.playing = false;   // zuerst: Schließen sperrt dann die Maus nicht neu
    if (typeof InvUI !== "undefined") InvUI.close();
    this.endSession();
    if (document.exitPointerLock) document.exitPointerLock();
    UISys.showScreen("overlayNet");
    this._setStatus(text);
    UISys.toast(text);
  },

  /* Verbindung weg ohne Abschied: ins Menü, die Sitzung bleibt für „Erneut verbinden“ bestehen */
  _lostHost(text) {
    if (!this.active || this.isHost || this._hostLost) return;
    this._hostLost = true;
    if (typeof InvUI !== "undefined") InvUI.open = false;
    if (typeof RoundSys !== "undefined") RoundSys.buyOpen = false;   // ohne close(): das würde die Maus neu sperren
    for (const id of ["invScreen", "buyMenu"]) { const e = document.getElementById(id); if (e) e.style.display = "none"; }
    Game.state.playing = false;
    if (document.exitPointerLock) document.exitPointerLock();
    UISys.showScreen("overlayNet");
    this._setStatus(text);
    UISys.toast(text);
  },
  _resumeAfterLoss() {
    if (!this._hostLost) return;
    this._hostLost = false;
    Game.state.playing = true;
    UISys.showScreen(null);
    if (typeof Main !== "undefined") Main.lockPointer();
  },

  endSession() {
    if (typeof ChatSys !== "undefined") ChatSys.reset();
    this._hostLost = false;
    const survival = this.active && typeof SurvivalSys !== "undefined" && SurvivalSys.enabled();
    if (survival && this.isHost) SurvivalSys._savePersistentState();    // Änderungen seit dem letzten Autosave
    if (this.isHost && this.active) this._send({ t: "bye", id: this.peerId });
    if (typeof MatchSys !== "undefined") MatchSys.reset();
    RoundSys.reset();
    this._protectUntil = 0;
    UISys.hideDeath();
    this.active = false;
    Game.state.mode = "single";
    for (const id in this.peers) { Game.scene.remove(this.peers[id].group); Util.disposeGroup(this.peers[id].group); }
    this.peers = {};
    this.marks = {}; this._markAt = {};
    this.stats = {};
    this.matchMode = "ffa";
    this.hostId = null;
    this.worldSeed = null;
    this.showScoreboard(false);
    this._closeTransport();
    this.connected = false; this.isHost = false; this.code = null;
    // zurück von der Modus-Arena auf die zuletzt gewählte Karte
    if (typeof Main === "undefined") return;
    if (/^(tdm|rounds)_/.test(Game.state.mapId)) Main.selectMap(Main._homeMap || "stadt");
    else if (survival) Main.selectMap(Game.state.mapId);   // eigene Welt statt der gehosteten bzw. der des Hosts
  },

  /* ---------- Zustand senden (15 Hz, aus Main.frame) ---------- */
  /* Lobby, Countdown, Ergebnis: niemand bewegt sich oder nimmt Schaden */
  _frozen() { return (typeof MatchSys !== "undefined" && MatchSys.frozen()) || RoundSys.frozen(); },
  _protected(id) {
    const until = id === this.peerId ? this._protectUntil : (this._actors[id] && this._actors[id].protectUntil);
    return Date.now() < (until || 0);
  },

  /* Host: neue Runde – Bilanz, Leben und Positionen aller Spieler zurücksetzen */
  resetRound(keepStats) {
    if (!this.isHost) return;
    if (!keepStats) for (const id in this.stats) { this.stats[id].k = 0; this.stats[id].d = 0; }
    this._lastHitBy = null; this._respawnTimer = 0;
    Player.reset();
    this.respawn();
    for (const id of Object.keys(this._actors)) if (!this._actors[id].disconnectedAt) this._respawnActor(id, this._actors[id]);
  },

  /* Das Laden einer Karte blockiert das Gerät: Zeitgrenzen danach neu beginnen. Die große Insel
     beschäftigt langsame Geräte auch danach noch (erste Bilder), deshalb dort eine Minute Schonfrist. */
  afterLoad() {
    this._graceUntil = World.places.length ? Date.now() + 60000 : 0;
    this._lastPongAt = this._lastHostMessageAt = Date.now();
    for (const id in this._lastSeenAt) this._lastSeenAt[id] = Date.now();
  },

  update(dt) {
    if (typeof MatchSys !== "undefined") MatchSys.update(dt);
    if (!this.active || !this.connected) return;


    if (this.isHost) {
      this._fixedAccumulator = Math.min(this._fixedAccumulator + dt, .25);
      const step = 1 / NET_SIM_HZ;
      while (this._fixedAccumulator >= step) {
        this._fixedAccumulator -= step;
        this._serverTick++;
        this._simulateRemoteActors(step);
      }
      this._recordHist(Date.now());
      this._snapshotTimer -= dt;
      if (this._snapshotTimer <= 0) {
        this._snapshotTimer = Math.max(0, this._snapshotTimer + 1 / NET_SNAPSHOT_HZ);
        this._sendPositions();
      }
      this._statsTimer -= dt;
      if (this._statsTimer <= 0) { this._statsTimer = 1 / NET_STATS_HZ; this._sendStats(); }
    } else {
      this._inputTimer += dt;
      const step = 1 / NET_SIM_HZ;
      let sent = 0;
      while (this._inputTimer >= step && sent++ < 3) {
        this._inputTimer -= step;
        this._sendInput();
      }
      if (Date.now() - Math.max(this._lastPongAt, this._lastHostMessageAt) > (Date.now() < this._graceUntil ? 60000 : 12000)) {
        if (this.connected) {
          this.connected = false;
          this._lostHost("Host nicht erreichbar. „Erneut verbinden“ oder zurück.");
        }
      }
    }

    this._pingTimer -= dt;
    if (this._pingTimer <= 0) {
      this._pingTimer = 2;
      this._lastPingAt = Date.now();
      this._send({ t: "ping", ts: Date.now() });
    }

    if (this.isHost) {
      const now = Date.now();
      for (const guest of this._guests.slice()) {
        /* frisch beigetreten lädt der Gast noch die große Insel (auf langsamen Geräten lange) */
        const limit = World.places.length && now - (guest.joinedAt || 0) < 120000 ? 90000 : 15000;
        if (!guest.pid || now - (this._lastSeenAt[guest.pid] || now) <= limit) continue;
        this._setStatus(this.nameOf(guest.pid) + " reagiert nicht – Verbindung wird bereinigt.");
        try { guest.dc.close(); } catch (e) {}
      }
    }

    // Avatare interpolieren, animieren + veraltete Peers entfernen
    const now = performance.now();
    for (const id in this.peers) {
      const p = this.peers[id];
      if (now - p.lastSeen > 15000) { this._removePeer(id, false); continue; }
      this._animateAvatar(p, dt);
      this._updateTag(id, p);
      if (SurvivalSys.enabled()) {
        const own = SurvivalSys.players[id];
        Outfits.dress(p, this.isHost ? own && own.equip : (SurvivalSys.looks || {})[id]);
      }
    }
    if (this._sbVisible) this._renderScoreboard();

    if (Game.state.dead && this._deathLeft > 0) {              // Anzeige-Countdown (beim Gast entscheidet der Host)
      this._deathLeft -= dt;
      UISys.setDeathDetail((this._deathTxt ? this._deathTxt + " · " : "") + "Respawn in " + Math.max(1, Math.ceil(this._deathLeft)) + " s");
    }

    // Respawn im MP-Modus (statt Game Over)
    if (this._respawnTimer > 0) {
      this._respawnTimer -= dt;
      if (this._respawnTimer <= 0) {
        this._respawnTimer = 0;
        if (this.isHost) this.respawn();
      }
    }
    if (this.isHost && this.matchMode === "coop") {
      this._botSyncTimer -= dt;
      if (this._botSyncTimer <= 0) {
        this._botSyncTimer = .18;
        this._sendBotState();
      }
    }
  },

  _captureInput() {
    const keys = Game.keys || {};
    const tm = typeof TouchSys !== "undefined" && TouchSys.enabled ? TouchSys : { mx: 0, mz: 0 };   // Joystick (Sprint/Sprung laufen über Game.keys)
    const x = Util.clamp((keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + tm.mx, -1, 1);
    const z = Util.clamp((keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + tm.mz, -1, 1);
    if (this._frozen()) return { x: 0, z: 0, yaw: Game.state.yaw, pitch: Game.state.pitch, sprint: false, jump: false,
      vehicle: null, throttle: 0, steer: 0, w: WeaponSys.current };
    return {
      x, z,
      yaw: Game.state.yaw, pitch: Game.state.pitch,
      sprint: !!(keys.ShiftLeft || keys.ShiftRight),
      jump: !!keys.Space,
      crouch: !!Player.crouching, prone: !!Player.prone,
      use: !!keys.KeyE,
      vehicle: VehicleSys.driving ? VehicleSys.driving.id : VehicleSys.riding ? VehicleSys.riding.id : null,
      throttle: z,
      steer: -x,
      w: WeaponSys.current,
    };
  },

  _sendInput() {
    const input = this._captureInput();
    input.seq = ++this._inputSeq;
    input.clientTs = Date.now();
    this._inputHistory.push(input);
    if (this._inputHistory.length > 180) this._inputHistory.shift();
    this._send(Object.assign({ t: "input" }, input));
  },

  _onInput(m, fromId) {
    const guest = this._guests.find(item => item.id === fromId && item.pid === m.from);
    if (!guest || !Number.isSafeInteger(m.seq) || m.seq <= (this._lastInputSeq[m.from] || 0)
        || ![m.x, m.z, m.yaw, m.pitch].every(Number.isFinite)
        || Math.abs(m.x) > 1 || Math.abs(m.z) > 1) return;
    this._lastInputSeq[m.from] = m.seq;
    const actor = this._ensureActor(m.from);
    actor.input = {
      seq: m.seq, x: m.x, z: m.z,
      yaw: Math.atan2(Math.sin(m.yaw), Math.cos(m.yaw)),
      pitch: Util.clamp(m.pitch, -1.5, 1.5),
      sprint: m.sprint === true, jump: m.jump === true, crouch: m.crouch === true, prone: m.prone === true, use: m.use === true,
      vehicle: Number.isInteger(m.vehicle) ? m.vehicle : null,
      throttle: Util.clamp(Number.isFinite(m.throttle) ? m.throttle : m.z, -1, 1),
      steer: Util.clamp(Number.isFinite(m.steer) ? m.steer : -m.x, -1, 1),
      w: WEAPON_DEFS[m.w] ? m.w : "pistol",
    };
    actor.lastInputAt = Date.now();
    actor.ack = m.seq;
    actor.moving = Math.hypot(m.x, m.z) > .1;
    actor.sprinting = actor.input.sprint && actor.moving;
  },

  _ensureActor(id) {
    if (this._actors[id]) return this._actors[id];
    const anchor = World.MAPS[Game.state.mapId].spawn;
    const point = World.randomSpawnFar(anchor.x, anchor.z, 8, true);
    return this._actors[id] = {
      x: point.x, y: World.heightAt(point.x, point.z), z: point.z,
      yaw: Math.atan2(point.x, point.z), pitch: 0, hp: 100, w: "pistol",
      velY: 0, onGround: true, input: { x: 0, z: 0, yaw: Math.atan2(point.x, point.z),
        pitch: 0, sprint: false, jump: false, vehicle: null, throttle: 0, steer: 0, w: "pistol" },
      lastInputAt: Date.now(), ack: 0, moving: false, sprinting: false,
      lastShotAt: 0, lastShotSeq: 0, lastHitBy: null,
    };
  },

  _stepActor(actor, input, dt, id) {
    actor.yaw = input.yaw;
    actor.pitch = input.pitch;
    actor.prone = SurvivalSys.enabled() && (!!input.prone || (!!actor.prone && !Player.canStand(actor, 1.2)));
    actor.crouch = actor.prone || !!input.crouch || (!!actor.crouch && !Player.canStand(actor));
    if (input.vehicle !== null && VehicleSys.vehicles[input.vehicle]) {
      const vehicle = VehicleSys.vehicles[input.vehicle];
      if (vehicle.driverId === id && typeof VehicleSys.simulateRemoteDriver === "function") {
        VehicleSys.simulateRemoteDriver(vehicle, dt, input);
        actor.x = vehicle.x; actor.z = vehicle.z; actor.y = VehicleSys.groundY(vehicle, actor.x, actor.z);
        actor.vehicle = vehicle.id;
        return;
      }
      const seat = vehicle.riders.indexOf(id);
      if (seat >= 0) {
        const at = VehicleSys.seatPos(vehicle, seat);
        actor.x = at.x; actor.z = at.z; actor.y = VehicleSys.groundY(vehicle, at.x, at.z);
        actor.vehicle = vehicle.id;
        actor.onGround = true; actor.moving = actor.sprinting = false;
        return;
      }
    }
    actor.vehicle = null;
    const fwdX = -Math.sin(actor.yaw), fwdZ = -Math.cos(actor.yaw);
    const rightX = Math.cos(actor.yaw), rightZ = -Math.sin(actor.yaw);
    let mx = fwdX * input.z + rightX * input.x;
    let mz = fwdZ * input.z + rightZ * input.x;
    const length = Math.hypot(mx, mz);
    if (length > 1) { mx /= length; mz /= length; }
    if (length < .001 && actor.onGround && !input.jump) {
      actor.moving = false;
      actor.sprinting = false;
      return;
    }
    const needs = SurvivalSys.players[id];
    const hurtLeg = SurvivalSys.enabled() && !!(needs && needs.brokenLeg);
    const canSprint = !hurtLeg && !actor.crouch && input.sprint && input.z > 0 && (!needs || needs.stamina > 0);
    actor.sprinting = canSprint && length > .1;
    actor.moving = length > .1;
    const needFactor = needs && Math.min(needs.hunger, needs.thirst) < 15 ? .72
      : needs && Math.min(needs.hunger, needs.thirst) < 30 ? .86 : 1;
    const swimming = World.swimming(actor);
    if (swimming) { actor.crouch = false; actor.prone = false; }
    const speed = swimming ? (canSprint ? 3.8 : 2.6) * needFactor
      : (canSprint ? 8.6 : actor.prone ? 1.3 : actor.crouch ? 2.8 : 5.4) * needFactor * (hurtLeg ? .55 : 1)
      * WeaponSys.moveFactor(!RoundSys.enabled() || RoundSys.hasWeapon(id, input.w) ? input.w : "pistol");
    let nx = actor.x + mx * speed * dt, nz = actor.z + mz * speed * dt;
    const blocked = (ax, az) => World.slopeBlocks(actor.x, actor.z, ax, az, undefined, true);
    if (blocked(nx, nz)) {
      if (!blocked(nx, actor.z)) nz = actor.z;
      else if (!blocked(actor.x, nz)) nx = actor.x;
      else { nx = actor.x; nz = actor.z; }
    }
    const pos = new THREE.Vector3(nx, actor.y, nz);
    World.resolve(pos, .5, actor.prone ? .7 : actor.crouch ? 1.2 : 1.75, true);
    actor.x = pos.x; actor.z = pos.z;
    const ground = World.footHeight(actor.x, actor.z);
    if (input.jump && !swimming && actor.onGround && !actor.crouch && !hurtLeg) { actor.velY = 7.6; actor.onGround = false; }
    if (!actor.onGround) {
      actor.velY -= 22 * dt;
      actor.y += actor.velY * dt;
      const support = actor.velY <= 0 ? World.supportHeight(actor.x, actor.z, actor.y, .5) : ground;
      const floor = Math.max(ground, support);
      if (actor.y <= floor) { if (!World.swimming({ x: actor.x, y: floor, z: actor.z })) SurvivalSys.onFall(id, -actor.velY); actor.y = floor; actor.velY = 0; actor.onGround = true; }
    } else {
      actor.y = Math.max(ground, World.supportHeight(actor.x, actor.z, actor.y, .5));
    }
  },

  _simulateRemoteActors(dt) {
    for (const id of Object.keys(this._actors)) {
      const actor = this._actors[id];
      if (actor.disconnectedAt) {
        if (Date.now() - actor.disconnectedAt > 30000) {
          this._expirePeer(id);
        }
        continue;
      }
      if (actor.hp <= 0 && this.matchMode === "rounds") { this._setAvatarTarget(id, actor); continue; }   // kein Respawn
      if (actor.hp <= 0) {
        actor.respawnTimer = Math.max(0, (actor.respawnTimer || 3) - dt);
        if (actor.respawnTimer <= 0) this._respawnActor(id, actor);
        continue;
      }
      if (Date.now() - actor.lastInputAt > 1000) {
        actor.input = Object.assign({}, actor.input, { x: 0, z: 0, sprint: false, jump: false, throttle: 0, steer: 0 });
      }
      if (this._frozen()) actor.input = Object.assign({}, actor.input, { x: 0, z: 0, sprint: false, jump: false, throttle: 0, steer: 0 });
      this._stepActor(actor, actor.input, dt, id);
      if (SurvivalSys.enabled() && SurvivalSys.players[id]) actor.hp = SurvivalSys.players[id].hp;
      actor.w = actor.input.w;
      this._setAvatarTarget(id, actor);
    }
  },

  _respawnActor(id, actor) {
    let point;
    if (this.matchMode === "coop") {                   // Koop: beim Team bleiben
      const c = World.randomSpawnFar(Player.pos.x, Player.pos.z, 8, true);
      point = { x: c.x, y: World.heightAt(c.x, c.z), z: c.z, yaw: actor.yaw };
    } else point = this._pickSpawn(id);
    const bed = SurvivalSys.enabled() && SurvivalSys.spawnBed(id);
    if (bed) point = { x: bed.x, y: World.heightAt(bed.x, bed.z + 1.4), z: bed.z + 1.4, yaw: actor.yaw };
    actor.x = point.x; actor.y = point.y; actor.z = point.z; actor.yaw = point.yaw;
    actor.hp = 100; actor.velY = 0; actor.onGround = true; actor.respawnTimer = 0;
    actor.input = Object.assign({}, actor.input, { x: 0, z: 0, sprint: false, jump: false });
    actor.lastHitBy = null;
    actor.protectUntil = Date.now() + 2000;            // 2 s Spawn-Schutz
    SurvivalSys.onRespawn(id);
    VehicleSys.dropRider(id);
    this._sendToPeer(id, { t: "respawn", to: id, fseq: this._fastSeq,
      state: { x: actor.x, y: actor.y, z: actor.z, yaw: actor.yaw, hp: actor.hp } });
    this._sendSnapshot();
  },

  _setAvatarTarget(id, state) {
    let p = this.peers[id];
    if (!p) p = this.peers[id] = this._addAvatar(id);
    p.tx = state.x; p.ty = state.y; p.tz = state.z;
    p.tyaw = state.yaw + Math.PI; p.hp = state.hp;
    p.sprinting = !!state.sprinting; p.moving = !!state.moving; /* Gäste bekommen die Haltung als cr/pr, der Host liest sie direkt vom Actor */
    p.crouch = !!(state.cr || state.crouch); p.prone = !!(state.pr || state.prone);
    p.w = state.w; p.lastSeen = performance.now();
  },

  /* Kompletter Stand (nach Ereignissen wie Abschuss/Respawn) */
  _sendSnapshot() { this._sendStats(); this._sendPositions(); },

  /* Verlauf aller Positionen: der Host prüft Schüsse gegen das, was der Schütze gesehen hat */
  _recordHist(now) {
    const pos = { [this.peerId]: { x: Player.pos.x, y: Player.pos.y, z: Player.pos.z, crouch: Player.crouching, prone: Player.prone } };
    for (const id in this._actors) { const a = this._actors[id]; pos[id] = { x: a.x, y: a.y, z: a.z, crouch: !!a.crouch, prone: !!a.prone }; }
    this._hist.push({ t: now, pos });
    while (this._hist.length && now - this._hist[0].t > NET_REWIND_MAX + 100) this._hist.shift();
  },

  /* Position von „id“ vor der Laufzeit des Schützen (Anzeige-Glättung ≈ 50 ms inklusive) */
  _rewound(id, attacker, live) {
    const rtt = this._rtt[attacker];
    if (attacker === this.peerId || !Number.isFinite(rtt) || rtt < 8) return live;
    const t = Date.now() - Math.min(NET_REWIND_MAX, rtt + 50);
    for (let i = this._hist.length - 1; i >= 0; i--) {
      const h = this._hist[i];
      if (h.t > t || !h.pos[id]) continue;
      if (Math.hypot(h.pos[id].x - live.x, h.pos[id].z - live.z) > 8) return live;     // Respawn dazwischen
      return Object.assign({}, live, h.pos[id]);
    }
    return live;
  },

  _sendPositions() {
    if (!this.isHost || !this.active) return;
    const r = v => Math.round(v * 1000) / 1000;
    const pack = (id, a, extra) => Object.assign({ id, x: r(a.x), y: r(a.y), z: r(a.z), yaw: r(a.yaw), pitch: r(a.pitch), hp: a.hp, w: a.w }, extra);
    const players = [pack(this.peerId, { x: Player.pos.x, y: Player.pos.y, z: Player.pos.z, yaw: Game.state.yaw, pitch: Game.state.pitch,
      hp: Player.hp, w: WeaponSys.current }, { cr: !!Player.crouching, pr: !!Player.prone, ack: this._inputSeq, sprinting: !!Game.state.sprinting, velY: r(Player.velY), onGround: Player.onGround })];
    for (const id of Object.keys(this._actors)) {
      const actor = this._actors[id];
      if (actor.disconnectedAt) continue;
      players.push(pack(id, actor, { cr: !!actor.crouch, pr: !!actor.prone, ack: actor.ack, sprinting: actor.sprinting, velY: r(actor.velY), onGround: actor.onGround }));
    }
    this._send({ t: "snap", seq: ++this._fastSeq, tick: this._serverTick, players });
  },

  _sendStats() {
    if (!this.isHost || !this.active) return;
    this._send({ t: "snapshot", seq: ++this._snapshotSeq, tick: this._serverTick,
      serverTs: Date.now(), players: [], stats: this.stats, vehicles: this._vehicleSnapshot() });
  },

  /* Schnelle Positionen: eigene Folgenummer (kommen ungeordnet an) */
  _onPositions(m) {
    if (!Number.isInteger(m.seq) || m.seq <= this._lastFastSeq || !Array.isArray(m.players) || m.players.length > NET_MAX_ENTITIES) return;
    this._lastFastSeq = m.seq;
    this._applyPlayers(m.players);
  },

  _vehicleSnapshot() {
    return VehicleSys.vehicles.map(v => ({
      id: v.id, x: v.x, z: v.z, yaw: v.yaw, speed: v.speed, hp: v.hp,
      disabled: v.disabled, driverId: v.driverId, riders: v.riders, fuel: v.fuel, cargo: v.cargo,
    }));
  },

  _onSnapshot(m) {
    if (!Number.isInteger(m.seq) || m.seq <= this._lastSnapshotSeq || !Array.isArray(m.players)
        || m.players.length > NET_MAX_ENTITIES) return;
    this._lastSnapshotSeq = m.seq;
    this._applyPlayers(m.players);
    if (Array.isArray(m.vehicles)) {
      for (const state of m.vehicles) VehicleSys.applyNetworkState(Object.assign({}, state, { from: m.from }), true);
    }
    if (m.stats && typeof m.stats === "object") this._applyStats(m.stats);
  },

  _applyPlayers(players) {
    for (const state of players) {
      if (!state || typeof state.id !== "string"
          || ![state.x, state.y, state.z, state.yaw, state.pitch, state.hp].every(Number.isFinite)) continue;
      if (state.id === this.peerId) {
        if (Number.isInteger(state.ack)) {
          this._inputHistory = this._inputHistory.filter(input => input.seq > state.ack);
        }
        const replay = {
          x: state.x, y: state.y, z: state.z, yaw: state.yaw, pitch: state.pitch,
          velY: Number.isFinite(state.velY) ? state.velY : 0,
          onGround: state.onGround !== false, crouch: !!state.cr, prone: !!state.pr, input: { vehicle: null },
        };
        for (const input of this._inputHistory) this._stepActor(replay, input, 1 / NET_SIM_HZ, this.peerId);
        const error = Math.hypot(replay.x - Player.pos.x, replay.z - Player.pos.z);
        if (error > 3) Player.pos.set(replay.x, replay.y, replay.z);
        else {
          Player.pos.x += (replay.x - Player.pos.x) * .65;
          Player.pos.y += (replay.y - Player.pos.y) * .65;
          Player.pos.z += (replay.z - Player.pos.z) * .65;
        }
        Player.velY = replay.velY; Player.onGround = replay.onGround;
        // Blickrichtung gehört dem Gast – nicht vom Host zurücksetzen (sonst ruckelt die Sicht)
        if (Number.isFinite(state.hp) && state.hp < Player.hp) Player.damage(Player.hp - state.hp, null, true);
        continue;
      }
      this._setAvatarTarget(state.id, state);
    }
  },

  _applyStats(snapshot) {
    for (const id of Object.keys(snapshot).slice(0, NET_MAX_ENTITIES)) {
      const s = snapshot[id];
      if (!s || typeof s.name !== "string" || !Number.isInteger(s.k) || !Number.isInteger(s.d)) continue;
      const current = this.stats[id] || {};
      this.stats[id] = { name: this._clean(s.name), k: Math.max(0, s.k), d: Math.max(0, s.d),
        team: s.team === "red" || s.team === "blue" ? s.team : current.team || null };
    }
  },

  /* ---------- Schuss melden: Client sendet nur Absicht, kein Trefferziel ---------- */
  notifyShot(wid, origin, dir, sp, factor) {
    if (!this.active || !this.connected) return;
    const shot = { wid, yaw: Game.state.yaw, pitch: Game.state.pitch, seq: ++this._shotSeq };
    if (this.isHost) {
      this._authoritativeShot(this.peerId, Object.assign({}, shot, { f: factor,
        origin: [origin.x, origin.y, origin.z], direction: [dir.x, dir.y, dir.z],
      }));
      this._send({ t: "shotFx", by: this.peerId, wid, o: [origin.x, origin.y, origin.z], d: [dir.x, dir.y, dir.z],
        q: SurvivalSys.weaponDef(this.peerId, wid).quiet ? 1 : 0 });
    } else {
      this._send(Object.assign({ t: "shotReq" }, shot, sp ? { sp } : null));
    }
  },

  _onShotRequest(m, fromId) {
    const guest = this._guests.find(item => item.id === fromId && item.pid === m.from);
    const actor = this._actors[m.from];
    const def = SurvivalSys.weaponDef(m.from, m.wid);
    if (!guest || !actor || !def || !Number.isSafeInteger(m.seq) || m.seq <= actor.lastShotSeq
        || !Number.isFinite(m.yaw) || !Number.isFinite(m.pitch) || actor.hp <= 0) return;
    const now = Date.now();
    if (now - actor.lastShotAt < def.rate * 1000 * .85) return;
    // Survival: nur Waffen aus dem eigenen Inventar, Munition bucht der Host ab
    if (SurvivalSys.enabled() && !def.melee && !SurvivalSys.spendShot(m.from, m.wid)) return;
    if (SurvivalSys.enabled() && def.melee && !SurvivalSys.hasWeapon(m.from, m.wid)) return;
    if (RoundSys.enabled() && !RoundSys.hasWeapon(m.from, m.wid)) return;
    actor.lastShotAt = now;
    actor.lastShotSeq = m.seq;
    const yaw = Math.atan2(Math.sin(m.yaw), Math.cos(m.yaw));
    const pitch = Util.clamp(m.pitch, -1.5, 1.5);
    const cp = Math.cos(pitch);
    const direction = new THREE.Vector3(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
    // Streuung würfelt der Schütze (damit Leuchtspur und Treffer übereinstimmen), der Host begrenzt sie
    if (Array.isArray(m.sp) && m.sp.length === 2 && m.sp.every(Number.isFinite)) {
      const right = new THREE.Vector3().crossVectors(direction, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(right, direction).normalize();
      direction.addScaledVector(right, Util.clamp(m.sp[0], -SPREAD_MAX, SPREAD_MAX) * def.spread)
        .addScaledVector(up, Util.clamp(m.sp[1], -SPREAD_MAX, SPREAD_MAX) * def.spread).normalize();
    }
    const moving = actor.input ? Math.hypot(actor.input.x || 0, actor.input.z || 0) : 0;
    const origin = new THREE.Vector3(actor.x, actor.y + Player.EYE - Player.eyeDrop(actor.crouch, actor.prone), actor.z);
    const shot = { wid: m.wid, yaw, pitch, f: WeaponSys.spreadFactor(moving, actor.onGround, actor.input && actor.input.sprint, actor.crouch, actor.prone), origin: [origin.x, origin.y, origin.z],
      direction: [direction.x, direction.y, direction.z] };
    if (SurvivalSys.enabled()) EnemySys.hear(origin, def.melee ? 7 : def.silent ? 6 : def.quiet ? 12 : m.wid === "pistol" ? 55 : 95);
    this._authoritativeShot(m.from, shot);
    this._send({ t: "shotFx", by: m.from, wid: m.wid, o: shot.origin, d: shot.direction, q: def.quiet ? 1 : 0 });
  },

  _authoritativeShot(attacker, shot) {
    if (!this.isHost || !shot || !WEAPON_DEFS[shot.wid]
        || !Array.isArray(shot.origin) || !Array.isArray(shot.direction)) return;
    const origin = new THREE.Vector3(...shot.origin);
    const direction = new THREE.Vector3(...shot.direction).normalize();
    const def = SurvivalSys.weaponDef(attacker, shot.wid);
    if (direction.lengthSq() < .5 || this._frozen()) return;
    const swimmer = attacker === this.peerId ? Player.pos : this._actors[attacker];
    if (swimmer && World.swimming(swimmer)) return;
    if (SurvivalSys.enabled()) SurvivalSys.wearWeapon(attacker, shot.wid);
    if (attacker === this.peerId) this._protectUntil = 0;
    else if (this._actors[attacker]) this._actors[attacker].protectUntil = 0;

    let targetId = null, target = null, targetDistance = def.range, head = false;
    for (const id of Object.keys(this._actors)) {
      if (id === attacker || this._sameTeam(attacker, id) || this._protected(id)) continue;
      if (this._actors[id].hp <= 0) continue;
      const actor = this._rewound(id, attacker, this._actors[id]);
      const distance = this._rayActor(origin, direction, actor);
      if (distance !== null && distance < targetDistance) {
        targetId = id; target = this._actors[id]; targetDistance = distance;
        const pointY = origin.y + direction.y * distance;
        head = pointY > actor.y + 1.48 * Player.stature(actor);
      }
    }

    const hostActor = this._rewound(this.peerId, attacker, { x: Player.pos.x, y: Player.pos.y, z: Player.pos.z, hp: Player.hp, crouch: Player.crouching, prone: Player.prone });
    if (attacker !== this.peerId && !this._sameTeam(attacker, this.peerId) && !this._protected(this.peerId) && Player.hp > 0) {
      const distance = this._rayActor(origin, direction, hostActor);
      if (distance !== null && distance < targetDistance) {
        targetId = this.peerId; target = hostActor; targetDistance = distance;
        head = origin.y + direction.y * distance > hostActor.y + 1.48 * Player.stature(hostActor);
      }
    }
    let through = 0;                                        // 0 = aufgehalten, sonst Schadensfaktor
    if (targetId && targetDistance < World.terrainHit(origin, direction, Math.min(def.range, targetDistance))) {   // Hügel schützen auch vor Fernschüssen
      const targets = VehicleSys.targetsFor(attacker);
      if (this.matchMode === "coop") {
        this._ray.set(origin, direction); this._ray.far = Math.min(def.range, targetDistance);
        through = this._ray.intersectObjects(targets, false).length ? 0 : 1;
      } else through = WeaponSys.pierce(origin, direction, Math.min(def.range, targetDistance), shot.wid, targets);
    }
    if (through > 0) {
      // Schrot: der Host rechnet mit einem Strahl → Anzahl treffender Kugeln aus Streuung und Distanz schätzen
      const spread = Math.max(1e-3, targetDistance * def.spread * (shot.f || 1));
      const pellets = def.pellets > 1 ? Math.max(1, Math.round(def.pellets * Math.min(1, .4 / spread) * Math.min(1, .9 / spread))) : 1;
      let damage = Math.round(def.dmg * pellets * (head ? 2 : 1) * through);
      if (this.matchMode === "rounds") damage = Math.round(RoundSys.damageMod(targetId, damage, head));
      if (targetId === this.peerId) {
        this._lastHitBy = { id: attacker, wid: shot.wid, head };
        Player.damage(damage, origin);
        if (SurvivalSys.players[this.peerId]) SurvivalSys.players[this.peerId].hp = Player.hp;
      } else {
        const previousHp = target.hp;
        target.hp = Math.max(0, target.hp - damage);
        target.lastHitBy = { id: attacker, wid: shot.wid, head };
        const survival = SurvivalSys.players[targetId];
        if (survival) survival.hp = target.hp;
        this._sendToPeer(targetId, { t: "playerDamage", to: targetId, fseq: this._fastSeq, hp: target.hp,
          dmg: damage, source: shot.origin, by: attacker, wid: shot.wid, head, respawnIn: target.hp <= 0 && this.matchMode !== "rounds" ? 3 : 0 });
        if (previousHp > 0 && target.hp <= 0) {
          target.respawnTimer = 3;
          SurvivalSys.onDeath(targetId, target);             // Survival: Nachlass bleibt liegen
          this._finalizeKill(targetId, attacker, shot.wid, head);
        }
      }
      const hit = { t: "hi", to: attacker, dmg: damage, head, victim: targetId,
        hp: targetId === this.peerId ? Player.hp : target.hp };
      this._send(Object.assign({}, hit));
      if (attacker === this.peerId) this._onHitConfirm(hit);
      return true;
    }

    if (attacker === this.peerId) return;                  // eigene Treffer an der Welt bucht WeaponSys
    this._damageWorld(attacker, origin, direction, def);
    const message = { t: "sh", from: attacker, wid: shot.wid,
      o: shot.origin, d: shot.direction };
    this._onRemoteShot(message);
  },

  /* Host: trifft der Schuss eines Gasts ein Fahrzeug oder Bauteil, nimmt es Schaden –
     egal, wo der Host selbst gerade steht */
  _damageWorld(attacker, origin, direction, def) {
    this._ray.set(origin, direction); this._ray.far = def.range;
    const first = this._ray.intersectObjects(VehicleSys.targetsFor(attacker), false)[0];
    if (!first || World.terrainHit(origin, direction, first.distance) < first.distance) return;
    if (this.matchMode === "coop") {                       // ein Bot davor fängt die Kugel
      const bot = EnemySys.hitTest(origin, direction, def.range);
      if (bot && bot.distance < first.distance) return;
    }
    const spread = Math.max(1e-3, first.distance * def.spread);
    const hits = def.pellets > 1                            // Schrot: Kugeln im Ziel wie bei Spielertreffern schätzen
      ? Math.max(1, Math.round(def.pellets * Math.min(1, .4 / spread) * Math.min(1, .9 / spread))) : 1;
    if (first.object.userData.vehicle) VehicleSys.applyDamage(first.object.userData.vehicle.id, def.dmg * hits, attacker);
    else if (first.object.userData.structure && SurvivalSys.enabled()) SurvivalSys.damageStructure(first.object.userData.structure, def.dmg * hits);
  },

  _rayActor(origin, direction, actor) {
    const k = Player.stature(actor);                        // geduckt und liegend: kleineres Ziel
    const center = new THREE.Vector3(actor.x, actor.y + .92 * k, actor.z);
    const toCenter = center.clone().sub(origin);
    const along = toCenter.dot(direction);
    if (along < .4 || along > 500) return null;
    const closest = origin.clone().addScaledVector(direction, along);
    const dx = closest.x - actor.x, dz = closest.z - actor.z;
    const dy = closest.y - (actor.y + .92 * k);
    return dx * dx + dz * dz < .38 * .38 && Math.abs(dy) < 1.05 * k ? along : null;
  },

  _finalizeKill(victim, attacker, wid, head) {
    const event = { victim, by: attacker || null, wid, head: !!head };
    this._onKill(Object.assign({ from: victim }, event));
    this._send({ t: "killEvent", event });
    this._sendSnapshot();
  },

  /* Positionspakete, die vor diesem Ereignis abgeschickt wurden, sind überholt (eigener Kanal) */
  _dropOlderPositions(m) { if (Number.isInteger(m.fseq) && m.fseq > this._lastFastSeq) this._lastFastSeq = m.fseq; },

  _onPlayerDamage(m) {
    if (m.to !== this.peerId) return;
    this._dropOlderPositions(m);
    if (!Number.isFinite(m.hp) || m.hp < 0 || m.hp > Player.hp) return;
    const source = Array.isArray(m.source) && m.source.length === 3 && m.source.every(Number.isFinite)
      ? new THREE.Vector3(m.source[0], m.source[1], m.source[2]) : null;
    if (typeof m.by === "string") this._lastHitBy = { id: m.by, wid: m.wid || "pistol", head: !!m.head };
    Player.damage(Player.hp - m.hp, source, true);
    if (SurvivalSys.players[this.peerId]) SurvivalSys.players[this.peerId].hp = Player.hp;
    if (m.respawnIn > 0) this._respawnTimer = Util.clamp(m.respawnIn, 0, 10);
  },

  _onRespawn(m) {
    if (this.isHost || m.to !== this.peerId || !m.state
        || ![m.state.x, m.state.y, m.state.z].every(Number.isFinite)) return;
    this._dropOlderPositions(m);
    this._inputHistory = [];
    if (Number.isFinite(m.state.yaw)) Game.state.yaw = m.state.yaw;      // Blick zur Kartenmitte
    Player.pos.set(m.state.x, m.state.y, m.state.z);
    Player.hp = 100;
    Player.velY = 0; Player.onGround = true;
    Game.state.dead = false;
    this._respawnTimer = 0;
    if (RoundSys.dm()) RoundSys.armAll();
    UISys.hideDeath();
    SurvivalSys.onRespawn(this.peerId);
    UISys.updateHud();
  },

  _onKillEvent(m) {
    if (!m.event || typeof m.event.victim !== "string") return;
    this._onKill({ from: m.event.victim, by: m.event.by, wid: m.event.wid, head: !!m.event.head });
    // Todesinfo aus dem zuverlässigen Ereignis, egal welches Paket uns zuerst „getötet“ hat
    if (m.event.victim === this.peerId) this._showDeathInfo(typeof m.event.by === "string" ? { id: m.event.by, wid: m.event.wid, head: !!m.event.head } : null);
  },

  _onShotFx(m) {
    if (m.by === this.peerId || !Array.isArray(m.o) || !Array.isArray(m.d)
        || ![...m.o, ...m.d].every(Number.isFinite)) return;
    this._shotVisuals(m.by || m.from, m.wid, new THREE.Vector3(...m.o), new THREE.Vector3(...m.d).normalize(), m.q === 1);
  },

  _onVehicleIntent(m, fromId) {
    const guest = this._guests.find(item => item.id === fromId && item.pid === m.from);
    const actor = this._actors[m.from];
    const vehicle = Number.isInteger(m.id) ? VehicleSys.vehicles[m.id] : null;
    if (!guest || !actor || !vehicle) return;
    if (actor.hp <= 0 && (m.action === "enter" || m.action === "ride")) return;
    if (m.action === "enter" && !vehicle.driverId
        && Math.hypot(actor.x - vehicle.x, actor.z - vehicle.z) <= 4.2
        && vehicle.fuel > 0 && !vehicle.disabled) {
      vehicle.driverId = m.from;
      actor.vehicle = vehicle.id;
      actor.x = vehicle.x; actor.z = vehicle.z;
      this.sendVehicleState(vehicle);
    } else if (m.action === "ride") {
      if (!vehicle.disabled && !vehicle.riders.includes(m.from) && vehicle.driverId !== m.from
          && vehicle.riders.length < vehicle.type.riders.length
          && Math.hypot(actor.x - vehicle.x, actor.z - vehicle.z) <= 4.2) {
        VehicleSys.dropRider(m.from);
        vehicle.riders.push(m.from);
        actor.vehicle = vehicle.id;
      }
      this.sendVehicleState(vehicle);                  // auch die Absage (ohne den Spieler) melden
    } else if (m.action === "leave" && vehicle.riders.includes(m.from)) {
      vehicle.riders = vehicle.riders.filter(id => id !== m.from);
      actor.vehicle = null;
      actor.x = vehicle.x + 2.2 * Math.cos(vehicle.yaw);
      actor.z = vehicle.z - 2.2 * Math.sin(vehicle.yaw);
      actor.y = World.heightAt(actor.x, actor.z);
      this.sendVehicleState(vehicle);
    } else if (m.action === "exit" && vehicle.driverId === m.from) {
      vehicle.driverId = null; vehicle.speed = 0;
      actor.vehicle = null;
      actor.x = vehicle.x + 2.2 * Math.cos(vehicle.yaw);
      actor.z = vehicle.z - 2.2 * Math.sin(vehicle.yaw);
      actor.y = World.heightAt(actor.x, actor.z);
      this.sendVehicleState(vehicle);
    }
  },

  _onGameMsg(m, fromId) {
    if (m.v !== NET_PROTOCOL_VERSION && m.t !== "full" && m.t !== "fullSnapshot") return;
    if (!this.isHost && m.from === this.hostId) this._lastHostMessageAt = Date.now();
    switch (m.t) {
      case "st":
        if (!this.isHost && m.from === this.hostId) this._onState(m);
        break;
      case "input": if (this.isHost) this._onInput(m, fromId); break;
      case "shotReq": if (this.isHost) this._onShotRequest(m, fromId); break;
      case "horn":
        if (!this.isHost && m.from === this.hostId && Number.isFinite(m.x) && Number.isFinite(m.z)) AudioSys.horn({ x: m.x, y: 1, z: m.z });
        break;
      case "shotFx":
        if (!this.isHost && m.from === this.hostId) this._onShotFx(m);
        break;
      case "throwFx":
        if (!this.isHost && m.from === this.hostId && [m.o, m.p].every(a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite))
            && Number.isFinite(m.s)) SurvivalSys.showThrow(m.o, m.p, Util.clamp(m.s, 0, 5), m.b === true, m.b === true);
        break;
      case "spore":
        if (!this.isHost && m.from === this.hostId) EnemySys.onSpore(m);
        break;
      case "playerDamage":
        if (!this.isHost && m.from === this.hostId) this._onPlayerDamage(m);
        break;
      case "hi":
        if (!this.isHost && m.from === this.hostId) this._onHitConfirm(m);
        break;
      case "respawn":
        if (!this.isHost && m.from === this.hostId) this._onRespawn(m);
        break;
      case "killEvent":
        if (!this.isHost && m.from === this.hostId) this._onKillEvent(m);
        break;
      case "hello": this._onHello(m); break;
      case "pkreq": if (this.isHost) this._grantPickup(m.i | 0, m.from); break;
      case "pk": if (!this.isHost && m.from === this.hostId) {
        this._dropOlderPositions(m);
        const p = WeaponSys.pickups[m.i | 0]; if (p && p.active) WeaponSys.takePickup(p, m.by === this.peerId);
      } break;
      case "pks": if (!this.isHost && m.from === this.hostId && Array.isArray(m.a)) for (const e of m.a.slice(0, 200)) {
        const p = WeaponSys.pickups[e[0] | 0]; if (p) { p.active = false; p.group.visible = false; p.respawn = +e[1] || 35; }
      } break;
      case "match": if (!this.isHost && m.from === this.hostId && typeof MatchSys !== "undefined") MatchSys.onMsg(m); break;
      case "cfg": this._onCfg(m); break;
      case "fullSnapshot":
        if (!this.isHost && m.from === this.hostId) this._onFullSnapshot(m);
        break;
      case "snap": if (!this.isHost) { this._lastHostMessageAt = Date.now(); this._onPositions(m); } break;
      case "snapshot":
        if (!this.isHost && m.from === this.hostId) this._onSnapshot(m);
        break;
      case "playerInfo":
        if (!this.isHost && m.from === this.hostId) this._onPlayerInfo(m);
        break;
      case "teams": this._onTeams(m); break;
      case "kill": if (!this.isHost) this._onKill(m); break;
      case "botState": this._onBotState(m); break;
      case "botHit": this._onBotHit(m); break;
      case "botKill": this._onBotKill(m); break;
      case "enemyDamage": this._onEnemyDamage(m); break;
      case "survivalAction":
        if (this.isHost) {
          const sender = this._guests.find(guest => guest.id === fromId);
          if (sender && sender.pid === m.from && Number.isSafeInteger(m.seq)
              && m.seq > (this._actionSeqByPeer[m.from] || 0)) {
            this._actionSeqByPeer[m.from] = m.seq;
            const now = Date.now(), last = this._lastActionAt[m.from] || 0;
            if (now - last >= 100) {
              this._lastActionAt[m.from] = now;
              SurvivalSys.handleNetworkAction(m.from, m.action);
            }
          }
        }
        break;
      case "vehicleIntent":
        if (this.isHost) this._onVehicleIntent(m, fromId);
        break;
      case "requestSnapshot":
        if (this.isHost && this._guests.some(g => g.id === fromId && g.pid === m.from)) {
          this._sendCfg();
          this._sendFullSnapshot(m.from);
        }
        break;
      case "roundAction":
        if (this.isHost) {
          const guest = this._guests.find(item => item.id === fromId && item.pid === m.from);
          if (guest) RoundSys.handle(m.from, m);
        }
        break;
      case "rounds":
        if (!this.isHost && m.from === this.hostId) RoundSys.onState(m);
        break;
      case "nade":
        if (!this.isHost && m.from === this.hostId) RoundSys.onNade(m.n);
        break;
      case "flash":
        if (!this.isHost && m.from === this.hostId) RoundSys.flash(m.dur);
        break;
      case "chat":
        if (this.isHost && typeof ChatSys !== "undefined" && typeof m.text === "string") ChatSys.relay(m.from, m.text, !!m.team);
        break;
      case "mark":
        if (this.isHost) this.relayMark(m.from, m.x, m.z);
        break;
      case "markMsg":
        if (!this.isHost && m.from === this.hostId) this.setMark(m.by, m.name, m.x, m.z);
        break;
      case "chatMsg":
        if (!this.isHost && m.from === this.hostId && typeof ChatSys !== "undefined" && typeof m.text === "string")
          ChatSys.add(m.name, m.text, !!m.team);
        break;
      case "note":
        if (!this.isHost && m.from === this.hostId && typeof m.text === "string") UISys.toast(m.text.slice(0, 120));
        break;
      case "survivalState":
        if (!this.isHost && m.from === this.hostId) SurvivalSys.applyNetworkState(m.state);
        break;
      case "vehicle": this._onVehicleState(m); break;
      case "vehicleDamage": this._onVehicleDamage(m); break;
      case "full": if (!this.isHost) { this.endSession(); UISys.showScreen("overlayNet"); this._setStatus("Der Raum ist voll (max. " + NET_MAX_PLAYERS + " Spieler)."); } break;
      case "incompatible": if (m.to === this.peerId) this._setStatus("Spielversion inkompatibel – beide Spieler müssen dieselbe Version verwenden."); break;
      case "bye":
        if (!this.isHost && m.from === this.hostId) {
          this._hostGone();
        }
        break;
      case "peerLeft":
        if (!this.isHost && m.from === this.hostId && typeof m.id === "string") this._removePeer(m.id, false);
        break;
      case "peerExpired":
        if (!this.isHost && m.from === this.hostId && typeof m.id === "string") this._removePeer(m.id, true);
        break;
      case "ping":
        if (Number.isFinite(m.ts)) this._send({ t: "pong", to: m.from, ts: m.ts });
        break;
      case "pong":
        if (m.to === this.peerId && Number.isFinite(m.ts)) {
          this.latency = Math.max(0, Date.now() - m.ts);
          if (this.isHost) this._rtt[m.from] = this.latency;
          this._lastPongAt = Date.now();
        }
        break;
    }
  },

  _sendBotState() {
    if (!this.isHost || this.matchMode !== "coop") return;
    this._send({ t: "botState", enemies: EnemySys.networkState() });
  },

  _onBotState(m) {
    if (this.isHost || this.matchMode !== "coop" || m.from !== this.hostId || !Array.isArray(m.enemies)) return;
    EnemySys.applyNetworkState(m.enemies);
  },

  botHit(attacker, head) {
    if (!attacker) return;
    if (attacker === this.peerId) {
      UISys.showHitmarker(!!head);
      AudioSys.hitmarker(false);
    } else if (this.active) this._send({ t: "botHit", to: attacker, head: !!head });
  },

  _onBotHit(m) {
    if (m.to !== this.peerId) return;
    UISys.showHitmarker(!!m.head);
    AudioSys.hitmarker(false);
  },

  awardBotKill(attacker, botName, score) {
    if (!attacker) return;
    const stat = this.stats[attacker] || (this.stats[attacker] = { name: this.nameOf(attacker), k: 0, d: 0 });
    stat.k++;
    if (attacker === this.peerId) {
      Game.state.kills++;
      Game.state.score += score;
    }
    UISys.killFeed(this.nameOf(attacker) + "  ▸  " + botName + " (Gegner)");
    UISys.updateHud();
    this._send({ t: "botKill", by: attacker, name: botName, score });
  },

  _onBotKill(m) {
    if (typeof m.by !== "string" || !Number.isFinite(m.score)) return;
    const stat = this.stats[m.by] || (this.stats[m.by] = { name: this.nameOf(m.by), k: 0, d: 0 });
    stat.k++;
    if (m.by === this.peerId) {
      Game.state.kills++;
      Game.state.score += m.score;
    }
    UISys.killFeed(this.nameOf(m.by) + "  ▸  " + String(m.name || "Gegner") + " (Gegner)");
    UISys.updateHud();
  },

  damagePlayer(id, amount, fromPos, raw) {
    if (id === this.peerId) {
      Player.damage(amount, fromPos, raw);
      return;
    }
    if (!this.isHost) return;
    const actor = this._actors[id];
    if (!actor || actor.hp <= 0 || !Number.isFinite(amount) || amount <= 0) return;
    if (!raw && SurvivalSys.enabled()) {
      const wearer = SurvivalSys._ensurePlayer(id), hit = amount;
      amount *= 1 - SurvivalSys.armorOf(wearer);
      SurvivalSys.wearArmor(wearer, hit);
    }
    actor.hp = Math.max(0, actor.hp - Math.round(amount));
    const survival = SurvivalSys.players[id];
    if (survival) survival.hp = actor.hp;
    const source = fromPos ? [fromPos.x, fromPos.y, fromPos.z] : null;
    this._sendToPeer(id, { t: "playerDamage", to: id, fseq: this._fastSeq, hp: actor.hp, dmg: amount,
      source, respawnIn: actor.hp <= 0 ? 3 : 0 });
    if (actor.hp <= 0) {
      SurvivalSys.onDeath(id, actor);
      actor.respawnTimer = 3;
      this._finalizeKill(id, actor.lastHitBy && actor.lastHitBy.id,
        actor.lastHitBy && actor.lastHitBy.wid, actor.lastHitBy && actor.lastHitBy.head);
    }
  },

  _onEnemyDamage(m) {
    if (m.to !== this.peerId || (this.hostId && m.from !== this.hostId)
        || !Number.isFinite(m.dmg) || m.dmg <= 0 || m.dmg > 250) return;
    const source = Array.isArray(m.source) && m.source.length === 3 && m.source.every(Number.isFinite)
      ? new THREE.Vector3(m.source[0], m.source[1], m.source[2]) : null;
    Player.damage(m.dmg, source);
  },

  sendVehicleState(vehicle) {
    if (!this.active || !this.isHost || !vehicle) return;
    this._send({
      t: "vehicle", id: vehicle.id, x: vehicle.x, z: vehicle.z, yaw: vehicle.yaw,
      speed: vehicle.speed, hp: vehicle.hp, disabled: vehicle.disabled, driverId: vehicle.driverId,
      riders: vehicle.riders, fuel: vehicle.fuel, cargo: vehicle.cargo,
    });
  },

  _onVehicleState(m) {
    if (!this.active || !Number.isInteger(m.id)) return;
    const vehicle = VehicleSys.vehicles[m.id];
    if (!vehicle) return;
    if (this.isHost || m.from !== this.hostId) return;
    VehicleSys.applyNetworkState(Object.assign({}, m, { from: m.from }), true);
  },

  broadcastVehicleDamage(vehicle, attacker) {
    if (!this.isHost || !vehicle) return;
    this._send({ t: "vehicleDamage", id: vehicle.id, hp: vehicle.hp, disabled: vehicle.disabled,
      fuel: vehicle.fuel, cargo: vehicle.cargo, by: attacker || null });
  },

  _onVehicleDamage(m) {
    if (this.isHost || m.from !== this.hostId || !Number.isInteger(m.id)) return;
    VehicleSys.setNetworkDamage(m.id, m.hp, !!m.disabled);
    const vehicle = VehicleSys.vehicles[m.id];
    if (vehicle && Number.isFinite(m.fuel)) vehicle.fuel = Util.clamp(m.fuel, 0, vehicle.maxFuel);
  },

  /* Zustand eines Mitspielers – ID immer aus m.from (Host leitet weiter,
     der DataChannel sagt also nichts über den Absender). */
  _onState(m) {
    const id = m.from;
    if (![m.x, m.y, m.z, m.yaw].every(Number.isFinite)) return;
    if (this.isHost && Number.isFinite(m.hp)) SurvivalSys.notePlayerHp(id, m.hp);
    let p = this.peers[id];
    if (!p) p = this.peers[id] = this._addAvatar(id);
    // Erstkontakt oder Respawn/Teleport: hart setzen statt quer über die Karte gleiten
    if (Math.hypot(m.x - p.group.position.x, m.z - p.group.position.z) > 8 || p.groundY === undefined) {
      p.group.position.set(m.x, m.y, m.z); p.groundY = m.y;
    }
    p.moving = Number.isFinite(p.tx) && Math.hypot(m.x - p.tx, m.z - p.tz) > .05;
    p.sprinting = m.sprinting === true;
    // Modell schaut nach +Z, die Kamera bei yaw 0 nach −Z → +π
    p.tx = m.x; p.ty = m.y; p.tz = m.z; p.tyaw = m.yaw + Math.PI;
    p.hp = m.hp; p.w = m.w; p.lastSeen = performance.now();
  },

  /* Pickups vergibt der Host, damit jedes nur einmal genommen wird */
  requestPickup(i, p) {
    if (i < 0) return;
    if (this.isHost) { this._grantPickup(i, this.peerId); return; }
    const now = performance.now();
    if (p && p.pend && now - p.pend < 1000) return;          // Anfrage läuft schon
    if (p) p.pend = now;
    this._send({ t: "pkreq", i });
  },
  _grantPickup(i, who) {
    const p = WeaponSys.pickups[i];
    if (!p || !p.active || this._frozen()) return false;
    if (who !== this.peerId) {
      const actor = this._actors[who];
      if (!actor || actor.hp <= 0 || Math.hypot(actor.x - p.group.position.x, actor.z - p.group.position.z) > 5) return false;
      if (p.kind === "health") {                              // Leben führt der Host, sonst geht die Heilung verloren
        actor.hp = Math.min(100, actor.hp + 35);
        if (SurvivalSys.players[who]) SurvivalSys.players[who].hp = actor.hp;
      }
    }
    WeaponSys.takePickup(p, who === this.peerId);
    if (who === this.peerId && p.kind === "health" && SurvivalSys.players[who]) SurvivalSys.players[who].hp = Player.hp;
    this._send({ t: "pk", i, by: who, fseq: this._fastSeq });
    return true;
  },
  _sendPickupState() {                                        // für Neuankömmlinge: bereits genommene Pickups
    const a = [];
    WeaponSys.pickups.forEach((p, i) => { if (!p.active) a.push([i, Math.ceil(p.respawn)]); });
    if (a.length) this._send({ t: "pks", a });
  },

  _sendHello(re) {
    const me = this.stats[this.peerId] || { k: 0, d: 0 };
    this._send({ t: "hello", name: this.name, k: me.k, d: me.d, re: !!re,
      pv: NET_PROTOCOL_VERSION, wv: NET_WORLD_VERSION, key: this.isHost ? undefined : this._profileKey() });
  },
  /* Geheime Kennung dieses Browsers: der Host gibt damit den eigenen Spielstand zurück */
  _profileKey() {
    let key = "";
    try { key = localStorage.getItem("htmlshooter_profile") || ""; } catch (e) {}
    if (!/^[a-z0-9]{16,40}$/.test(key)) {
      key = (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 32);
      try { localStorage.setItem("htmlshooter_profile", key); } catch (e) {}
    }
    return key;
  },
  _sendCfg() {
    if (!this.isHost) return;
    this._send({ t: "cfg", map: Game.state.mapId, mode: this.matchMode, seed: this.worldSeed,
      pv: NET_PROTOCOL_VERSION, wv: NET_WORLD_VERSION, rules: NET_WORLD_VERSION, simHz: NET_SIM_HZ });
  },

  _sendFullSnapshot(to) {
    if (!this.isHost) return;
    const snapshot = {
      pv: NET_PROTOCOL_VERSION, wv: NET_WORLD_VERSION, rules: NET_WORLD_VERSION,
      map: Game.state.mapId, mode: this.matchMode, seed: this.worldSeed,
      seq: ++this._snapshotSeq, tick: this._serverTick, serverTs: Date.now(),
      players: [{ id: this.peerId, x: Player.pos.x, y: Player.pos.y, z: Player.pos.z,
        yaw: Game.state.yaw, pitch: Game.state.pitch, hp: Player.hp, w: WeaponSys.current,
        ack: 0, sprinting: !!Game.state.sprinting, velY: Player.velY, onGround: Player.onGround }],
      vehicles: this._vehicleSnapshot(),
      stats: this.stats,
      survival: null,                       // Survival-Stand geht je Gast einzeln raus
      enemies: this.matchMode === "coop" ? EnemySys.networkState() : null,
    };
    for (const id of Object.keys(this._actors)) {
      const actor = this._actors[id];
      if (actor.disconnectedAt && id !== to) continue;
      snapshot.players.push({ id, x: actor.x, y: actor.y, z: actor.z, yaw: actor.yaw,
        pitch: actor.pitch, hp: actor.hp, w: actor.w, ack: actor.ack,
        sprinting: actor.sprinting, velY: actor.velY, onGround: actor.onGround });
    }
    const message = { t: "fullSnapshot", state: snapshot };
    if (to) this._sendToPeer(to, message);
    else this._send(message);
  },

  _onFullSnapshot(m) {
    const state = m.state;
    if (!state || state.pv !== NET_PROTOCOL_VERSION || state.wv !== NET_WORLD_VERSION
        || state.rules !== NET_WORLD_VERSION || !World.MAPS[state.map]
        || !Number.isInteger(state.seed) || !Array.isArray(state.players)) {
      this._setStatus("Vollständiger Spielstand inkompatibel oder fehlerhaft.");
      return;
    }
    this.matchMode = state.mode === "tdm" || state.mode === "coop" || state.mode === "rounds" ? state.mode : "ffa";
    this.worldSeed = state.seed >>> 0;
    if (Game.state.mapId !== state.map || World.generationSeed !== this.worldSeed) {
      Main.selectMap(state.map, this.worldSeed);
    }
    if (state.survival) SurvivalSys.applyNetworkState(state.survival);
    if (this.matchMode === "coop" && Array.isArray(state.enemies)) EnemySys.applyNetworkState(state.enemies);
    if (state.stats && typeof state.stats === "object") this._applyStats(state.stats);
    this._onSnapshot(Object.assign({ from: this.hostId }, {
      seq: state.seq, tick: state.tick, serverTs: state.serverTs,
      players: state.players, stats: state.stats, vehicles: state.vehicles,
    }));
    this._setStatus("Synchronisiert · Host-Tick " + (state.tick || 0));
  },

  _onPlayerInfo(m) {
    if (typeof m.id !== "string" || m.id.length > 32 || !m.player
        || typeof m.player.name !== "string") return;
    const existing = this.stats[m.id] || { k: 0, d: 0 };
    this.stats[m.id] = {
      name: this._clean(m.player.name),
      k: Number.isInteger(m.player.k) ? Math.max(0, m.player.k) : existing.k,
      d: Number.isInteger(m.player.d) ? Math.max(0, m.player.d) : existing.d,
      team: m.player.team === "red" || m.player.team === "blue" ? m.player.team : null,
    };
    const peer = this.peers[m.id];
    if (peer) this._drawNametag(peer, this.stats[m.id].name);
    UISys.updateHud();
  },

  _onHello(m) {
    if (m.pv != null && (m.pv !== NET_PROTOCOL_VERSION || m.wv !== NET_WORLD_VERSION)) {
      if (this.isHost) this._sendToPeer(m.from, { t: "incompatible", to: m.from });
      return;
    }
    const known = !!this.stats[m.from];
    const st = this.stats[m.from] || (this.stats[m.from] = { name: "", k: 0, d: 0 });
    st.name = this._clean(m.name);
    if (this.isHost && SurvivalSys.enabled()) {
      SurvivalSys.bindGuest(m.from, m.key);
      SurvivalSys._ensurePlayer(m.from);
    }
    if (this.isHost) {
      const actor = this._ensureActor(m.from);
      delete actor.disconnectedAt;
      actor.lastInputAt = Date.now();
      if (!known) RoundSys.onJoin(m.from);               // mitten in der Partie dazugekommen
    }
    if (!known) {
      st.k = 0; st.d = 0;
      UISys.killFeed(st.name + " ist beigetreten");
    }
    if (this.isHost) {
      this._send({ t: "playerInfo", id: m.from, player: {
        name: st.name, k: st.k, d: st.d, team: st.team,
      } });
    }
    const p = this.peers[m.from];
    if (p) this._drawNametag(p, st.name);
    if (this.isHost && this.isTeamMode()) this._assignTeams();
    // Neue Spieler kennen uns noch nicht → einmal antworten (re verhindert Ping-Pong)
    if (!m.re) this._sendHello(true);
    if (this.isHost) {
      this._sendCfg();
      this._sendFullSnapshot(m.from);
      if (typeof MatchSys !== "undefined") MatchSys.broadcast();
      this._sendPickupState();
      RoundSys.afterJoin(m.from);
    }
    if (this.isHost && this.isTeamMode()) this._sendTeams();
    if (this.isHost && this.matchMode === "coop") {
      this._sendBotState();
      for (const vehicle of VehicleSys.vehicles) this.sendVehicleState(vehicle);
    }
  },

  /* Gast übernimmt die Map des Hosts */
  _onCfg(m) {
    if (this.isHost) return;
    if (m.pv !== NET_PROTOCOL_VERSION || m.wv !== NET_WORLD_VERSION || m.rules !== NET_WORLD_VERSION
        || !Number.isInteger(m.simHz) || m.simHz !== NET_SIM_HZ
        || !m.map || !World.MAPS[m.map] || !Number.isInteger(m.seed)) {
      this._setStatus("Host und Gast benötigen dieselbe Protokoll-, Welt- und Regelversion.");
      this._send({ t: "requestSnapshot" });
      return;
    }
    this.hostId = m.from;
    this.matchMode = m.mode === "tdm" || m.mode === "coop" || m.mode === "rounds" ? m.mode : "ffa";
    this.worldSeed = m.seed >>> 0;
    if (!this.isTeamMode()) {
      for (const id in this.stats) this.stats[id].team = null;
    }
    if ((Game.state.mapId !== m.map || World.generationSeed !== this.worldSeed) && typeof Main !== "undefined") {
      Main.selectMap(m.map, this.worldSeed);
      UISys.toast("Karte des Hosts: " + World.MAPS[m.map].name);
    }
    this._placeFair();
    UISys.updateHud();
  },

  _assignTeams() {
    const players = Object.keys(this.stats);
    if (this.stats[this.peerId]) this.stats[this.peerId].team = "red";
    let red = 0, blue = 0;
    for (const id of players) {
      const team = this.stats[id].team;
      if (team === "red") red++;
      else if (team === "blue") blue++;
    }
    for (const id of players) {
      const player = this.stats[id];
      if (player.team === "red" || player.team === "blue") continue;
      player.team = red <= blue ? "red" : "blue";
      if (player.team === "red") red++;
      else blue++;
    }
  },

  _sendTeams() {
    if (!this.isHost || !this.isTeamMode()) return;
    this._assignTeams();
    const teams = {};
    for (const id in this.stats) teams[id] = this.stats[id].team;
    this._send({ t: "teams", teams });
  },

  _onTeams(m) {
    if (this.isHost || !this.isTeamMode() || m.from !== this.hostId
        || !m.teams || typeof m.teams !== "object") return;
    let localTeamChanged = false;
    for (const id in m.teams) {
      const team = m.teams[id];
      if (typeof id !== "string" || (team !== "red" && team !== "blue")) continue;
      const player = this.stats[id] || (this.stats[id] = { name: this.nameOf(id), k: 0, d: 0 });
      if (id === this.peerId && player.team !== team) localTeamChanged = true;
      player.team = team;
      const peer = this.peers[id];
      if (peer) this._drawNametag(peer, this.nameOf(id));
    }
    if (localTeamChanged) this._placeFair();
    UISys.updateHud();
  },

  _sameTeam(a, b) {
    if (!this.isTeamMode() || a === b) return false;
    const ta = this.stats[a] && this.stats[a].team;
    return !!ta && ta === (this.stats[b] && this.stats[b].team);
  },

  _onKill(m) {
    const victim = m.from, by = typeof m.by === "string" ? m.by : null;
    const sv = this.stats[victim] || (this.stats[victim] = { name: victim.toUpperCase(), k: 0, d: 0 });
    sv.d++;
    if (by && by !== victim && !this._sameTeam(by, victim)) {
      const sk = this.stats[by] || (this.stats[by] = { name: by.toUpperCase(), k: 0, d: 0 });
      sk.k++;
      if (by === this.peerId) {
        Game.state.kills++;
        Game.state.score += 100;
        UISys.showHitmarker(true);
        AudioSys.hitmarker(true);
        UISys.updateHud();
      }
    }
    const wname = (WEAPON_DEFS[m.wid] || {}).name || "";
    if (typeof MatchSys !== "undefined") MatchSys.onKill();
    if (this.isHost) RoundSys.onKill(victim, by);
    UISys.killFeed(by ? this.nameOf(by) + "  ▸  " + this.nameOf(victim) + "  (" + wname + (m.head ? ", Kopfschuss" : "") + ")"
                      : this.nameOf(victim) + " ist verunglückt");
    UISys.updateHud();
  },

  _removePeer(id, announce) {
    delete this.marks[id];
    const p = this.peers[id];
    if (p) { Game.scene.remove(p.group); Util.disposeGroup(p.group); delete this.peers[id]; }
    if (this.isHost) {
      VehicleSys.dropRider(id);
      for (const vehicle of VehicleSys.vehicles) {
        if (vehicle.driverId !== id) continue;
        vehicle.driverId = null;
        vehicle.speed = 0;
        this.sendVehicleState(vehicle);
      }
    }
    if (announce && this.stats[id]) UISys.killFeed(this.stats[id].name + " hat das Spiel verlassen");
    if (announce) {
      delete this.stats[id];
      if (this.isHost) {
        delete this._actors[id];
        delete this._lastInputSeq[id];
        SurvivalSys.removePlayer(id);
      }
    }
  },

  /* Fernschuss: Empfänger validiert per Hitscan (Welt + eigener Körper).
     Nur wenn nichts dazwischenkommt und der Schütze trifft, entsteht Schaden. */
  _onRemoteShot(m) {
    if (!Array.isArray(m.o) || !Array.isArray(m.d) || ![...m.o, ...m.d].every(Number.isFinite)) return;
    const def = SurvivalSys.weaponDef(m.from, m.wid) || WEAPON_DEFS.pistol;
    const o = new THREE.Vector3(m.o[0], m.o[1], m.o[2]);
    const d = new THREE.Vector3(m.d[0], m.d[1], m.d[2]).normalize();
    if (d.lengthSq() < .5) return;
    this._shotVisuals(m.from, m.wid, o, d, !!def.quiet);
    if (!Game.state.started || this._frozen()) return;

    // The host validates hits on authoritative bots, even while its own player is dead.
    if (this.isHost && this.matchMode === "coop") {
      const botHit = EnemySys.hitTest(o, d, def.range);
      if (botHit) {
        this._ray.set(o, d); this._ray.far = botHit.distance;
        const blockers = this._ray.intersectObjects(VehicleSys.targetsFor(m.from), false);
        if (!blockers.length || blockers[0].distance >= botHit.distance) {
          EnemySys.applyHit(botHit.enemy, Math.round(def.dmg * (botHit.head ? 2 : 1) * (def.melee ? SurvivalSys.meleeBonus(m.from) : 1)),
            botHit.point, botHit.head, m.from);
          this.botHit(m.from, botHit.head);
          return;
        }
      }
    }

    // Ab hier geht es um den Host selbst: sein Spawn-Schutz darf Treffer auf Infizierte nicht schlucken
    if (this._sameTeam(m.from, this.peerId) || this._protected(this.peerId)) return;

    // Pause protects neither the player nor an occupied vehicle.
    if (Game.state.dead) return;
    const playerDistance = o.distanceTo(Game.camera.position);
    this._ray.set(o, d); this._ray.far = Math.min(def.range, playerDistance + 2);
    const worldHits = this._ray.intersectObjects(VehicleSys.targetsFor(m.from), false);
    if (worldHits.length && worldHits[0].distance < playerDistance - .5) {
      const vehicle = worldHits[0].object.userData.vehicle;
      if (vehicle) {
        if (VehicleSys.driving !== vehicle && VehicleSys.riding !== vehicle) return;
      } else {
        return;
      }
    }

    if (World.terrainHit(o, d, playerDistance + 2) < playerDistance - .5) return;   // Hügel schützen auch vor Fernschüssen

    // 2) Trifft der Schuss den lokalen Spieler (Kapsel ≈ Box um Körper)?
    const eye = Game.camera.position;
    const toMe = eye.clone().sub(o);
    const tProj = toMe.dot(d);
    if (tProj < 0 || tProj > this._ray.far) return;
    const closest = o.clone().addScaledVector(d, tProj);
    const dxz = Math.hypot(closest.x - Player.pos.x, closest.z - Player.pos.z);
    const k = Player.stature({ crouch: Player.crouching, prone: Player.prone });
    const headHit = closest.y > Player.pos.y + 1.45 * k && closest.y < Player.pos.y + 1.9 * k + .1 && dxz < .35;
    const bodyHit = dxz < .55 && closest.y > Player.pos.y - .2 && closest.y < Player.pos.y + 1.9 * k;
    if (!headHit && !bodyHit) return;

    // Schrot: Anteil der Kugeln abschätzen, die den Körper treffen (Streuung vs. Distanz)
    let dmg = def.dmg * (headHit ? 2 : 1);
    if (def.pellets > 1) {
      const sp = Math.max(1e-3, tProj * def.spread);
      const n = Math.max(1, Math.round(def.pellets * Math.min(1, .4 / sp) * Math.min(1, .9 / sp)));
      dmg = def.dmg * n;
    }
    // Treffer bestätigen → Schütze bekommt Score/Hitmarker
    this._lastHitBy = { id: m.from, wid: m.wid, head: headHit };
    Player.damage(dmg, o);
    this._send({ t: "hi", to: m.from, dmg, head: headHit, victim: this.peerId, hp: Player.hp });
  },

  /* Tracer + Mündungsfeuer + Schussgeräusch für fremde Schüsse */
  _shotVisuals(from, wid, o, d, quiet) {
    const p = this.peers[from];
    if (p) p.attackAnim = .6;
    if (WEAPON_DEFS[wid] && WEAPON_DEFS[wid].melee) { AudioSys.spatial(o, () => AudioSys.swing(), 30); return; }
    const start = o.clone().addScaledVector(d, .7); start.y -= .18;
    this._ray.set(o, d); this._ray.far = 150;
    const hit = this._ray.intersectObjects(VehicleSys.targetsFor(from), false)[0];
    const tT = World.terrainHit(o, d, hit ? hit.distance : 150);
    const end = tT < Infinity ? o.clone().addScaledVector(d, tT) : hit ? hit.point : o.clone().addScaledVector(d, 150);
    Effects.tracer(start, end, wid === "sniper" ? 0xaad4ff : wid === "bow" ? 0x8a6a40 : 0xffd27a);
    if (tT < Infinity) Effects.spawnBurst(end, 0x8a7a5a, 5, 4);
    else if (hit) Effects.spawnBurst(hit.point, 0xcfc6b0, 4, 3);
    AudioSys.spatial(o, () => AudioSys.shoot(quiet ? "quiet" : WEAPON_DEFS[wid] ? wid : "pistol"), quiet ? 30 : wid === "bow" ? 25 : 220);
  },

  _onHitConfirm(m) {
    if (m.to !== this.peerId) return;
    Game.state.score += m.head ? 150 : 100;
    const p = this.peers[m.victim], dmg = Math.min(500, +m.dmg || 0);
    if (p) {                                                   // Zahl über dem Getroffenen + Blut/Funken
      const at = p.group.position.clone(); at.y += m.head ? 1.7 : 1.2;
      UISys.damageNumber(at, dmg, !!m.head, m.hp === 0);
      Effects.spawnBurst(at, m.head ? 0xffcc33 : 0xcc2a22, m.head ? 10 : 6, 5);
    }
    UISys.showHitmarker(!!m.head);
    AudioSys.hitmarker(false);
    UISys.updateHud();
  },

  /* ---------- Respawn (MP statt Game Over) ---------- */
  onLocalDeath() {
    const h = this._lastHitBy;
    this._lastHitBy = null;
    if (this.isHost) {
      SurvivalSys.onDeath(this.peerId, Player.pos);
      this._finalizeKill(this.peerId, h ? h.id : null, h ? h.wid : null, !!(h && h.head));
      this._respawnTimer = this.matchMode === "rounds" ? 0 : 3;
    }
    this._deathLeft = this.matchMode === "rounds" ? 0 : 3;
    this._showDeathInfo(h);
  },

  _showDeathInfo(h) {
    const wn = h && (WEAPON_DEFS[h.wid] || {}).name;
    this._deathTxt = h ? (wn ? "mit " + wn : "") + (h.head ? " · Kopfschuss" : "") : "";
    /* wie weit weg war der Gegner und wie viel Leben ist ihm geblieben */
    const foe = h && h.id !== this.peerId && this.peers[h.id];
    if (foe && this.matchMode !== "coop") {
      const actor = this.isHost && this._actors[h.id], hp = Math.max(0, Math.round(actor ? actor.hp : foe.hp));
      this._deathTxt += (this._deathTxt ? " · " : "") + Math.round(Math.hypot(foe.group.position.x - Player.pos.x, foe.group.position.z - Player.pos.z)) + " m"
        + (Number.isFinite(hp) && hp > 0 ? " · hat noch " + hp + " Leben" : "");
    }
    UISys.showDeath(h ? "Erledigt von " + this.nameOf(h.id) : "Erledigt!",
      (this._deathTxt ? this._deathTxt + " · " : "") + (this.matchMode === "rounds" ? "Weiter in der nächsten Runde" : "Respawn in " + Math.max(1, Math.ceil(this._deathLeft || 3)) + " s"));
  },

  respawn() {
    UISys.hideDeath();
    Player.hp = 100;
    Game.state.dead = false;
    if (RoundSys.dm()) RoundSys.armAll();
    SurvivalSys.onRespawn(this.peerId);
    this._placeFair();
    this._protectUntil = Date.now() + 2000;
    UISys.updateHud();
    this._sendSnapshot();
  },

  /* Faire Spawns: unter mehreren Kandidaten den mit dem größten Abstand
     zu lebenden Mitspielern wählen; Sichtkontakt kostet Punkte. */
  _placeFair() {
    const bed = SurvivalSys.enabled() && SurvivalSys.spawnBed(this.peerId);
    const p = bed ? { x: bed.x, y: World.heightAt(bed.x, bed.z + 1.4), z: bed.z + 1.4, yaw: Game.state.yaw } : this._pickSpawn(this.peerId);
    Player.pos.set(p.x, p.y, p.z);
    Game.state.yaw = p.yaw;
  },

  /* Lebende Gegner von „id“ – der Host kennt alle Actors, Gäste nur die Avatare */
  _foes(id) {
    const all = this.isHost
      ? [[this.peerId, Player.pos, Player.hp]].concat(Object.entries(this._actors).filter(([, a]) => !a.disconnectedAt).map(([k, a]) => [k, a, a.hp]))
      : Object.entries(this.peers).map(([k, p]) => [k, p.group.position, p.hp]);
    return all.filter(([k, , hp]) => k !== id && hp > 0 && !this._sameTeam(id, k)).map(([, pos]) => pos);
  },

  /* Fairer Spawn: weit weg von Gegnern, Sichtkontakt kostet Punkte */
  _pickSpawn(id) {
    const foes = this._foes(id);
    const team = this.isTeamMode() && this._findTeamSpawn(id, foes);
    if (team) return team;
    const H = World.HALF * .55;
    let best = null, bestScore = -Infinity;
    const eye = new THREE.Vector3(), feye = new THREE.Vector3();
    for (let i = 0; i < 24; i++) {
      const c = World.randomSpawnFar(Util.rand(-H, H), Util.rand(-H, H), 5, true);
      const y = World.heightAt(c.x, c.z);
      let minD = Infinity, seen = 0;
      eye.set(c.x, y + 1.6, c.z);
      for (const f of foes) {
        minD = Math.min(minD, Math.hypot(f.x - c.x, f.z - c.z));
        feye.set(f.x, f.y + 1.6, f.z);
        if (eye.distanceTo(feye) < 120 && !World.losBlocked(eye, feye)) seen++;
      }
      const score = foes.length ? Math.min(minD, 90) - seen * 45 - (minD < 25 ? 80 : 0) : Math.random();   // allein: zufällig
      if (score > bestScore) { bestScore = score; best = { x: c.x, y, z: c.z, yaw: Math.atan2(c.x, c.z) }; }   // Blick zur Mitte
    }
    return best;
  },

  _placeTeamSpawn() {
    const p = this._findTeamSpawn(this.peerId, this._foes(this.peerId));
    if (!p) return false;
    Player.pos.set(p.x, p.y, p.z);
    Game.state.yaw = p.yaw;
    return true;
  },

  _findTeamSpawn(id, foes) {
    const me = this.stats[id];
    const map = World.MAPS[Game.state.mapId];
    const team = me && me.team;
    if (!team || !map || !map.teamSpawns) return false;
    const anchor = this.matchMode === "rounds" ? RoundSys.spawnFor(team) : map.teamSpawns[team];
    if (!anchor) return false;
    const candidate = new THREE.Vector3();
    let best = null, bestScore = -Infinity;
    const eye = new THREE.Vector3(), foeEye = new THREE.Vector3();
    for (let i = 0; i < 80; i++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = Math.random() * (this.matchMode === "rounds" ? 9 : 18);   // Runden: hinter der Schutzwand
      candidate.set(anchor.x + Math.cos(angle) * distance, 0, anchor.z + Math.sin(angle) * distance);
      const bounds = map.navHalf || { x: World.HALF - 6, z: World.HALF - 6 };
      if (Math.abs(candidate.x) > bounds.x - 2 || Math.abs(candidate.z) > bounds.z - 2) continue;
      candidate.y = World.heightAt(candidate.x, candidate.z);
      if (candidate.y > World.spawnMaxH || World.slopeBlocks(candidate.x - 2, candidate.z, candidate.x + 2, candidate.z)
          || World.slopeBlocks(candidate.x, candidate.z - 2, candidate.x, candidate.z + 2)) continue;
      const x = candidate.x, z = candidate.z;
      World.resolve(candidate, .8);
      if (Math.hypot(candidate.x - x, candidate.z - z) > 1.5) continue;
      let minDistance = Infinity, visible = 0;
      eye.set(candidate.x, candidate.y + 1.6, candidate.z);
      for (const foe of foes) {
        const distanceToFoe = Math.hypot(foe.x - candidate.x, foe.z - candidate.z);
        minDistance = Math.min(minDistance, distanceToFoe);
        foeEye.set(foe.x, foe.y + 1.6, foe.z);
        if (distanceToFoe < 120 && !World.losBlocked(eye, foeEye)) visible++;
      }
      if (minDistance < 14) continue;
      const score = (foes.length ? Math.min(minDistance, 90) : 0) - visible * 45 - distance * .1;
      if (score > bestScore) {
        bestScore = score;
        best = { x: candidate.x, y: candidate.y, z: candidate.z };
      }
    }
    if (!best) return null;
    best.yaw = Math.atan2(anchor.x, anchor.z);                  // Blick zur Kartenmitte
    return best;
  },

  /* ---------- Avatar-Animation (Laufen, Schießen, Umfallen) ---------- */
  _animateAvatar(p, dt) {
    const g = p.group, k = Math.min(1, dt * 10);
    const ox = g.position.x, oz = g.position.z;
    g.position.x += (p.tx - g.position.x) * k;
    g.position.z += (p.tz - g.position.z) * k;
    p.groundY = (p.groundY === undefined ? p.ty : p.groundY) + (p.ty - (p.groundY === undefined ? p.ty : p.groundY)) * k;
    let dy = p.tyaw - g.rotation.y;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    g.rotation.y += dy * k;

    p.crouchT = (p.crouchT || 0) + ((p.crouch ? 1 : 0) - (p.crouchT || 0)) * k;
    g.scale.y = 1 - .3 * p.crouchT * (p.prone ? 0 : 1);
    /* liegend: nach vorn gekippt, Körpermitte über dem Standpunkt */
    p.proneT = (p.proneT || 0) + ((p.prone ? 1 : 0) - (p.proneT || 0)) * k;
    g.rotation.order = "YXZ";
    for (const c of g.children) {
      if (c.isSprite) {                                      // Namensschild bleibt über der Figur
        if (c.userData.standY === undefined) c.userData.standY = c.position.y;
        c.position.y = c.userData.standY * (1 - p.proneT);
        c.position.z = -.8 * p.proneT;
        continue;
      }
      if (c.userData.standY === undefined) c.userData.standY = c.position.y;
      c.position.y = c.userData.standY - .95 * p.proneT;
    }

    // Schritte hörbar (geduckt nicht): alle 2,2 m (Sprünge durch Respawn zählen nicht)
    const moved = Math.hypot(g.position.x - ox, g.position.z - oz);
    if (p.hp > 0 && !p.crouch && moved < 1.5) {
      p.stepDist = (p.stepDist || 0) + moved;
      if (p.stepDist >= 2.2) { p.stepDist = 0; AudioSys.spatial(g.position, () => AudioSys.otherStep(), 45); }
    }

    if (p.hp <= 0) {                                      // tot: umkippen, dann ausblenden
      p.deadT = (p.deadT || 0) + dt;
      g.rotation.x = -Math.PI / 2 * Math.min(1, p.deadT / .45);
      g.position.y = p.groundY + .25 * Math.min(1, p.deadT / .45);
      g.visible = p.deadT < 2.6;
      return;
    }
    if (p.deadT) { p.deadT = 0; g.visible = true; }
    g.rotation.x = Math.PI / 2 * p.proneT;
    g.position.y = p.groundY + .25 * p.proneT;
    const speed = Math.hypot(g.position.x - ox, g.position.z - oz) / Math.max(dt, 1e-3);
    p.moving = speed > .6;
    p.walkPhase += dt * Math.min(14, 3 + speed * 1.6) * (p.moving ? 1 : .3);
    EnemySys.animate(p, dt);                               // setzt auch position.y (Wippen)
  },

  /* ---------- Kartenmarken: Mitspieler im eigenen Team sehen die Marke des anderen ---------- */
  marks: {}, _markAt: {},
  shareMark(point) {
    if (!this.active || !this.connected) return;
    const x = point ? Math.round(point.x) : null, z = point ? Math.round(point.z) : null;
    if (this.isHost) this.relayMark(this.peerId, x, z);
    else this._send({ t: "mark", x, z });
  },
  relayMark(from, x, z) {
    const now = Date.now();
    if (!this.isHost || now - (this._markAt[from] || 0) < 250) return false;
    this._markAt[from] = now;
    const msg = { t: "markMsg", by: from, name: this.nameOf(from), x, z };
    const gets = id => id !== from && (this.matchMode === "coop" || this._sameTeam(from, id));
    for (const g of this._guests) if (g.pid && gets(g.pid)) this._sendToPeer(g.pid, Object.assign({}, msg));
    if (gets(this.peerId)) this.setMark(from, msg.name, x, z);
    return true;
  },
  setMark(by, name, x, z) {
    if (typeof by !== "string" || by === this.peerId) return;
    if (Number.isFinite(x) && Number.isFinite(z) && Math.abs(x) < 4000 && Math.abs(z) < 4000)
      this.marks[by] = { x, z, name: this._clean(String(name || "")) };
    else delete this.marks[by];
  },

  /* Farbe pro PeerId (Hash) → jeder Mitspieler anders eingefärbt */
  colorOf(id) {
    let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return new THREE.Color().setHSL((h % 360) / 360, .55, .5);
  },

  /* ---------- Avatare (Gegnermodell recoloriert + Nametag) ---------- */
  _addAvatar(id) {
    const survival = SurvivalSys.enabled();
    const parts = survival ? Outfits.survivor(0x888888) : EnemySys.buildModel("soldier");
    const col = this.colorOf(id);
    if (parts.root.userData.mats && parts.root.userData.mats[0]) parts.root.userData.mats[0].color.copy(col);

    Game.scene.add(parts.root);
    const p = { group: parts.root, parts, tx: 0, ty: 0, tz: 0, tyaw: 0, hp: 100, lastSeen: performance.now(),
                // Felder, die EnemySys.animate erwartet
                walkPhase: 0, moving: false, attackAnim: 0, flashTimer: 0, state: "alive", groundY: undefined };
    this._drawNametag(p, this.nameOf(id));
    return p;
  },

  /* Verbündete sieht man immer; Gegner nur mit freier Sicht und im Fadenkreuz, sonst verrät das Schild sie durch Wände.
     Aus der Nähe schrumpft das Schild, damit es nicht das Bild füllt. */
  _updateTag(id, p) {
    const team = this.stats[id] && this.stats[id].team;
    if (team && p.tagTeam !== team) { p.tagTeam = team; this._drawNametag(p, this.nameOf(id)); }   // Team stand beim Anlegen noch nicht fest
    const tag = p.tag, cam = Game.camera;
    if (!tag || !cam) return;
    const at = this._tagAt || (this._tagAt = new THREE.Vector3()), dir = this._tagDir || (this._tagDir = new THREE.Vector3());
    at.copy(p.group.position); at.y += 1.2;
    const dist = at.distanceTo(cam.position), k = Math.min(1, Math.max(.3, dist / 6));
    tag.scale.set(1.6 * k, .4 * k, 1);
    const friend = this.matchMode === "coop" || (this.isTeamMode() && this._sameTeam(this.peerId, id));
    tag.material.depthTest = !friend;
    if (friend) { tag.visible = true; return; }
    cam.getWorldDirection(dir);
    const x = at.x - cam.position.x, y = at.y - cam.position.y, z = at.z - cam.position.z;
    const along = x * dir.x + y * dir.y + z * dir.z;
    tag.visible = along > 0 && dist < 60 && dist * dist - along * along < 1 && !World.losBlocked(cam.position, at);
  },

  /* Nametag als Sprite über dem Kopf (wird bei 'hello' neu gezeichnet) */
  _drawNametag(p, text) {
    try {
      if (p.tag) { p.group.remove(p.tag); p.tag.material.map.dispose(); p.tag.material.dispose(); p.tag = null; }
      const cv = document.createElement("canvas"); cv.width = 256; cv.height = 64;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.font = "bold 32px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const player = Object.keys(this.peers).find(id => this.peers[id] === p);
      const team = player && this.stats[player] && this.stats[player].team;
      ctx.fillStyle = team === "red" ? "#ff7777" : team === "blue" ? "#79baff" : "#ffe9c9";
      ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 5;
      const label = team ? (team === "red" ? "ROT · " : "BLAU · ") + text : text;
      ctx.strokeText(label, 128, 32, 246); ctx.fillText(label, 128, 32, 246);
      const tex = new THREE.CanvasTexture(cv);
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
      spr.scale.set(1.6, .4, 1); spr.position.y = 2.25;
      p.group.add(spr); p.tag = spr;
    } catch (e) { /* Nametag optional */ }
  },

  /* ---------- Rangliste (Tab) ---------- */
  _sbVisible: false,
  showScoreboard(on) {
    this._sbVisible = !!on && this.active;
    const el = document.getElementById("scoreboard");
    if (el) el.style.display = this._sbVisible ? "block" : "none";
    if (this._sbVisible) this._renderScoreboard();
  },
  standings() {
    return Object.entries(this.stats)
      .map(([id, s]) => ({ id, name: s.name, k: s.k, d: s.d, team: s.team || null }))
      .sort((a, b) => (this.isTeamMode() ? (a.team === b.team ? 0 : a.team === "red" ? -1 : b.team === "red" ? 1 : 0) : 0)
        || b.k - a.k || a.d - b.d || a.name.localeCompare(b.name));
  },
  _renderScoreboard() {
    const el = document.getElementById("scoreboard");
    if (!el) return;
    const teamKills = team => Object.values(this.stats).filter(s => s.team === team).reduce((sum, s) => sum + s.k, 0);
    const key = this.matchMode + JSON.stringify(this.standings()) + this.latency;
    if (key === this._sbKey) return;
    this._sbKey = key;
    while (el.firstChild) el.removeChild(el.firstChild);
    const row = (cells, cls) => {
      const r = document.createElement("div"); r.className = "sbRow" + (cls ? " " + cls : "");
      for (const c of cells) { const s = document.createElement("span"); s.textContent = c; r.appendChild(s); }
      el.appendChild(r);
    };
    if (this.isTeamMode()) {
      row(["", "TEAM-DEATHMATCH", "ROT " + teamKills("red"), "BLAU " + teamKills("blue"), ""], "sbHead");
    }
    row(["#", "Spieler", "Kills", "Tode", "K/D"], "sbHead");
    this.standings().forEach((s, i) => row([String(i + 1),
      this.isTeamMode() ? (s.team === "red" ? "ROT · " : "BLAU · ") + s.name : s.name, String(s.k), String(s.d),
      (s.k / Math.max(1, s.d)).toFixed(2)], s.id === this.peerId ? "sbMe" : ""));
    row(["", "Ping " + this.latency + " ms · Raum " + (this.code || "direkt"), "", "", ""], "sbFoot");
  },

  /* ---------- Status-Text (UI-Anbindung) ---------- */
  _log: [],
  logNet(txt) {
    const d = new Date(), z = n => (n < 10 ? "0" : "") + n;
    this._log.push("[" + z(d.getHours()) + ":" + z(d.getMinutes()) + ":" + z(d.getSeconds()) + "] " + txt);
    if (this._log.length > 300) this._log.splice(0, this._log.length - 300);
    const el = typeof document !== "undefined" && document.getElementById("netLog");
    if (el) { el.value = this._log.join("\n"); el.scrollTop = el.scrollHeight; }
  },

  _setStatus(txt) {
    this.logNet(txt);
    const el = document.getElementById("netStatus");
    if (el) el.textContent = txt;
    const reconnect = document.getElementById("btnReconnect");
    if (reconnect) reconnect.style.display = this.active && !this.isHost && !this.connected && this.code
      ? "inline-flex" : "none";
  },
};