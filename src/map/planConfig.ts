import { PG1 } from './pg1Plan';

// Configuration du plan intérieur (PG1, bâtiments I / J / K / L), dessiné en vectoriel
// à partir du plan d'évacuation (src/map/pg1Plan.ts).
const METERS_PER_PX = 0.05; // résolution du repère de dessin (1 unité = 5 cm)

export const PLAN = {
  image: null,
  widthPx: Math.round(PG1.widthM / METERS_PER_PX),
  heightPx: Math.round(PG1.heightM / METERS_PER_PX),
  metersPerPixel: METERS_PER_PX,
  // Orientation du plan.
  //  - upBearingMagDeg = null : mode « θ0 » — l'utilisateur regarde, pendant l'initialisation,
  //    dans la direction refDirectionDeg du plan (° depuis le haut, sens horaire ; boutons ±15°).
  //  - upBearingMagDeg = nombre : cap magnétique du haut du plan ; la boussole est alors
  //    utilisée en absolu (cap plan = cap magnétique − upBearingMagDeg), sans dépendre de θ0.
  // Mesuré le 2026-11-27 au point de départ, face au couloir vers J (haut du plan) :
  // boussole 33,6°, θ0 (moyenne 1 s) 32,2°. Cohérent avec l'axe de l'aile J mesuré pendant les
  // essais (≈ 125° magnétique -> 92° sur le plan, c.-à-d. horizontal comme sur le plan).
  upBearingMagDeg: 33 as number | null,
  refDirectionDeg: 0,
  defaultStart: PG1.start, // hall d'accueil (même point physique que START_GEO)
};
