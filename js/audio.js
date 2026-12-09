"use strict";

/* Synthetische Audio-USING WebAudio – keine externen Dateien, läuft offline. */
const AudioSys = {
  ctx: null, master: null, noiseBuf: null, ambientSrc: null,

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = Game.settings.volume;
    this.master.connect(this.ctx.destination);

    // Rausch-Buffer für Schüsse, Schritte, Wind
    const len = this.ctx.sampleRate * 1;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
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
    src.connect(filt).connect(g).connect(this.master);
    src.start(); src.stop(this.ctx.currentTime + dur);
  },

  _tone(freq, dur, type, vol, slideTo, pan) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, this.ctx.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), this.ctx.currentTime + dur);
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(.001, this.ctx.currentTime + dur);
    o.connect(g);
    if (pan) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Util.clamp(pan, -1, 1);
      g.connect(p).connect(this.master);
    } else {
      g.connect(this.master);
    }
    o.start(); o.stop(this.ctx.currentTime + dur);
  },

  /* Schussgeräusch pro Waffentyp */
  shoot(type) {
    switch (type) {
      case "shotgun": this._noise(.28, .5, 900, .7); this._tone(140, .18, "square", .3, 40); break;
      case "sniper":  this._noise(.4, .55, 1400, .6); this._tone(220, .3, "sawtooth", .3, 30); break;
      case "smg":     this._noise(.07, .3, 2200, 1); this._tone(500, .06, "square", .18, 90); break;
      case "rifle":   this._noise(.12, .4, 1600, .9); this._tone(320, .1, "sawtooth", .25, 60); break;
      default:        this._noise(.09, .35, 1800, 1); this._tone(650, .08, "square", .2, 80); break;
    }
  },

  enemyShoot(pan) { this._noise(.1, .22, 1200, 1); this._tone(380, .09, "sawtooth", .14, 70, pan); },
  reload()        { this._tone(500, .05, "square", .12); setTimeout(() => this._tone(850, .06, "square", .12), 220); },
  reloadDone()    { this._tone(1100, .05, "square", .1); },
  hitmarker(kill) { this._tone(kill ? 1400 : 1900, .05, "square", kill ? .2 : .13, kill ? 700 : undefined); },
  hurt()          { this._tone(95, .3, "triangle", .35, 45); this._noise(.15, .2, 500, 1); },
  pickup()        { this._tone(660, .08, "sine", .2); setTimeout(() => this._tone(990, .1, "sine", .2), 90); },
  alert()         { this._tone(300, .15, "square", .1, 600); },
  footstep()      { this._noise(.06, .07, 420, 1.4); },
  jump()          { this._noise(.08, .1, 700, 1); },
  land()          { this._noise(.12, .16, 350, 1.2); },

  ambientStart() {
    if (!this.ctx || this.ambientSrc) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = "lowpass"; filt.frequency.value = 240;
    const g = this.ctx.createGain(); g.gain.value = .05;
    src.connect(filt).connect(g).connect(this.master);
    src.start();
    this.ambientSrc = src;
  },
};