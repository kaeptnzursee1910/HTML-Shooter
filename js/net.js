"use strict";

/* NetSys: Direktes P2P-Multiplayer über WebRTC-DataChannels, Verbindung nur
   mit einem vierstelligen Raumcode (den der Host kennt und weitergibt).

   Architektur:
   - Signaling (SDP/ICE-Austausch) läuft über öffentliche MQTT-Broker
     (anonym, kein Account, kein eigener Server) – Topic = der 4-stellige Code.
   - Nach dem Handshake fließen alle Spieldaten DIREKT zwischen den Browsern
     (WebRTC DataChannel). Der Host ist additionally Relay-Hub für weitere Gäste.
   - Singleplayer bleibt vollständig offline; dieses Modul wird nur im MP-Modus
     aktiv und ist komplett optionbar (typeof-Guards in anderen Modulen).

   Protokoll (JSON über den DataChannel):
     st  Zustand   {t:'st', x,y,z, yaw,pitch, hp, w}          (15 Hz)
     sh  Schuss    {t:'sh', wid, o:[x,y,z], d:[dx,dy,dz]}      (Hitscan-Validierung beim Empfänger)
     hi  Treffer   {t:'hi', to, dmg, head}                     (Bestätigung an den Schützen → Score)
     hello Vorstellung {t:'hello', name, k, d, re}              (Name + Bilanz; re = Antwort)
     cfg   Host-Konfig {t:'cfg', map}                         (Gäste laden dieselbe Map)
     kill  Abschuss  {t:'kill', by, wid, head}                (vom Opfer gemeldet → alle zählen)
     ping/pong     Latenzmessung
     bye           Spieler hat die Runde verlassen {t:'bye', id} */

