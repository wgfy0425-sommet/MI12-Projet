// Configuration du plan de fond (hall PG1).
// Pour utiliser le vrai plan : remplacez assets/pg1_plan.png, puis
// ajustez widthPx / heightPx (taille de l'image) et metersPerPixel.
export const PLAN = {
  image: require('../../assets/pg1_plan.png'),
  widthPx: 1000,           // largeur de l'image en pixels
  heightPx: 600,           // hauteur de l'image en pixels
  metersPerPixel: 0.02,    // échelle : (longueur réelle en m) / (longueur sur l'image en px)
  refDirectionDeg: 0,      // direction du plan (° depuis le haut, sens horaire) dans laquelle
                           // l'utilisateur regarde pendant l'initialisation (0 = vers le haut)
  defaultStart: { x: 10, y: 2 }, // point de départ par défaut (m depuis le coin bas-gauche)
};
