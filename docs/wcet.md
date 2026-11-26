# Analyse temporelle (WCET) — mesure empirique

> Source : `node scripts/wcet-bench.mjs` (2026-11-13, Windows, Node 24 / V8).
> Ce document alimente `MI12_PDR.aadl` (`Compute_Execution_Time`) et le chapitre « analyse temporelle » du rapport.

## Méthode

- Les fonctions PDR sont **pures** (`src/pdr/`) : on les importe directement en Node, sans React ni capteurs.
- Mesure par **lots de 1000 appels** chronométrés avec `performance.now()`, divisés par le nombre d'appels : la granularité de l'horloge (~0,1 µs) rend toute mesure d'un appel isolé non significative.
- 2000 lots par fonction (1000 pour le cas « tracé plein »), 50 lots de chauffe avant mesure.
- Le « max » d'un lot inclut donc les pauses GC/ordonnanceur : c'est ce qui nous intéresse pour un WCET empirique.

**Limite à écrire noir sur blanc dans le rapport** : JavaScript/Hermes n'est pas déterministe (GC, boucle d'événements, JIT), et Node/V8 est plus rapide que Hermes sur iPhone. Ce ne sont donc **pas** des bornes statiques, mais des maxima observés sur un grand nombre d'itérations, à majorer avant report dans l'AADL.

## Résultats (µs par appel)

| Fonction | moyenne | p50 | p95 | p99 | max |
|---|---|---|---|---|---|
| `StepDetector.process()` | 0,028 | 0,025 | 0,040 | 0,084 | 0,304 |
| `HeadingFilter.push()` | 0,044 | 0,044 | 0,049 | 0,056 | 0,190 |
| `HeadingReference.push()` | 0,004 | 0,004 | 0,006 | 0,006 | 0,120 |
| `FusedHeading.pushGyro()` | 0,013 | 0,012 | 0,018 | 0,023 | 0,170 |
| `FusedHeading.pushCompass()` | 0,053 | 0,051 | 0,059 | 0,106 | 0,218 |
| `DeadReckoning.step()` (tracé court) | 0,085 | 0,080 | 0,104 | 0,254 | 0,453 |
| `DeadReckoning.step()` (tracé plein, 2000 pts) | 0,092 | 0,081 | 0,096 | 0,149 | **4,08** |

## Synthèse pour l'AADL

| Thread | Coût par tour | Occupation de la période |
|---|---|---|
| `Step_Detection_Thread` (20 ms) = `process` + filtre cap | moyenne 0,072 µs, p99 0,141 µs, max 0,494 µs | 0,002 % |
| `Dead_Reckoning_Thread` (sporadique, 1 pas) | moyenne 0,092 µs, max 4,08 µs | — |

Valeurs retenues dans l'AADL, avec marge ×3 pour Hermes et pour le GC :

```
Acquisition_Thread     : Compute_Execution_Time => 5 us .. 15 us
Step_Detection_Thread  : Compute_Execution_Time => 5 us .. 15 us
Dead_Reckoning_Thread  : Compute_Execution_Time => 5 us .. 15 us
```

Toutes restent trois ordres de grandeur sous la contrainte `TIME-02` (WCET < 20 ms).

## Écarts avec la mesure embarquée

L'application affiche un « Traitement max » qui a valu 71 µs à 1097 µs selon les essais. Ce chiffre est
**deux à quatre ordres de grandeur au-dessus** de la mesure pure (0,03–0,09 µs/appel) : il mesure en
réalité le callback complet dans le runtime React Native (pont JS, horloge, ordonnanceur, GC), pas
l'algorithme. Conclusion pour le rapport : **ne pas utiliser ce chiffre comme WCET** ; il sert seulement
d'ordre de grandeur du coût d'un échantillon côté application.

## Cas « tracé plein » (REQ-NF-TIME-03)

Quand `trail` atteint `TRAIL_MAX_POINTS = 2000`, chaque pas fait un `push` + `shift` : le tableau est
réalloué/décalé, d'où un coût moyen identique mais un max local plus élevé (4,08 µs contre 0,45 µs).
C'est l'illustration concrète de la contrainte « boucles bornées » : la mémoire est bornée, donc le
coût aussi, mais le décalage reste l'opération la plus chère du module.
