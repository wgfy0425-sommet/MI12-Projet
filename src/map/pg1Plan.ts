// Plan intérieur de Pierre Guillaumat 1 (UTC), bâtiments I / J / K / L (REQ-FCT-05/11/12).
//
// Tracé schématique à partir d'une photo du plan d'évacuation affiché dans le bâtiment
// (photo 1200 x 1600 px, 2026-11-27). Les sommets sont gardés en pixels de la photo pour que le
// tracé reste vérifiable ; ils sont convertis en mètres (origine en bas à gauche, x à droite,
// y vers le haut, comme le reste de l'application).
//
// Échelle : façade sud de l'aile J, entre les deux repères rouges de la photo (x = 374 et 614 px,
// soit 240 px) = 35,5 m.
//  - 1re version (2026-11-27) : 27,1 m, mesuré en marchant avec l'application. Trop petit : le
//    trajet réel sortait du bâtiment sur le plan.
//  - Correction (2026-12-03) : le plan a été superposé aux emprises cadastrales des bâtiments
//    Icare (I), Joliot (J), Kant (K), Lapicque (L) (OpenStreetMap, source cadastre DGI). Le meilleur
//    recouvrement est obtenu pour une échelle × 1,31 ± 0,02 (IoU 0,30 -> 0,76), soit 27,1 × 1,31 = 35,5 m.
//    Les formes du plan d'évacuation sont donc justes ; seule l'échelle était fausse.
// Seul SCALE_REF_M change si une mesure au mètre ruban devient disponible.

export type P = { x: number; y: number };
export type PlanShape =
  | { kind: 'poly'; pts: P[]; role: 'building' | 'hall' | 'corridor' }
  | { kind: 'circle'; c: P; r: number; role: 'building' };
export type PlanLabel = { at: P; text: string; size: 'big' | 'small' };

const SCALE_REF_PX = 614 - 374;
export const SCALE_REF_M = 35.5;
const M_PER_PX = SCALE_REF_M / SCALE_REF_PX;

// Cadre retenu sur la photo (px) : tout le bâtiment avec une petite marge.
const X0 = 258;
const X1 = 830;
const Y0 = 520;
const Y1 = 1352;

const toM = ([px, py]: [number, number]): P => ({ x: (px - X0) * M_PER_PX, y: (Y1 - py) * M_PER_PX });
const poly = (pts: [number, number][], role: 'building' | 'hall' | 'corridor'): PlanShape => ({
  kind: 'poly',
  pts: pts.map(toM),
  role,
});
const circle = (c: [number, number], r: number): PlanShape => ({ kind: 'circle', c: toM(c), r: r * M_PER_PX, role: 'building' });

export const PG1 = {
  widthM: (X1 - X0) * M_PER_PX,
  heightM: (Y1 - Y0) * M_PER_PX,
  metersPerPhotoPx: M_PER_PX,
  // Ordre de dessin : les cercles d'abord (la rotonde est à moitié recouverte par son bâtiment).
  shapes: [
    circle([720, 1028], 72), // rotonde
    circle([365, 1245], 95), // L (amphithéâtres)
    poly([[358, 533], [505, 533], [527, 540], [655, 628], [655, 783], [610, 783], [610, 748], [455, 655], [358, 655]], 'building'), // I
    poly([[363, 783], [737, 783], [737, 895], [363, 895]], 'building'), // J
    poly([[418, 977], [607, 1022], [612, 1095], [410, 1068]], 'building'), // K
    poly([[630, 1028], [818, 1028], [818, 1108], [632, 1108]], 'building'), // bâtiment de la rotonde
    poly([[430, 1175], [505, 1160], [518, 1222], [450, 1290]], 'building'), // liaison L – hall
    poly([[612, 895], [632, 895], [632, 1108], [612, 1095]], 'corridor'), // couloir J – hall
    poly([[520, 1093], [612, 1095], [632, 1108], [632, 1222], [518, 1222], [500, 1185], [522, 1150]], 'hall'), // accueil
  ] as PlanShape[],
  labels: [
    { at: toM([320, 600]), text: 'I', size: 'big' },
    { at: toM([330, 845]), text: 'J', size: 'big' },
    { at: toM([375, 1035]), text: 'K', size: 'big' },
    { at: toM([290, 1135]), text: 'L', size: 'big' },
    { at: toM([575, 1135]), text: 'Accueil', size: 'small' },
  ] as PlanLabel[],
  // Point de départ des essais : coin bas-droit du hall d'accueil (sommet [632, 1222] du hall),
  // décalé de 0,5 m vers l'intérieur. Même point physique que START_GEO (carte du monde).
  start: ((c: P): P => ({ x: c.x - 0.5, y: c.y + 0.5 }))(toM([632, 1222])),
  // Repère d'échelle (façade sud de J) : sert aux tests et au rapport.
  scaleRef: [toM([374, 925]), toM([614, 925])] as [P, P],
};

// Point dans un polygone (lancer de rayon) : utilisé par les tests.
export function inPoly(p: P, pts: P[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
