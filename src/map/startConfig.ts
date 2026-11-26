import type { Geo } from './NativeMap';

// Point de départ ancré du hall PG1 (centre Pierre Guillaumat 1, Compiègne).
// Sert de référence reproductible entre deux campagnes de mesure : le départ des
// essais « carte du monde » est toujours ce point, sans appel GPS.
// REQ-NF-ENV-01 : aucune position GPS n'est lue ; ces coordonnées sont des constantes.
export const START_GEO: Geo = { latitude: 49.40020289, longitude: 2.80016792 };

// Libellé affiché dans l'interface.
export const START_GEO_LABEL = 'Ancre PG1';
