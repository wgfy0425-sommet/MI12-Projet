import { CONFIG } from './config';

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

// Détecteur de pas.
//  - V1 (REQ-F-STEP-01) : tout pic local > seuil est un pas.
//  - V2 (REQ-F-STEP-02/03) : les pics d'une même fenêtre de MIN_STEP_INTERVAL_MS
//    (320 ms, ancrée sur le premier pic) sont fusionnés en un seul pas.
//    Le pas V2 est confirmé à la fermeture de la fenêtre (latence <= 320 ms).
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
    this.lastAmp = 0;     // amplitude du dernier pas V2 confirmé
  }

  _closeWindow() {
    this.pending = false;
    this.stepsV2 += 1;
    this.lastAmp = this.pendAmp;
    return true;
  }

  // ax, ay, az en g ; t en ms. Retourne { v1, v2, smooth }.
  process(ax, ay, az, t) {
    const norm = Math.sqrt(ax * ax + ay * ay + az * az); // REQ-F-ACQ-03
    const baseline = this.gravity.push(norm);            // estimation de 1 g
    const dyn = norm - baseline;                         // accélération dynamique
    const s = this.smooth.push(dyn);                     // lissage 5 échantillons
    const W = this.cfg.MIN_STEP_INTERVAL_MS;

    let v1 = false;
    let v2 = false;

    if (this.gravity.full) {
      this.valid += 1;
      if (this.valid >= 3) {
        const isPeak =
          this.prev1 > this.prev2 &&
          this.prev1 >= s &&
          this.prev1 > this.cfg.PEAK_THRESHOLD_G;
        if (isPeak) {
          v1 = true;
          this.stepsV1 += 1;
          // fenêtre déjà échue avant ce pic : on confirme le groupe précédent
          if (this.pending && this.prev1T - this.pendStart >= W) v2 = this._closeWindow();
          if (!this.pending) {
            this.pending = true;
            this.pendStart = this.prev1T;
            this.pendAmp = this.prev1;
          } else if (this.prev1 > this.pendAmp) {
            this.pendAmp = this.prev1; // on retient le pic d'amplitude maximale
          }
        }
      }
    }
    if (this.pending && t - this.pendStart >= W) v2 = this._closeWindow();

    this.prev2 = this.prev1;
    this.prev1 = s;
    this.prev1T = t;
    return { v1, v2, smooth: s };
  }
}