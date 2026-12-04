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
  extra?: ExtraSensors | null; // diagnostic, si CONFIG.LOG_EXTRA_SENSORS
};

// Dernières valeurs des capteurs de diagnostic au moment de l'échantillon (null = pas encore reçu).
// Repère du téléphone iOS : x vers la droite, y vers le haut de l'écran, z sort de l'écran.
export type ExtraSensors = {
  gyro: { x: number; y: number; z: number } | null;    // DeviceMotion.rotationRate, °/s, biais retiré par iOS
  grav: { x: number; y: number; z: number } | null;    // gravité filtrée par iOS, en g
  yawRate: number | null;                             // vitesse de rotation autour de la verticale, °/s, + = sens horaire (cap qui augmente)
  mag: { x: number; y: number; z: number } | null;     // champ magnétique calibré, µT
  headRaw: number | null;                             // cap magnétique brut iOS (non lissé), °
  headAcc: number | null;                             // précision annoncée par iOS pour ce cap, °
};

const HEADER_BASE = 't_ms,ax_g,ay_g,az_g,dyn_g,v1,v2,pas,cap_boussole_deg,cap_pas_deg,L_m,f_hz,x_m,y_m';
// Colonnes ajoutées en fin de ligne : les scripts qui lisent les anciens journaux restent valables.
const HEADER_EXTRA =
  ',gyro_x_dps,gyro_y_dps,gyro_z_dps,grav_x_g,grav_y_g,grav_z_g,lacet_dps,mag_x_uT,mag_y_uT,mag_z_uT,mag_norme_uT,cap_brut_deg,cap_precision_deg';
const HEADER = CONFIG.LOG_EXTRA_SENSORS ? HEADER_BASE + HEADER_EXTRA : HEADER_BASE;

const num = (v: number | null | undefined, n: number) => (v == null || !Number.isFinite(v) ? '' : v.toFixed(n));
const vec = (v: { x: number; y: number; z: number } | null, n: number) =>
  v ? [v.x.toFixed(n), v.y.toFixed(n), v.z.toFixed(n)] : ['', '', ''];

function extraCols(e: ExtraSensors | null | undefined): string[] {
  if (!e) return Array(13).fill('');
  const norm = e.mag ? Math.hypot(e.mag.x, e.mag.y, e.mag.z) : null;
  return [
    ...vec(e.gyro, 2), ...vec(e.grav, 4), num(e.yawRate, 2),
    ...vec(e.mag, 2), num(norm, 2), num(e.headRaw, 1), num(e.headAcc, 1),
  ];
}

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
        ...(CONFIG.LOG_EXTRA_SENSORS ? extraCols(r.extra) : []),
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
