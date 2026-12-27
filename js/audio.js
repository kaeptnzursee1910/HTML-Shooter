"use strict";

/* Synthetische Audio-USING WebAudio – keine externen Dateien, läuft offline. */
const AudioSys = {
  ctx: null, master: null, noiseBuf: null, ambientSrc: null,
  sfx: null, ambient: null, wet: null, _dest: null, _indoor: false,

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = Game.settings.volume;
    this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain(); this.sfx.connect(this.master);
    this.ambient = this.ctx.createGain(); this.ambient.connect(this.master);
    this.applyMix();

    // Rausch-Buffer für Schüsse, Schritte, Wind
    const len = this.ctx.sampleRate * 1;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // Hall für Innenräume: kurze, abklingende Rausch-Impulsantwort
    if (this.ctx.createConvolver) {
      const n = Math.floor(this.ctx.sampleRate * .7), ir = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
      }
      const conv = this.ctx.createConvolver(); conv.buffer = ir;
      this.wet = this.ctx.createGain(); this.wet.gain.value = 0;
      this.sfx.connect(conv); conv.connect(this.wet); this.wet.connect(this.master);
    }
  },

  applyMix() {
    const pick = v => Number.isFinite(v) ? v : 1;
    if (this.sfx) this.sfx.gain.value = pick(Game.settings.sfxVolume);
    if (this.ambient) this.ambient.gain.value = pick(Game.settings.ambientVolume);
  },

  /* Pro Frame: steht der Spieler in einem Gebäude, hallt es */
  setListener(pos) {
    const indoor = typeof World !== "undefined" && this.isIndoor(pos);
    if (indoor === this._indoor) return;
    this._indoor = indoor;
    if (this.wet) this.wet.gain.setTargetAtTime(indoor ? .45 : 0, this.ctx.currentTime, .15);
  },
  isIndoor(pos) {
    return World.buildings.some(b => Math.abs(pos.x - b.cx) < b.w / 2 && Math.abs(pos.z - b.cz) < b.d / 2);
  },

  /* Lautstärke, Stereo-Seite und Dumpfheit einer Schallquelle aus Sicht des Hörers */
  spatialParams(pos, listener, yaw, range) {
    const vx = pos.x - listener.x, vz = pos.z - listener.z, dist = Math.hypot(vx, vz);
    if (dist > (range || 150)) return null;
    return {
      gain: 1 / (1 + dist / 14),
      pan: Util.clamp((vx * Math.cos(yaw) - vz * Math.sin(yaw)) / Math.max(1, dist), -1, 1),
      cutoff: 14000 / (1 + dist / 20),
    };
  },

  /* Alles, was „play“ erzeugt, klingt von der Position „pos“ her */
  spatial(pos, play, range) {
    if (!this.ctx) return;
    const s = this.spatialParams(pos, Game.camera.position, Game.state.yaw, range);
    if (!s) return;
    const g = this.ctx.createGain(); g.gain.value = s.gain;
    const f = this.ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = s.cutoff;
    g.connect(f);
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner(); p.pan.value = s.pan; f.connect(p); p.connect(this.sfx);
    } else f.connect(this.sfx);
    this._dest = g;
    try { play(); } finally { this._dest = null; }
  },

  setVolume(v) {
    Game.settings.volume = v;
    if (this.master) this.master.gain.value = v;
  },

  _noise(dur, vol, filterFreq, q) {
    if (!this.ctx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = "lowpass"; filt.frequency.value = filterFreq; filt.Q.value = q || 1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(.001, this.ctx.currentTime + dur);
    src.connect(filt).connect(g).connect(this._dest || this.sfx);
    src.start(); src.stop(this.ctx.currentTime + dur);
  },

  _tone(freq, dur, type, vol, slideTo) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, this.ctx.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), this.ctx.currentTime + dur);
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(.001, this.ctx.currentTime + dur);
    o.connect(g);
    g.connect(this._dest || this.sfx);
    o.start(); o.stop(this.ctx.currentTime + dur);
  },

  /* Schussgeräusch pro Waffentyp */
  shoot(type) {
    switch (type) {
      case "quiet":   this._noise(.06, .12, 700, 1.6); this._tone(190, .05, "triangle", .08, 60); break;
      case "bow":     this._tone(170, .12, "triangle", .2, 70); this._noise(.05, .1, 2600, 1.4); break;
      case "shotgun": this._noise(.28, .5, 900, .7); this._tone(140, .18, "square", .3, 40); break;
      case "sniper":  this._noise(.4, .55, 1400, .6); this._tone(220, .3, "sawtooth", .3, 30); break;
      case "smg":     this._noise(.07, .3, 2200, 1); this._tone(500, .06, "square", .18, 90); break;
      case "magnum":  this._noise(.2, .5, 1200, .7); this._tone(260, .18, "square", .3, 45); break;
      case "dmr":     this._noise(.22, .5, 1500, .7); this._tone(260, .18, "sawtooth", .28, 45); break;
      case "lmg":     this._noise(.11, .42, 1200, .8); this._tone(220, .09, "sawtooth", .28, 55); break;
      case "rifle":   this._noise(.12, .4, 1600, .9); this._tone(320, .1, "sawtooth", .25, 60); break;
      default:        this._noise(.09, .35, 1800, 1); this._tone(650, .08, "square", .2, 80); break;
    }
  },

  swing()         { this._noise(.12, .14, 900, .8); },
  enemyShoot()    { this._noise(.1, .3, 1800, 1); this._tone(380, .09, "sawtooth", .18, 70); },
  sporeThrow()    { this._noise(.14, .25, 420, 2); this._tone(210, .16, "sine", .2, 340); },
  sporeFuse()     { this._noise(1.1, .3, 2600, 1.5); this._tone(180, 1.1, "sawtooth", .12, 520); },
  sporeBurst()    { this._noise(.35, .4, 650, .7); this._tone(120, .3, "sine", .25, 50); },
  /* Stöhnen eines Infizierten; der Koloss klingt tiefer */
  groan(deep)     {
    const f = (deep ? 62 : 96) * (.85 + Math.random() * .3);
    this._tone(f, .7, "sawtooth", deep ? .24 : .16, f * .68); this._noise(.55, .08, deep ? 240 : 420, 3);
  },
  horn(at)        {
    this.spatial(at, () => { this._tone(392, .55, "square", .22); this._tone(494, .55, "square", .18); }, 260);
  },
  otherStep()     { this._noise(.07, .35, 500, 1.4); },   // Schritte anderer: lauter, dafür mit Entfernung
  reload()        { this._tone(500, .05, "square", .12); setTimeout(() => this._tone(850, .06, "square", .12), 220); },
  reloadDone()    { this._tone(1100, .05, "square", .1); },
  hitmarker(kill) { this._tone(kill ? 1400 : 1900, .05, "square", kill ? .2 : .13, kill ? 700 : undefined); },
  hurt()          { this._tone(95, .3, "triangle", .35, 45); this._noise(.15, .2, 500, 1); },
  beep()          { this._tone(1250, .07, "square", .35); },
  pickup()        { this._tone(660, .08, "sine", .2); setTimeout(() => this._tone(990, .1, "sine", .2), 90); },
  alert()         { this._tone(300, .15, "square", .1, 600); },
  footstep()      { this._noise(.06, .07, 420, 1.4); },
  jump()          { this._noise(.08, .1, 700, 1); },
  land()          { this._noise(.12, .16, 350, 1.2); },

  /* Regenrauschen: eigene Schleife, Lautstärke folgt der Stärke des Schauers */
  rain(level) {
    if (!this.ctx) return;
    if (!this._rainGain) {
      if (!level) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf; src.loop = true;
      const filt = this.ctx.createBiquadFilter();
      filt.type = "lowpass"; filt.frequency.value = 2600;
      this._rainGain = this.ctx.createGain(); this._rainGain.gain.value = 0;
      src.connect(filt).connect(this._rainGain).connect(this.ambient);
      src.start();
    }
    if (Math.abs((this._rainLevel || 0) - level) < .02 && level) return;
    this._rainLevel = level;
    this._rainGain.gain.value = level * .12;
  },

  /* Motor: eine Schleife; Tonhöhe folgt dem Tempo (0..1), Boote brummen tiefer */
  engine(level, revs, water) {
    if (!this.ctx) return;
    if (!this._engineGain) {
      if (!level) return;
      this._engineOsc = this.ctx.createOscillator(); this._engineOsc.type = "sawtooth";
      const filt = this.ctx.createBiquadFilter(); filt.type = "lowpass"; filt.frequency.value = 420;
      this._engineGain = this.ctx.createGain(); this._engineGain.gain.value = 0;
      this._engineOsc.connect(filt).connect(this._engineGain).connect(this.sfx);
      this._engineOsc.start();
    }
    const t = this.ctx.currentTime;
    this._engineGain.gain.setTargetAtTime(level * .09, t, .1);
    if (level) this._engineOsc.frequency.setTargetAtTime((water ? 34 : 48) + revs * (water ? 52 : 90), t, .12);
  },

  ambientStart() {
    if (!this.ctx || this.ambientSrc) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = "lowpass"; filt.frequency.value = 240;
    const g = this.ctx.createGain(); g.gain.value = .05;
    src.connect(filt).connect(g).connect(this.ambient);
    src.start();
    this.ambientSrc = src;
  },
};