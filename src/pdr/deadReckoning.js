import { CONFIG } from './config';

// Cap θ en degrés depuis le nord, sens horaire (REQ-F-POS-02).
export class DeadReckoning {
  constructor(x0 = 0, y0 = 0) {
    // champs déclarés ici aussi pour que le typage (allowJs) les voie définis
    this.x = 0;
    this.y = 0;
    this.steps = 0;
    this.trail = [];
    this.reset(x0, y0);
  }
  reset(x0 = 0, y0 = 0) {
    this.x = x0;
    this.y = y0;
    this.steps = 0;
    this.trail = [{ x: x0, y: y0 }];
  }
  step(headingDeg, stepLengthM) {
    const th = (headingDeg * Math.PI) / 180;
    this.x += stepLengthM * Math.sin(th); // X_k = X_{k-1} + L sin θ
    this.y += stepLengthM * Math.cos(th); // Y_k = Y_{k-1} + L cos θ
    this.steps += 1;
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > CONFIG.TRAIL_MAX_POINTS) this.trail.shift();
  }
}
