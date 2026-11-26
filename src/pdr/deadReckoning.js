import { CONFIG } from './config.js';

// Mise à jour de la position à chaque pas (REQ-FCT-08).
// Cap θ en degrés depuis le nord (ou le haut du plan), sens horaire :
//   X_k = X_{k-1} + L_k · sin θ_k ,  Y_k = Y_{k-1} + L_k · cos θ_k
export class DeadReckoning {
  constructor(x0 = 0, y0 = 0) {
    // champs déclarés ici aussi pour que le typage (allowJs) les voie définis
    this.x0 = 0;
    this.y0 = 0;
    this.x = 0;
    this.y = 0;
    this.steps = 0;
    this.distance = 0; // distance parcourue estimée = Σ L_k (REQ-DR-EXT-03)
    this.trail = [];
    this.reset(x0, y0);
  }
  reset(x0 = 0, y0 = 0) {
    this.x0 = x0;
    this.y0 = y0;
    this.x = x0;
    this.y = y0;
    this.steps = 0;
    this.distance = 0;
    this.trail = [{ x: x0, y: y0 }];
  }
  step(headingDeg, stepLengthM) {
    const th = (headingDeg * Math.PI) / 180;
    this.x += stepLengthM * Math.sin(th);
    this.y += stepLengthM * Math.cos(th);
    this.steps += 1;
    this.distance += stepLengthM;
    this.trail.push({ x: this.x, y: this.y });
    // mémoire bornée : on oublie les points les plus anciens (le départ reste dans x0, y0)
    if (this.trail.length > CONFIG.TRAIL_MAX_POINTS) this.trail.shift();
  }
  // Erreur de fermeture (REQ-DR-EXT-04) : distance entre la position courante et le départ.
  get closure() {
    return Math.hypot(this.x - this.x0, this.y - this.y0);
  }
}
