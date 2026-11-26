import { CONFIG } from './config.js';

export const normDeg = (d) => ((d % 360) + 360) % 360;
export const wrap180 = (d) => ((d + 540) % 360) - 180;
const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Lissage exponentiel d'un angle (sur le vecteur unitaire, évite le saut 359° -> 0°).
export class HeadingFilter {
  constructor(alpha = CONFIG.HEADING_SMOOTH_ALPHA) {
    this.alpha = alpha;
    this.s = 0;
    this.c = 0;
    this.ready = false;
  }
  push(deg) {
    const sn = Math.sin(deg * RAD);
    const cs = Math.cos(deg * RAD);
    if (!this.ready) {
      this.s = sn;
      this.c = cs;
      this.ready = true;
    } else {
      this.s += this.alpha * (sn - this.s);
      this.c += this.alpha * (cs - this.c);
    }
  }
  get deg() {
    return this.ready ? normDeg(Math.atan2(this.s, this.c) / RAD) : null;
  }
}

// θ0 : moyenne circulaire du cap pendant HEADING_INIT_MS, téléphone immobile.
// Sert de référence pour orienter le plan intérieur (REQ-FCT-05/07).
//
// Sur iOS le cap est événementiel (il n'arrive que si le cap varie d'au moins 1°) :
// un utilisateur parfaitement immobile peut ne recevoir aucun nouvel échantillon après
// 1 s. tick() termine donc l'initialisation à l'échéance, appelé par le flux
// accéléromètre (50 Hz), au lieu d'attendre l'échantillon de cap suivant.
export class HeadingReference {
  constructor(durationMs = CONFIG.HEADING_INIT_MS) {
    this.durationMs = durationMs;
    this.active = false;
    this.done = false;
    this.theta0 = null;
    this.t0 = 0;
    this.s = 0;
    this.c = 0;
    this.n = 0;
    this.last = null; // dernier cap reçu (même avant start)
  }
  start(t) {
    this.active = true;
    this.done = false;
    this.theta0 = null;
    this.t0 = t;
    this.s = 0;
    this.c = 0;
    this.n = 0;
    // le cap courant compte pour la fenêtre : sinon un téléphone immobile n'aurait aucun échantillon
    if (this.last !== null) this._add(this.last);
  }
  _add(deg) {
    this.s += Math.sin(deg * RAD);
    this.c += Math.cos(deg * RAD);
    this.n += 1;
  }
  push(deg, t) {
    this.last = deg;
    if (!this.active) return;
    this._add(deg);
    this.tick(t);
  }
  // Termine l'initialisation si la durée est écoulée et qu'au moins un cap est connu.
  tick(t) {
    if (!this.active || t - this.t0 < this.durationMs || this.n === 0) return;
    this.theta0 = normDeg(Math.atan2(this.s, this.c) / RAD);
    this.active = false;
    this.done = true;
  }
}

// Historique court du cap (tampon circulaire) : retrouve le cap qui valait à un instant
// passé. Le pas V2 est confirmé jusqu'à 320 ms après son pic ; en virage, le cap a déjà
// tourné entre-temps : on projette donc le pas avec le cap à l'instant du pic.
export class HeadingHistory {
  constructor(n = CONFIG.HEADING_HISTORY) {
    this.t = new Float64Array(n);
    this.d = new Float64Array(n);
    this.i = 0;
    this.count = 0;
  }
  push(deg, tMs) {
    this.t[this.i] = tMs;
    this.d[this.i] = deg;
    this.i = (this.i + 1) % this.t.length;
    if (this.count < this.t.length) this.count += 1;
  }
  // Cap du dernier échantillon reçu au plus tard à tMs (le cap est tenu entre deux
  // événements) ; si tMs précède tout l'historique, le plus ancien ; null si vide.
  at(tMs) {
    const N = this.t.length;
    for (let k = 1; k <= this.count; k++) {
      const j = (this.i - k + N) % N;
      if (this.t[j] <= tMs) return this.d[j];
    }
    return this.count > 0 ? this.d[(this.i - this.count + N) % N] : null;
  }
}

// Cap fusionné boussole + gyroscope (filtre complémentaire).
//  - le gyroscope donne la rotation autour de la verticale (projection sur la gravité,
//    donc indépendante de la façon dont le téléphone est tenu) : précis à court terme ;
//  - la boussole recale (constante de temps GYRO_TAU_S) : évite la dérive à long terme.
//
// Leçons du test du 2026-11-13 (voir tests/2026-11-13-gyro-fusion.md) :
//  * GYRO_TAU_S = 120 s ne corrigeait que 39 % de l'erreur en une minute -> fusion pire que
//    la boussole seule (~58° de dérive). On est passé à 10 s.
//  * la direction de gravité était estimée sur l'accélération BRUTE : pendant la marche,
//    l'oscillation du corps (0,2-0,3 g) la faisait basculer de 12-17°, et le lacet de
//    l'oscillation du bras fuyait dans l'intégration. D'où le passe-bas de 3 s et le
//    rejet des rotations dont l'axe n'est pas proche de la verticale.
//  * le biais du gyroscope n'était estimé qu'une fois, pendant la seconde d'immobilité
//    initiale. Il est maintenant ré-estimé en continu dès que le porteur est à l'arrêt.
//  * le garde-fou à 60° laissait passer 58° d'erreur sans rien dire -> 20° / 1 s.
export class FusedHeading {
  constructor(tauS = CONFIG.GYRO_TAU_S) {
    this.tau = tauS;
    this.sign = 1;
    this.deg = null;

    // direction de la gravité dans le repère du téléphone (passe-bas)
    this.gx = 0;
    this.gy = 0;
    this.gz = 0;
    this.hasG = false;
    this.gAlpha = clamp((CONFIG.SAMPLE_PERIOD_MS / 1000) / CONFIG.GRAVITY_LP_TAU_S, 1e-4, 0.5);

    this.lastGyroT = 0;
    this.lastCompassT = 0;
    this.calibrating = true;
    this.biasSum = 0;
    this.biasN = 0;
    this.bias = 0;
    this.badTime = 0;
    this.resyncs = 0; // nombre de recalages de sécurité sur la boussole

    // diagnostic (affiché dans l'interface)
    this.rate = 0;      // dernier taux de lacet corrigé du biais (°/s)
    this.axisCos = 0;   // alignement de la rotation avec la verticale : 1 = parfait
    this.err = 0;       // écart fusion - boussole (°)
    this.rejected = 0;  // échantillons gyroscopiques ignorés (axe trop horizontal)
    this.stillMs = 0;   // durée d'immobilité accumulée (pour le biais)
    this.motion = 1;    // |accélération dynamique| courante (g), fournie par le détecteur
  }

