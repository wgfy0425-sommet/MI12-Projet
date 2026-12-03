# Échelle du plan PG1 : diagnostic et correction (2026-12-03)

## Problème

En mode « plan PG1 », un trajet réel dans le bâtiment est sorti du bâtiment sur le plan.
Pas de journal CSV de ce trajet : le diagnostic a été fait hors ligne.

## Méthode

On superpose le plan vectoriel (`src/map/pg1Plan.ts`, tracé d'après le plan d'évacuation) aux
emprises des bâtiments Icare (I), Joliot (J), Kant (K) et Lapicque (L), publiées par OpenStreetMap
(source : cadastre DGI). Le départ du plan est placé sur `START_GEO`. On cherche ensuite l'échelle,
l'angle et le décalage qui donnent le meilleur recouvrement (IoU, grille de 0,5 m).

| | Échelle | Haut du plan (cap vrai) | Décalage | IoU |
|---|---|---|---|---|
| Plan du 2026-11-27 | × 1 (27,1 m) | 34,5° (33° mag + 1,5°) | 0 m | 0,30 |
| Meilleur ajustement | **× 1,31 ± 0,02** | 42° | 3,4 m | **0,76** |

Images : `evidence/2026-12-03-plan-vs-cadastre-avant.png` et `evidence/2026-12-03-plan-vs-cadastre-ajuste.png`
(rouge = cadastre, bleu = plan).

Après ajustement, I, J et la rotonde se superposent presque exactement. Les **formes** du plan
d'évacuation sont donc justes. Seule l'**échelle** était fausse : le plan était 31 % trop petit.
Contrôle : l'aile J mesure 57,2 m × 17,6 m au cadastre, 55,3 m × 16,6 m sur le plan corrigé.

## Cause

Le repère d'échelle (240 px sur la photo) avait été mesuré à 27,1 m en marchant avec
l'application. Selon le cadastre, il mesure 35,5 m. Le chemin parcouru ne correspondait sans doute
pas exactement aux deux repères rouges de la photo. Avec un plan 31 % trop petit, un trajet de 30 m
dans l'aile J dépasse le bout du bâtiment sur le plan.

## Correction

`SCALE_REF_M` passe de 27,1 m à **35,5 m**. Rien d'autre ne change : formes, départ (coin du hall)
et orientation.

## Orientation : on garde 33° magnétique

L'ajustement géométrique donne un haut du plan à 42° vrai, soit 40,5° magnétique. La boussole,
mesurée dans le bâtiment, donne 33°. L'axe de l'aile J donne la même chose : 125° à la boussole,
alors que la géométrie donne 130,5° magnétique. La boussole lit donc environ 6–7° trop bas **dans
ce bâtiment** (structure métallique).

En mode plan, on compare des lectures de boussole prises au même endroit. La valeur mesurée sur
place (33°) inclut ce biais local : c'est la bonne valeur à garder.

En mode Apple Plans, ce biais n'est pas corrigé. Un trajet dans PG1 peut donc apparaître tourné
d'environ 6–7° dans le sens antihoraire. C'est à vérifier lors du prochain essai.

## Limites

- Le cadastre (mise à jour 2009) et le plan d'évacuation sont tous deux schématiques à ~1 m près.
- L'échelle et l'angle ont été ajustés ensemble.
- La correction est à valider sur place : refaire un trajet connu en mode plan PG1.

Données : © contributeurs OpenStreetMap (ODbL), bâtiments issus du cadastre DGI.
