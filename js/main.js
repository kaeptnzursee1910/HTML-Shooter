"use strict";

const touchOn = () => typeof TouchSys !== "undefined" && TouchSys.enabled;

/* Main: Szene/Renderer/Lichter erstellen, Eingaben verarbeiten,
   Spielzustandsmaschine (Start/Pause/Game-Over) und Hauptschleife. */

const Main = {
  mouseDown: false, lastScope: null, _minimapTimer: 0, _lastSecond: -1,
  _shakeTmp: new THREE.Vector3(), _settingsReturn: "overlayStart",

  start() {
    // --- Szene, Kamera, Renderer ---
    Game.scene = new THREE.Scene();
    Game.scene.background = new THREE.Color(0x9db9d6);
    Game.scene.fog = new THREE.Fog(0x9db9d6, 70, 250);   // gleiche Farbe wie Himmel, weitere Sicht für Bergkamm

    Game.camera = new THREE.PerspectiveCamera(Game.settings.fov, innerWidth / innerHeight, .08, 400);
    Game.camera.rotation.order = "YXZ";
    // Kamera muss Teil der Szene sein, sonst wird das Viewmodel (Kind der
    // Kamera) nie gerendert – wie bei regulären Ego-Shootern sichtbar.
    Game.scene.add(Game.camera);

    Game.renderer = new THREE.WebGLRenderer({ antialias: true });
    Game.renderer.setSize(innerWidth, innerHeight);
    Game.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    Game.renderer.shadowMap.enabled = true;
    Game.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Filmischer Look: ACES-Tone-Mapping + sRGB-Ausgabe (Materialfarben werden
    // in world.js accordingly in den linearen Raum umgerechnet)
    if (THREE.ACESFilmicToneMapping !== undefined) {
      Game.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      Game.renderer.toneMappingExposure = .95;
    }
    if (THREE.sRGBEncoding !== undefined) Game.renderer.outputEncoding = THREE.sRGBEncoding;
    document.body.appendChild(Game.renderer.domElement);

    // --- Licht (Tag) ---
    const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x3a4235, .62);
    Game.scene.add(hemi);
    Game.hemi = hemi;
    const sun = new THREE.DirectionalLight(0xfff2d9, 2.1);
    sun.position.copy(World.SUN_DIR).multiplyScalar(120);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    // Engerer Schattenausschnitt um den Spieler → deutlich schärfere Schatten
    sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 1; sc.far = 300;
    sun.shadow.bias = -.0003;
    sun.shadow.normalBias = .03;
    Game.scene.add(sun);
    Game.sun = sun;
    // Schattenkamera folgt dem Spieler (Target muss in der Szene sein)
    Game.scene.add(sun.target);

    // --- Systeme ---
    World.build(Game.scene);
    Effects.init(Game.scene);
    WeaponSys.init(Game.camera, Game.scene);
    EnemySys.init(Game.scene);
    Player.init();
    VehicleSys.init(Game.scene);
    UISys.init();
    MapUI.init();
    ChatSys.init();
    if (typeof DeviceSys !== "undefined") DeviceSys.init();
    SurvivalSys.init(Game.scene);
    SurvivalSys.reset();

    if (typeof TouchSys !== "undefined") TouchSys.init();
    this.bindInput();
    UISys.showScreen("overlayStart");

    Game.clock = new THREE.Clock();
    const loop = () => {
      requestAnimationFrame(loop);
      this.frame();
    };
    loop();
  },

  /* ---------- Eingaben ---------- */
  bindInput() {
    /* Fenster verlassen: keyup kommt nicht mehr an, also alles loslassen */
    window.addEventListener("blur", () => {
      for (const code in Game.keys) Game.keys[code] = false;
      this.mouseDown = false;
      if (typeof NetSys !== "undefined") NetSys.showScoreboard(false);
    });
    document.addEventListener("keydown", e => {
      const field = e.target && e.target.tagName;          // Tippen in Feldern steuert nicht das Spiel
      if (field === "INPUT" || field === "TEXTAREA" || field === "SELECT") return;
      Game.keys[e.code] = true;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat && Player.prone) Player.riseRequest = true;     // kurzes Antippen zählt auch bei wenigen Bildern je Sekunde
      }
      // Rangliste im Multiplayer (gedrückt halten)
      if (e.code === "Tab" && typeof NetSys !== "undefined" && NetSys.active) { e.preventDefault(); NetSys.showScoreboard(true); }
      if (e.code === "KeyI" && !e.repeat && InvUI.open) { InvUI.close(); return; }
      if (MapUI.open) { if (!e.repeat && (e.code === "KeyM" || e.code === "Escape")) MapUI.close(e.code === "Escape");
        if (e.code === "Escape") UISys.showScreen("overlayPause");       // sonst wirkt das Spiel eingefroren
        return; }
      if (e.code === "KeyM" && !e.repeat && Game.state.playing && !RoundSys.buyOpen && MapUI.show()) return;
      if (e.code === "KeyB" && !e.repeat && RoundSys.buyOpen) { RoundSys.closeBuy(); return; }
      if (RoundSys.buyKey(e.code)) return;
      if (Game.state.playing && !e.repeat) {
        if (ChatSys.key(e.code)) return;
        if (e.code === "Enter" && ChatSys.show(e.shiftKey)) { e.preventDefault(); return; }
        if (e.code === "Comma" && ChatSys.showRadio()) return;
      }
      if (e.code === "Space" && !e.repeat && RoundSys.cycleSpectate()) return;
      if (!Game.state.playing) return;
      if (RoundSys.enabled() && !e.repeat) {
        if (e.code === "KeyB") { RoundSys.openBuy(); return; }
        if (e.code === "KeyG") { RoundSys.throwKey(); return; }
        if (e.code === "KeyV") { RoundSys.request({ a: "drop" }); return; }
        const nade = { Digit6: "he", Digit7: "flash", Digit8: "smoke" }[e.code];
        if (nade) { RoundSys.throwKey(nade); return; }
      }
      if (e.code === "KeyI" && !e.repeat && InvUI.show()) return;
      if (e.code === "KeyZ" && !e.repeat && SurvivalSys.enabled()) { SurvivalSys.requestAction("build:" + InvUI.lastBuild); return; }
      if (e.code === "KeyE" && !e.repeat && typeof VehicleSys !== "undefined") VehicleSys.toggle();
      if (!e.repeat) {
        if (e.code === "KeyF") SurvivalSys.requestAction("loot");
        if (e.code === "KeyG") SurvivalSys.requestAction("eat");
        if (e.code === "Period" && !e.repeat) SurvivalSys.quickThrow();
        if (e.code === "KeyT") SurvivalSys.requestAction("drink");
        if (e.code === "KeyC") SurvivalSys.requestAction("bandage");
        if (e.code === "KeyH") SurvivalSys.requestAction(VehicleSys.driving ? "horn" : "medkit");
        if (e.code === "KeyV") SurvivalSys.requestAction("filter");
        if (e.code === "KeyB") SurvivalSys.requestAction("build");
        if (e.code === "KeyO") SurvivalSys.requestAction(
          SurvivalSys._nearestStructure(Player.pos, "storage") ? "storageStore" : "vehicleStore");
        if (e.code === "KeyP") SurvivalSys.requestAction(
          SurvivalSys._nearestStructure(Player.pos, "storage") ? "storageTake" : "vehicleTake");
        if (e.code === "KeyU") SurvivalSys.requestAction("vehicleRefuel");
        if (e.code === "KeyY") {
          const car = SurvivalSys._nearVehicle(Player.pos);
          SurvivalSys.requestAction((!car || car.hp >= car.maxHp) && (SurvivalSys.damagedNear(Player.pos) || SurvivalSys.reinforceNear(Player.pos)) ? "repair" : "vehicleRepair");
        }
        if (e.code === "KeyJ") SurvivalSys.requestAction("quest");
        if (e.code === "KeyN") SurvivalSys.requestAction("buildStorage");
        if (e.code === "KeyL") SurvivalSys.requestAction("buildGate");
        if (e.code === "KeyK" && SurvivalSys._nearestStructure(Player.pos, "gate")) {
          SurvivalSys.requestAction("toggleGate");
        }
      }
      const def = WeaponSys.def();
      switch (e.code) {
        case "Digit0": if (!e.repeat) WeaponSys.toggleTorch(); break;
        case "KeyR": WeaponSys.startReload(); break;
        case "Digit1": this.switchByIndex(0); break;
        case "Digit2": this.switchByIndex(1); break;
        case "Digit3": this.switchByIndex(2); break;
        case "Digit4": this.switchByIndex(3); break;
        case "Digit5": this.switchByIndex(4); break;
        case "Digit6": this.switchByIndex(5); break;      // im Einsatz sind 6–8 die Granaten
        case "Digit7": this.switchByIndex(6); break;
        case "Digit8": this.switchByIndex(7); break;
        case "KeyQ": WeaponSys.cycle(-1); break;
      }
    });
    document.addEventListener("keyup", e => {
      Game.keys[e.code] = false;
      if (e.code === "Tab" && typeof NetSys !== "undefined") NetSys.showScoreboard(false);
    });

    document.addEventListener("mousemove", e => {
      if (!Game.state.playing || document.pointerLockElement !== Game.renderer.domElement) return;
      const s = .0022 * Game.settings.sens * (WeaponSys.aiming ? .7 : 1);
      Game.state.yaw -= e.movementX * s;
      Game.state.pitch = Util.clamp(Game.state.pitch - e.movementY * s, -1.5, 1.5);
      WeaponSys.pulled(e.movementY * s);
    });

    document.addEventListener("mousedown", e => {
      if (touchOn()) return;                       // Touch hat eigene Tasten
      if (e.button === 1 && !e.repeat && SurvivalSys.enabled() && Game.state.playing && !InvUI.open && !MapUI.open) { e.preventDefault(); SurvivalSys.quickThrow(); }
      if (e.button === 0) {
        if (RoundSys.cycleSpectate()) return;             // tot: Zuschauer-Wechsel
        this.mouseDown = true;
        // Halbschockler: ein Schuss pro Klick
        if (Game.state.playing && !WeaponSys.def().auto) WeaponSys.fire();
      } else if (e.button === 2) {
        e.preventDefault();
        if (Game.state.playing && WeaponSys.canZoom()) {
          WeaponSys.zooming = true;
        }
      }
    });
    document.addEventListener("mouseup", e => {
      if (touchOn()) return;
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) WeaponSys.zooming = false;
    });
    document.addEventListener("contextmenu", e => e.preventDefault());

    document.addEventListener("wheel", e => {
      if (!Game.state.playing) return;
      WeaponSys.cycle(e.deltaY > 0 ? 1 : -1);
    }, { passive: true });

    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === Game.renderer.domElement;
      const alive = !Game.state.dead || RoundSys.enabled();    // Einsatz: auch Zuschauer pausieren
      if (locked && alive) {
        Game.state.playing = true;
        this.mouseDown = false;
        UISys.showScreen(null);
      } else if (!locked && alive && Game.state.started && !(typeof MatchSys !== "undefined" && MatchSys.holdsScreen())
                 && !NetSys._hostLost) {                          // Verbindungsabbruch zeigt sein eigenes Menü
        if (InvUI.open || MapUI.open || RoundSys.buyOpen) { Game.state.playing = false; this.mouseDown = false; return; }   // Inventar statt Pausenmenü
        Game.state.playing = false;
        this.mouseDown = false;
        WeaponSys.zooming = false;
        WeaponSys._setDot(false);
        UISys.setScope(false);
        UISys.showScreen("overlayPause");
      }
    });

    // Menüs
    const menuBtn = document.getElementById("btnMenuPause");
    if (menuBtn) menuBtn.addEventListener("click", () => {
      if (NetSys.active) NetSys.endSession();
      Game.state.started = false; Game.state.playing = false;
      UISys.showScreen("overlayStart");
    });
    const soloBtn = document.getElementById("btnSoloRounds");
    if (soloBtn) soloBtn.addEventListener("click", () => {
      const val = (id, d) => { const e = document.getElementById(id); return e && e.value !== "" ? +e.value : d; };
      const map = document.getElementById("soloMap");
      RoundSys.startSolo({ size: val("soloSize", 3), skill: val("soloSkill", 1), win: val("soloWin", 8), map: map ? map.value : "rounds_depot" });
    });
    const soloMapSel = document.getElementById("soloMap");
    if (soloMapSel && soloBtn) soloMapSel.addEventListener("change", () => {     // Arenen haben keine Zielorte
      soloBtn.disabled = !(World.MAPS[soloMapSel.value] || {}).bombSites;
      soloBtn.title = soloBtn.disabled ? "Einsatz braucht eine Karte mit Zielorten" : "";
    });
    const dmBtn = document.getElementById("btnSoloDm");
    if (dmBtn) dmBtn.addEventListener("click", () => {
      const val = (id, d) => { const e = document.getElementById(id); return e && e.value !== "" ? +e.value : d; };
      const map = document.getElementById("soloMap");
      RoundSys.startDm({ dmSize: val("soloSize", 3), skill: val("soloSkill", 1), map: map ? map.value : "rounds_depot" });
    });
    const botSel = document.getElementById("mCfgBots");
    if (botSel) botSel.addEventListener("change", () => { RoundSys.cfg.dmSize = +botSel.value || 0; });
    const buyClose = document.getElementById("btnBuyClose");
    if (buyClose) buyClose.addEventListener("click", () => RoundSys.closeBuy());
    for (const id of ["mCfgWin", "mCfgSize", "mCfgSkill"]) {
      const e = document.getElementById(id);
      if (e) e.addEventListener("change", () => { if (NetSys.isHost) RoundSys.cfg[{ mCfgWin: "win", mCfgSize: "size", mCfgSkill: "skill" }[id]] = +e.value; });
    }
    const invClose = document.getElementById("btnInvClose");
    if (invClose) invClose.addEventListener("click", () => InvUI.close());
    // Multiplayer-Menü (P2P über vierstelligen Code)
    document.getElementById("btnMulti").addEventListener("click", () => {
      NetSys.init();
      UISys.showScreen("overlayNet");
    });
    document.getElementById("btnHostCreate").addEventListener("click", () => {
      NetSys.init();
      const cd = document.getElementById("codeDisplay");
      if (cd) cd.textContent = "…";
      NetSys.host(code => { if (cd) cd.textContent = code; });
    });
    document.getElementById("btnJoin").addEventListener("click", () => {
      NetSys.init();
      NetSys.join(document.getElementById("codeInput").value);
    });
    document.getElementById("btnReconnect").addEventListener("click", () => NetSys.reconnect());
    // Direktverbindung ohne Broker (manuelles WebRTC-Signaling per Copy & Paste)
    document.getElementById("btnManualHost").addEventListener("click", () => NetSys.manualHost());
    document.getElementById("btnManualAccept").addEventListener("click", () => NetSys.manualAccept());

    // Verbindungsweg + optionaler TURN-Zugang (bleibt nur in diesem Browser gespeichert)
    const modeSel = document.getElementById("netMode"), tu = document.getElementById("turnUser"), tp = document.getElementById("turnPass");
    if (modeSel) {
      modeSel.value = NetSys.getMode();
      const k = NetSys.getTurnKey(); if (k) { tu.value = k.user; tp.value = k.pass; }
      modeSel.addEventListener("change", () => NetSys.setMode(modeSel.value));
      document.getElementById("btnTurnSave").addEventListener("click", () => {
        NetSys.setTurnKey(tu.value.trim(), tp.value.trim());
        NetSys._setStatus(tu.value.trim() && tp.value.trim() ? "TURN-Zugang gespeichert." : "TURN-Zugang entfernt.");
      });
    }

    document.getElementById("btnNetLogCopy").addEventListener("click", () => {
      const t = NetSys._log.join("\n");
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(() => NetSys._setStatus("Protokoll kopiert."), () => {});
      else { const el = document.getElementById("netLog"); if (el) { el.select(); document.execCommand && document.execCommand("copy"); } }
    });
    /* Nur die Kartenwahl zeigen, die zum Modus gehört (frei für alle: die Karte aus dem Startmenü) */
    const modeSelect = document.getElementById("matchMode");
    const showMapRow = () => {
      for (const [mode, row] of [["coop", "coopMapRow"], ["rounds", "roundMapRow"], ["tdm", "tdmMapRow"]])
        document.getElementById(row).style.display = modeSelect.value === mode ? "" : "none";
    };
    modeSelect.addEventListener("change", showMapRow);
    showMapRow();
    document.getElementById("btnNetBack").addEventListener("click", () => {
      if (NetSys.active && !NetSys.isHost && !NetSys.connected) {       // verlorene Sitzung aufgeben
        Game.state.started = false;
        NetSys.endSession();
      }
      UISys.showScreen("overlayStart");
    });

    // Warteraum / Rundenende
    const cfgChange = () => MatchSys.setCfg({
      frag: +document.getElementById("mCfgFrag").value,
      mins: +document.getElementById("mCfgMins").value });
    for (const id of ["mCfgFrag", "mCfgMins"]) document.getElementById(id).addEventListener("change", cfgChange);
    document.getElementById("btnMatchStart").addEventListener("click", () => MatchSys.startRound());
    document.getElementById("btnMatchAgain").addEventListener("click", () => MatchSys.startRound());
    document.getElementById("btnMatchLobby").addEventListener("click", () => MatchSys.backToLobby());
    document.getElementById("btnLobbyLeave").addEventListener("click", () => MatchSys.leave());
    document.getElementById("btnMatchLeave").addEventListener("click", () => MatchSys.leave());

    // Klick ins Bild → Pointer-Lock (z. B. direkt nach MP-Verbindung, wenn
    // kein Overlay mehr sichtbar ist)
    document.addEventListener("click", () => {
      if (!Game.state.started || Game.state.playing || Game.state.dead || InvUI.open || MapUI.open || RoundSys.buyOpen) return;   // Klicks im Inventar fangen die Maus nicht ein
      for (const id of ["overlayStart", "overlayPause", "overlayGameOver", "overlaySettings", "overlayNet", "overlayLobby", "overlayMatch"]) {
        const el = document.getElementById(id);
        if (el && el.style.display === "flex") return;
      }
      this.lockPointer();
    });

    // Wer schon eine Open-World-Basis hat, hostet Koop weiter dort, bis er die Insel wählt
    try {
      const coop = document.getElementById("coopMap");
      if (localStorage.getItem("htmlshooter_seed_openworld") && !localStorage.getItem("htmlshooter_seed_island") && coop) coop.value = "openworld";
    } catch (e) { /* storage may be unavailable */ }

    // Spielfeld-Auswahl (Startmenü): Map sofort laden + Spawn zurücksetzen
    for (const id of Object.keys(World.MAPS)) {
      const btn = document.getElementById("btnMap_" + id);
      if (!btn) continue;
      btn.addEventListener("click", () => {
        const note = document.getElementById("loading");
        if (!World.MAPS[id].tiles || !note) { this.selectMap(id); return; }
        note.style.display = "flex";                       // erst zeichnen lassen, dann blockierend bauen
        setTimeout(() => { try { this.selectMap(id); } finally { note.style.display = "none"; } }, 60);
      });
    }

    document.getElementById("btnStart").addEventListener("click", () => this.startGame());
    document.getElementById("btnResume").addEventListener("click", () => this.lockPointer());
    document.getElementById("btnRestart").addEventListener("click", () => this.startGame());
    document.getElementById("btnRestartPause").addEventListener("click", () => {
      if (NetSys.active && NetSys.code) return;            // im Netzwerk gibt es keinen Alleingang-Neustart
      if (RoundSys.enabled() && !NetSys.code) RoundSys.startSolo();
      else if (RoundSys.dm() && !NetSys.code) RoundSys.startDm();
      else this.startGame();
    });
    const wipe = document.getElementById("btnNewWorld");
    if (wipe) wipe.addEventListener("click", () => {
      if (!SurvivalSys.enabled() || (NetSys.active && NetSys.code)) return;
      if (wipe.textContent !== "Wirklich? Alles geht verloren") { wipe.textContent = "Wirklich? Alles geht verloren"; return; }
      wipe.textContent = "Welt neu beginnen";
      SurvivalSys.wipeSave();
      this.startGame();
    });
    document.getElementById("btnSettingsStart").addEventListener("click", () => {
      this._settingsReturn = "overlayStart";
      UISys.showScreen("overlaySettings");
    });
    document.getElementById("btnSettingsPause").addEventListener("click", () => {
      this._settingsReturn = "overlayPause";
      UISys.showScreen("overlaySettings");
    });
    document.getElementById("btnSettingsBack").addEventListener("click", () => {
      UISys.showScreen(this._settingsReturn);
    });

    window.addEventListener("resize", () => {
      Game.camera.aspect = innerWidth / innerHeight;
      Game.camera.updateProjectionMatrix();
      Game.renderer.setSize(innerWidth, innerHeight);
    });
  },

  soloPaused() {
    return NetSys.active && NetSys.isHost && !NetSys.code
      && (UISys.screen === "overlayPause" || UISys.screen === "overlaySettings");
  },

  /* Spielfeld wechseln: Welt neu aufbauen, Systeme zurücksetzen */
  selectMap(id, seed) {
    if (!World.MAPS[id]) return;
    if (!/^(tdm|rounds)_/.test(id)) this._homeMap = id;   // Modus-Arenen merken wir uns nicht
    let mapSeed = Number.isInteger(seed) ? seed >>> 0 : null;
    if (mapSeed === null && World.isSurvivalMap(id)) {
      try {
        const savedSeed = Number(localStorage.getItem("htmlshooter_seed_" + id));
        if (Number.isInteger(savedSeed) && savedSeed > 0) mapSeed = savedSeed >>> 0;
      } catch (e) { /* storage may be unavailable */ }
    }
    if (mapSeed === null) mapSeed = World.newSeed();
    // Nur Welten dieses Browsers merken: nicht die eines Hosts und keine Deathmatch-Wegwerfwelt
    const own = !NetSys.active || (NetSys.isHost && NetSys.matchMode === "coop");
    if (own && World.isSurvivalMap(id)) {
      try { localStorage.setItem("htmlshooter_seed_" + id, String(mapSeed)); }
      catch (e) { /* storage may be unavailable */ }
    }
    World.generationSeed = mapSeed;
    World.withSeed(mapSeed, () => {
      Game.state.mapId = id;
      World.loadMap(Game.scene, id, mapSeed);
      for (const mid of Object.keys(World.MAPS)) {
        const b = document.getElementById("btnMap_" + mid);
        if (b && b.classList) b.classList.toggle("active", mid === id);
      }
      Player.reset();
      EnemySys.reset();
      Effects.reset();
      if (typeof VehicleSys !== "undefined") VehicleSys.loadMap();
      SurvivalSys.reset();
      WeaponSys.placePickups();     // Pickups der neuen Karte verteilen
    });
    if (NetSys.active) NetSys.afterLoad();
  },

  switchByIndex(i) {
    const order = WeaponSys.survival() || RoundSys.enabled() ? WeaponSys.ownedList() : ["pistol", "smg", "rifle", "shotgun", "sniper", "magnum", "dmr", "lmg"];
    if (WeaponSys.owned[order[i]]) WeaponSys.switchTo(order[i]);
  },

  lockPointer() {
    if (touchOn()) { TouchSys.engage(); return; }      // Touch: kein Pointer-Lock
    const p = Game.renderer.domElement.requestPointerLock();
    if (p && p.catch) p.catch(() => {});   // z. B. Browser-Sperre direkt nach Esc
  },

  /* ---------- Spielzustand ---------- */
  startGame() {
    if (NetSys.active) NetSys.endSession();          // Einzelspiel beendet eine laufende Sitzung
    AudioSys.init();
    AudioSys.setVolume(Game.settings.volume);
    AudioSys.ambientStart();

    Game.state.started = true;
    Game.state.dead = false;
    Game.state.score = 0;
    Game.state.kills = 0;
    Game.state.elapsed = 0;
    this._lastSecond = -1;

    if (typeof VehicleSys !== "undefined") VehicleSys.exit(true);
    Player.reset();
    WeaponSys.reset();
    SurvivalSys.reset();
    if (Game.state.mode !== "mp") EnemySys.reset();
    Effects.reset();
    UISys.updateHud();
    this.lockPointer();
  },

  gameOver() {
    if (typeof VehicleSys !== "undefined") VehicleSys.exit(true);   // Sitz bzw. Steuer freigeben
    // MP-Modus: kein Game Over, sondern Respawn nach 3 s
    if (Game.state.mode === "mp" && typeof NetSys !== "undefined" && NetSys.active) {
      Game.state.dead = true;
      NetSys.onLocalDeath();
      return;
    }
    Game.state.dead = true;
    Game.state.playing = false;
    const survived = SurvivalSys.enabled() ? SurvivalSys.survivedText(SurvivalSys.localState()) : "";
    SurvivalSys.onDeath(SurvivalSys._localId(), Player.pos);
    if (InvUI.open) InvUI.close();
    MapUI.close(true);
    document.exitPointerLock();
    const isNew = UISys.submitScore(Game.state.score);
    UISys.el.finalStats.innerHTML = survived
      ? "Überlebt: <b>" + survived + "</b> &nbsp;·&nbsp; Abschüsse: <b>" + Game.state.kills + "</b><br>Dein Beutesack liegt dort, wo du gefallen bist."
      : "Punkte: <b>" + Game.state.score + "</b> &nbsp;·&nbsp; Abschüsse: <b>" + Game.state.kills + "</b> &nbsp;·&nbsp; Zeit: <b>" +
        document.getElementById("timeValue").textContent + "</b>";
    UISys.el.newRecord.style.display = isNew ? "block" : "none";
    if (isNew) UISys.el.bestScore.textContent = "Bestleistung: " + Game.state.score;
    UISys.showScreen("overlayGameOver");
  },

  /* ---------- Ein Frame ---------- */
  frame() {
    const dt = Math.min(Game.clock.getDelta(), .05);

    if (Game.state.playing && !Game.state.dead) {
      Game.state.elapsed += dt;

      // Eingabe → Bewegung
      const k = Game.keys;
      const tm = touchOn() ? TouchSys : { mx: 0, mz: 0 };
      const frozen = NetSys.active && NetSys._frozen();   // Countdown: stehen bleiben
      const moveInput = frozen ? { x: 0, z: 0 } : {
        x: Util.clamp((k["KeyD"] ? 1 : 0) - (k["KeyA"] ? 1 : 0) + tm.mx, -1, 1),
        z: Util.clamp((k["KeyS"] ? 1 : 0) * -1 + (k["KeyW"] ? 1 : 0) + tm.mz, -1, 1),
      };
      const driving = typeof VehicleSys !== "undefined" && VehicleSys.update(dt, moveInput, true);
      const moveAmount = driving ? 0 : Player.update(dt, moveInput);
      if (!driving && typeof VehicleSys !== "undefined") VehicleSys.resolvePlayer(Player.pos);

      // Waffen (Auto-Feuer bei gedrücktem Klick)
      if (this.mouseDown && WeaponSys.def().auto) WeaponSys.fire();
      WeaponSys.update(dt, Player.pos, moveAmount);
      AudioSys.setListener(Player.pos);

      EnemySys.updatePods(dt); SurvivalSys.updateLamp();                               // Sporenkapseln fliegen auch beim Gast

      // Singleplayer-Bots; kooperative Bots werden host-seitig unten simuliert.
      if (Game.state.mode !== "mp") EnemySys.update(dt, Game.camera.position);

      // Zielfernrohr-Overlay nur bei echter Zoom-Waffe
      const scoped = !!(WeaponSys.zooming && WeaponSys.zoomFov());
      if (scoped !== this.lastScope) {
        this.lastScope = scoped;
        UISys.setScope(scoped);
      }

      // HUD-Tick (Zeit + Minimap gedrosselt)
      const sec = Math.floor(Game.state.elapsed);
      if (sec !== this._lastSecond) { this._lastSecond = sec; UISys.updateTime(); }
      this._minimapTimer -= dt;
      if (this._minimapTimer <= 0) {
        this._minimapTimer = .1;
        UISys.minimapUpdate(Player.pos, Game.state.yaw);
      }
    }

    if (Game.state.playing && Game.state.mode === "mp" && NetSys.active && NetSys.isHost && NetSys.matchMode === "coop") {
      EnemySys.update(dt, Game.camera.position);
      if (Game.state.dead) VehicleSys.update(dt, { x: 0, z: 0 }, false);
    }
    // Rotpunkt nur, solange man wirklich zielt (nicht tot, pausiert, im Inventar oder am Steuer)
    if (!Game.state.playing || Game.state.dead || InvUI.open || VehicleSys.driving || VehicleSys.riding) WeaponSys._setDot(false);
    if (typeof TouchSys !== "undefined") TouchSys.update();
    MapUI.update(dt);
    ChatSys.update();

    // Netzwerk auch im Todeszustand laufen lassen (Respawn-Timer in MP)
    SurvivalSys.update(dt);
    if (this.soloPaused()) {                            // Solo gegen Bots: Pause hält die Uhren an
      MatchSys.startAt += dt * 1000; MatchSys.endAt += dt * 1000;
    } else {
      NetSys.update(dt);
      RoundSys.update(dt);
    }

    Effects.update(dt);
    if (typeof DeviceSys !== "undefined") DeviceSys.frame(dt);
    World.updateEnv(dt, Game.camera);   // Wasser, Wolken, Himmel folgt Kamera

    // Sonne + Schattenkamera folgen dem Spieler → Schatten überall auf der Karte
    if (Game.sun && Game.state.playing) {
      const p = Player.pos;
      // auf Schatten-Texel einrasten → kein Flimmern der Schattenkanten beim Laufen
      const snap = 150 / 2048;
      const tx = Math.round(p.x / snap) * snap, tz = Math.round(p.z / snap) * snap;
      Game.sun.position.set(tx, p.y, tz).addScaledVector(World.SUN_DIR, 120);
      Game.sun.target.position.set(tx, p.y, tz);
    }

    // Screen-Shake als Offset auf den Kamerastandpunkt (akkumuliert nicht)
    if (Effects.trauma > 0) {
      Effects.shakeOffset(this._shakeTmp);
      Game.camera.position.add(this._shakeTmp);
    }

    Game.renderer.render(Game.scene, Game.camera);
  },
};

Main.start();