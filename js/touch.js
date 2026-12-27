"use strict";

/* TouchSys: Touch-Steuerung für Handy/Tablet.
   - linke Bildschirmhälfte: schwebender Joystick (Bewegen; bis zum Anschlag = Sprinten)
   - rechte Hälfte: Wischen = Umsehen
   - Tasten: Feuer (halten; dabei weiter wischen), Springen, Nachladen, Waffe, Zielen, Pause, Rangliste (MP)
   Ersetzt den Pointer-Lock (gibt es auf Mobilgeräten nicht). Aktiv bei groben Zeigern
   (Touchscreen) oder mit ?touch=1 in der URL (?touch=0 schaltet aus). */

const TouchSys = {
  enabled: false,
  mx: 0, mz: 0,                      // Joystick: seitlich / vorwärts in [-1, 1]
  root: null, _shown: false,
  _joy: null, _look: null, _fire: null,
  R: 56,                              // Joystick-Radius in px
  LOOK: .0046,                        // rad pro px (Mausfaktor ist .0022)

  detect() {
    const q = location.search;
    if (/[?&]touch=1/.test(q)) return true;
    if (/[?&]touch=0/.test(q)) return false;
    let mode = "auto";                       // Einstellung im Menü
    try { mode = (JSON.parse(localStorage.getItem("htmlshooter_settings") || "{}") || {}).touchMode || "auto"; } catch (e) {}
    if (mode === "on") return true;
    if (mode === "off") return false;
    return !!(window.matchMedia && matchMedia("(pointer: coarse)").matches) &&
           (("ontouchstart" in window) || navigator.maxTouchPoints > 0);
  },

  init() {
    this.enabled = this.detect();
    if (!this.enabled) return;
    document.body.classList.add("touch");
    const css = document.createElement("style");
    css.textContent = `
      #touchUI { position: fixed; inset: 0; z-index: 6; display: none; touch-action: none; -webkit-user-select: none; user-select: none;
        -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
      #touchUI .zone { position: absolute; top: 0; bottom: 0; touch-action: none; }
      #tZoneL { left: 0; width: 45%; } #tZoneR { right: 0; width: 55%; }
      #touchUI .joy { position: absolute; width: 112px; height: 112px; margin: -56px 0 0 -56px; border-radius: 50%;
        border: 2px solid rgba(255,255,255,.35); background: rgba(255,255,255,.08); pointer-events: none; opacity: .45; }
      #touchUI .joy i { position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; margin: -26px 0 0 -26px; border-radius: 50%;
        background: rgba(255,255,255,.45); border: 2px solid rgba(255,255,255,.6); }
      #touchUI .joy.on { opacity: 1; }
      #touchUI .tb { position: absolute; display: flex; align-items: center; justify-content: center; border-radius: 50%;
        color: #fff; font: 700 14px/1 system-ui, Arial, sans-serif; letter-spacing: .5px; text-shadow: 0 1px 2px rgba(0,0,0,.8);
        background: rgba(20,26,36,.55); border: 2px solid rgba(255,255,255,.38); touch-action: none; }
      #touchUI .tb.down { background: rgba(255,210,77,.55); border-color: #ffd24d; }
      #tFire { right: max(22px, env(safe-area-inset-right)); bottom: 26px; width: 96px; height: 96px; font-size: 16px; }
      #tJump { right: 138px; bottom: 34px; width: 68px; height: 68px; }
      #tReload { right: 30px; bottom: 140px; width: 58px; height: 58px; }
      #tWeapon { right: 100px; bottom: 112px; width: 58px; height: 58px; }
      #tAim { right: 170px; bottom: 112px; width: 58px; height: 58px; display: none; }
      #tDuck { right: 222px; bottom: 34px; width: 58px; height: 58px; font-size: 10px; }
      #tBag { right: 16px; top: 64px; width: 56px; height: 56px; font-size: 10px; display: none; }
      #tTake { right: 236px; bottom: 112px; width: 58px; height: 58px; font-size: 10px; display: none; }
      #tBuy { right: 16px; top: 64px; width: 56px; height: 56px; font-size: 11px; display: none; }
      #tNade { right: 236px; bottom: 112px; width: 58px; height: 58px; font-size: 11px; display: none; }
      #tAct { right: 236px; bottom: 182px; width: 58px; height: 58px; font-size: 10px; display: none; }
      body.survival #tNade { bottom: 182px; }   /* dort liegt NEHMEN darunter; AKTION gibt es im Survival nicht */
      #tDrop { right: 236px; bottom: 252px; width: 52px; height: 52px; font-size: 9px; display: none; }
      #tPause { right: 16px; top: 12px; width: 44px; height: 44px; font-size: 16px; }
      #tTorch { right: 124px; top: 12px; width: 44px; height: 44px; font-size: 9px; }
      #tUse { right: 170px; bottom: 180px; width: 58px; height: 58px; display: none; }
      #tScore { right: 70px; top: 12px; width: 44px; height: 44px; display: none; }
      #tMap { right: 178px; top: 12px; width: 44px; height: 44px; font-size: 9px; display: none; }
      #tChat { left: 128px; top: 12px; width: 44px; height: 44px; font-size: 9px; display: none; }
      #tHorn { right: 200px; top: 182px; width: 44px; height: 44px; font-size: 9px; display: none; }
      #touchRotate { display: none; position: fixed; inset: 0; z-index: 30; background: rgba(5,7,10,.94); color: #fff;
        align-items: center; justify-content: center; text-align: center; font: 600 20px system-ui, Arial, sans-serif; padding: 30px; }
      #touchUI .tb { transform: scale(var(--tscale, 1)); }
      body.lefty #tZoneL { left: auto; right: 0; } body.lefty #tZoneR { right: auto; left: 0; }
      body.lefty #tFire { right: auto; left: max(22px, env(safe-area-inset-left)); }
      body.lefty #tJump { right: auto; left: 138px; } body.lefty #tReload { right: auto; left: 30px; }
      body.lefty #tWeapon { right: auto; left: 100px; } body.lefty #tAim { right: auto; left: 170px; }
      body.lefty #tUse { right: auto; left: 170px; } body.lefty #tDuck { right: auto; left: 222px; }
      body.lefty #healthPanel { left: auto; right: 10px; }    /* unten rechts, beim Joystick */
      body.lefty #tTake, body.lefty #tNade, body.lefty #tAct, body.lefty #tDrop { right: auto; left: 236px; }
      /* Flache Handys: Tasten kleiner und in die Ecke, die Bildmitte bleibt frei */
      @media (max-height: 420px) {
        #touchUI .tb { width: 48px; height: 48px; font-size: 10px; }
        #touchUI #tFire { width: 84px; height: 84px; right: 12px; bottom: 14px; font-size: 14px; }
        #touchUI #tJump { width: 52px; height: 52px; right: 104px; bottom: 14px; }
        #tDuck { right: 164px; bottom: 14px; }
        #tReload { right: 14px; bottom: 106px; } #tWeapon { right: 70px; bottom: 106px; } #tAim { right: 126px; bottom: 106px; }
        #tTake, #tNade { right: 182px; bottom: 66px; } #tAct { right: 182px; bottom: 122px; }
        body.survival #tNade { bottom: 122px; }
        #tUse { right: 126px; bottom: 162px; } #touchUI #tDrop { right: 182px; bottom: 178px; width: 44px; height: 44px; }
        #tBag, #tBuy { right: 12px; top: 62px; }
        #touchUI #tPause, #touchUI #tTorch, #touchUI #tScore, #touchUI #tMap, #touchUI #tChat, #touchUI #tHorn { width: 44px; height: 44px; }
        body.lefty #tFire { left: 12px; } body.lefty #tJump { left: 104px; } body.lefty #tDuck { left: 164px; }
        body.lefty #tReload { left: 14px; } body.lefty #tWeapon { left: 70px; } body.lefty #tAim { left: 126px; }
        body.lefty #tTake, body.lefty #tNade, body.lefty #tAct, body.lefty #tDrop { right: auto; left: 182px; }
        body.lefty #tUse { left: auto; right: 70px; bottom: auto; top: 62px; }   /* neben TASCHE: links ist kein Platz */
        body.touch #ammoPanel { min-width: 96px; padding: 4px 8px; bottom: 6px; }
        body.touch #ammoPanel #weaponName { font-size: 9px; }
      }
      @media (orientation: portrait) { body.touch #touchRotate { display: flex; } }
    `;
    document.head.appendChild(css);

    const mk = (tag, id, cls, txt) => { const e = document.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; if (txt) e.textContent = txt; return e; };
    const root = this.root = mk("div", "touchUI");
    const zl = mk("div", "tZoneL", "zone"), zr = mk("div", "tZoneR", "zone");
    root.append(zl, zr);
    this._joyEl = mk("div", null, "joy"); this._joyEl.appendChild(document.createElement("i"));
    this.placeJoystick();
    root.appendChild(this._joyEl);

    const btn = (id, label) => { const b = mk("div", id, "tb", label); root.appendChild(b); return b; };
    this.bFire = btn("tFire", "FEUER"); this.bJump = btn("tJump", "SPRUNG"); this.bReload = btn("tReload", "R");
    this.bWeapon = btn("tWeapon", "WAFFE"); this.bAim = btn("tAim", "ZOOM"); this.bUse = btn("tUse", "AUTO");
    this.bDuck = btn("tDuck", "DUCKEN"); this.bBag = btn("tBag", "TASCHE"); this.bBuy = btn("tBuy", "KAUF"); this.bNade = btn("tNade", "WURF"); this.bAct = btn("tAct", "AKTION"); this.bDrop = btn("tDrop", "ABLEGEN"); this.bTake = btn("tTake", "NEHMEN"); this.bPause = btn("tPause", "II"); this.bScore = btn("tScore", "≡"); this.bTorch = btn("tTorch", "LICHT"); this.bMap = btn("tMap", "KARTE"); this.bChat = btn("tChat", "CHAT"); this.bHorn = btn("tHorn", "HUPE");
    document.body.appendChild(root);
    const rot = mk("div", "touchRotate", null, "Bitte das Gerät quer halten");
    document.body.appendChild(rot);

    this._bindJoystick(zl);
    this._bindLook(zr);
    this._bindFire(this.bFire);
    this._hold(this.bJump, d => { Game.keys.Space = d; });
    /* stehen → ducken → liegen (nur Survival) → stehen */
    this._tap(this.bDuck, () => {
      if (Player.prone) { Player.riseRequest = true; Game.keys.KeyX = false; }
      else if (Game.keys.KeyX && SurvivalSys.enabled()) { Player.prone = true; Game.keys.KeyX = false; }
      else Game.keys.KeyX = !Game.keys.KeyX;
      this.bDuck.style.background = Game.keys.KeyX || Player.prone ? "rgba(255,210,77,.55)" : "";
    });
    this._tap(this.bBuy, () => { if (RoundSys.buyOpen) RoundSys.closeBuy(); else if (RoundSys.openBuy()) this.release(); });
    this._tap(this.bNade, () => { if (RoundSys.enabled()) RoundSys.throwKey(); else SurvivalSys.quickThrow(); });
    this._tap(this.bTorch, () => WeaponSys.toggleTorch());
    this._tap(this.bHorn, () => SurvivalSys.requestAction("horn"));
    this._tap(this.bDrop, () => RoundSys.request({ a: "drop" }));
    this._hold(this.bAct, d => { Game.keys.KeyE = d; });
    this._tap(this.bBag, () => { if (InvUI.show()) { Game.state.playing = false; this.release(); } });
    this._tap(this.bMap, () => { if (Game.state.playing) MapUI.show(); });
    this._tap(this.bChat, () => { if (Game.state.playing) ChatSys.open ? ChatSys.close() : ChatSys.show(true); });
    this._tap(this.bTake, () => SurvivalSys.requestAction("loot"));
    this._tap(this.bReload, () => { if (Game.state.playing) WeaponSys.startReload(); });
    this._tap(this.bWeapon, () => { if (Game.state.playing) WeaponSys.cycle(1); });
    this._tap(this.bAim, () => { if (Game.state.playing && WeaponSys.canZoom()) WeaponSys.zooming = !WeaponSys.zooming; });
    this._tap(this.bUse, () => { if (Game.state.playing && typeof VehicleSys !== "undefined") VehicleSys.toggle(); });   // ein-/aussteigen (Taste E)
    this._tap(this.bPause, () => this.pause());
    this._hold(this.bScore, d => { if (typeof NetSys !== "undefined") NetSys.showScoreboard(d); });
    window.addEventListener("resize", () => { if (!this._joy) this.placeJoystick(); });
    // Beim Abbruch (App-Wechsel) nichts hängen lassen
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.release(); });
  },

  placeJoystick() {
    if (!this._joyEl) return;
    const lefty = typeof Game !== "undefined" && Game.settings.leftHanded;
    this._joyEl.style.left = (lefty ? innerWidth - 110 : 110) + "px";
    this._joyEl.style.top = (innerHeight - 110) + "px";
  },

  /* ---- Eingabe-Helfer ---- */
  /* Kein nachgereichter „Klick“: sonst träfe derselbe Fingertipp den Knopf, der gerade darunter aufgeht */
  _noGhost(el) { el.addEventListener("touchstart", e => e.preventDefault(), { passive: false }); },
  _tap(el, fn) {
    this._noGhost(el);
    el.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); el.classList.add("down"); fn(); });
    const up = e => { e.preventDefault(); el.classList.remove("down"); };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  },
  _hold(el, fn) {
    this._noGhost(el);
    el.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId); el.classList.add("down"); fn(true); });
    const up = e => { e.preventDefault(); el.classList.remove("down"); fn(false); };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  },

  _bindJoystick(zone) {
    const knob = () => this._joyEl.firstChild;
    zone.addEventListener("pointerdown", e => {
      if (this._joy) return;
      e.preventDefault(); zone.setPointerCapture(e.pointerId);
      this._joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
      this._joyEl.style.left = e.clientX + "px"; this._joyEl.style.top = e.clientY + "px";
      this._joyEl.classList.add("on");
    });
    zone.addEventListener("pointermove", e => {
      const j = this._joy; if (!j || e.pointerId !== j.id) return;
      e.preventDefault();
      let dx = e.clientX - j.ox, dy = e.clientY - j.oy;
      const len = Math.hypot(dx, dy);
      if (len > this.R) { dx *= this.R / len; dy *= this.R / len; }
      const m = Math.min(1, len / this.R), dz = .14;           // Totzone
      const mag = m < dz ? 0 : (m - dz) / (1 - dz);
      this.mx = len > 0 ? dx / len * mag : 0;
      this.mz = len > 0 ? -dy / len * mag : 0;
      Game.keys.ShiftLeft = mag > .97 && this.mz > .5;      // bis zum Anschlag nach vorn = Sprint
      knob().style.transform = "translate(" + dx + "px," + dy + "px)";
    });
    const end = e => {
      const j = this._joy; if (!j || e.pointerId !== j.id) return;
      this._joy = null; this.mx = this.mz = 0; Game.keys.ShiftLeft = false;
      knob().style.transform = ""; this._joyEl.classList.remove("on");
      this.placeJoystick();
    };
    zone.addEventListener("pointerup", end); zone.addEventListener("pointercancel", end);
  },

  _look_(dx, dy) {
    if (!Game.state.playing) return;
    const zoom = WeaponSys.zooming && WeaponSys.zoomFov() ? .4 : WeaponSys.aiming ? .7 : 1;      // beim Zielen feiner
    const s = this.LOOK * Game.settings.sens * zoom;
    Game.state.yaw -= dx * s;
    Game.state.pitch = Util.clamp(Game.state.pitch - dy * s, -1.5, 1.5);
    WeaponSys.pulled(dy * s);
  },
  _bindLook(zone) {
    zone.addEventListener("pointerdown", e => {
      if (this._look) return;
      e.preventDefault(); zone.setPointerCapture(e.pointerId);
      this._look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    zone.addEventListener("pointermove", e => {
      const l = this._look; if (!l || e.pointerId !== l.id) return;
      e.preventDefault();
      this._look_(e.clientX - l.x, e.clientY - l.y); l.x = e.clientX; l.y = e.clientY;
    });
    const end = e => { if (this._look && e.pointerId === this._look.id) this._look = null; };
    zone.addEventListener("pointerup", end); zone.addEventListener("pointercancel", end);
  },
  _bindFire(el) {
    el.addEventListener("pointerdown", e => {
      e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId);
      if (RoundSys.cycleSpectate()) return;                    // tot: Zuschauer-Wechsel
      this._fire = { id: e.pointerId, x: e.clientX, y: e.clientY };
      el.classList.add("down");
      Main.mouseDown = true;
      if (Game.state.playing && !WeaponSys.def().auto) WeaponSys.fire();     // Halbautomaten: ein Schuss pro Tipp
    });
    el.addEventListener("pointermove", e => {                               // Feuer halten + wischen = Zielen
      const f = this._fire; if (!f || e.pointerId !== f.id) return;
      e.preventDefault();
      this._look_(e.clientX - f.x, e.clientY - f.y); f.x = e.clientX; f.y = e.clientY;
    });
    const end = e => {
      if (!this._fire || e.pointerId !== this._fire.id) return;
      e.preventDefault(); this._fire = null; el.classList.remove("down"); Main.mouseDown = false;
    };
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  },

  /* ---- Spielfluss (ersetzt Pointer-Lock) ---- */
  engage() {
    if (!Game.state.started || Game.state.dead) return;
    Game.state.playing = true;
    Main.mouseDown = false;
    UISys.showScreen(null);
    try {                                   // Vollbild + Querformat (nur nach Geste, optional)
      const de = document.documentElement;
      if (!document.fullscreenElement && de.requestFullscreen) {
        const p = de.requestFullscreen(); if (p && p.catch) p.catch(() => {});
      }
      if (screen.orientation && screen.orientation.lock) { const p = screen.orientation.lock("landscape"); if (p && p.catch) p.catch(() => {}); }
    } catch (e) {}
  },
  pause() {
    if (!Game.state.playing || (Game.state.dead && !RoundSys.enabled())) return;
    Game.state.playing = false; Main.mouseDown = false;
    WeaponSys.zooming = false; UISys.setScope(false);
    this.release();
    UISys.showScreen("overlayPause");
  },
  release() {                                // alle Eingaben loslassen
    this.mx = this.mz = 0; this._joy = this._look = this._fire = null;
    Game.keys.ShiftLeft = false; Game.keys.Space = false; Game.keys.KeyX = false; Main.mouseDown = false;
    if (this.bDuck) this.bDuck.style.background = "";
    if (this._joyEl) { this._joyEl.classList.remove("on"); this._joyEl.firstChild.style.transform = ""; }
    if (this.root) for (const b of this.root.querySelectorAll(".tb")) b.classList.remove("down");
  },

  /* Pro Frame: Bedienelemente nur im Spiel zeigen, passend zur Waffe/zum Modus */
  update() {
    if (!this.enabled) return;
    const show = !!(Game.state.playing && !Game.state.dead);
    if (show !== this._shown) { this._shown = show; this.root.style.display = show ? "block" : "none"; if (!show) this.release(); }
    if (!show) return;
    const z = WeaponSys.canZoom();
    if (z !== this._z) { this._z = z; this.bAim.style.display = z ? "flex" : "none"; }
    const v = typeof VehicleSys !== "undefined" && VehicleSys.vehicles.length > 0;
    if (v !== this._v) { this._v = v; this.bUse.style.display = v ? "flex" : "none"; }
    const horn = !!VehicleSys.driving && SurvivalSys.enabled();
    if (horn !== this._horn) { this._horn = horn; this.bHorn.style.display = horn ? "flex" : "none"; }
    const sv = typeof SurvivalSys !== "undefined" && SurvivalSys.enabled();
    if (sv !== this._sv) { this._sv = sv; this.bBag.style.display = this.bTake.style.display = this.bMap.style.display = sv ? "flex" : "none"; }
    const net = typeof NetSys !== "undefined" && NetSys.active;
    if (net !== this._net) { this._net = net; this.bChat.style.display = net ? "flex" : "none"; }
    const rd = RoundSys.enabled();
    if (rd !== this._rd) { this._rd = rd; this.bBuy.style.display = this.bAct.style.display = this.bDrop.style.display = rd ? "flex" : "none"; }
    /* WURF auch im Survival, solange eine Granate oder ein Knaller im Gepäck ist */
    const nade = rd || (sv && !VehicleSys.driving && !!SurvivalSys.throwable());   // am Steuer sitzt dort die Hupe
    if (nade !== this._nade || rd !== this._nadeRd) { this._nade = nade; this._nadeRd = rd; this.bNade.style.display = nade ? "flex" : "none"; }
    const mp = typeof NetSys !== "undefined" && NetSys.active;
    if (mp !== this._mp) { this._mp = mp; this.bScore.style.display = mp ? "flex" : "none"; }
  },
};
