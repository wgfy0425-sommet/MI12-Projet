import { CONFIG } from './config.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Médiane des n premiers éléments (n <= 4 : tri par insertion sur une copie, coût borné).
function median(buf, n) {
  const a = [];
  for (let j = 0; j < n; j++) {
    const v = buf[j];
    let k = a.length;
    while (k > 0 && a[k - 1] > v) k -= 1;
    a.splice(k, 0, v);
  }
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
}

// Longueur de chaque pas à partir des caractéristiques de la marche (fréquence de pas)
// et de paramètres de calibration (REQ-FCT-06).
//
//   f   = 1000 / médiane des STEP_FREQ_WINDOW derniers intervalles entre pas (ms)
//   L   = k · (A + B · f)          borné à [STEP_LEN_MIN_M, STEP_LEN_MAX_M]
//
// Un intervalle plus long que STEP_MAX_INTERVAL_MS signifie que le piéton s'est arrêté :
// on oublie l'historique et on repart de STEP_FREQ_DEFAULT_HZ. Un intervalle plus court que
// STEP_FREQ_MIN_INTERVAL_MS n'est pas un pas de marche (double pic au démarrage, essai du
// 2026-11-27 : 120 ms -> 3 Hz -> L = 1,05 m) : il n'entre pas dans l'estimation.
// Tampon de taille fixe : coût O(STEP_FREQ_WINDOW) par pas, borné.
export class StepLengthModel {
  constructor(k = 1, cfg = CONFIG) {
    this.cfg = cfg;
    this.k = clamp(k, cfg.CALIB_K_MIN, cfg.CALIB_K_MAX);
    this.buf = new Float64Array(cfg.STEP_FREQ_WINDOW);
    this.n = 0;
    this.i = 0;
    this.lastT = null;
    this.freq = cfg.STEP_FREQ_DEFAULT_HZ; // dernière fréquence utilisée (Hz)
    this.length = this.lengthAt(this.freq); // dernière longueur calculée (m)
  }

  reset() {
    this.n = 0;
    this.i = 0;
    this.lastT = null;
    this.freq = this.cfg.STEP_FREQ_DEFAULT_HZ;
    this.length = this.lengthAt(this.freq);
  }

  setK(k) {
    this.k = clamp(k, this.cfg.CALIB_K_MIN, this.cfg.CALIB_K_MAX);
  }

  // Longueur du modèle pour une fréquence donnée (sans mémoire).
  lengthAt(freqHz) {
    const c = this.cfg;
    const f = clamp(freqHz, c.STEP_FREQ_MIN_HZ, c.STEP_FREQ_MAX_HZ);
    return clamp(this.k * (c.STEP_LEN_A_M + c.STEP_LEN_B_M_PER_HZ * f), c.STEP_LEN_MIN_M, c.STEP_LEN_MAX_M);
  }

  // Appelé à chaque pas ; tMs = instant du pic du pas (ms, horloge du capteur). Retourne L (m).
  next(tMs) {
    const c = this.cfg;
    if (this.lastT !== null) {
      const dt = tMs - this.lastT;
      if (dt > c.STEP_MAX_INTERVAL_MS) {
        this.n = 0; // arrêt : la fréquence d'avant ne décrit plus la marche
        this.i = 0;
      } else if (dt >= c.STEP_FREQ_MIN_INTERVAL_MS) {
        this.buf[this.i] = dt;
        this.i = (this.i + 1) % this.buf.length;
        if (this.n < this.buf.length) this.n += 1;
      }
    }
    this.lastT = tMs;

    let f = c.STEP_FREQ_DEFAULT_HZ;
    if (this.n > 0) f = 1000 / median(this.buf, this.n);
    this.freq = clamp(f, c.STEP_FREQ_MIN_HZ, c.STEP_FREQ_MAX_HZ);
    this.length = this.lengthAt(this.freq);
    return this.length;
  }
}

// Nouveau facteur de calibration après un parcours de longueur connue :
// k' = k · distance réelle / distance estimée. Retourne null si l'essai est inexploitable.
export function calibrateK(kOld, realM, estimatedM, cfg = CONFIG) {
  if (!(realM > 0) || !(estimatedM > 0) || !(kOld > 0)) return null;
  return clamp((kOld * realM) / estimatedM, cfg.CALIB_K_MIN, cfg.CALIB_K_MAX);
}
