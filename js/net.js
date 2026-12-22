"use strict";

/* NetSys: P2P-Multiplayer über WebRTC-DataChannels, Verbindung mit einem
   vierstelligen Raumcode (den der Host kennt und weitergibt).

   Architektur:
   - Verbindungsaufbau über PeerJS (vendor/peerjs.min.js): der Code ist Teil der
     Peer-ID, der Vermittlungsserver tauscht nur SDP/ICE aus. Jeder Gast hat eine
     eigene Verbindung zum Host (bis NET_MAX_PLAYERS), Host-Anmeldung wird nach
     Netzaussetzern automatisch erneuert, Beitritt versucht es zweimal.
   - STUN + TURN-Rückfall (hinter Mobilfunk/strengem NAT); eigener TURN-Zugang
     und Verbindungsweg sind im MP-Menü einstellbar.
   - Nach dem Handshake fließen alle Spieldaten DIREKT zwischen den Browsern.
     Der Host ist Relay-Hub für weitere Gäste (Stern-Topologie).
   - Ohne jeden Dienst geht es per Copy & Paste (manueller Code, 2 Spieler).
   - Singleplayer bleibt vollständig offline; dieses Modul wird nur im MP-Modus
     aktiv und ist komplett optionbar (typeof-Guards in anderen Modulen).

   Protokoll (JSON über den DataChannel):
     st  Zustand   binär, 31 Byte: Absender, Nr., x,y,z, yaw,pitch, hp, Waffe, vx,vz (siehe _encState)
                   bis 60 Hz, eigener unzuverlässiger Kanal; Dead-Reckoning: nur senden, wenn der
                   Empfänger mit seiner Vorhersage (Position + Geschwindigkeit) daneben läge
     ts-Feld in sh  Netzzeit des Schützen (Uhr des Hosts) → Lag-Kompensation beim Opfer
     Wiederverbinden: Gäste behalten ihre Kennung; Host hält die Bilanz NET_AWAY_MS lang.
     Host-Wechsel: fällt der Host aus, übernimmt der erste Gast der Host-Reihenfolge (roster.o)
     den gleichen Raumcode; die übrigen Gäste verbinden sich dort wieder.
     roster Host-Liste {t:'roster', r:{id:[pingMs, 'direkt'|'Relay']}}  (alle 2 s, für die Rangliste)
     sh  Schuss    {t:'sh', wid, o:[x,y,z], d:[dx,dy,dz]}      (Hitscan-Validierung beim Empfänger)
     hi  Treffer   {t:'hi', to, dmg, head}                     (Bestätigung an den Schützen → Score)
     hello Vorstellung {t:'hello', name, k, d, re}              (Name + Bilanz; re = Antwort)
     cfg   Host-Konfig {t:'cfg', map}                         (Gäste laden dieselbe Map)
     kill  Abschuss  {t:'kill', by, wid, head}                (vom Opfer gemeldet → alle zählen)
     ping/pong     Latenzmessung
     bye           Spieler hat die Runde verlassen {t:'bye', id} */

const NET_PREFIX = "htmlshooter-v1-";       // Peer-ID = Präfix + Raumcode
const NET_STATE_HZ = 60;                    // Positionsupdates pro Sekunde (Host-Upload ≈ Hz × Spieler²)
const NET_RECONNECT_TRIES = 12;            // Wiederverbinden: Versuche bis zum Aufgeben
const NET_AWAY_MS = 30000;                  // so lange bleibt ein getrennter Spieler (Bilanz) in der Rangliste
const NET_REWIND_MAX = 175;                 // Lag-Kompensation: max. Einweg-Verzögerung in ms
const NET_MAX_PLAYERS = 8;                  // inkl. Host
const NET_KEY_STORE = "htmlshooter_turn";
const NET_MODE_STORE = "htmlshooter_conn_mode";

