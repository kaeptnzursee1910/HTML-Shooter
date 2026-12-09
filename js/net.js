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
     ping/pong     Latenzmessung
     bye           Verbindung senden */

const NET_BROKERS = [
  "wss://broker.hivemq.com:8884/mqtt",
  "wss://broker.emqx.io:8084/mqtt",
];

const NetSys = {
  active: false,          // MP-Sitzung läuft
  isHost: false,
  code: null,             // vierstelliger Raumcode
  peerId: null,           // zufällige Client-Kennung
  connected: false,
  latency: 0,

  _ws: null, _brokerIdx: 0, _pktId: 1,
  _pc: null, _dc: null, _guests: [],       // Host: eine DC pro Gast
  _pendingIce: [],                          // ICE-Kandidaten vor DC-Open puffern
  _stateTimer: 0, _pingTimer: 0, _respawnTimer: 0,
  peers: {},                                 // id -> {group, parts, tx,tz,tyaw, hp, lastSeen}
  _ray: null,

  init() {
    this.peerId = Math.random().toString(36).slice(2, 8);
    this._ray = new THREE.Raycaster();
  },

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
    return { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };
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
      default: this._onGameMsg(m, m.from); return;
    }

    if (this.isHost && m.t === "join" && !this._guests.find(g => g.id === m.from)) {
      this._createPeerConnection(m.from);
      const dc = this._pc.createDataChannel("game", { ordered: true });
      this._wireDataChannel(dc, m.from);
      this._pc.createOffer().then(offer => {
        this._pc.setLocalDescription(offer);
        this._publish({ t: "offer", to: m.from, from: this.peerId, sdp: offer.sdp });
      }).catch(() => {});
    } else if (!this.isHost && m.t === "offer" && m.to === this.peerId) {
      this._createPeerConnection(m.from);
      this._pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: m.sdp }))
        .then(() => this._pc.createAnswer())
        .then(ans => {
          this._pc.setLocalDescription(ans);
          this._publish({ t: "answer", to: m.from, from: this.peerId, sdp: ans.sdp });
        }).catch(() => {});
      this._drainIce();
    } else if (m.t === "answer" && m.to === this.peerId) {
      this._pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: m.sdp })).catch(() => {});
      this._drainIce();
    } else if (m.t === "ice" && (!m.to || m.to === this.peerId)) {
      if (this._pc && this._pc.remoteDescription) {
        this._pc.addIceCandidate(new RTCIceCandidate(m.cand)).catch(() => {});
      } else {
        this._pendingIce.push(m.cand);
      }
    }
  },

  _drainIce() {
    for (const c of this._pendingIce) {
      if (this._pc && this._pc.remoteDescription) this._pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    }
    this._pendingIce = [];
  },

  _createPeerConnection(peerKey) {
    this._pc = new RTCPeerConnection(this._rtcConfig());
    this._pcKey = peerKey;
    this._pc.onicecandidate = (ev) => {
      if (ev.candidate) this._publish({ t: "ice", to: this._pcKey, from: this.peerId, cand: ev.candidate });
    };
    if (!this.isHost) {
      this._pc.ondatachannel = (ev) => this._wireDataChannel(ev.channel, peerKey);
    }
  },

  _wireDataChannel(dc, guestId) {
    dc.onopen = () => {
      this.connected = true;
      if (this.isHost) this._guests.push({ id: guestId, dc });
      this._setStatus(this.isHost ? "Verbunden – Spiel läuft!" : "Mit Host verbunden – Spiel läuft!");
      this.startSession();
    };
    dc.onclose = () => {
      this.connected = false;
      if (this.isHost) this._guests = this._guests.filter(g => g.id !== guestId);
      this._setStatus("Verbindung getrennt.");
    };
    if (!this.isHost) this._dc = dc;
    dc.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!m || m.from === this.peerId) return;
      // Host leitet Nachrichten an alle anderen Gäste weiter (Star-Topologie)
      if (this.isHost) {
        for (const g of this._guests) {
          if (g.id !== guestId && g.dc.readyState === "open") g.dc.send(ev.data);
        }
      }
      this._onGameMsg(m, guestId);
    };
  },

  _send(obj) {
    obj.from = this.peerId;
    const s = JSON.stringify(obj);
    if (this.isHost) {
      for (const g of this._guests) if (g.dc.readyState === "open") g.dc.send(s);
    } else if (this._dc && this._dc.readyState === "open") {
      this._dc.send(s);
    }
  },

  /* ================= Spieldaten ================= */

  startSession() {
    this.active = true;
    Game.state.mode = "mp";
    Game.state.started = true;
    Game.state.dead = false;
    EnemySys.reset();                       // keine KI-Gegner im MP-Modus
    Player.reset();
    UISys.showScreen(null);
    UISys.toast(this.isHost ? "MP-Sitzung gestartet (Host)" : "MP-Sitzung verbunden");
    // Pointer-Lock versuchen; falls der Browser ohne Geste ablehnt, lockt ein
    // Klick ins Bild nach (Handler in main.js)
    if (typeof Main !== "undefined") Main.lockPointer();
  },

  endSession() {
    this.active = false;
    Game.state.mode = "single";
    for (const id in this.peers) { Game.scene.remove(this.peers[id].group); Util.disposeGroup(this.peers[id].group); }
    this.peers = {};
    try { if (this._dc) this._dc.close(); } catch (e) {}
    try { if (this._pc) this._pc.close(); } catch (e) {}
    this._ws && this._ws.close();
    this.connected = false; this.isHost = false; this.code = null;
  },

  /* ---------- Zustand senden (15 Hz, aus Main.frame) ---------- */
  update(dt) {
    if (!this.active || !this.connected) return;

    this._stateTimer -= dt;
    if (this._stateTimer <= 0) {
      this._stateTimer = 1 / 15;
      this._send({
        t: "st",
        x: +Player.pos.x.toFixed(2), y: +Player.pos.y.toFixed(2), z: +Player.pos.z.toFixed(2),
        yaw: +Game.state.yaw.toFixed(3), pitch: +Game.state.pitch.toFixed(3),
        hp: Player.hp, w: WeaponSys.current,
      });
    }

    this._pingTimer -= dt;
    if (this._pingTimer <= 0) {
      this._pingTimer = 2;
      this._send({ t: "ping", ts: Date.now() });
    }

    // Avatare interpolieren + veraltete Peers entfernen
    const now = performance.now();
    for (const id in this.peers) {
      const p = this.peers[id];
      if (now - p.lastSeen > 10000) { Game.scene.remove(p.group); Util.disposeGroup(p.group); delete this.peers[id]; continue; }
      const k = Math.min(1, dt * 10);
      p.group.position.x += (p.tx - p.group.position.x) * k;
      p.group.position.z += (p.tz - p.group.position.z) * k;
      p.group.position.y += (p.ty - p.group.position.y) * k;
      let dy = p.tyaw - p.group.rotation.y;
      while (dy > Math.PI) dy -= 2 * Math.PI;
      while (dy < -Math.PI) dy += 2 * Math.PI;
      p.group.rotation.y += dy * k;
    }

    // Respawn im MP-Modus (statt Game Over)
    if (this._respawnTimer > 0) {
      this._respawnTimer -= dt;
      if (this._respawnTimer <= 0) this.respawn();
    }
  },

  /* ---------- Schuss melden (wird von WeaponSys.fire aufgerufen) ---------- */
  notifyShot(wid, origin, dir) {
    if (!this.active || !this.connected) return;
    this._send({
      t: "sh", wid,
      o: [+origin.x.toFixed(2), +origin.y.toFixed(2), +origin.z.toFixed(2)],
      d: [+dir.x.toFixed(4), +dir.y.toFixed(4), +dir.z.toFixed(4)],
    });
  },

  _onGameMsg(m, fromId) {
    switch (m.t) {
      case "st": this._onState(m, fromId); break;
      case "sh": this._onRemoteShot(m); break;
      case "hi": this._onHitConfirm(m); break;
      case "ping": this._send({ t: "pong", to: m.from, ts: m.ts }); break;
      case "pong": if (m.to === this.peerId) this.latency = Date.now() - m.ts; break;
    }
  },

  _onState(m, fromId) {
    let p = this.peers[fromId];
    if (!p) p = this.peers[fromId] = this._addAvatar(fromId);
    p.tx = m.x; p.ty = m.y; p.tz = m.z; p.tyaw = m.yaw;
    p.hp = m.hp; p.lastSeen = performance.now();
  },

  /* Fernschuss: Empfänger validiert per Hitscan (Welt + eigener Körper).
     Nur wenn nichts dazwischenkommt und der Schütze trifft, entsteht Schaden. */
  _onRemoteShot(m) {
    if (!Game.state.playing || Game.state.dead) return;
    const def = WEAPON_DEFS[m.wid] || WEAPON_DEFS.pistol;
    const o = new THREE.Vector3(m.o[0], m.o[1], m.o[2]);
    const d = new THREE.Vector3(m.d[0], m.d[1], m.d[2]).normalize();

    // 1) Welt-Geometrie: blockt etwas den Weg zum Spieler?
    this._ray.set(o, d); this._ray.far = o.distanceTo(Game.camera.position) + 2;
    const worldHits = this._ray.intersectObjects(World.shootTargets, false);
    if (worldHits.length && worldHits[0].distance < o.distanceTo(Game.camera.position) - .5) return;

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

    // Treffer bestätigen → Schütze bekommt Score/Hitmarker
    this._send({ t: "hi", to: m.from, dmg: def.dmg * (headHit ? 2 : 1), head: headHit });
    Player.damage(def.dmg * (headHit ? 2 : 1), o);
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
    this._respawnTimer = 3;
    UISys.toast("Erledigt! Respawn in 3 s …");
  },

  respawn() {
    Player.hp = 100;
    Game.state.dead = false;
    const sp = World.randomSpawnFar(Player.pos.x, Player.pos.z, 25);
    Player.pos.set(sp.x, World.heightAt(sp.x, sp.z), sp.z);
    UISys.updateHud();
  },

  /* ---------- Avatare (Gegnermodell recoloriert + Nametag) ---------- */
  _addAvatar(id) {
    const parts = EnemySys.buildModel("soldier");
    // Farbe pro PeerId (Hash) → jeder Mitspieler anders eingefärbt
    let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    const col = new THREE.Color().setHSL((h % 360) / 360, .55, .5);
    if (parts.root.userData.mats && parts.root.userData.mats[0]) parts.root.userData.mats[0].color.copy(col);

    // Nametag als Sprite über dem Kopf
    try {
      const cv = document.createElement("canvas"); cv.width = 256; cv.height = 64;
      const ctx = cv.getContext("2d");
      if (ctx) {
        ctx.font = "bold 34px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffe9c9"; ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 5;
        ctx.strokeText(id.toUpperCase(), 128, 32); ctx.fillText(id.toUpperCase(), 128, 32);
        const tex = new THREE.CanvasTexture(cv);
        const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
        spr.scale.set(1.6, .4, 1); spr.position.y = 2.25;
        parts.root.add(spr);
      }
    } catch (e) { /* Nametag optional */ }

    Game.scene.add(parts.root);
    return { group: parts.root, parts, tx: 0, ty: 0, tz: 0, tyaw: 0, hp: 100, lastSeen: performance.now() };
  },

  /* ---------- Status-Text (UI-Anbindung) ---------- */
  _setStatus(txt) {
    const el = document.getElementById("netStatus");
    if (el) el.textContent = txt;
  },
};