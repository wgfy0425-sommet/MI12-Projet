# Dossier de modélisation

| Fichier | Contenu | État |
|---|---|---|
| `../Projet_Exigences_Mingrun_Li_et_Yu_Zhao.docx` | **Exigences finales (V2)** : REQ-FCT-01..13, REQ-EXT-01..02, REQ-DR-EXT-03..11 | version de référence |
| `MI12_PRJ_DEAD_RECKONING.reqw` | Exigences V1 (ReqView, 2026-10-11, 19 exigences) | historique |
| `MI12_PRJ_DEAD_RECKONING_v2.reqw` | Brouillon intermédiaire (anciens identifiants ACQ / STEP / POS / TIME) | **abandonné**, remplacé par le .docx |
| `MI12_PDR_sequence.mmd` | Diagramme de séquence UML (Mermaid) | à jour (2026-11-27) |
| `MI12_PDR.aadl` | Architecture AADL : threads, périodes, temps d'exécution, flux de bout en bout | à jour (2026-12-11), pas vérifié dans OSATE |

## Diagramme de séquence

Trois phases : démarrage (choix du départ sur le plan, θ0), boucle de marche toutes les 20 ms
(détection du pas, cap au moment du pic, longueur du pas, nouvelle position, affichage
immédiat), fin de session (arrêt, calibration, export du journal, remise à zéro).
Chaque message porte l'exigence qu'il réalise.

Aperçu : coller le contenu du fichier sur https://mermaid.live.

## AADL

- 4 threads : `Acquisition_Thread` et `Step_Detection_Thread` (périodiques, 20 ms),
  `Dead_Reckoning_Thread` (sporadique, au moins 320 ms entre deux pas),
  `UI_Thread` (hybride : toutes les 100 ms et à chaque pas).
- Temps d'exécution : pire cas mesuré sur l'iPhone (1,32 ms), arrondi à 1,4 ms. Détails dans
  `../wcet.md`.
- Flux de bout en bout `pas_vers_affichage` avec une latence maximale de 250 ms
  (REQ-DR-EXT-06 ; mesuré : 77 ms).
- Dans l'application, ces trois calculs tournent dans la même fonction JavaScript ; le modèle
  les sépare pour montrer les rôles.
- Mise à jour du 2026-12-11 :
  - device `Diagnostic_Sensors` (DeviceMotion + magnétomètre brut), relié à
    `Acquisition_Thread` : ses valeurs vont seulement dans le journal, pas dans le calcul de
    la position ;
  - port `Mode_In` sur `Dead_Reckoning_Thread` (depuis l'écran tactile) : le mode d'affichage
    (carte du monde / canevas vierge / plan PG1) change la conversion du cap ;
  - les temps d'exécution sont ceux du 2026-11-27 ; ils n'ont pas été remesurés après l'ajout
    des colonnes de diagnostic du journal (2026-12-04).

## Points à vérifier dans OSATE

1. Le fichier se charge sans erreur de syntaxe.
2. Le flux `pas_vers_affichage` est accepté (analyse de latence : *Analyses > Timing > Check Flow Latency*).
3. Le protocole `Hybrid` du thread d'affichage est accepté par la version d'OSATE utilisée ;
   sinon, le remplacer par `Periodic` (100 ms) et le noter dans le rapport.