const NetSys = {
  active: false,          // MP-Sitzung läuft
  isHost: false,
  code: null,             // vierstelliger Raumcode
  peerId: null,           // zufällige Client-Kennung
  connected: false,
  latency: 0,

  _peer: null,                              // PeerJS-Peer (Vermittlung)
  _pc: null, _dc: null, _guests: [],        // Gast: _dc zum Host; Host: eine DC pro Gast
  _lastSent: null, _tickPos: null, _vel: { x: 0, z: 0 },     // Dead-Reckoning (Sender)
  pings: {}, via: {}, roster: {}, _hostId: null,             // Diagnose: Ping/Weg je Spieler
  _viaTimer: 0, _rosterTimer: 0, _rateTimer: 1, _tx: 0, _rx: 0, rate: { tx: 0, rx: 0 },
  _log: [],
  _hist: [], _clockOff: 0, _clockN: 0, _clockBest: Infinity,   // Lag-Kompensation + Uhr-Sync
  _rc: null, _rcTimer: 0, _rcBase: 800, order: [], _order: [],  // Wiederverbinden / Host-Wechsel
  _stateTimer: 0, _stateSeq: 0, _pingTimer: 0, _respawnTimer: 0,
  peers: {},                                 // id -> {group, parts, tx,tz,tyaw, hp, lastSeen}
  stats: {},                                 // id -> {name, k, d}  (inkl. eigener Eintrag)
  name: "",
  _protectUntil: 0,
  _lastHitBy: null,                          // letzter Treffer {id, wid, head} → Kill-Meldung
  _ray: null,

  init() {
    this.peerId = (Math.random().toString(36).slice(2, 8) + "000000").slice(0, 6);   // genau 6 Zeichen (binäres Paket)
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

  /* ================= Verbindungsaufbau über PeerJS =================
     PeerJS vermittelt nur den WebRTC-Handshake (Code → Peer-ID); die Spieldaten
     laufen danach direkt zwischen den Browsern. Jeder Gast bekommt eine eigene
     Verbindung zum Host (Stern-Topologie, bis zu NET_MAX_PLAYERS Spieler). */

  genCode() { return String(Util.randInt(1000, 9999)); },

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
      close() { dc.readyState = "closed"; try { conn.close(); } catch (e) {} if (dc.state) dc.state.close(); },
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

  /* ================= Direktverbindung ohne Server (Copy & Paste) =============
     Rückfall ohne jeden dritten Dienst; verbindet genau zwei Geräte.
       Host:   „Code erstellen“  → Code an Gast senden
       Gast:   Code einfügen + „Verbinden“ → Antwort-Code → an Host zurücksenden
       Host:   Antwort-Code einfügen + „Verbinden“ → Verbindung steht */

  _manualRole: null,
  _manualTimeout: 0,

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

  // Wartet, bis alle ICE-Kandidaten gesammelt sind (Non-Trickle: ein Code enthält alles)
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
    clearTimeout(this._manualTimeout);
    this._manualTimeout = setTimeout(finish, 6000);
  },

  manualHost() {
    if (typeof RTCPeerConnection === "undefined") { this._setStatus("WebRTC ist in diesem Browser nicht verfügbar."); return; }
    this._closeTransport();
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
      this._closeTransport();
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
    if (this._guests.length + 1 >= NET_MAX_PLAYERS) {
      const reject = () => {
        try { conn.send(JSON.stringify({ t: "full", from: "host", max: NET_MAX_PLAYERS })); } catch (e) {}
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
    if (!resume) this._rc = null;                  // neuer, bewusster Beitritt
    this._closeTransport();
    this.isHost = false;
    this.code = code;
    const p = this._makePeer();
    this._peer = p;
    let done = false;
    const fail = (msg) => {
      if (done) return; done = true;
      this._closeTransport();
      if (resume && this._rc && this.active) {       // Wiederverbinden: nächster Versuch statt Fehlermeldung
        this.logNet("Versuch " + this._rc.tries + " fehlgeschlagen: " + msg);
        this._rcNext(Math.min(4000, this._rcBase * (this._rc.tries + 1)));
        return;
      }
      this.code = null;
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
        if (this._dc === dc && !this._peer.destroyed) {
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
    const guest = { id: guestId, dc, pid: null, opened: false, left: false };
    dc.onopen = () => {
      guest.opened = true;
      this.logNet((this.isHost ? "Gast " + guestId : "Host") + " verbunden");
      this.connected = true;
      if (!this.isHost) {
        this._pingTimer = 0;
        if (this._rc) { this._rc = null; this.logNet("Wieder verbunden"); if (typeof UISys !== "undefined") UISys.toast("Wieder verbunden"); }
      }
      if (this.isHost) this._guests.push(guest);
      this._setStatus(this.isHost ? "Verbunden – Spiel läuft!" : "Mit Host verbunden – Spiel läuft!");
      if (!this.active) this.startSession();     // weitere Gäste: Host-Runde läuft weiter
      this._sendHello(false);
      if (this.isHost) this._sendCfg();
    };
    dc.onclose = () => {
      this.logNet((this.isHost ? "Gast " + (guest.pid || guestId) : "Host") + " getrennt");
      if (this.isHost) {
        this._guests = this._guests.filter(g => g !== guest);
        this.connected = this._guests.length > 0;
        if (guest.pid) {
          this._order = this._order.filter(id => id !== guest.pid);
          if (guest.left) { this._send({ t: "bye", id: guest.pid }); this._removePeer(guest.pid, true); }
          else { this._send({ t: "bye", id: guest.pid, away: true }); this._markAway(guest.pid); }   // Bilanz bleibt, falls er zurückkommt
        }
        this._setStatus(this.connected ? "Ein Mitspieler hat das Spiel verlassen." : "Alle Mitspieler haben das Spiel verlassen.");
      } else {
        this.connected = false;
        if (this._dc !== dc || !guest.opened) { this._setStatus("Verbindung getrennt."); return; }   // Beitrittsversuch gescheitert: join() meldet es
        if (this.active && this.code) this._beginReconnect();      // Netz weg? Erst versuchen, wieder reinzukommen
        else this._setStatus("Verbindung getrennt.");
      }
    };
    if (!this.isHost) this._dc = dc;
    dc.attachState = (sc) => {
      dc.state = sc;
      sc.onmessage = (ev) => dc.onmessage(ev);
      this.logNet("Zustandskanal zu " + (this.isHost ? this.nameOf(guest.pid || guestId) : "Host") + " offen");
      sc.onclose = () => { if (dc.state === sc) { dc.state = null; this.logNet("Zustandskanal geschlossen – Rückfall auf zuverlässigen Kanal"); } };   // Rückfall auf den zuverlässigen Kanal
    };
    if ("binaryType" in dc) dc.binaryType = "arraybuffer";
    dc.onmessage = (ev) => {
      const sz = typeof ev.data === "string" ? ev.data.length : (ev.data.byteLength | 0);
      this._rx += sz;
      let m;
      if (typeof ev.data === "string") { try { m = JSON.parse(ev.data); } catch (e) { return; } }
      else { m = this._decState(ev.data); if (!m) return; }
      if (!m || typeof m !== "object" || typeof m.from !== "string" || m.from === this.peerId) return;
      if (this.isHost && !guest.pid) {
        guest.pid = m.from;                                     // DataChannel ↔ Spieler-ID
        // Dieselbe Kennung schon verbunden (alte, hängende Verbindung nach Netzwechsel)? → ersetzen
        for (const o of this._guests.slice()) if (o !== guest && o.pid === m.from) {
          this._guests = this._guests.filter(g => g !== o); try { o.dc.close(); } catch (e) {}
          this.logNet(this.nameOf(m.from) + ": alte Verbindung ersetzt");
        }
        if (!this._order.includes(m.from)) this._order.push(m.from);   // Reihenfolge für den Host-Wechsel
      }
      if (this.isHost && m.t === "leave") guest.left = true;        // bewusst gegangen → Bilanz nicht aufheben
      // Host leitet Nachrichten an alle anderen Gäste weiter (Star-Topologie)
      if (this.isHost) {
        for (const g of this._guests) {
          if (g.id !== guestId) this._sendVia(g, ev.data, m.t === "st");
        }
      }
      this._onGameMsg(m, guestId);
    };
  },

  /* Senden über den Zustandskanal (falls offen), sonst über den zuverlässigen */
  _sendVia(g, s, fast) {
    const dc = g.dc || g;
    const ch = fast && dc.state && dc.state.readyState === "open" ? dc.state : dc;
    if (ch.readyState === "open") { try { ch.send(s); this._tx += typeof s === "string" ? s.length : s.byteLength; } catch (e) {} }
  },
  _send(obj) {
    obj.from = this.peerId;
    const fast = obj.t === "st", s = fast ? this._encState(obj) : JSON.stringify(obj);
    if (this.isHost) {
      for (const g of this._guests) this._sendVia(g, s, fast);
    } else if (this._dc) {
      this._sendVia(this._dc, s, fast);
    }
  },

  /* ================= Spieldaten ================= */

  startSession() {
    this.active = true;
    this.name = this._readName();
    this.stats = {};
    this._lastSent = null; this._tickPos = null; this._vel = { x: 0, z: 0 }; this.pings = {}; this.via = {}; this.roster = {}; this._hist = []; this._order = []; this.order = []; this._rc = null; this._hostId = this.isHost ? this.peerId : null; this._clockReset();
    this.stats[this.peerId] = { name: this.name, k: 0, d: 0 };
    Game.state.mode = "mp";
    Game.state.started = true;
    Game.state.dead = false;
    Game.state.score = 0;
    Game.state.kills = 0;
    EnemySys.reset();                       // keine KI-Gegner im MP-Modus
    Player.reset();
    this._placeFair();
    UISys.toast(this.isHost ? "MP-Sitzung gestartet (Host)" : "MP-Sitzung verbunden");
    if (typeof MatchSys !== "undefined") { MatchSys.reset(); MatchSys.enterLobby(); }      // Warteraum, Host startet die Runde
    else {
      UISys.showScreen(null);
      // Pointer-Lock versuchen; falls der Browser ohne Geste ablehnt, lockt ein Klick ins Bild nach (main.js)
      if (typeof Main !== "undefined") Main.lockPointer();
    }
  },

  endSession() {
    if (this.connected && !this.isHost) this._send({ t: "leave" });     // bewusst gegangen (Host hebt die Bilanz nicht auf)
    this._rc = null; clearTimeout(this._rcTimer);
    if (typeof MatchSys !== "undefined") MatchSys.reset();
    UISys.hideDeath();
    this.active = false;
    Game.state.mode = "single";
    for (const id in this.peers) { Game.scene.remove(this.peers[id].group); Util.disposeGroup(this.peers[id].group); }
    this.peers = {};
    this.stats = {};
    this.showScoreboard(false);
    this._closeTransport();
    Game.state.started = false; Game.state.playing = false;
    this.connected = false; this.isHost = false; this.code = null;
  },

  /* ---------- Binäres Zustandspaket (31 Byte statt ~130 Byte JSON) ----------
     0 'S' | 1-6 Absender (6 ASCII) | 7-8 Nr. u16 | 9-20 x,y,z f32 | 21 yaw i16 | 23 pitch i16
     25 hp u8 | 26 Waffe u8 | 27 vx i16 (cm/s) | 29 vz i16 (cm/s) */
  _encState(o) {
    const b = new ArrayBuffer(31), v = new DataView(b);
    v.setUint8(0, 83);
    const id = String(o.from || this.peerId);
    for (let i = 0; i < 6; i++) v.setUint8(1 + i, id.charCodeAt(i) || 48);
    v.setUint16(7, (o.q | 0) & 0xffff, true);
    v.setFloat32(9, +o.x || 0, true); v.setFloat32(13, +o.y || 0, true); v.setFloat32(17, +o.z || 0, true);
    const yaw = (+o.yaw || 0) - Math.PI * 2 * Math.floor(((+o.yaw || 0) + Math.PI) / (Math.PI * 2));   // → [-π, π)
    v.setInt16(21, Math.round(yaw / Math.PI * 32767), true);
    v.setInt16(23, Math.round(Util.clamp(+o.pitch || 0, -1.6, 1.6) / 1.6 * 32767), true);
    v.setUint8(25, Util.clamp(Math.round(+o.hp || 0), 0, 255));
    v.setUint8(26, Math.max(0, Object.keys(WEAPON_DEFS).indexOf(o.w)));
    v.setInt16(27, Util.clamp(Math.round((+o.vx || 0) * 100), -32767, 32767), true);
    v.setInt16(29, Util.clamp(Math.round((+o.vz || 0) * 100), -32767, 32767), true);
    return b;
  },
  _decState(data) {
    let buf = data;
    if (ArrayBuffer.isView(data)) buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    if (Object.prototype.toString.call(buf) !== "[object ArrayBuffer]" || buf.byteLength !== 31) return null;
    const v = new DataView(buf);
    if (v.getUint8(0) !== 83) return null;
    let from = ""; for (let i = 0; i < 6; i++) from += String.fromCharCode(v.getUint8(1 + i));
    return {
      t: "st", from, q: v.getUint16(7, true),
      x: v.getFloat32(9, true), y: v.getFloat32(13, true), z: v.getFloat32(17, true),
      yaw: v.getInt16(21, true) / 32767 * Math.PI, pitch: v.getInt16(23, true) / 32767 * 1.6,
      hp: v.getUint8(25), w: Object.keys(WEAPON_DEFS)[v.getUint8(26)] || "pistol",
      vx: v.getInt16(27, true) / 100, vz: v.getInt16(29, true) / 100,
    };
  },

  /* Dead-Reckoning: Würde der Empfänger mit „letzte Position + Geschwindigkeit" noch richtig liegen,
     wird nichts gesendet (nur alle 250 ms ein Lebenszeichen). Gleichmäßiges Laufen kostet so fast nichts. */
  _needSend(c, now) {
    const l = this._lastSent;
    if (!l) return true;
    const age = Math.min(.25, (now - l.t) / 1000);
    if (age >= .25) return true;
    const dyaw = Math.abs(((c.yaw - l.yaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
    return Math.hypot(c.x - (l.x + l.vx * age), c.z - (l.z + l.vz * age)) > .05 || Math.abs(c.y - l.y) > .06 ||
           dyaw > .015 || Math.abs(c.pitch - l.pitch) > .015 || c.hp !== l.hp || c.w !== l.w;
  },

  /* ---------- Zustand senden (NET_STATE_HZ, aus Main.frame) ---------- */
  update(dt) {
    if (!this.active) return;
    const online = this.connected;            // offline (Wiederverbinden): Spiel läuft lokal weiter
    this._recordHist();
    if (typeof MatchSys !== "undefined") MatchSys.update(dt);
    const tnow = performance.now();
    this._stateTimer -= dt;
    if (online && this._stateTimer <= 0) {
      this._stateTimer = Math.max(0, this._stateTimer + 1 / NET_STATE_HZ);   // Rest mitnehmen → stabiler Takt
      // Geschwindigkeit aus der Bewegung zwischen zwei Ticks (geglättet; Teleport/Respawn → 0)
      const P = Player.pos, tp = this._tickPos;
      if (tp && tnow > tp.t) {
        const dts = (tnow - tp.t) / 1000, jump = Math.hypot(P.x - tp.x, P.z - tp.z) > 8;
        this._vel.x = jump ? 0 : this._vel.x * .5 + (P.x - tp.x) / dts * .5;
        this._vel.z = jump ? 0 : this._vel.z * .5 + (P.z - tp.z) / dts * .5;
      }
      this._tickPos = { x: P.x, z: P.z, t: tnow };
      const cur = { x: P.x, y: P.y, z: P.z, yaw: Game.state.yaw, pitch: Game.state.pitch,
                    vx: this._vel.x, vz: this._vel.z, hp: Math.max(0, Math.round(Player.hp)), w: WeaponSys.current };
      if (this._needSend(cur, tnow)) {
        this._lastSent = Object.assign({ t: tnow }, cur);
        this._send(Object.assign({ t: "st", q: this._stateSeq = (this._stateSeq + 1) & 0xffff }, cur));
      }
    }

    this._pingTimer -= dt;
    if (online && this._pingTimer <= 0) {
      this._pingTimer = !this.isHost && this._clockN < 4 ? .3 : 2;         // anfangs schnell (Uhr-Sync)
      this._send({ t: "ping", ts: Date.now() });
    }

    // Host: Ping + Verbindungsweg aller Spieler an alle melden (Rangliste)
    if (this.isHost) {
      this._rosterTimer -= dt;
      if (online && this._rosterTimer <= 0) { this._rosterTimer = 2; this._sendRoster(); }
    }
    this._viaTimer -= dt;
    if (this._viaTimer <= 0) { this._viaTimer = 5; this._measureVia(); }
    this._rateTimer -= dt;
    if (this._rateTimer <= 0) {            // Datenrate pro Sekunde
      this.rate = { tx: this._tx / (1 - this._rateTimer), rx: this._rx / (1 - this._rateTimer) };
      this._tx = this._rx = 0; this._rateTimer = 1;
    }

    // Getrennte Spieler nach Ablauf der Frist aus der Rangliste nehmen
    const now = performance.now();
    for (const id of Object.keys(this.stats)) {
      const st = this.stats[id];
      if (st.away && now - st.awayAt > NET_AWAY_MS) this._removePeer(id, true);
    }
    // Avatare interpolieren, animieren + veraltete Peers entfernen
    for (const id in this.peers) {
      const p = this.peers[id];
      if (now - p.lastSeen > 10000) { this._removePeer(id, false); continue; }
      this._animateAvatar(p, dt);
    }
    if (this._sbVisible) this._renderScoreboard();

    // Respawn im MP-Modus (statt Game Over)
    if (this._respawnTimer > 0) {
      this._respawnTimer -= dt;
      if (this._respawnTimer <= 0) this.respawn();
      else UISys.setDeathDetail((this._deathTxt ? this._deathTxt + " · " : "") + "Respawn in " + Math.ceil(this._respawnTimer) + " s");
    }
  },

  /* ---------- Schuss melden (wird von WeaponSys.fire aufgerufen) ---------- */
  notifyShot(wid, origin, dir) {
    this._protectUntil = 0;
    if (!this.active || !this.connected) return;
    this._send({
      t: "sh", wid, ts: this.netNow(),
      o: [+origin.x.toFixed(2), +origin.y.toFixed(2), +origin.z.toFixed(2)],
      d: [+dir.x.toFixed(4), +dir.y.toFixed(4), +dir.z.toFixed(4)],
    });
  },

  _onGameMsg(m, fromId) {
    switch (m.t) {
      case "st": this._onState(m); break;
      case "sh": this._onRemoteShot(m); break;
      case "hi": this._onHitConfirm(m); break;
      case "hello": this._onHello(m); break;
      case "cfg": this._onCfg(m); break;
      case "kill": this._onKill(m); break;
      case "match": if (typeof MatchSys !== "undefined") MatchSys.onMsg(m); break;
      case "pkreq": if (this.isHost) this._grantPickup(m.i | 0, m.from); break;
      case "pk": if (!this.isHost) { const p = WeaponSys.pickups[m.i | 0]; if (p && p.active) WeaponSys.takePickup(p, m.by === this.peerId); } break;
      case "pks": if (!this.isHost && Array.isArray(m.a)) for (const e of m.a) {
        const p = WeaponSys.pickups[e[0] | 0]; if (p) { p.active = false; p.group.visible = false; p.respawn = +e[1] || 35; }
      } break;
      case "full": if (!this.isHost) { this.endSession(); UISys.showScreen("overlayNet"); this._setStatus("Der Raum ist voll (max. " + (m.max | 0 || NET_MAX_PLAYERS) + " Spieler)."); } break;
      case "bye": if (typeof m.id === "string") { if (m.away) this._markAway(m.id); else this._removePeer(m.id, true); } break;
      case "ping": this._send({ t: "pong", to: m.from, ts: m.ts, ht: Date.now() }); break;
      case "pong": if (m.to === this.peerId) {
        this.pings[m.from] = Date.now() - m.ts; this._latencyUpdate(this.pings[m.from]);
        if (!this.isHost && m.from === this._hostId && Number.isFinite(m.ht)) this._clockSample(this.pings[m.from], m.ht);
      } break;
      case "roster": if (!this.isHost && m.r && typeof m.r === "object") { this._hostId = m.from; this.roster = m.r; this.order = Array.isArray(m.o) ? m.o.filter(x => typeof x === "string") : []; } break;
    }
  },

  /* Zustand eines Mitspielers – ID immer aus m.from (Host leitet weiter,
     der DataChannel sagt also nichts über den Absender). */
  _onState(m) {
    const id = m.from;
    if (![m.x, m.y, m.z, m.yaw].every(Number.isFinite)) return;
    let p = this.peers[id];
    if (!p) p = this.peers[id] = this._addAvatar(id);
    // Ungeordneter Kanal: Nummer (u16, mit Umlauf) prüfen – veraltete Pakete verwerfen, Lücken = Verlust
    if (Number.isInteger(m.q)) {
      if (p.lastQ !== undefined) {
        const d = (m.q - p.lastQ) & 0xffff;
        if (d === 0 || d >= 0x8000) return;
        p.lossLost = (p.lossLost || 0) + d - 1;
      }
      p.lossGot = (p.lossGot || 0) + 1;
      if (p.lossGot + p.lossLost > 600) { p.lossGot >>= 1; p.lossLost >>= 1; }   // gleitendes Fenster
      p.lastQ = m.q;
    }
    // Erstkontakt oder Respawn/Teleport: hart setzen statt quer über die Karte gleiten
    if (Math.hypot(m.x - p.group.position.x, m.z - p.group.position.z) > 8 || p.groundY === undefined) {
      p.group.position.set(m.x, m.y, m.z); p.groundY = m.y;
    }
    // Modell schaut nach +Z, die Kamera bei yaw 0 nach −Z → +π
    p.tx = m.x; p.ty = m.y; p.tz = m.z; p.tyaw = m.yaw + Math.PI;
    p.vx = Number.isFinite(m.vx) ? m.vx : 0; p.vz = Number.isFinite(m.vz) ? m.vz : 0;
    p.hp = m.hp; p.w = m.w; p.lastSeen = p.stT = performance.now();
  },

  /* ---------- Pickups (Host entscheidet) ---------- */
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
    if (!p || !p.active) return false;
    WeaponSys.takePickup(p, who === this.peerId);
    this._send({ t: "pk", i, by: who });
    return true;
  },
  _sendPickupState() {                                          // für Neuankömmlinge: bereits genommene Pickups
    const a = [];
    WeaponSys.pickups.forEach((p, i) => { if (!p.active) a.push([i, Math.ceil(p.respawn)]); });
    if (a.length) this._send({ t: "pks", a });
  },

  _sendHello(re) {
    const me = this.stats[this.peerId] || { k: 0, d: 0 };
    this._send({ t: "hello", name: this.name, k: me.k, d: me.d, re: !!re });
  },
  _sendCfg() { this._send({ t: "cfg", map: Game.state.mapId }); },

  _onHello(m) {
    const known = !!this.stats[m.from];
    const st = this.stats[m.from] || (this.stats[m.from] = { name: "", k: 0, d: 0 });
    st.name = this._clean(m.name);
    if (!known) { st.k = m.k | 0; st.d = m.d | 0; UISys.killFeed(st.name + " ist beigetreten"); if (typeof MatchSys !== "undefined") MatchSys.onJoin(m.from); }
    else if (st.away) { st.away = false; delete st.awayAt; UISys.killFeed(st.name + " ist wieder da"); }
    const p = this.peers[m.from];
    if (p) this._drawNametag(p, st.name);
    // Neue Spieler kennen uns noch nicht → einmal antworten (re verhindert Ping-Pong)
    if (!m.re) { this._sendHello(true); if (this.isHost) { this._sendCfg(); if (typeof MatchSys !== "undefined") MatchSys.broadcast(); this._sendPickupState(); } }
  },

  /* Gast übernimmt die Map des Hosts */
  _onCfg(m) {
    if (this.isHost) return;
    if (this._hostId && this._hostId !== m.from) { this._markAway(this._hostId); this._clockReset(); this.pings = {}; this.via = {}; this.logNet("Neuer Host: " + this.nameOf(m.from)); }
    this._hostId = m.from;
    if (!m.map || !World.MAPS[m.map]) return;
    if (Game.state.mapId !== m.map && typeof Main !== "undefined") {
      Main.selectMap(m.map);
      UISys.toast("Karte des Hosts: " + World.MAPS[m.map].name);
    }
    this._placeFair();
  },

  _onKill(m) {
    const victim = m.from, by = typeof m.by === "string" ? m.by : null;
    const sv = this.stats[victim] || (this.stats[victim] = { name: victim.toUpperCase(), k: 0, d: 0 });
    sv.d++;
    if (by && by !== victim) {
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
    if (typeof MatchSys !== "undefined") MatchSys.onKill();
    const wname = (WEAPON_DEFS[m.wid] || {}).name || "";
    UISys.killFeed(by ? this.nameOf(by) + "  ▸  " + this.nameOf(victim) + "  (" + wname + (m.head ? ", Kopfschuss" : "") + ")"
                      : this.nameOf(victim) + " ist verunglückt");
  },

  _removePeer(id, announce) {
    const p = this.peers[id];
    if (p) { Game.scene.remove(p.group); Util.disposeGroup(p.group); delete this.peers[id]; }
    if (announce && this.stats[id]) UISys.killFeed(this.stats[id].name + " hat das Spiel verlassen");
    if (announce) { delete this.stats[id]; delete this.pings[id]; delete this.via[id]; delete this.roster[id]; }
  },

  /* Fernschuss: Empfänger validiert per Hitscan (Welt + eigener Körper).
     Nur wenn nichts dazwischenkommt und der Schütze trifft, entsteht Schaden. */
  _onRemoteShot(m) {
    if (!Array.isArray(m.o) || !Array.isArray(m.d) || ![...m.o, ...m.d].every(Number.isFinite)) return;
    const def = WEAPON_DEFS[m.wid] || WEAPON_DEFS.pistol;
    const o = new THREE.Vector3(m.o[0], m.o[1], m.o[2]);
    const d = new THREE.Vector3(m.d[0], m.d[1], m.d[2]).normalize();
    if (d.lengthSq() < .5) return;
    this._shotVisuals(m.from, m.wid, o, d);
    // Pause schützt im MP nicht (sonst unverwundbar per Esc)
    if (!Game.state.started || Game.state.dead) return;
    // Lobby/Countdown/Ergebnis, Teamkameraden und Spawn-Schutz: kein Schaden
    if ((typeof MatchSys !== "undefined" && (MatchSys.frozen() || MatchSys.sameTeam(m.from))) || performance.now() < this._protectUntil) return;

    // Lag-Kompensation: Position, die der Schütze beim Zielen von uns sah
    const rw = this._rewound(m.ts);
    const feet = rw ? rw.pos : Player.pos, eye = rw ? rw.eye : Game.camera.position;

    // 1) Welt-Geometrie: blockt etwas den Weg zum Spieler?
    const dEye = o.distanceTo(eye);
    this._ray.set(o, d); this._ray.far = dEye + 2;
    const worldHits = this._ray.intersectObjects(World.shootTargets, false);
    if (worldHits.length && worldHits[0].distance < dEye - .5) return;
    if (World.terrainHit(o, d, dEye + 2) < dEye - .5) return;        // Hügel/Berge schützen auch vor Fernschüssen

    // 2) Trifft der Schuss den lokalen Spieler (Kapsel ≈ Box um Körper)?
    const toMe = eye.clone().sub(o);
    const tProj = toMe.dot(d);
    if (tProj < 0 || tProj > this._ray.far) return;
    const closest = o.clone().addScaledVector(d, tProj);
    const dxz = Math.hypot(closest.x - feet.x, closest.z - feet.z);
    const headHit = closest.y > feet.y + 1.45 && dxz < .35;
    const bodyHit = dxz < .55 && closest.y > feet.y - .2 && closest.y < feet.y + 1.9;
    if (!headHit && !bodyHit) return;

    // Schrot: Anteil der Kugeln abschätzen, die den Körper treffen (Streuung vs. Distanz)
    let dmg = def.dmg * (headHit ? 2 : 1);
    if (def.pellets > 1) {
      const sp = Math.max(1e-3, tProj * def.spread);
      const n = Math.max(1, Math.round(def.pellets * Math.min(1, .4 / sp) * Math.min(1, .9 / sp)));
      dmg = def.dmg * n;
    }
    // Treffer bestätigen → Schütze bekommt Score/Hitmarker
    this._send({ t: "hi", to: m.from, dmg, head: headHit, hp: Math.max(0, Player.hp - Math.round(dmg)) });
    this._lastHitBy = { id: m.from, wid: m.wid, head: headHit };
    Player.damage(dmg, o);
  },

  /* Tracer + Mündungsfeuer + Schussgeräusch für fremde Schüsse */
  _shotVisuals(from, wid, o, d) {
    const p = this.peers[from];
    if (p) p.attackAnim = .6;
    const start = o.clone().addScaledVector(d, .7); start.y -= .18;
    this._ray.set(o, d); this._ray.far = 150;
    const hit = this._ray.intersectObjects(World.shootTargets, false)[0];
    const tT = World.terrainHit(o, d, hit ? hit.distance : 150);
    const end = tT < Infinity ? o.clone().addScaledVector(d, tT) : hit ? hit.point : o.clone().addScaledVector(d, 150);
    Effects.tracer(start, end, wid === "sniper" ? 0xaad4ff : 0xffd27a);
    if (tT < Infinity) Effects.spawnBurst(end, 0x8a7a5a, 5, 4);
    else if (hit) Effects.spawnBurst(hit.point, 0xcfc6b0, 4, 3);
    const cam = Game.camera.position, dist = cam.distanceTo(o);
    if (dist < 140) {
      const yaw = Game.state.yaw;
      const vx = o.x - cam.x, vz = o.z - cam.z;
      const side = (vx * Math.cos(yaw) - vz * Math.sin(yaw)) / Math.max(1, Math.hypot(vx, vz));
      AudioSys.enemyShoot(Util.clamp(side, -1, 1));
    }
  },

  _onHitConfirm(m) {
    if (m.to !== this.peerId) return;
    Game.state.score += m.head ? 150 : 100;
    const p = this.peers[m.from], dmg = Math.min(500, +m.dmg || 0);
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
    this._respawnTimer = 3;
    const h = this._lastHitBy;
    this._lastHitBy = null;
    const msg = { t: "kill", by: h ? h.id : null, wid: h ? h.wid : null, head: !!(h && h.head) };
    this._send(msg);
    msg.from = this.peerId;
    this._onKill(msg);                                     // eigene Bilanz lokal genauso zählen
    const wn = h && (WEAPON_DEFS[h.wid] || {}).name;
    UISys.showDeath(h ? "Erledigt von " + this.nameOf(h.id) : "Erledigt!",
      (h ? (wn ? "mit " + wn : "") + (h.head ? " · Kopfschuss" : "") + " · " : "") + "Respawn in 3 s");
    this._deathTxt = h ? ((wn ? "mit " + wn : "") + (h.head ? " · Kopfschuss" : "")) : "";
  },

  _protect() { this._protectUntil = performance.now() + 2000; },       // 2 s Spawn-Schutz (endet beim ersten eigenen Schuss)
  respawn() {
    UISys.hideDeath();
    Player.hp = 100;
    Game.state.dead = false;
    this._placeFair();
    this._protect();
    UISys.updateHud();
  },

  /* Faire Spawns: unter mehreren Kandidaten den mit dem größten Abstand
     zu lebenden Mitspielern wählen; Sichtkontakt kostet Punkte. */
  _placeFair() {
    // Nur Gegner zählen (Teamkameraden sind gern nah); Blickrichtung der Gegner fließt mit ein
    const foes = Object.entries(this.peers)
      .filter(([id, p]) => p.hp > 0 && !(typeof MatchSys !== "undefined" && MatchSys.sameTeam(id)))
      .map(([, p]) => ({ pos: p.group.position, fx: -Math.sin(p.tyaw - Math.PI), fz: -Math.cos(p.tyaw - Math.PI) }));
    const H = World.HALF * .55;
    let best = null, bestScore = -Infinity;
    const eye = new THREE.Vector3(), feye = new THREE.Vector3();
    for (let i = 0; i < 24; i++) {
      const c = World.randomSpawnFar(Util.rand(-H, H), Util.rand(-H, H), 5);
      const y = World.heightAt(c.x, c.z);
      let minD = Infinity, pen = 0;
      eye.set(c.x, y + 1.6, c.z);
      for (const f of foes) {
        const dx = c.x - f.pos.x, dz = c.z - f.pos.z, dist = Math.hypot(dx, dz);
        minD = Math.min(minD, dist);
        feye.set(f.pos.x, f.pos.y + 1.6, f.pos.z);
        if (dist < 140 && !World.losBlocked(eye, feye)) {
          const facing = (dx * f.fx + dz * f.fz) / Math.max(dist, 1e-3);      // 1 = Gegner schaut genau auf den Spawn
          pen += facing > .5 ? 70 : 30;                                        // im Blickfeld ist schlimmer als nur Sichtlinie
        }
        if (dist < 25) pen += 80;                                              // nie direkt neben einem Gegner
      }
      const score = foes.length ? Math.min(minD, 90) - pen : Math.random();    // allein: zufällig
      if (score > bestScore) { bestScore = score; best = { x: c.x, z: c.z, y }; }
    }
    Player.pos.set(best.x, best.y, best.z);
    // in Richtung Kartenmitte schauen
    Game.state.yaw = Math.atan2(best.x, best.z);
  },

  /* ---------- Avatar-Animation (Laufen, Schießen, Umfallen) ---------- */
  _animateAvatar(p, dt) {
    const g = p.group, k = Math.min(1, dt * 22);   // schnelle Glättung passend zu 60 Hz
    const ox = g.position.x, oz = g.position.z;
    // Vorhersage: letzte Position + Geschwindigkeit × Alter (bei Paketverlust läuft der Avatar weiter)
    const age = p.stT ? Math.min(.35, (performance.now() - p.stT) / 1000) : 0;
    g.position.x += (p.tx + (p.vx || 0) * age - g.position.x) * k;
    g.position.z += (p.tz + (p.vz || 0) * age - g.position.z) * k;
    p.groundY = (p.groundY === undefined ? p.ty : p.groundY) + (p.ty - (p.groundY === undefined ? p.ty : p.groundY)) * k;
    let dy = p.tyaw - g.rotation.y;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    g.rotation.y += dy * k;

    if (p.hp <= 0) {                                      // tot: umkippen, dann ausblenden
      p.deadT = (p.deadT || 0) + dt;
      g.rotation.x = -Math.PI / 2 * Math.min(1, p.deadT / .45);
      g.position.y = p.groundY + .25 * Math.min(1, p.deadT / .45);
      g.visible = p.deadT < 2.6;
      return;
    }
    if (p.deadT) { p.deadT = 0; g.rotation.x = 0; g.visible = true; }
    const speed = Math.hypot(g.position.x - ox, g.position.z - oz) / Math.max(dt, 1e-3);
    p.moving = speed > .6;
    p.walkPhase += dt * Math.min(14, 3 + speed * 1.6) * (p.moving ? 1 : .3);
    EnemySys.animate(p, dt);                               // setzt auch position.y (Wippen)
  },

  /* ---------- Avatare (Gegnermodell recoloriert + Nametag) ---------- */
  _addAvatar(id) {
    const parts = EnemySys.buildModel("soldier");
    Game.scene.add(parts.root);
    const p = { group: parts.root, parts, tx: 0, ty: 0, tz: 0, tyaw: 0, hp: 100, lastSeen: performance.now(),
                // Felder, die EnemySys.animate erwartet
                walkPhase: 0, moving: false, attackAnim: 0, flashTimer: 0, state: "alive", groundY: undefined };
    this._tintAvatar(p, id);
    this._drawNametag(p, this.nameOf(id));
    return p;
  },

  /* Farbe: Teamfarbe im Team-Deathmatch, sonst ein Farbton pro Kennung */
  _tintAvatar(p, id) {
    const tc = typeof MatchSys !== "undefined" ? MatchSys.teamColor(id) : null;
    let col;
    if (tc !== null) col = new THREE.Color(tc);
    else { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; col = new THREE.Color().setHSL((h % 360) / 360, .55, .5); }
    const mats = p.group.userData.mats;
    if (mats && mats[0]) mats[0].color.copy(col);
  },

  /* Nametag als Sprite über dem Kopf (wird bei 'hello' neu gezeichnet) */
  _drawNametag(p, text) {
    try {
      if (p.tag) { p.group.remove(p.tag); p.tag.material.map.dispose(); p.tag.material.dispose(); p.tag = null; }
      const cv = document.createElement("canvas"); cv.width = 256; cv.height = 64;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.font = "bold 32px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffe9c9"; ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 5;
      ctx.strokeText(text, 128, 32); ctx.fillText(text, 128, 32);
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
      .map(([id, s]) => {
        const tm = typeof MatchSys !== "undefined" ? MatchSys.teamOf(id) : -1;
        return { id, rawName: s.name, name: (tm >= 0 ? "[" + MatchSys.TEAMS[tm].n[0] + "] " : "") + s.name + (s.away ? " (offline)" : ""), k: s.k, d: s.d };
      })
      .sort((a, b) => b.k - a.k || a.d - b.d || a.name.localeCompare(b.name));
  },
  _renderScoreboard() {
    const el = document.getElementById("scoreboard");
    if (!el) return;
    const st = this.standings(), info = st.map(x => this.netInfo(x.id));
    const key = JSON.stringify(st) + JSON.stringify(info) + this.latency + "|" + Math.round(this.rate.tx / 100) + Math.round(this.rate.rx / 100);
    if (key === this._sbKey) return;
    this._sbKey = key;
    while (el.firstChild) el.removeChild(el.firstChild);
    const row = (cells, cls) => {
      const r = document.createElement("div"); r.className = "sbRow" + (cls ? " " + cls : "");
      for (const c of cells) { const s = document.createElement("span"); s.textContent = c; r.appendChild(s); }
      el.appendChild(r);
    };
    row(["#", "Spieler", "Kills", "Tode", "K/D", "Ping", "Weg", "Verl."], "sbHead");
    st.forEach((s, i) => {
      const n = info[i];
      row([String(i + 1), s.name, String(s.k), String(s.d), (s.k / Math.max(1, s.d)).toFixed(2),
           n.ping == null ? "–" : n.ping + " ms", n.via || "–", n.loss == null ? "–" : n.loss + " %"], s.id === this.peerId ? "sbMe" : "");
    });
    const kb = v => (v / 1024).toFixed(1);
    row(["", "Raum " + (this.code || "direkt") + " · ↑ " + kb(this.rate.tx) + " ↓ " + kb(this.rate.rx) + " KB/s", "", "", "", "", "", ""], "sbFoot");
  },

  /* ---------- Gemeinsame Uhr (Uhr des Hosts ist die Referenz) ----------
     Offset aus Ping/Pong: Host-Zeit ≈ lokal + Offset. Nur Messungen mit kleiner Laufzeit zählen. */
  netNow() { return Date.now() + (this.isHost ? 0 : this._clockOff); },
  _clockSample(rtt, ht) {
    const off = ht + rtt / 2 - Date.now();
    if (this._clockN === 0) { this._clockOff = off; this._clockBest = rtt; }
    else {
      this._clockBest = Math.min(this._clockBest * 1.05 + .5, rtt);
      if (rtt <= this._clockBest * 1.4 + 10) this._clockOff = this._clockOff * .75 + off * .25;
    }
    if (++this._clockN === 4) this.logNet("Uhr synchronisiert (Offset " + Math.round(this._clockOff) + " ms, Laufzeit " + Math.round(this._clockBest) + " ms)");
  },
  _clockReset() { this._clockOff = 0; this._clockN = 0; this._clockBest = Infinity; },

  /* ---------- Lag-Kompensation ----------
     Der Schütze sieht uns so, wie wir vor ca. einer Einweg-Laufzeit waren. Wir halten unseren Verlauf
     (letzte ~1,2 s) und prüfen Fernschüsse gegen die Position zum passenden früheren Zeitpunkt. */
  _recordHist() {
    const t = this.netNow(), h = this._hist, P = Player.pos;
    if (h.length && t - h[h.length - 1].t < 12) return;
    h.push({ t, x: P.x, y: P.y, z: P.z, ey: Game.camera.position.y - P.y });
    while (h.length && t - h[0].t > 1200) h.shift();
  },
  _rewound(ts) {
    const now = this.netNow(), h = this._hist;
    let transit = Number.isFinite(ts) ? Util.clamp(now - ts, 0, NET_REWIND_MAX) : 0;
    if (transit < 8 || h.length < 2) return null;      // unter ~8 ms Laufzeit lohnt kein Zurückspulen
    const tt = now - 2 * transit;
    let i = h.length - 1;
    while (i > 0 && h[i].t > tt) i--;
    const a = h[i], b = h[Math.min(i + 1, h.length - 1)];
    const k = b.t > a.t ? Util.clamp((tt - a.t) / (b.t - a.t), 0, 1) : 0;
    const L = (u, v) => u + (v - u) * k;
    const pos = new THREE.Vector3(L(a.x, b.x), L(a.y, b.y), L(a.z, b.z));
    return { pos, eye: new THREE.Vector3(pos.x, pos.y + L(a.ey, b.ey), pos.z), ms: Math.round(now - tt) };
  },

  _sendRoster() {
    const r = {};
    for (const g of this._guests) if (g.pid) r[g.pid] = [this.pings[g.pid] | 0, this.via[g.pid] || "?"];
    const o = this._order.filter(id => this._guests.some(g => g.pid === id));
    this._send({ t: "roster", r, o });
  },

  /* Spieler vorübergehend getrennt: Avatar weg, Bilanz bleibt NET_AWAY_MS lang erhalten */
  _markAway(id) {
    const st = id && this.stats[id];
    if (!st || st.away || id === this.peerId) return;
    st.away = true; st.awayAt = performance.now();
    this._removePeer(id, false);
    delete this.pings[id]; delete this.roster[id];
    if (typeof UISys !== "undefined") UISys.killFeed(st.name + " – Verbindung verloren");
  },

  /* ---------- Wiederverbinden + Host-Wechsel (Gast-Seite) ----------
     Verbindung zum Host weg: unter gleicher Kennung erneut beitreten. Bleibt der Host verschwunden,
     übernimmt der erste Gast der Host-Reihenfolge den Raumcode; die anderen finden ihn beim nächsten Versuch. */
  _beginReconnect() {
    if (this._rc) return;
    this._rc = { tries: 0 };
    this.logNet("Verbindung zum Host verloren – versuche Wiederverbinden");
    this._markAway(this._hostId);
    if (typeof UISys !== "undefined") UISys.toast("Verbindung verloren – verbinde neu …");
    this._rcNext(this._rcBase);
  },
  _rcNext(delay) {
    clearTimeout(this._rcTimer);
    this._rcTimer = setTimeout(() => this._rcTry(), delay);
  },
  _rcTry() {
    const rc = this._rc;
    if (!rc || !this.active) return;
    rc.tries++;
    if (rc.tries > NET_RECONNECT_TRIES) { this._rcGiveUp(); return; }
    this._setStatus("Verbindung verloren – verbinde neu (" + rc.tries + "/" + NET_RECONNECT_TRIES + ") …");
    const rank = this.order.filter(id => id !== this._hostId).indexOf(this.peerId);    // 0 = erster Nachfolger
    if (rank >= 0 && rc.tries >= 2 + 2 * rank) {
      this._promote(ok => { if (!ok) this.join(this.code, 0, true); });
      return;
    }
    this.join(this.code, 0, true);
  },
  _rcGiveUp() {
    this._rc = null;
    this.logNet("Wiederverbinden aufgegeben");
    this.endSession();
    if (typeof UISys !== "undefined") { UISys.showScreen("overlayNet"); UISys.toast("Verbindung zum Host verloren"); }
    this._setStatus("Verbindung zum Host verloren – Runde beendet.");
  },

  /* Diesen Spieler zum Host machen: gleicher Raumcode, Sitzung läuft weiter. cb(true/false). */
  _promote(cb) {
    if (!this._peerOk()) { cb(false); return; }
    const code = this.code;
    this._closeTransport();
    const seq = this._hostPeerSeq;
    this.isHost = false; this.code = code;
    this.logNet("Versuche, als neuer Host Raum " + code + " zu übernehmen …");
    const p = this._makePeer(NET_PREFIX + code);
    let opened = false;
    const stale = () => seq !== this._hostPeerSeq;
    p.on("open", () => {
      if (stale()) { try { p.destroy(); } catch (e) {} return; }
      if (opened) return;
      opened = true; this._peer = p; this.isHost = true;
      this._hostId = this.peerId; this._guests = []; this._order = []; this.connected = false;
      this.roster = {}; this.order = []; this.pings = {}; this.via = {}; this._rc = null;
      this._lastSent = null;
      if (typeof MatchSys !== "undefined") MatchSys.onPromoted(this._clockOff);
      this.logNet("Du bist jetzt Host von Raum " + code);
      this._setStatus("Du bist jetzt Host von Raum " + code + " – Mitspieler verbinden sich neu.");
      if (typeof UISys !== "undefined") UISys.toast("Du bist jetzt Host");
      cb(true);
    });
    p.on("error", e => {
      if (stale()) return;
      if (!opened) { try { p.destroy(); } catch (x) {} this.logNet("Übernahme nicht möglich (" + ((e && e.type) || "?") + ")"); cb(false); return; }
      if (e.type !== "peer-unavailable") console.warn("Netz", e);
    });
    p.on("disconnected", () => { if (!stale()) this._keepAlive(p); });
    p.on("connection", conn => { if (!stale()) this._acceptConn(conn); });
  },

  /* Weg (direkt/Relay) der Verbindungen bestimmen */
  async _measureVia() {
    try {
      if (this.isHost) {
        for (const g of this._guests) {
          if (!g.pid || !g.dc.conn) continue;
          const t = await this._connType(g.dc.conn);
          if (t && this.via[g.pid] !== t) { this.via[g.pid] = t; this.logNet(this.nameOf(g.pid) + ": Verbindung " + t); }
        }
      } else if (this._dc && this._dc.conn && this._hostId) {
        const t = await this._connType(this._dc.conn);
        if (t && this.via[this._hostId] !== t) { this.via[this._hostId] = t; this.logNet("Verbindung zum Host: " + t); }
      }
    } catch (e) {}
  },
  _latencyUpdate(ms) {
    const v = Object.values(this.pings);
    if (this.isHost) this.latency = v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0;
    else if (this._hostId && this.pings[this._hostId] !== undefined) this.latency = this.pings[this._hostId];
    else if (ms !== undefined) this.latency = ms;          // Host noch unbekannt: letzter Messwert
  },
  /* Ping / Weg / Paketverlust je Spieler aus Sicht dieses Geräts */
  netInfo(id) {
    const host = this.isHost, me = id === this.peerId, hostId = this._hostId;
    let ping = null, via = null;
    if (me) { ping = host ? null : this.latency; via = host ? null : this.via[hostId]; }
    else if (host) { ping = this.pings[id]; via = this.via[id]; }
    else if (id === hostId) { ping = this.pings[hostId]; via = this.via[hostId]; }
    else if (this.roster[id]) { ping = this.roster[id][0]; via = this.roster[id][1]; }
    const p = this.peers[id], tot = p ? (p.lossGot || 0) + (p.lossLost || 0) : 0;
    return { ping, via, loss: p && tot >= 20 ? Math.round(100 * p.lossLost / tot) : null };
  },

  /* ---------- Status-Text (UI-Anbindung) ---------- */
  _setStatus(txt) {
    const el = document.getElementById("netStatus");
    if (el) el.textContent = txt;
    this.logNet(txt);
  },

  /* ---------- Verbindungsprotokoll (im MP-Menü, zum Kopieren bei Problemen) ---------- */
  logNet(txt) {
    const d = new Date(), z = n => (n < 10 ? "0" : "") + n;
    this._log.push("[" + z(d.getHours()) + ":" + z(d.getMinutes()) + ":" + z(d.getSeconds()) + "] " + txt);
    if (this._log.length > 300) this._log.splice(0, this._log.length - 300);
    const el = typeof document !== "undefined" && document.getElementById("netLog");
    if (el) { el.value = this._log.join("\n"); el.scrollTop = el.scrollHeight; }
  },
};