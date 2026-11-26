// Paramètres du PDR (valeurs issues des exigences ReqView, version 2)
export const CONFIG = {
  SAMPLE_PERIOD_MS: 20,        // REQ-F-ACQ-01 / REQ-NF-TIME-01 : Te = 20 ms (50 Hz)
  GRAVITY_WINDOW: 50,          // REQ-F-ACQ-03 : baseline 1 g, moyenne glissante 1 s
  SMOOTH_WINDOW: 5,            // REQ-F-ACQ-03 : lissage 100 ms
  PEAK_THRESHOLD_G: 0.15,      // REQ-F-STEP-01 : seuil de pic (à calibrer)
  MIN_STEP_INTERVAL_MS: 320,   // V2 (REQ-F-STEP-02/03) : fenêtre de fusion ; V1 l'ignore
  STEP_LENGTH_M: 0.75,         // REQ-F-POS-01 : 0,7 à 0,9 m, défaut 0,75 m
  HEADING_INIT_MS: 1000,       // REQ-F-INIT-02 : θ0 = moyenne sur 1 s à l'arrêt
  HEADING_SMOOTH_ALPHA: 0.2,   // lissage exponentiel du cap
  MAG_DECLINATION_DEG: 1.5,    // carte nord en haut : cap vrai = cap magnétique + déclinaison (≈ +1 à +2° à Compiègne, à ajuster)

  // --- Fusion cap boussole + gyroscope ---
  // DÉCISION du 2026-11-13 : la fusion est ABANDONNÉE pour le calcul de position.
  // Deux campagnes de mesure l'ont trouvée moins bonne que la boussole seule
  // (tests/2026-11-13-gyro-fusion.md). Le code et les réglages sont conservés pour
  // pouvoir la remettre en service et la présenter comme « implémentée puis écartée » :
  // passer ENABLE_GYRO_FUSION à true réactive l'abonnement au gyroscope et son bouton.
  ENABLE_GYRO_FUSION: false,

  // Mesures du 2026-11-13 (tests/2026-11-13-gyro-fusion.md) : avec TAU = 120 s la fusion dérivait
  // de ~58° en une boucle fermée (~1 °/s de biais résiduel). 120 s ne corrige que ~39 % de
  // l'erreur en une minute : beaucoup trop court. On retombe à 10 s et on ajoute les garde-fous.
  GYRO_TAU_S: 10,              // constante de temps de la correction boussole (s)
  GYRO_GUARD_DEG: 20,          // écart fusion/boussole qui déclenche un recalage (était 60°)
  GYRO_GUARD_S: 1,             // il faut le dépasser pendant cette durée (était 2 s)
  GYRO_GUARD_TURN_DPS: 5,      // pas de recalage pendant un virage franc (la boussole est en retard)
  GRAVITY_LP_TAU_S: 3,         // passe-bas de la direction de gravité : rejette l'oscillation de marche (~1,8 Hz)
  GYRO_AXIS_MIN_COS: 0.5,      // rotation retenue seulement si son axe est à < 60° de la verticale
  // (simulation scripts/sim-gyro.mjs : ce garde-fou ne change presque rien à la dérive, il
  //  élimine surtout le tangage pur ; ce sont GYRO_TAU_S et le biais qui font le travail)
  GYRO_STILL_MOTION_G: 0.05,   // immobilité : |accélération dynamique| < 0,05 g
  GYRO_BIAS_STILL_MAX_DPS: 8,  // ... et |rotation| < 8 °/s (une main immobile tremble encore quelques °/s)
  GYRO_BIAS_STILL_WINDOW_MS: 500, // ... pendant au moins 0,5 s
  GYRO_BIAS_ALPHA: 0.02,       // gain de la ré-estimation continue du biais à l'arrêt
  GYRO_BIAS_MAX_DPS: 10,       // borne du biais estimé
  HEADING_FALLBACK_DEG: 15,    // repli sur la boussole pour la position si la fusion s'écarte de plus

  TRAIL_MAX_POINTS: 2000,      // REQ-NF-TIME-03 : mémoire bornée
};
