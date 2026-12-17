"use strict";

/* Spieler: Bewegung (WASD relativ zum Blick), Sprint mit FOV-Kick, Springen,
   Fußschritte, Lande-Dip, Kamera-Roll beim Seitenbewegen, Schadensannahme. */

const Player = {
  EYE: 1.7,
  pos: null,            // Fußposition (authoritativ)
  velY: 0, onGround: true,
  hp: 100,
  dipOffset: 0,         // Lande-Dip
  rollSmooth: 0,
  stepDist: 0,          // accumulated distance for footsteps
  wasAirborne: false,

  init() {
    Game.keys = Game.keys || {};
    this.pos = new THREE.Vector3(-75, 0, -35);   // Spawn auf der N-S-Allee am Südende der Stadt
    this.reset();
  },

  reset() {
    this.hp = 100;
    this.velY = 0;
    this.onGround = true;
    this.dipOffset = 0;
    this.rollSmooth = 0;
    this.stepDist = 0;
    // Spawn-Punkt der aktiven Map (Fallback: Stadt)
    const mapDef = (typeof World !== "undefined" && World.MAPS) ? World.MAPS[Game.state.mapId] : null;
    const sp = (mapDef && mapDef.spawn) || { x: -75, z: -35, yaw: 0 };
    Game.state.yaw = sp.yaw || 0;
    Game.state.pitch = 0;
    this.pos.set(sp.x, World.heightAt(sp.x, sp.z), sp.z);
    Game.camera.position.set(this.pos.x, this.pos.y + this.EYE, this.pos.z);
    UISys.updateHud();
  },

  /* Schaden vom Gegner aus (fromPos für Schadensrichtungs-Anzeige) */
  damage(amount, fromPos) {
    // Im Multiplayer schützt das Pausenmenü nicht (sonst unverwundbar per Esc)
    if (Game.state.dead || (!Game.state.playing && Game.state.mode !== "mp")) return;
    amount = Math.round(amount);
    this.hp -= amount;
    AudioSys.hurt();
    Effects.shake(.3 + Math.min(.4, amount / 40));

    // Winkel des Angreifers relativ zum Blickfeld (0 = vorne)
    let relAngle = 0;
    if (fromPos) {
      const yaw = Game.state.yaw;
      const vx = fromPos.x - this.pos.x, vz = fromPos.z - this.pos.z;
      const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
      relAngle = Math.atan2(vx * rightX + vz * rightZ, vx * fwdX + vz * fwdZ);
    }
    UISys.damageIndicator(relAngle);

    if (this.hp <= 0) {
      this.hp = 0;
      Main.gameOver();
    }
    UISys.updateHud();
  },

  update(dt, moveInput) {
    const keys = Game.keys;
    const yaw = Game.state.yaw;

    // Blick anwenden
    Game.camera.rotation.set(Game.state.pitch, yaw, 0);

    // Bewegungsvektor aus Eingabe (moveInput: {x: seitlich, z: vorwärts} in [-1,1])
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    let mx = fwdX * moveInput.z + rightX * moveInput.x;
    let mz = fwdZ * moveInput.z + rightZ * moveInput.x;
    const mlen = Math.hypot(mx, mz);
    if (mlen > 1) { mx /= mlen; mz /= mlen; }

    const sprintRequested = (keys["ShiftLeft"] || keys["ShiftRight"]) && moveInput.z > 0;
    const needs = typeof SurvivalSys !== "undefined" && SurvivalSys.enabled() ? SurvivalSys.localState() : null;
    const needFactor = needs && Math.min(needs.hunger, needs.thirst) < 15 ? .72
      : needs && Math.min(needs.hunger, needs.thirst) < 30 ? .86 : 1;
    const sprinting = sprintRequested && (!needs || needs.stamina > (Game.state.sprinting ? 0 : 5));
    if (typeof SurvivalSys !== "undefined") SurvivalSys.tickStamina(dt, sprinting, mlen > .1);
    Game.state.sprinting = sprinting && mlen > .1;
    const speed = (sprinting ? 8.6 : 5.4) * needFactor;
    Game.state.sprintKick = Util.lerp(Game.state.sprintKick || 0, sprinting && mlen > .1 ? 5 : 0, Math.min(1, dt * 8));

    // Sprung
    if (keys["Space"] && this.onGround) {
      this.velY = 7.6;
      this.onGround = false;
      AudioSys.jump();
    }

    // Horizontale Bewegung + Kollision; Steigungen über ~45° blockieren bergauf
    const prevX = this.pos.x, prevZ = this.pos.z;
    let nx = this.pos.x + mx * speed * dt;
    let nz = this.pos.z + mz * speed * dt;
    if (World.slopeBlocks(this.pos.x, this.pos.z, nx, nz)) {
      // Achsen getrennt probieren → Gleiten entlang der Höhenlinie statt kleben
      if (!World.slopeBlocks(this.pos.x, this.pos.z, nx, this.pos.z)) nz = this.pos.z;
      else if (!World.slopeBlocks(this.pos.x, this.pos.z, this.pos.x, nz)) nx = this.pos.x;
      else { nx = this.pos.x; nz = this.pos.z; }
    }
    this.pos.x = nx;
    this.pos.z = nz;
    World.resolve(this.pos, .5);

    /* Vertikal (Sprung/Schwerkraft): Der Boden folgt dem Gelände (Hügel);
       in Gebäuden auf Treppen, Böden und Balkonen trägt supportHeight()
       (Kollisions-Boxen). Wer eine Kante verlässt, fällt. */
    const terrY = World.heightAt(this.pos.x, this.pos.z);
    if (!this.onGround) {
      this.velY -= 22 * dt;
      this.pos.y += this.velY * dt;
      let landY = terrY;
      if (this.velY <= 0) {   // beim Sinken auch auf Balkone/Böden/Autos landen
        const sup = World.supportHeight(this.pos.x, this.pos.z, this.pos.y, .5);
        if (sup > landY && sup <= this.pos.y + .01) landY = sup;
      }
      if (this.pos.y <= landY) {
        const impact = -this.velY;
        this.pos.y = landY;
        this.velY = 0;
        this.onGround = true;
        if (!this.wasAirborne || impact > 5) {
          AudioSys.land();
          this.dipOffset = -Math.min(.16, impact * .014);   // Lande-Dip
          Effects.shake(Math.min(.25, impact * .012));
        }
      }
    } else {
      const sup = World.supportHeight(this.pos.x, this.pos.z, this.pos.y, .5);
      const targetY = sup > terrY ? sup : terrY;   // Treppen/Stufen besteigen
      if (targetY < this.pos.y - .35) {
        this.onGround = false;                     // Kante verlassen → free Fall
        this.velY = 0;
      } else {
        this.pos.y = targetY;                      // Hügel hinunter-/hinauflaufen, Treppen steigen
      }
    }
    this.wasAirborne = !this.onGround;

    // Fußschritte (Distanz-basiert)
    const movedDist = Math.hypot(this.pos.x - prevX, this.pos.z - prevZ);
    if (this.onGround && movedDist > .001) {
      this.stepDist += movedDist;
      const stride = sprinting ? 2.6 : 2.0;
      if (this.stepDist >= stride) {
        this.stepDist = 0;
        AudioSys.footstep();
      }
    }

    // Lande-Dip abklingen lassen
    this.dipOffset += (0 - this.dipOffset) * Math.min(1, dt * 7);

    // Kamera-Roll beim Seitenbewegen (subtil)
    const targetRoll = -moveInput.x * .022;
    this.rollSmooth += (targetRoll - this.rollSmooth) * Math.min(1, dt * 8);
    Game.camera.rotation.z = this.rollSmooth;

    // Kamera auf Standpunkt setzen (Höhe + Dip; Shake addiert Main später)
    Game.camera.position.set(this.pos.x, this.EYE + this.pos.y + this.dipOffset, this.pos.z);

    return mlen;   // Bewegungsmenge für Waffen-Wackeln
  },
};