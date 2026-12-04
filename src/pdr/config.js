// Paramètres du PDR.
// Exigences de référence : docs/Projet_Exigences_Mingrun_Li_et_Yu_Zhao.docx
// (REQ-FCT-xx, REQ-EXT-xx, REQ-DR-EXT-xx). Les valeurs ci-dessous sont des choix de
// conception (pas des exigences) : elles sont justifiées dans le rapport et dans tests/.
export const CONFIG = {
  // --- Acquisition (REQ-FCT-01, REQ-EXT-01 : 50 Hz visés) ---
  SAMPLE_PERIOD_MS: 20,        // Te = 20 ms demandé au capteur
  RATE_WINDOW: 50,             // fréquence mesurée sur les 50 derniers échantillons (≈ 1 s)

  // --- Détection de pas (REQ-FCT-03/04) ---
  GRAVITY_WINDOW: 50,          // ligne de base 1 g : moyenne glissante 1 s
  SMOOTH_WINDOW: 5,            // lissage 100 ms
  PEAK_THRESHOLD_G: 0.15,      // seuil de pic
  MIN_STEP_INTERVAL_MS: 320,   // V2 : fenêtre de fusion des pics ; V1 l'ignore
  // Ancre de la fenêtre V2 : 'first' = premier pic du groupe (version d'origine) ;
  // 'max' = pic d'amplitude maximale (la fenêtre est prolongée si un pic plus fort arrive),
  // ce qui garantit >= MIN_STEP_INTERVAL_MS entre les pics retenus de deux pas.
  // Comparaison hors ligne : node scripts/replay.mjs (tests/data/*.csv).
  V2_ANCHOR: 'first',

  // --- Longueur de pas (REQ-FCT-06) ---
  // Modèle linéaire en fréquence de pas : L = k · (A + B · f), borné.
  //  - A, B : paramètres du modèle. Valeurs initiales choisies pour que L(1,8 Hz) = 0,715 m
  //    (calibration du 2026-11-13 : 88 m / 123 pas) ; la pente B est un ordre de grandeur
  //    à confirmer par un essai à deux allures (voir tests/protocole-essais.md).
  //  - k : facteur de calibration utilisateur (distance réelle / distance estimée), réglé
  //    dans l'application et conservé sur le téléphone.
  STEP_LEN_A_M: 0.265,
  STEP_LEN_B_M_PER_HZ: 0.25,
  STEP_FREQ_DEFAULT_HZ: 1.8,   // fréquence supposée tant qu'on n'a pas deux pas consécutifs
  STEP_FREQ_MIN_HZ: 1.0,
  STEP_FREQ_MAX_HZ: 2.5,       // marche rapide ≈ 2,2 Hz ; au-delà ce n'est plus de la marche
  STEP_FREQ_WINDOW: 4,         // fréquence = médiane des 4 derniers intervalles
  STEP_FREQ_MIN_INTERVAL_MS: 400, // intervalle plus court = artefact (double pic au démarrage) : ignoré
  STEP_MAX_INTERVAL_MS: 1500,  // intervalle plus long = arrêt : on oublie l'historique
  STEP_LEN_MIN_M: 0.4,
  STEP_LEN_MAX_M: 1.1,
  CALIB_K_MIN: 0.5,
  CALIB_K_MAX: 1.5,
  STEP_LENGTH_M: 0.71,         // mode « longueur fixe » (comparaison) : valeur calibrée

  // --- Cap (REQ-FCT-02/07) ---
  HEADING_INIT_MS: 1000,       // θ0 = moyenne circulaire sur 1 s
  HEADING_SMOOTH_ALPHA: 0.2,   // lissage exponentiel du cap
  HEADING_HISTORY: 64,         // historique du cap pour retrouver le cap à l'instant du pic
  MAG_DECLINATION_DEG: 1.5,    // carte nord en haut : cap vrai = cap magnétique + déclinaison (≈ +1 à +2° à Compiègne)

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
  GYRO_STILL_MOTION_G: 0.05,   // immobilité : |accélération dynamique| < 0,05 g
  GYRO_BIAS_STILL_MAX_DPS: 8,  // ... et |rotation| < 8 °/s
  GYRO_BIAS_STILL_WINDOW_MS: 500, // ... pendant au moins 0,5 s
  GYRO_BIAS_ALPHA: 0.02,       // gain de la ré-estimation continue du biais à l'arrêt
  GYRO_BIAS_MAX_DPS: 10,       // borne du biais estimé
  HEADING_FALLBACK_DEG: 15,    // repli sur la boussole pour la position si la fusion s'écarte de plus

  // --- Bornes mémoire (boucles et tampons bornés) ---
  TRAIL_MAX_POINTS: 2000,      // points de trajectoire conservés pour l'affichage
  LOG_MAX_ROWS: 60000,         // journal CSV : 20 min à 50 Hz, au-delà on arrête d'enregistrer
  // Colonnes de diagnostic pour la future correction du cap (gyro iOS + détection des
  // perturbations magnétiques, tests/2026-12-04-*) : DeviceMotion et magnétomètre sont lus
  // et journalisés seulement ; ils ne modifient ni la position ni le cap.
  LOG_EXTRA_SENSORS: true,
};
