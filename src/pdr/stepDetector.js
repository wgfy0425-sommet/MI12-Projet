import { CONFIG } from './config.js';

// Moyenne glissante en O(1) par échantillon, tampon de taille fixe (boucles bornées).
export class MovingAverage {
  constructor(n) {
    this.n = n;
    this.buf = new Float64Array(n);
    this.i = 0;
    this.count = 0;
    this.sum = 0;
  }
  push(v) {
    if (this.count === this.n) this.sum -= this.buf[this.i];
    else this.count += 1;
    this.buf[this.i] = v;
    this.sum += v;
    this.i = (this.i + 1) % this.n;
    return this.sum / this.count;
  }
  get full() {
    return this.count === this.n;
  }
}

// Détecteur de pas (REQ-FCT-03/04).
//  - V1 : tout pic local > seuil est un pas.
//  - V2 : les pics d'une même fenêtre de MIN_STEP_INTERVAL_MS (320 ms, ancrée sur le
//    premier pic) sont fusionnés en un seul pas, daté par le pic d'amplitude maximale.
//    Le pas V2 est confirmé à la fermeture de la fenêtre (latence <= 320 ms après le pic).
// Les deux décisions partagent le même filtrage : on peut comparer V1 et V2
// sur exactement les mêmes échantillons.
export class StepDetector {
  constructor(cfg = CONFIG) {
    this.cfg = cfg;
    this.gravity = new MovingAverage(cfg.GRAVITY_WINDOW);
    this.smooth = new MovingAverage(cfg.SMOOTH_WINDOW);
    this.valid = 0;
    this.prev2 = 0;
    this.prev1 = 0;
    this.prev1T = 0;
    this.stepsV1 = 0;
    this.stepsV2 = 0;
    this.pending = false; // un groupe de pics est en cours de fusion (V2)
    this.pendStart = 0;   // instant du premier pic du groupe
    this.pendAmp = 0;     // amplitude maximale du groupe
    this.pendPeakT = 0;   // instant du pic d'amplitude maximale du groupe
    this.lastAmp = 0;     // amplitude du dernier pas V2 confirmé
    this.lastStepT = 0;   // instant du pic retenu pour le dernier pas V2
  }

  // Instant à partir duquel la fenêtre de fusion est comptée (voir CONFIG.V2_ANCHOR).
  _anchor() {
    return this.cfg.V2_ANCHOR === 'max' ? this.pendPeakT : this.pendStart;
  }

  _closeWindow() {
    this.pending = false;
    this.stepsV2 += 1;
    this.lastAmp = this.pendAmp;
    this.lastStepT = this.pendPeakT;
    return true;
  }

  // ax, ay, az en g ; t en ms (horloge du capteur de préférence).
  // Retourne { v1, v2, smooth, v1T, v2T } : v1T / v2T = instant du pic du pas détecté.
  process(ax, ay, az, t) {
    const norm = Math.sqrt(ax * ax + ay * ay + az * az); // norme ‖a‖
    const baseline = this.gravity.push(norm);            // estimation de 1 g
    const dyn = norm - baseline;                         // accélération dynamique
    const s = this.smooth.push(dyn);                     // lissage 5 échantillons
    const W = this.cfg.MIN_STEP_INTERVAL_MS;

    let v1 = false;
    let v2 = false;
    let v1T = 0;
    let v2T = 0;

    if (this.gravity.full) {
      this.valid += 1;
      if (this.valid >= 3) {
        const isPeak =
          this.prev1 > this.prev2 &&
          this.prev1 >= s &&
          this.prev1 > this.cfg.PEAK_THRESHOLD_G;
        if (isPeak) {
          v1 = true;
          v1T = this.prev1T;
          this.stepsV1 += 1;
          // fenêtre déjà échue avant ce pic : on confirme le groupe précédent
          if (this.pending && this.prev1T - this._anchor() >= W) {
            v2 = this._closeWindow();
            v2T = this.lastStepT;
          }
          if (!this.pending) {
            this.pending = true;
            this.pendStart = this.prev1T;
            this.pendAmp = this.prev1;
            this.pendPeakT = this.prev1T;
          } else if (this.prev1 > this.pendAmp) {
            this.pendAmp = this.prev1; // on retient le pic d'amplitude maximale
            this.pendPeakT = this.prev1T;
          }
        }
      }
    }
    if (this.pending && t - this._anchor() >= W) {
      v2 = this._closeWindow();
      v2T = this.lastStepT;
    }

    this.prev2 = this.prev1;
    this.prev1 = s;
    this.prev1T = t;
    return { v1, v2, smooth: s, v1T, v2T };
  }
}

// Fréquence réelle d'un flux d'échantillons (REQ-EXT-01) : (n − 1) / durée des n derniers
// instants. Tampon circulaire de taille fixe.
export class RateMeter {
  constructor(n = CONFIG.RATE_WINDOW) {
    this.buf = new Float64Array(n);
    this.i = 0;
    this.count = 0;
  }
  push(tMs) {
    this.buf[this.i] = tMs;
    this.i = (this.i + 1) % this.buf.length;
    if (this.count < this.buf.length) this.count += 1;
  }
  get hz() {
    if (this.count < 2) return 0;
    const newest = this.buf[(this.i - 1 + this.buf.length) % this.buf.length];
    const oldest = this.count < this.buf.length ? this.buf[0] : this.buf[this.i];
    const span = newest - oldest;
    return span > 0 ? ((this.count - 1) * 1000) / span : 0;
  }
}
