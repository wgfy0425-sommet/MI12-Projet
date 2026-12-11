# Analyse temporelle (WCET)

> Version finale du 2026-11-27. Exigences : `docs/Projet_Exigences_Mingrun_Li_et_Yu_Zhao.docx`.
> Ce document donne les valeurs reportées dans `docs/modeling/MI12_PDR.aadl`.

## 1. Ce qu'on veut vérifier

- Chaque échantillon de l'accéléromètre arrive toutes les **20 ms** (50 Hz, REQ-EXT-01).
  Son traitement doit donc durer **nettement moins de 20 ms**, sinon on perd des échantillons.
- Entre la détection d'un pas et la mise à jour de la position affichée, il doit s'écouler
  **250 ms au plus** (REQ-DR-EXT-06).

## 2. Ce qui est mesuré

Le traitement d'un échantillon se fait dans une seule fonction (le « callback » de
l'accéléromètre) :

1. norme de l'accélération, ligne de base 1 g, lissage ;
2. détection de pic (V2) ;
3. si un pas est confirmé : cap à l'instant du pic, longueur du pas, nouvelle position ;
4. écriture d'une ligne dans le journal.

Le cap est calculé par iOS (boussole) : il n'est **pas** dans notre périmètre.

## 3. Méthode

JavaScript n'est pas un langage temps réel : le ramasse-miettes (GC) et l'ordonnanceur peuvent
interrompre le calcul à tout moment. On ne peut donc pas calculer un WCET théorique. On fait
une **mesure empirique** (maximum observé sur beaucoup d'exécutions), de deux façons :

| | Mesure A : sur PC | Mesure B : sur l'iPhone |
|---|---|---|
| Où | Node.js 24 (moteur V8) | dans l'application (moteur Hermes) |
| Quoi | chaque fonction de `src/pdr/`, seule | le callback complet, à chaque échantillon |
| Comment | lots de 1000 appels, 2000 lots (`npm run wcet`) | `performance.now()` au début et à la fin du callback ; on garde le max (« Traitement max ») |
| Limite | V8 a un compilateur JIT, Hermes non : beaucoup plus rapide que le téléphone | ne couvre que les essais réalisés |

**La mesure B est la référence** : c'est le vrai téléphone, le vrai moteur, avec le GC.
La mesure A sert à comparer les fonctions entre elles et à vérifier que leur coût est borné.

## 4. Résultats

### Mesure A — par fonction, sur PC (µs par appel, 2026-11-27)

| Fonction | moyenne | p99 | max |
|---|---|---|---|
| `StepDetector.process()` (détection) | 0,042 | 0,102 | 0,273 |
| `HeadingFilter.push()` (lissage du cap) | 0,044 | 0,061 | 0,242 |
| `HeadingHistory.at()` (cap à l'instant du pic, pire cas) | 0,111 | 0,164 | 0,282 |
| `StepLengthModel.next()` (longueur du pas) | 0,091 | 0,168 | 0,307 |
| `DeadReckoning.step()` (nouvelle position, tracé plein) | 0,085 | 0,126 | 3,27 |

Toutes les fonctions ont des boucles bornées (tampons de taille fixe) : leur coût ne grandit pas
avec la durée de la marche. Le cas le plus cher est le tracé plein (2000 points) : on retire le
plus ancien point à chaque pas.

### Mesure B — callback complet, sur l'iPhone (« Traitement max »)

| Essai (2026-11-27) | Traitement max |
|---|---|
| Calibration 20 m (1er essai après rechargement) | **1 320 µs** |
| Rechargement suivant (immobile) | 1 151 µs |
| 20 m ×3 | 111 / 89 / 77 µs |
| Boucles ×3 | 96 / 108 / 110 µs |

Les valeurs autour de **1,2–1,3 ms** apparaissent seulement au **premier essai après le
rechargement** de l'application (compilation des fonctions au premier appel, GC). Ensuite le
maximum reste vers **0,1 ms**.

### Délai pas → affichage (REQ-DR-EXT-06)

Mesuré dans l'application : du moment où l'algorithme confirme un pas jusqu'au rendu de
l'écran qui l'affiche.

| Essais (7 captures) | Délai max |
|---|---|
| Calibration, 20 m ×3, boucles ×3 | 77 / 37 / 39 / 36 / 36 / 38 / 37 ms |

**Maximum 77 ms ≤ 250 ms.** Aucun pas n'a dépassé 250 ms.

Remarque : depuis le **pic** d'accélération, le délai est d'environ 360–380 ms, car la
version V2 attend jusqu'à 320 ms avant de confirmer un pas (fusion des doubles pics). L'exigence
parle de la détection « par l'algorithme », c'est-à-dire de la confirmation : c'est ce délai-là
qui est comparé à 250 ms.

## 5. Valeurs retenues pour l'AADL

On prend le pire cas mesuré sur l'iPhone, **arrondi à 1,4 ms**, comme borne de chaque thread
de calcul. C'est volontairement pessimiste : en réalité les trois threads se partagent ces 1,32 ms.

| Thread AADL | Période | Compute_Execution_Time | Occupation au pire |
|---|---|---|---|
| `Acquisition_Thread` | 20 ms | 0,05 ms .. 1,4 ms | 7 % |
| `Step_Detection_Thread` | 20 ms | 0,05 ms .. 1,4 ms | 7 % |
| `Dead_Reckoning_Thread` | ≥ 320 ms (sporadique) | 0,05 ms .. 1,4 ms | < 0,5 % |
| `UI_Thread` | 100 ms + à chaque pas | 1 ms .. 80 ms | — |

Même en additionnant les trois threads de calcul (4,2 ms), on reste **bien en dessous de
20 ms**. Pour l'affichage, la borne de 80 ms vient du délai max mesuré (77 ms).

Dans le fichier AADL, 0,05 ms .. 1,4 ms s'écrit `50 us .. 1400 us` (la propriété n'accepte que
des entiers). L'analyse de latence d'OSATE 2.20 avec ces valeurs donne 82,8 ms pour le flux
pas → affichage (140 ms si l'on prend les Deadline), sous la limite de 250 ms
(voir `modeling/README.md`).

## 6. Limites

- Ce sont des **maxima observés**, pas des bornes garanties.
- Les mesures B couvrent 9 essais d'une même journée, sur un seul iPhone.
- Le coût du rendu de l'écran dépend de React Native et n'est mesuré que globalement (délai
  pas → affichage).
- Une ancienne version de ce document reportait 5–15 µs dans l'AADL, à partir des seules
  mesures sur PC : c'était **sous-estimé d'environ 100 fois**. La valeur sur le téléphone est
  celle à retenir.