const NET_BROKERS = [
  "wss://broker.hivemq.com:8884/mqtt",
  "wss://broker.emqx.io:8084/mqtt",
];
const NET_PROTOCOL_VERSION = 2;
const NET_WORLD_VERSION = 1;
const NET_SIM_HZ = 30;
const NET_SNAPSHOT_HZ = 15;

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

  _ws: null, _brokerIdx: 0, _pktId: 1,
  _pc: null, _dc: null, _guests: [],       // Host: eine DC pro Gast
  _pcs: {}, _pendingIce: [], _pendingIceByPeer: {},
  _stateTimer: 0, _pingTimer: 0, _respawnTimer: 0, _botSyncTimer: 0,
  _inputTimer: 0, _snapshotTimer: 0, _fixedAccumulator: 0,
  _inputSeq: 0, _snapshotSeq: 0, _serverTick: 0, _lastSnapshotSeq: 0, _shotSeq: 0,
  _lastHostMessageAt: 0, _lastPingAt: 0, _lastPongAt: 0,
  _lastSeenAt: {},   _lastInputSeq: {}, _actors: {}, _inputHistory: [], _actionSeq: 0,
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

  _rtcConfig() {
    const iceServers = [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
    ];
    const configured = typeof window !== "undefined" && Array.isArray(window.HTMLShooterIceServers)
      ? window.HTMLShooterIceServers : [];
    for (const server of configured.slice(0, 8)) {
      if (!server || typeof server !== "object") continue;
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
      if (!urls.length || urls.length > 4 || urls.some(url =>
        typeof url !== "string" || !/^(stun|stuns|turn|turns):/i.test(url) || url.length > 256)) continue;
      const entry = { urls: urls.slice() };
      if (server.username != null || server.credential != null) {
        if (typeof server.username !== "string" || typeof server.credential !== "string"
            || server.username.length > 256 || server.credential.length > 512) continue;
        entry.username = server.username;
        entry.credential = server.credential;
      }
      iceServers.push(entry);
    }
    return { iceServers };
  },

  // Base64 für Unicode-sichere Codes (SDP ist ASCII, aber sicherheitshalber)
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

  manualHost() {
    if (typeof RTCPeerConnection === "undefined") { this._setStatus("WebRTC ist in diesem Browser nicht verfügbar."); return; }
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

  /* ================= Sitzungs-Start ================= */

  host() {
    this.isHost = true;
    this.code = this.genCode();
    this._setStatus("Verbinde mit Signaling-Broker …");
    this._connect(() => {
      this._subscribe(this._topic("/h"));
      this._setStatus("Raum " + this.code + " erstellt – Code an Mitspieler weitergeben.");
      UISys.toast("MP-Raum " + this.code + " erstellt");
    });
  },

  join(code) {
    this.isHost = false;
    this.code = String(code || "").trim();
    if (!/^\d{4}$/.test(this.code)) { this._setStatus("Bitte einen vierstelligen Code eingeben."); return; }
    this._setStatus("Verbinde mit Signaling-Broker …");
    this._connect(() => {
      this._subscribe(this._topic("/h"));
      this._subscribe(this._topic("/sig"));
      this._publish({ t: "join", from: this.peerId }, "/h");
      this._setStatus("Code " + this.code + " eingegeben – warte auf Host …");
    });
  },

  /* ================= Minimal-MQTT-Client (Handgemachte Pakete) ================= */

  _topic(suffix) { return "htmlshooter/mp/" + this.code + suffix; },

  _connect(cb) {
    if (typeof WebSocket === "undefined") { this._setStatus("WebSocket nicht verfügbar."); return; }
    const url = NET_BROKERS[this._brokerIdx % NET_BROKERS.length];
    let ws;
    try { ws = new WebSocket(url, "mqtt"); } catch (e) { this._brokerFail(); return; }
    this._ws = ws;
    ws.binaryType = "arraybuffer";
    ws.onopen = () => { ws.send(this._encConnect("mp" + this.peerId + Util.randInt(100, 999))); };
    ws.onmessage = (ev) => this._onMqttFrame(ev.data);
    ws.onerror = () => this._brokerFail();
    ws.onclose = () => { if (!this.connected && !this.active) this._setStatus("Broker-Verbindung getrennt."); };
    this._connectCb = cb;
  },

  _brokerFail() {
    this._brokerIdx++;
    if (this._brokerIdx < NET_BROKERS.length * 2) {
      this._setStatus("Broker nicht erreichbar – nächster Versuch …");
      setTimeout(() => this._connect(this._connectCb), 800);
    } else {
      this._setStatus("Kein Signaling-Broker erreichbar. (Internetverbindung nötig)");
    }
  },

  // --- Paket-Encoding (MQTT 3.1.1, QoS 0) ---
  _encLen(n) { const b = []; do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; b.push(d); } while (n > 0); return b; },
  // MQTT-Strings sind UTF-8 (nicht UTF-16!): Länge in Bytes + Rohbytes
  _encStr(s) {
    const u = Array.from(new TextEncoder().encode(s));
    return [(u.length >> 8) & 255, u.length & 255].concat(u);
  },

  _encConnect(clientId) {
    // Variabeln Header: Protocol-Name, Level 4, CleanSession+KeepAlive, Client-ID
    const proto = this._encStr("MQTT");
    const body = proto.concat([4, 0x02, 0, 60], this._encStr(clientId));
    return new Uint8Array([0x10].concat(this._encLen(body.length), body));
  },

  _encSubscribe(topic) {
    const id = (this._pktId++) & 255 || 1;
    const body = [(id >> 8) & 255, id & 255].concat(this._encStr(topic), [0]);
    return new Uint8Array([0x82].concat(this._encLen(body.length), body));
  },

  _encPublish(topic, payloadStr) {
    const body = this._encStr(topic).concat(Array.from(new TextEncoder().encode(payloadStr)));
    return new Uint8Array([0x30].concat(this._encLen(body.length), body));
  },

  // --- Paket-Decoding (eingehende Frames, mehrere Pakete pro Frame möglich) ---
  _onMqttFrame(data) {
    const b = new Uint8Array(data);
    let i = 0;
    while (i < b.length) {
      const hdr = b[i++];
      let mult = 1, len = 0, d;
      do { d = b[i++]; len += (d & 127) * mult; mult *= 128; } while (d & 128 && i < b.length);
      const bodyStart = i;
      const type = hdr >> 4;
      if (type === 2) {           // CONNACK
        if (this._connectCb) { const cb = this._connectCb; this._connectCb = null; cb(); }
      } else if (type === 3) {    // PUBLISH (QoS 0)
        try {
          const tlen = (b[i] << 8) | b[i + 1];
          let topic = ""; for (let k = 0; k < tlen; k++) topic += String.fromCharCode(b[i + 2 + k]);
          const bytes = b.slice(i + 2 + tlen, bodyStart + len);
          this._onSignal(JSON.parse(new TextDecoder().decode(bytes)));
        } catch (e) { /* fehlerhafte Paket: überspringen */ }
      }
      // SUBACK(9)/PINGRESP(13)/etc. brauchen keine Verarbeitung
      i = bodyStart + len;
    }
  },

  _subscribe(topic) { this._ws.send(this._encSubscribe(topic)); },
  _publish(obj, suffix) {
    if (!this._ws || this._ws.readyState !== 1) return;
    this._ws.send(this._encPublish(this._topic(suffix || "/sig"), JSON.stringify(obj)));
  },

  /* ================= Signaling-Logik ================= */

  _onSignal(m) {
    if (!m || typeof m !== "object") return;
    // Eigene Nachrichten ignorieren (Broker echot nicht, aber sicherheitshalber)
    if (m.from === this.peerId) return;

    // Signaling-Nachrichten; alles andere (ping/pong …) ist Spieldaten-Traffic
    switch (m.t) {
      case "join": case "offer": case "answer": case "ice": break;   // unten behandelt
      case "full":
        if (m.to === this.peerId) this._setStatus("Der Raum ist voll (max. 4 Spieler).");
        return;
      default: return;
    }

    if (this.isHost && m.t === "join" && !this._guests.find(g => g.id === m.from)) {
      if (Object.keys(this._pcs).length >= 3) {
        this._publish({ t: "full", to: m.from, from: this.peerId }, "/sig");
        return;
      }
      const pc = this._createPeerConnection(m.from);
      const dc = pc.createDataChannel("game", { ordered: true });
      this._wireDataChannel(dc, m.from);
      pc.createOffer().then(offer => {
        pc.setLocalDescription(offer);
        this._publish({ t: "offer", to: m.from, from: this.peerId, sdp: offer.sdp });
      }).catch(() => {});
    } else if (!this.isHost && m.t === "offer" && m.to === this.peerId) {
      const pc = this._createPeerConnection(m.from);
      pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: m.sdp }))
        .then(() => pc.createAnswer())
        .then(ans => {
          pc.setLocalDescription(ans);
          this._publish({ t: "answer", to: m.from, from: this.peerId, sdp: ans.sdp });
        }).catch(() => {});
      this._drainIce(m.from);
    } else if (m.t === "answer" && m.to === this.peerId) {
      const pc = this._pcs[m.from];
      if (pc) pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: m.sdp })).catch(() => {});
      this._drainIce(m.from);
    } else if (m.t === "ice" && (!m.to || m.to === this.peerId)) {
      const pc = this.isHost ? this._pcs[m.from] : this._pcs[m.from];
      if (pc && pc.remoteDescription) {
        pc.addIceCandidate(new RTCIceCandidate(m.cand)).catch(() => {});
      } else {
        const key = m.from || "manual";
        (this._pendingIceByPeer[key] || (this._pendingIceByPeer[key] = [])).push(m.cand);
      }
    }
  },

  _drainIce(peerKey) {
    const pc = this._pcs[peerKey] || (peerKey === "manual" ? this._pc : null);
    const queued = this._pendingIceByPeer[peerKey] || (peerKey === "manual" ? this._pendingIce : []);
    for (const c of queued) {
      if (pc && pc.remoteDescription) pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    }
    delete this._pendingIceByPeer[peerKey];
    if (peerKey === "manual") this._pendingIce = [];
  },

  _createPeerConnection(peerKey) {
    const pc = new RTCPeerConnection(this._rtcConfig());
    this._pc = pc;
    this._pcs[peerKey] = pc;
    pc.onicecandidate = (ev) => {
      if (ev.candidate) this._publish({ t: "ice", to: peerKey, from: this.peerId, cand: ev.candidate });
    };
    if (!this.isHost) {
      pc.ondatachannel = (ev) => this._wireDataChannel(ev.channel, peerKey);
    }
    return pc;
  },

  _wireDataChannel(dc, guestId) {
    const guest = { id: guestId, dc, pid: null };
    dc.onopen = () => {
      this.connected = true;
      if (this.isHost) this._guests.push(guest);
      this._setStatus(this.isHost ? "Verbunden – Spiel läuft!" : "Mit Host verbunden – Spiel läuft!");
      if (!this.active) this.startSession();     // weitere Gäste: Host-Runde läuft weiter
      this._sendHello(false);
      if (this.isHost) this._sendCfg();
    };
    dc.onclose = () => {
      if (this.isHost) {
        this._guests = this._guests.filter(g => g !== guest);
        delete this._pcs[guestId];
        delete this._pendingIceByPeer[guestId];
        this.connected = this._guests.length > 0;
        if (guest.pid) this._markPeerDisconnected(guest.pid);
        this._setStatus(this.connected ? "Ein Mitspieler hat das Spiel verlassen." : "Alle Mitspieler haben das Spiel verlassen.");
      } else {
        this.connected = false;
        for (const id of Object.keys(this.peers)) this._removePeer(id, false);
        if (this.active) UISys.toast("Verbindung zum Host getrennt");
        this._setStatus("Verbindung getrennt.");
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
          this._lastSeenAt = this._lastSeenAt || {};
          this._lastSeenAt[guest.pid] = Date.now();
        }
        if (m.from !== guest.pid || ![
          "hello", "input", "shotReq", "survivalAction", "vehicleIntent",
          "requestSnapshot", "ping", "pong",
        ].includes(m.t)) return;
        this._lastSeenAt = this._lastSeenAt || {};
        this._lastSeenAt[guest.pid] = Date.now();
      }
      this._onGameMsg(m, guestId);
    };
  },

  _send(obj) {
    obj.from = this.peerId;
    obj.v = NET_PROTOCOL_VERSION;
    const s = JSON.stringify(obj);
    if (this.isHost) {
      for (const g of this._guests) if (g.dc.readyState === "open") g.dc.send(s);
    } else if (this._dc && this._dc.readyState === "open") {
      this._dc.send(s);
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
    try { if (this._dc) this._dc.close(); } catch (e) {}
    for (const pc of Object.values(this._pcs)) { try { pc.close(); } catch (e) {} }
    try { if (this._ws) this._ws.close(); } catch (e) {}
    this._pcs = {};
    this._dc = null;
    this.connected = false;
    this._lastSnapshotSeq = 0;
    this._inputHistory = [];
    this._lastPongAt = Date.now();
    this._lastHostMessageAt = Date.now();
    this.join(this.code);
    return true;
  },

  /* ================= Spieldaten ================= */

  startSession() {
    this.active = true;
    this.name = this._readName();
    const modeSelect = document.getElementById("matchMode");
    const chosen = this.isHost && modeSelect ? modeSelect.value : "ffa";
    this.matchMode = this.isHost && (chosen === "tdm" || chosen === "coop") ? chosen : "ffa";
    if (this.isHost) {
      const arena = document.getElementById("tdmMap");
      const mapId = this.matchMode === "coop" ? "openworld"
        : this.matchMode === "tdm" ? (arena && World.MAPS[arena.value] ? arena.value : "tdm_city")
        : Game.state.mapId;
      this.worldSeed = World.newSeed();
      if (typeof Main !== "undefined") Main.selectMap(mapId, this.worldSeed);
    }
    this.stats = {};
    this._actors = {};
    this._lastInputSeq = {};
    this._actionSeqByPeer = {};
    this._inputHistory = [];
    this._inputSeq = 0;
    this._shotSeq = 0;
    this._snapshotSeq = 0;
    this._lastSnapshotSeq = 0;
    this._serverTick = 0;
    this._fixedAccumulator = 0;
    this._inputTimer = 0;
    this._snapshotTimer = 0;
    this._lastPongAt = Date.now();
    this._lastHostMessageAt = Date.now();
    this.stats[this.peerId] = { name: this.name, k: 0, d: 0, team: this.matchMode === "tdm" && this.isHost ? "red" : null };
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
    if (typeof VehicleSys !== "undefined") VehicleSys.loadMap();
    UISys.showScreen(null);
    UISys.toast(this.isHost ? "MP-Sitzung gestartet (Host)" : "MP-Sitzung verbunden");
    // Pointer-Lock versuchen; falls der Browser ohne Geste ablehnt, lockt ein
    // Klick ins Bild nach (Handler in main.js)
    if (typeof Main !== "undefined") Main.lockPointer();
  },

  endSession() {
    if (this.isHost && this.active) this._send({ t: "bye", id: this.peerId });
    this.active = false;
    Game.state.mode = "single";
    for (const id in this.peers) { Game.scene.remove(this.peers[id].group); Util.disposeGroup(this.peers[id].group); }
    this.peers = {};
    this.stats = {};
    this.matchMode = "ffa";
    this.hostId = null;
    this.worldSeed = null;
    this.showScoreboard(false);
    try { if (this._dc) this._dc.close(); } catch (e) {}
    for (const pc of Object.values(this._pcs)) { try { pc.close(); } catch (e) {} }
    this._pcs = {};
    try { if (this._pc) this._pc.close(); } catch (e) {}
    this._ws && this._ws.close();
    this.connected = false; this.isHost = false; this.code = null;
  },

  /* ---------- Zustand senden (15 Hz, aus Main.frame) ---------- */
  update(dt) {
    if (!this.active || !this.connected) return;

    if (this.isHost) {
      this._fixedAccumulator = Math.min(this._fixedAccumulator + dt, .25);
      const step = 1 / NET_SIM_HZ;
      while (this._fixedAccumulator >= step) {
        this._fixedAccumulator -= step;
        this._serverTick++;
        this._simulateRemoteActors(step);
      }
      this._snapshotTimer -= dt;
      if (this._snapshotTimer <= 0) {
        this._snapshotTimer += 1 / NET_SNAPSHOT_HZ;
        this._sendSnapshot();
      }
    } else {
      this._inputTimer += dt;
      const step = 1 / NET_SIM_HZ;
      let sent = 0;
      while (this._inputTimer >= step && sent++ < 3) {
        this._inputTimer -= step;
        this._sendInput();
      }
      if (Date.now() - Math.max(this._lastPongAt, this._lastHostMessageAt) > 12000) {
        if (this.connected) {
          this.connected = false;
          this._setStatus("Host nicht erreichbar. Erneut verbinden oder Raumcode neu eingeben.");
          UISys.toast("Verbindung zum Host verloren");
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
        if (!guest.pid || now - (this._lastSeenAt[guest.pid] || now) <= 15000) continue;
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
    }
    if (this._sbVisible) this._renderScoreboard();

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
    return {
      x: (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0),
      z: (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0),
      yaw: Game.state.yaw, pitch: Game.state.pitch,
      sprint: !!(keys.ShiftLeft || keys.ShiftRight),
      jump: !!keys.Space,
      vehicle: VehicleSys.driving ? VehicleSys.driving.id : null,
      throttle: (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0),
      steer: (keys.KeyA ? 1 : 0) - (keys.KeyD ? 1 : 0),
      w: WeaponSys.current,
    };
  },

  _sendInput() {
    const input = this._captureInput();
    input.seq = ++this._inputSeq;
    input.clientTs = Date.now();
    this._inputHistory.push(input);
    if (this._inputHistory.length > 90) this._inputHistory.shift();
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
      sprint: m.sprint === true, jump: m.jump === true,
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
    const point = World.randomSpawnFar(anchor.x, anchor.z, 8);
    return this._actors[id] = {
      x: point.x, y: World.heightAt(point.x, point.z), z: point.z,
      yaw: Math.atan2(-point.x, -point.z), pitch: 0, hp: 100, w: "pistol",
      velY: 0, onGround: true, input: { x: 0, z: 0, yaw: Math.atan2(-point.x, -point.z),
        pitch: 0, sprint: false, jump: false, vehicle: null, throttle: 0, steer: 0, w: "pistol" },
      lastInputAt: Date.now(), ack: 0, moving: false, sprinting: false,
      lastShotAt: 0, lastShotSeq: 0, lastHitBy: null,
    };
  },

  _stepActor(actor, input, dt, id) {
    actor.yaw = input.yaw;
    actor.pitch = input.pitch;
    if (input.vehicle !== null && VehicleSys.vehicles[input.vehicle]) {
      const vehicle = VehicleSys.vehicles[input.vehicle];
      if (vehicle.driverId === id && typeof VehicleSys.simulateRemoteDriver === "function") {
        VehicleSys.simulateRemoteDriver(vehicle, dt, input);
        actor.x = vehicle.x; actor.z = vehicle.z; actor.y = World.heightAt(actor.x, actor.z);
        actor.vehicle = vehicle.id;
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
    const canSprint = input.sprint && input.z > 0 && (!needs || needs.stamina > 0);
    actor.sprinting = canSprint && length > .1;
    actor.moving = length > .1;
    const needFactor = needs && Math.min(needs.hunger, needs.thirst) < 15 ? .72
      : needs && Math.min(needs.hunger, needs.thirst) < 30 ? .86 : 1;
    const speed = (canSprint ? 8.6 : 5.4) * needFactor;
    let nx = actor.x + mx * speed * dt, nz = actor.z + mz * speed * dt;
    if (World.slopeBlocks(actor.x, actor.z, nx, nz)) {
      if (!World.slopeBlocks(actor.x, actor.z, nx, actor.z)) nz = actor.z;
      else if (!World.slopeBlocks(actor.x, actor.z, actor.x, nz)) nx = actor.x;
      else { nx = actor.x; nz = actor.z; }
    }
    const pos = new THREE.Vector3(nx, actor.y, nz);
    World.resolve(pos, .5);
    actor.x = pos.x; actor.z = pos.z;
    const ground = World.heightAt(actor.x, actor.z);
    if (input.jump && actor.onGround) { actor.velY = 7.6; actor.onGround = false; }
    if (!actor.onGround) {
      actor.velY -= 22 * dt;
      actor.y += actor.velY * dt;
      const support = actor.velY <= 0 ? World.supportHeight(actor.x, actor.z, actor.y, .5) : ground;
      const floor = Math.max(ground, support);
      if (actor.y <= floor) { actor.y = floor; actor.velY = 0; actor.onGround = true; }
    } else {
      actor.y = Math.max(ground, World.supportHeight(actor.x, actor.z, actor.y, .5));
    }
  },

  _simulateRemoteActors(dt) {
    for (const id of Object.keys(this._actors)) {
      const actor = this._actors[id];
      if (actor.disconnectedAt) {
        if (Date.now() - actor.disconnectedAt > 30000) {
          delete this._actors[id];
          delete this.stats[id];
          delete this._lastInputSeq[id];
          SurvivalSys.removePlayer(id);
          this._send({ t: "peerExpired", id });
        }
        continue;
      }
      if (actor.hp <= 0) {
        actor.respawnTimer = Math.max(0, (actor.respawnTimer || 3) - dt);
        if (actor.respawnTimer <= 0) this._respawnActor(id, actor);
        continue;
      }
      if (Date.now() - actor.lastInputAt > 1000) {
        actor.input = Object.assign({}, actor.input, { x: 0, z: 0, sprint: false, jump: false, throttle: 0, steer: 0 });
      }
      this._stepActor(actor, actor.input, dt, id);
      actor.hp = SurvivalSys.players[id] ? SurvivalSys.players[id].hp : actor.hp;
      actor.w = actor.input.w;
      this._setAvatarTarget(id, actor);
    }
  },

  _respawnActor(id, actor) {
    const point = World.randomSpawnFar(Player.pos.x, Player.pos.z, 8);
    actor.x = point.x; actor.y = World.heightAt(point.x, point.z); actor.z = point.z;
    actor.hp = 100; actor.velY = 0; actor.onGround = true; actor.respawnTimer = 0;
    actor.input = Object.assign({}, actor.input, { x: 0, z: 0, sprint: false, jump: false });
    actor.lastHitBy = null;
    SurvivalSys.onRespawn(id);
    this._sendToPeer(id, { t: "respawn", to: id,
      state: { x: actor.x, y: actor.y, z: actor.z, hp: actor.hp } });
    this._sendSnapshot();
  },

  _setAvatarTarget(id, state) {
    let p = this.peers[id];
    if (!p) p = this.peers[id] = this._addAvatar(id);
    p.tx = state.x; p.ty = state.y; p.tz = state.z;
    p.tyaw = state.yaw + Math.PI; p.hp = state.hp;
    p.sprinting = !!state.sprinting; p.moving = !!state.moving;
    p.w = state.w; p.lastSeen = performance.now();
  },

  _sendSnapshot() {
    if (!this.isHost || !this.active) return;
    const players = [{
      id: this.peerId, x: Player.pos.x, y: Player.pos.y, z: Player.pos.z,
      yaw: Game.state.yaw, pitch: Game.state.pitch, hp: Player.hp,
      w: WeaponSys.current, ack: this._inputSeq, sprinting: !!Game.state.sprinting,
      velY: Player.velY, onGround: Player.onGround,
    }];
    for (const id of Object.keys(this._actors)) {
      const actor = this._actors[id];
      if (actor.disconnectedAt) continue;
      players.push({ id, x: actor.x, y: actor.y, z: actor.z, yaw: actor.yaw,
        pitch: actor.pitch, hp: actor.hp, w: actor.w, ack: actor.ack,
        sprinting: actor.sprinting, velY: actor.velY, onGround: actor.onGround });
    }
    this._send({ t: "snapshot", seq: ++this._snapshotSeq, tick: this._serverTick,
      serverTs: Date.now(), players, stats: this.stats, vehicles: this._vehicleSnapshot() });
  },

  _vehicleSnapshot() {
    return VehicleSys.vehicles.map(v => ({
      id: v.id, x: v.x, z: v.z, yaw: v.yaw, speed: v.speed, hp: v.hp,
      disabled: v.disabled, driverId: v.driverId, fuel: v.fuel, cargo: v.cargo,
    }));
  },

  _onSnapshot(m) {
    if (!Number.isInteger(m.seq) || m.seq <= this._lastSnapshotSeq || !Array.isArray(m.players)
        || m.players.length > 4) return;
    this._lastSnapshotSeq = m.seq;
    for (const state of m.players) {
      if (!state || typeof state.id !== "string"
          || ![state.x, state.y, state.z, state.yaw, state.pitch, state.hp].every(Number.isFinite)) continue;
      if (state.id === this.peerId) {
        if (Number.isInteger(state.ack)) {
          this._inputHistory = this._inputHistory.filter(input => input.seq > state.ack);
        }
        const replay = {
          x: state.x, y: state.y, z: state.z, yaw: state.yaw, pitch: state.pitch,
          velY: Number.isFinite(state.velY) ? state.velY : 0,
          onGround: state.onGround !== false, input: { vehicle: null },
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
        Game.state.yaw = replay.yaw; Game.state.pitch = replay.pitch;
        if (Number.isFinite(state.hp) && state.hp < Player.hp) Player.damage(Player.hp - state.hp, null);
        continue;
      }
      this._setAvatarTarget(state.id, state);
    }
    if (Array.isArray(m.vehicles)) {
      for (const state of m.vehicles) VehicleSys.applyNetworkState(Object.assign({}, state, { from: m.from }), true);
    }
    if (m.stats && typeof m.stats === "object") this._applyStats(m.stats);
  },

  _applyStats(snapshot) {
    for (const id of Object.keys(snapshot).slice(0, 4)) {
      const s = snapshot[id];
      if (!s || typeof s.name !== "string" || !Number.isInteger(s.k) || !Number.isInteger(s.d)) continue;
      const current = this.stats[id] || {};
      this.stats[id] = { name: this._clean(s.name), k: Math.max(0, s.k), d: Math.max(0, s.d),
        team: s.team === "red" || s.team === "blue" ? s.team : current.team || null };
    }
  },

  /* ---------- Schuss melden: Client sendet nur Absicht, kein Trefferziel ---------- */
  notifyShot(wid, origin, dir) {
    if (!this.active || !this.connected) return;
    const shot = { wid, yaw: Game.state.yaw, pitch: Game.state.pitch, seq: ++this._shotSeq };
    if (this.isHost) {
      this._authoritativeShot(this.peerId, Object.assign({}, shot, {
        origin: [origin.x, origin.y, origin.z], direction: [dir.x, dir.y, dir.z],
      }));
      this._send({ t: "shotFx", by: this.peerId, wid, o: [origin.x, origin.y, origin.z], d: [dir.x, dir.y, dir.z] });
    } else {
      this._send(Object.assign({ t: "shotReq" }, shot));
    }
  },

  _onShotRequest(m, fromId) {
    const guest = this._guests.find(item => item.id === fromId && item.pid === m.from);
    const actor = this._actors[m.from];
    const def = WEAPON_DEFS[m.wid];
    if (!guest || !actor || !def || !Number.isSafeInteger(m.seq) || m.seq <= actor.lastShotSeq
        || !Number.isFinite(m.yaw) || !Number.isFinite(m.pitch) || actor.hp <= 0) return;
    const now = Date.now();
    if (now - actor.lastShotAt < def.rate * 1000 * .85) return;
    actor.lastShotAt = now;
    actor.lastShotSeq = m.seq;
    const yaw = Math.atan2(Math.sin(m.yaw), Math.cos(m.yaw));
    const pitch = Util.clamp(m.pitch, -1.5, 1.5);
    const cp = Math.cos(pitch);
    const direction = new THREE.Vector3(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
    const origin = new THREE.Vector3(actor.x, actor.y + Player.EYE, actor.z);
    const shot = { wid: m.wid, yaw, pitch, origin: [origin.x, origin.y, origin.z],
      direction: [direction.x, direction.y, direction.z] };
    this._authoritativeShot(m.from, shot);
    this._send({ t: "shotFx", by: m.from, wid: m.wid, o: shot.origin, d: shot.direction });
  },

  _authoritativeShot(attacker, shot) {
    if (!this.isHost || !shot || !WEAPON_DEFS[shot.wid]
        || !Array.isArray(shot.origin) || !Array.isArray(shot.direction)) return;
    const origin = new THREE.Vector3(...shot.origin);
    const direction = new THREE.Vector3(...shot.direction).normalize();
    const def = WEAPON_DEFS[shot.wid];
    if (direction.lengthSq() < .5) return;

    let targetId = null, target = null, targetDistance = def.range, head = false;
    for (const id of Object.keys(this._actors)) {
      if (id === attacker || this._sameTeam(attacker, id)) continue;
      const actor = this._actors[id];
      if (actor.hp <= 0) continue;
      const distance = this._rayActor(origin, direction, actor);
      if (distance !== null && distance < targetDistance) {
        targetId = id; target = actor; targetDistance = distance;
        const pointY = origin.y + direction.y * distance;
        head = pointY > actor.y + 1.48;
      }
    }

    const hostActor = { x: Player.pos.x, y: Player.pos.y, z: Player.pos.z, hp: Player.hp };
    if (attacker !== this.peerId && !this._sameTeam(attacker, this.peerId) && Player.hp > 0) {
      const distance = this._rayActor(origin, direction, hostActor);
      if (distance !== null && distance < targetDistance) {
        targetId = this.peerId; target = hostActor; targetDistance = distance;
        head = origin.y + direction.y * distance > Player.pos.y + 1.48;
      }
    }
    this._ray.set(origin, direction); this._ray.far = Math.min(def.range, targetDistance);
    const blockers = this._ray.intersectObjects(World.shootTargets, false);
    const blockedAt = blockers.length ? blockers[0].distance : Infinity;
    if (targetId && targetDistance < blockedAt) {
      const damage = Math.round(def.dmg * (head ? 2 : 1));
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
        this._sendToPeer(targetId, { t: "playerDamage", to: targetId, hp: target.hp,
          dmg: damage, source: shot.origin, respawnIn: target.hp <= 0 ? 3 : 0 });
        if (previousHp > 0 && target.hp <= 0) {
          target.respawnTimer = 3;
          this._finalizeKill(targetId, attacker, shot.wid, head);
        }
      }
      this._send({ t: "hi", to: attacker, dmg: damage, head });
      if (attacker === this.peerId) this._onHitConfirm({ to: this.peerId, dmg: damage, head });
      return;
    }

    if (attacker === this.peerId) return;
    const message = { t: "sh", from: attacker, wid: shot.wid,
      o: shot.origin, d: shot.direction };
    this._onRemoteShot(message);
  },

  _rayActor(origin, direction, actor) {
    const center = new THREE.Vector3(actor.x, actor.y + .92, actor.z);
    const toCenter = center.clone().sub(origin);
    const along = toCenter.dot(direction);
    if (along < .4 || along > 500) return null;
    const closest = origin.clone().addScaledVector(direction, along);
    const dx = closest.x - actor.x, dz = closest.z - actor.z;
    const dy = closest.y - (actor.y + .92);
    return dx * dx + dz * dz < .38 * .38 && Math.abs(dy) < 1.05 ? along : null;
  },

  _finalizeKill(victim, attacker, wid, head) {
    const event = { victim, by: attacker || null, wid, head: !!head };
    this._onKill(Object.assign({ from: victim }, event));
    this._send({ t: "killEvent", event });
    this._sendSnapshot();
  },

  _onPlayerDamage(m) {
    if (m.to !== this.peerId || !Number.isFinite(m.hp) || m.hp < 0 || m.hp > Player.hp) return;
    const source = Array.isArray(m.source) && m.source.length === 3 && m.source.every(Number.isFinite)
      ? new THREE.Vector3(m.source[0], m.source[1], m.source[2]) : null;
    if (typeof m.by === "string") this._lastHitBy = { id: m.by, wid: m.wid || "pistol", head: !!m.head };
    Player.damage(Player.hp - m.hp, source);
    if (SurvivalSys.players[this.peerId]) SurvivalSys.players[this.peerId].hp = Player.hp;
    if (m.respawnIn > 0) this._respawnTimer = Util.clamp(m.respawnIn, 0, 10);
  },

  _onRespawn(m) {
    if (this.isHost || m.to !== this.peerId || !m.state
        || ![m.state.x, m.state.y, m.state.z].every(Number.isFinite)) return;
    Player.pos.set(m.state.x, m.state.y, m.state.z);
    Player.hp = 100;
    Player.velY = 0; Player.onGround = true;
    Game.state.dead = false;
    this._respawnTimer = 0;
    SurvivalSys.onRespawn(this.peerId);
    UISys.updateHud();
  },

  _onKillEvent(m) {
    if (!m.event || typeof m.event.victim !== "string") return;
    this._onKill({ from: m.event.victim, by: m.event.by, wid: m.event.wid, head: !!m.event.head });
  },

  _onShotFx(m) {
    if (m.by === this.peerId || !Array.isArray(m.o) || !Array.isArray(m.d)
        || ![...m.o, ...m.d].every(Number.isFinite)) return;
    this._shotVisuals(m.by || m.from, m.wid, new THREE.Vector3(...m.o), new THREE.Vector3(...m.d).normalize());
  },

  _onVehicleIntent(m, fromId) {
    const guest = this._guests.find(item => item.id === fromId && item.pid === m.from);
    const actor = this._actors[m.from];
    const vehicle = Number.isInteger(m.id) ? VehicleSys.vehicles[m.id] : null;
    if (!guest || !actor || !vehicle || actor.hp <= 0) return;
    if (m.action === "enter" && !vehicle.driverId
        && Math.hypot(actor.x - vehicle.x, actor.z - vehicle.z) <= 4.2
        && vehicle.fuel > 0 && !vehicle.disabled) {
      vehicle.driverId = m.from;
      actor.vehicle = vehicle.id;
      actor.x = vehicle.x; actor.z = vehicle.z;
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
      case "shotFx":
        if (!this.isHost && m.from === this.hostId) this._onShotFx(m);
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
      case "cfg": this._onCfg(m); break;
      case "fullSnapshot":
        if (!this.isHost && m.from === this.hostId) this._onFullSnapshot(m);
        break;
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
      case "survivalState":
        if (!this.isHost && m.from === this.hostId) SurvivalSys.applyNetworkState(m.state);
        break;
      case "vehicle": this._onVehicleState(m); break;
      case "vehicleDamage": this._onVehicleDamage(m); break;
      case "full": if (m.to === this.peerId) this._setStatus("Der Raum ist voll (max. 4 Spieler)."); break;
      case "incompatible": if (m.to === this.peerId) this._setStatus("Spielversion inkompatibel – beide Spieler müssen dieselbe Version verwenden."); break;
      case "bye":
        if (!this.isHost && m.from === this.hostId) {
          UISys.toast("Host hat die Sitzung beendet");
          this.endSession();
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

  damagePlayer(id, amount, fromPos) {
    if (id === this.peerId) {
      Player.damage(amount, fromPos);
      return;
    }
    if (!this.isHost) return;
    const actor = this._actors[id];
    if (!actor || actor.hp <= 0 || !Number.isFinite(amount) || amount <= 0) return;
    actor.hp = Math.max(0, actor.hp - Math.round(amount));
    const survival = SurvivalSys.players[id];
    if (survival) survival.hp = actor.hp;
    const source = fromPos ? [fromPos.x, fromPos.y, fromPos.z] : null;
    this._sendToPeer(id, { t: "playerDamage", to: id, hp: actor.hp, dmg: amount,
      source, respawnIn: actor.hp <= 0 ? 3 : 0 });
    if (actor.hp <= 0) {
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
      fuel: vehicle.fuel, cargo: vehicle.cargo,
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

  _sendHello(re) {
    const me = this.stats[this.peerId] || { k: 0, d: 0 };
    this._send({ t: "hello", name: this.name, k: me.k, d: me.d, re: !!re,
      pv: NET_PROTOCOL_VERSION, wv: NET_WORLD_VERSION });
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
      survival: SurvivalSys.networkState(),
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
    this.matchMode = state.mode === "tdm" || state.mode === "coop" ? state.mode : "ffa";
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
      SurvivalSys._ensurePlayer(m.from);
    }
    if (this.isHost) {
      const actor = this._ensureActor(m.from);
      delete actor.disconnectedAt;
      actor.lastInputAt = Date.now();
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
    if (this.isHost && this.matchMode === "tdm") this._assignTeams();
    // Neue Spieler kennen uns noch nicht → einmal antworten (re verhindert Ping-Pong)
    if (!m.re) this._sendHello(true);
    if (this.isHost) {
      this._sendCfg();
      this._sendFullSnapshot(m.from);
    }
    if (this.isHost && this.matchMode === "tdm") this._sendTeams();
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
    this.matchMode = m.mode === "tdm" || m.mode === "coop" ? m.mode : "ffa";
    this.worldSeed = m.seed >>> 0;
    if (this.matchMode !== "tdm") {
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
    if (!this.isHost || this.matchMode !== "tdm") return;
    this._assignTeams();
    const teams = {};
    for (const id in this.stats) teams[id] = this.stats[id].team;
    this._send({ t: "teams", teams });
  },

  _onTeams(m) {
    if (this.isHost || this.matchMode !== "tdm" || m.from !== this.hostId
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
    if (this.matchMode !== "tdm" || a === b) return false;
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
    UISys.killFeed(by ? this.nameOf(by) + "  ▸  " + this.nameOf(victim) + "  (" + wname + (m.head ? ", Kopfschuss" : "") + ")"
                      : this.nameOf(victim) + " ist verunglückt");
    UISys.updateHud();
  },

  _removePeer(id, announce) {
    const p = this.peers[id];
    if (p) { Game.scene.remove(p.group); Util.disposeGroup(p.group); delete this.peers[id]; }
    if (this.isHost) {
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
    const def = WEAPON_DEFS[m.wid] || WEAPON_DEFS.pistol;
    const o = new THREE.Vector3(m.o[0], m.o[1], m.o[2]);
    const d = new THREE.Vector3(m.d[0], m.d[1], m.d[2]).normalize();
    if (d.lengthSq() < .5) return;
    this._shotVisuals(m.from, m.wid, o, d);
    if (!Game.state.started) return;
    if (this._sameTeam(m.from, this.peerId)) return;

    // The host validates hits on authoritative bots, even while its own player is dead.
    if (this.isHost && this.matchMode === "coop") {
      const botHit = EnemySys.hitTest(o, d, def.range);
      if (botHit) {
        this._ray.set(o, d); this._ray.far = botHit.distance;
        const blockers = this._ray.intersectObjects(World.shootTargets, false);
        if (!blockers.length || blockers[0].distance >= botHit.distance) {
          EnemySys.applyHit(botHit, m.from, def.dmg * (botHit.head ? 2 : 1));
          this.botHit(m.from, botHit.head);
          return;
        }
      }
    }

    // Pause protects neither the player nor an occupied vehicle.
    if (Game.state.dead) return;
    const playerDistance = o.distanceTo(Game.camera.position);
    this._ray.set(o, d); this._ray.far = Math.min(def.range, playerDistance + 2);
    const worldHits = this._ray.intersectObjects(World.shootTargets, false);
    if (worldHits.length && worldHits[0].distance < playerDistance - .5) {
      const vehicle = worldHits[0].object.userData.vehicle;
      if (vehicle) {
        if (this.isHost) VehicleSys.applyDamage(vehicle.id, def.dmg, m.from);
        if (VehicleSys.driving !== vehicle) return;
      } else {
        const structure = worldHits[0].object.userData.structure;
        if (this.isHost && structure) SurvivalSys.damageStructure(structure, def.dmg);
        return;
      }
    }

    // 2) Trifft der Schuss den lokalen Spieler (Kapsel ≈ Box um Körper)?
    const eye = Game.camera.position;
    const toMe = eye.clone().sub(o);
    const tProj = toMe.dot(d);
    if (tProj < 0 || tProj > this._ray.far) return;
    const closest = o.clone().addScaledVector(d, tProj);
    const dxz = Math.hypot(closest.x - Player.pos.x, closest.z - Player.pos.z);
    const headHit = closest.y > Player.pos.y + 1.45 && dxz < .35;
    const bodyHit = dxz < .55 && closest.y > Player.pos.y - .2 && closest.y < Player.pos.y + 1.9;
    if (!headHit && !bodyHit) return;

    // Schrot: Anteil der Kugeln abschätzen, die den Körper treffen (Streuung vs. Distanz)
    let dmg = def.dmg * (headHit ? 2 : 1);
    if (def.pellets > 1) {
      const sp = Math.max(1e-3, tProj * def.spread);
      const n = Math.max(1, Math.round(def.pellets * Math.min(1, .4 / sp) * Math.min(1, .9 / sp)));
      dmg = def.dmg * n;
    }
    // Treffer bestätigen → Schütze bekommt Score/Hitmarker
    this._send({ t: "hi", to: m.from, dmg, head: headHit });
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
    const end = hit ? hit.point : o.clone().addScaledVector(d, 150);
    Effects.tracer(start, end, wid === "sniper" ? 0xaad4ff : 0xffd27a);
    if (hit) Effects.spawnBurst(hit.point, 0xcfc6b0, 4, 3);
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
    UISys.showHitmarker(!!m.head);
    AudioSys.hitmarker(false);
    UISys.updateHud();
  },

  /* ---------- Respawn (MP statt Game Over) ---------- */
  onLocalDeath() {
    const h = this._lastHitBy;
    this._lastHitBy = null;
    if (this.isHost) {
      this._finalizeKill(this.peerId, h ? h.id : null, h ? h.wid : null, !!(h && h.head));
      this._respawnTimer = 3;
    }
    UISys.toast(h ? "Erledigt von " + this.nameOf(h.id) + " – Respawn in 3 s …" : "Erledigt! Respawn in 3 s …");
  },

  respawn() {
    Player.hp = 100;
    Game.state.dead = false;
    SurvivalSys.onRespawn(this.peerId);
    this._placeFair();
    UISys.updateHud();
    this._sendSnapshot();
  },

  /* Faire Spawns: unter mehreren Kandidaten den mit dem größten Abstand
     zu lebenden Mitspielern wählen; Sichtkontakt kostet Punkte. */
  _placeFair() {
    if (this.matchMode === "tdm" && this._placeTeamSpawn()) return;
    const foes = Object.values(this.peers).filter(p => p.hp > 0).map(p => p.group.position);
    const H = World.HALF * .55;
    let best = null, bestScore = -Infinity;
    const eye = new THREE.Vector3(), feye = new THREE.Vector3();
    for (let i = 0; i < 14; i++) {
      const c = World.randomSpawnFar(Util.rand(-H, H), Util.rand(-H, H), 5);
      const y = World.heightAt(c.x, c.z);
      let minD = Infinity, seen = 0;
      eye.set(c.x, y + 1.6, c.z);
      for (const f of foes) {
        minD = Math.min(minD, Math.hypot(f.x - c.x, f.z - c.z));
        feye.set(f.x, f.y + 1.6, f.z);
        if (eye.distanceTo(feye) < 120 && !World.losBlocked(eye, feye)) seen++;
      }
      const score = foes.length ? Math.min(minD, 90) - seen * 45 : Math.random();   // allein: zufällig
      if (score > bestScore) { bestScore = score; best = { x: c.x, z: c.z, y }; }
    }
    Player.pos.set(best.x, best.y, best.z);
    // in Richtung Kartenmitte schauen
    Game.state.yaw = Math.atan2(best.x, best.z);
  },

  _placeTeamSpawn() {
    const me = this.stats[this.peerId];
    const map = World.MAPS[Game.state.mapId];
    const team = me && me.team;
    if (!team || !map || !map.teamSpawns) return false;
    const anchor = map.teamSpawns[team];
    if (!anchor) return false;
    const foes = Object.keys(this.peers)
      .filter(id => this.peers[id].hp > 0 && !this._sameTeam(this.peerId, id))
      .map(id => this.peers[id].group.position);
    const candidate = new THREE.Vector3();
    let best = null, bestScore = -Infinity;
    const eye = new THREE.Vector3(), foeEye = new THREE.Vector3();
    for (let i = 0; i < 80; i++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = Math.random() * 18;
      candidate.set(anchor.x + Math.cos(angle) * distance, 0, anchor.z + Math.sin(angle) * distance);
      if (Math.abs(candidate.x) > World.HALF - 8 || Math.abs(candidate.z) > World.HALF - 8) continue;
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
    if (!best) return false;
    Player.pos.set(best.x, best.y, best.z);
    Game.state.yaw = Math.atan2(-anchor.x, -anchor.z);
    return true;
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
    // Farbe pro PeerId (Hash) → jeder Mitspieler anders eingefärbt
    let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    const col = new THREE.Color().setHSL((h % 360) / 360, .55, .5);
    if (parts.root.userData.mats && parts.root.userData.mats[0]) parts.root.userData.mats[0].color.copy(col);

    Game.scene.add(parts.root);
    const p = { group: parts.root, parts, tx: 0, ty: 0, tz: 0, tyaw: 0, hp: 100, lastSeen: performance.now(),
                // Felder, die EnemySys.animate erwartet
                walkPhase: 0, moving: false, attackAnim: 0, flashTimer: 0, state: "alive", groundY: undefined };
    this._drawNametag(p, this.nameOf(id));
    return p;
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
      ctx.strokeText(label, 128, 32); ctx.fillText(label, 128, 32);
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
      .sort((a, b) => (this.matchMode === "tdm" ? (a.team === b.team ? 0 : a.team === "red" ? -1 : b.team === "red" ? 1 : 0) : 0)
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
    if (this.matchMode === "tdm") {
      row(["", "TEAM-DEATHMATCH", "ROT " + teamKills("red"), "BLAU " + teamKills("blue"), ""], "sbHead");
    }
    row(["#", "Spieler", "Kills", "Tode", "K/D"], "sbHead");
    this.standings().forEach((s, i) => row([String(i + 1),
      this.matchMode === "tdm" ? (s.team === "red" ? "ROT · " : "BLAU · ") + s.name : s.name, String(s.k), String(s.d),
      (s.k / Math.max(1, s.d)).toFixed(2)], s.id === this.peerId ? "sbMe" : ""));
    row(["", "Ping " + this.latency + " ms · Raum " + (this.code || "direkt"), "", "", ""], "sbFoot");
  },

  /* ---------- Status-Text (UI-Anbindung) ---------- */
  _setStatus(txt) {
    const el = document.getElementById("netStatus");
    if (el) el.textContent = txt;
    const reconnect = document.getElementById("btnReconnect");
    if (reconnect) reconnect.style.display = this.active && !this.isHost && !this.connected && this.code
      ? "inline-flex" : "none";
  },
};