  // ax, ay, az en g, accélération brute : on ne garde que la direction lente (= gravité).
  setGravity(ax, ay, az) {
    if (!this.hasG) {
      this.gx = ax;
      this.gy = ay;
      this.gz = az;
      this.hasG = true;
      return;
    }
    this.gx += this.gAlpha * (ax - this.gx);
    this.gy += this.gAlpha * (ay - this.gy);
    this.gz += this.gAlpha * (az - this.gz);
  }

  // Fourni par le détecteur de pas : |accélération dynamique| lissée (g).
  noteMotion(dynAbs) {
    this.motion = dynAbs;
  }

  // wx, wy, wz en rad/s (repère du téléphone)
  pushGyro(wx, wy, wz, tMs) {
    const dt = (tMs - this.lastGyroT) / 1000;
    this.lastGyroT = tMs;
    if (!this.hasG) return;
    const n = Math.sqrt(this.gx * this.gx + this.gy * this.gy + this.gz * this.gz);
    if (n < 0.3 || dt <= 0 || dt > 0.2) return;

    const w = Math.sqrt(wx * wx + wy * wy + wz * wz);
    // composante de la rotation autour de l'axe vertical (signée)
    const along = (wx * this.gx + wy * this.gy + wz * this.gz) / n;
    const rate = (this.sign * along) / RAD; // °/s, > 0 = sens horaire
    this.axisCos = w > 1e-3 ? Math.abs(along) / w : 1;

    if (this.calibrating) {
      this.biasSum += rate;
      this.biasN += 1;
      this.rate = rate;
      return;
    }

    this.rate = rate - this.bias;

    // Rejet des rotations non verticales : pendant la marche, l'oscillation du bras est
    // une rotation quasi horizontale ; l'intégrer ferait dériver le cap.
    if (this.axisCos < CONFIG.GYRO_AXIS_MIN_COS) {
      this.rejected += 1;
      return;
    }
    if (this.deg === null) return;

    this.deg = normDeg(this.deg + this.rate * dt);

    // Ré-estimation du biais à l'arrêt (dérive thermique, calibration initiale imparfaite).
    const still =
      this.motion < CONFIG.GYRO_STILL_MOTION_G &&
      Math.abs(this.rate) < CONFIG.GYRO_BIAS_STILL_MAX_DPS;
    if (still) {
      this.stillMs += dt * 1000;
      if (this.stillMs >= CONFIG.GYRO_BIAS_STILL_WINDOW_MS) {
        this.bias = clamp(this.bias + CONFIG.GYRO_BIAS_ALPHA * this.rate, -CONFIG.GYRO_BIAS_MAX_DPS, CONFIG.GYRO_BIAS_MAX_DPS);
      }
    } else {
      this.stillMs = 0;
    }
  }

  endCalibration() {
    this.bias = this.biasN > 0 ? clamp(this.biasSum / this.biasN, -CONFIG.GYRO_BIAS_MAX_DPS, CONFIG.GYRO_BIAS_MAX_DPS) : 0;
    this.calibrating = false;
  }

  pushCompass(deg, tMs) {
    if (this.deg === null) {
      this.deg = deg;
      this.lastCompassT = tMs;
      this.err = 0;
      return;
    }
    const dt = Math.min((tMs - this.lastCompassT) / 1000, 1);
    this.lastCompassT = tMs;
    const err = wrap180(deg - this.deg);
    this.err = err;

    // Sécurité : écart important ET porteur qui ne tourne pas (sinon la boussole est
    // simplement en retard sur le gyroscope, ce n'est pas une erreur de la fusion).
    const turning = Math.abs(this.rate) >= CONFIG.GYRO_GUARD_TURN_DPS;
    if (Math.abs(err) > CONFIG.GYRO_GUARD_DEG && !turning) {
      this.badTime += dt;
      if (this.badTime > CONFIG.GYRO_GUARD_S) {
        this.deg = deg;
        this.badTime = 0;
        this.resyncs += 1;
        return;
      }
    } else {
      this.badTime = 0;
    }

    // pendant l'immobilité initiale : on suit la boussole ; ensuite : correction lente
    const k = this.calibrating ? 0.2 : Math.min(0.5, dt / this.tau);
    this.deg = normDeg(this.deg + err * k);
  }
}
