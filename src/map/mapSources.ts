import { ImageSourcePropType } from 'react-native';
import { PLAN } from './planConfig';
import { PG1, PlanShape, PlanLabel } from './pg1Plan';

export type Pt = { x: number; y: number };

// Une "source de carte" = une image + son échelle. Les coordonnées sont en mètres,
// origine = coin bas-gauche de l'image, x vers la droite, y vers le haut.
export type MapSource = {
  kind: 'plan';
  key: string;
  image: ImageSourcePropType | null;
  widthPx: number;
  heightPx: number;
  metersPerPixel: number;
  defaultStart: Pt;
  drawing?: { shapes: PlanShape[]; labels: PlanLabel[]; widthM: number };
};

export const planSource: MapSource = {
  kind: 'plan',
  key: 'plan',
  image: PLAN.image,
  widthPx: PLAN.widthPx,
  heightPx: PLAN.heightPx,
  metersPerPixel: PLAN.metersPerPixel,
  defaultStart: PLAN.defaultStart,
  drawing: { shapes: PG1.shapes, labels: PG1.labels, widthM: PG1.widthM },
};
