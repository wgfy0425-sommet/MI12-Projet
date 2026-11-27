import { CONFIG } from '../pdr/config.js';

// Journal d'une session, un enregistrement par échantillon accéléromètre (≈ 50 Hz).
// Sert à rejouer les essais hors ligne (calibration de A/B, analyse des virages,
// figures du rapport). Mémoire bornée : au-delà de LOG_MAX_ROWS on arrête d'enregistrer.
export type LogRow = {
  t: number;        // instant capteur (ms)
  ax: number; ay: number; az: number; // g
  dyn: number;      // accélération dynamique lissée (g)
  v1: boolean;
  v2: boolean;
  step: boolean;    // la position a été mise à jour sur cet échantillon
  compass: number | null;     // cap boussole lissé courant (°, nord magnétique)
  stepHeading: number | null; // cap appliqué au pas, dans le repère de la carte (°), si pas
  L: number;        // longueur du pas appliqué (0 si aucun)
  freq: number;     // fréquence de pas estimée (Hz)
  x: number; y: number; // position (m)
};

const HEADER = 't_ms,ax_g,ay_g,az_g,dyn_g,v1,v2,pas,cap_boussole_deg,cap_pas_deg,L_m,f_hz,x_m,y_m';

export class SessionLog {
  private rows: string[] = [];
  truncated = false;

  clear() {
    this.rows = [];
    this.truncated = false;
  }

  get length() {
    return this.rows.length;
  }

  add(r: LogRow) {
    if (this.rows.length >= CONFIG.LOG_MAX_ROWS) {
      this.truncated = true;
      return;
    }
    this.rows.push(
      [
        r.t.toFixed(1), r.ax.toFixed(4), r.ay.toFixed(4), r.az.toFixed(4), r.dyn.toFixed(4),
        r.v1 ? 1 : 0, r.v2 ? 1 : 0, r.step ? 1 : 0,
        r.compass == null ? '' : r.compass.toFixed(1),
        r.step && r.stepHeading != null ? r.stepHeading.toFixed(1) : '',
        r.step ? r.L.toFixed(3) : '', r.freq.toFixed(2), r.x.toFixed(3), r.y.toFixed(3),
      ].join(','),
    );
  }

  // meta : lignes « # clé = valeur » en tête de fichier (paramètres de la session).
  toCsv(meta: Record<string, string | number>) {
    const head = Object.entries(meta).map(([k, v]) => `# ${k} = ${v}`);
    if (this.truncated) head.push(`# tronqué à ${CONFIG.LOG_MAX_ROWS} lignes`);
    return [...head, HEADER, ...this.rows].join('\n') + '\n';
  }
}
