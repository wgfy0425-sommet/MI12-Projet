// build-reqw-v2.mjs — produit docs/modeling/MI12_PRJ_DEAD_RECKONING_v2.reqw
// à partir de la copie 2026-10-11, en appliquant les règles du cours (p41–p46, p51) :
//   - un seul élément par exigence (pas de mélange fonctionnel / performance)
//   - présent de l'indicatif, voix active, pas de verbe modal
//   - pas de redondance entre exigences
//   - identifiants uniques, regroupement par classe puis catégorie
//   - lexique fourni pour les sigles utilisés
// Aucun attribut de vérification n'est ajouté : le cours ne définit pas cette méthode.

import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const SRC = 'D:/mi12-pdr/docs/modeling/MI12_PRJ_DEAD_RECKONING.reqw';
const OUT = 'D:/mi12-pdr/docs/modeling/MI12_PRJ_DEAD_RECKONING_v2.reqw';

const j = JSON.parse(readFileSync(SRC, 'utf8'));
const doc = j.documents[0];
const author = doc.createdBy;
const now = new Date().toISOString();

const T = (html) => `<p>${html}</p>`;
const find = (heading) => {
  let hit = null;
  (function walk(n) {
    if (n.heading === heading) hit = n;
    (n.children || []).forEach(walk);
  })({ children: doc.data });
  return hit;
};

const setText = (id, html) => {
  const node = find(id);
  if (!node) throw new Error('introuvable: ' + id);
  node.history.push({ attributesChanged: { text: node.text }, changedBy: author, changedOn: now });
  node.text = T(html);
};

const setPriority = (id, p) => {
  const node = find(id);
  if (!node) throw new Error('introuvable: ' + id);
  if (node.priority === p) return;
  node.history.push({ attributesChanged: { priority: node.priority }, changedBy: author, changedOn: now });
  node.priority = p;
};

// ---------------------------------------------------------------- description
j.description = 'Mini-projet MI12 - Localisation indoor par Dead Reckoning sur plateforme iOS (iPhone + Expo Go) (UTC)';

// ---------------------------------------------------------------- exigences modifiées
setText('REQ-F-ACQ-01',
  "Le sous-système d'acquisition lit les trois axes (a<sub>x</sub>, a<sub>y</sub>, a<sub>z</sub>) de l'accéléromètre du smartphone. Les valeurs sont exprimées en g.");
setText('REQ-F-ACQ-02',
  "Le sous-système d'acquisition lit le cap magnétique fourni par la boussole du smartphone, sur l'intervalle 0–360°.");
setText('REQ-F-ACQ-03',
  "Le filtre d'entrée calcule la norme ‖a‖ de l'accélération totale et estime la baseline gravitationnelle (1 g) par une moyenne glissante sur 50 échantillons, soit une seconde.");
setText('REQ-F-INIT-02',
  "Le module d'alignement initialise le cap de référence θ<sub>0</sub> par la moyenne circulaire du cap mesuré pendant une seconde à l'arrêt.");
setText('REQ-F-STEP-01',
  "[Version 1 – noyau minimal] L'algorithme détecte un pas à chaque maximum local de la norme d'accélération lissée, calculé sur trois échantillons, lorsque ce maximum dépasse le seuil de 0,15 g.");
setText('REQ-F-STEP-02',
  "[Version 2 – filtrage des pics intempestifs] L'algorithme rejette tout pic dont l'écart temporel avec le pas confirmé précédent est inférieur à 320 ms.");
setText('REQ-F-STEP-03',
  "[Version 2 – filtrage des pics intempestifs] L'algorithme fusionne les pics séparés de moins de 320 ms en un seul pas, retient l'amplitude maximale du groupe et confirme le pas à la fermeture de la fenêtre, avec une latence inférieure ou égale à 320 ms.");
setText('REQ-F-POS-01',
  "Le module de calcul applique une longueur de foulée L constante et paramétrable, comprise entre 0,7 m et 0,9 m, avec une valeur par défaut de 0,75 m.");
setText('REQ-F-POS-02',
  "Le module de calcul met à jour la position à chaque pas par projection du cap courant : X<sub>k</sub> = X<sub>k−1</sub> + L·sin θ<sub>k</sub> et Y<sub>k</sub> = Y<sub>k−1</sub> + L·cos θ<sub>k</sub>. Le cap θ se mesure en degrés depuis le nord, dans le sens horaire ; X pointe vers l'est et Y vers le nord.");
setText('REQ-F-UI-02',
  "[Optionnel, P3] L'interface affiche une vue cartographique externe du bâtiment (plan fourni ou carte du système). L'indisponibilité de cette vue n'a aucun effet sur le calcul de la position.");
setText('REQ-NF-TIME-02',
  "Le pire temps d'exécution (WCET) de la fonction atomique de détection de pas reste strictement inférieur à 20 ms.");
setText('REQ-NF-ENV-01',
  "Le calcul de la position n'utilise ni GPS ni aucun positionnement par radiofréquence. Le réseau local sert uniquement au déploiement de l'application et à l'affichage de la carte.");
setText('REQ-NF-ENV-02',
  "Le livrable est le projet source Expo/React Native, exécuté sur un iPhone par l'application Expo Go. La démonstration se fait sur téléphone réel par partage de connexion, sans livraison de paquet exécutable.");

// ---------------------------------------------------------------- nouvelles exigences
const section = (heading) => {
  const s = find(heading);
  if (!s) throw new Error('section introuvable: ' + heading);
  return s;
};

function makeReq({ id, heading, priority, text, parent }) {
  const node = {
    id: String(id),
    guid: randomUUID(),
    heading,
    text: T(text),
    priority,
    history: [
      { affectedNodeId: String(parent.id), changedBy: author, changedOn: now, docId: 'SRS', structureAction: 'Create' },
      { attributesChanged: { heading: null, text: null, priority: null }, changedBy: author, changedOn: now },
    ],
  };
  return node;
}

const acq = section('Acquisition des Capteurs Proprioceptifs');
const time = section('Contraintes Temporelles et WCET');
const env = section('Environnement et Livrable');

const acq04 = makeReq({
  id: 30, heading: 'REQ-F-ACQ-04', priority: 'P1', parent: acq,
  text: "Le filtre d'entrée lisse l'accélération dynamique sur 5 échantillons, soit 100 ms.",
});
const time04 = makeReq({
  id: 31, heading: 'REQ-NF-TIME-04', priority: 'P1', parent: time,
  text: 'Le cap utilisé par le calcul se rafraîchit au moins dix fois par seconde.',
});
const env03 = makeReq({
  id: 32, heading: 'REQ-NF-ENV-03', priority: 'P0', parent: env,
  text: "Le système cible la plateforme iOS. L'accès aux capteurs et au cap est soumis aux autorisations délivrées par iOS.",
});
const env04 = makeReq({
  id: 33, heading: 'REQ-NF-ENV-04', priority: 'P0', parent: env,
  text: "En cas de refus d'autorisation, l'application affiche un message explicite et n'entre dans aucun état indéfini.",
});

acq.children.push(acq04);
time.children.push(time04);
env.children.push(env03, env04);

// ---------------------------------------------------------------- §0 lexique
const LEXIQUE = [
  ['Déf. — g', "Unité d'accélération valant 9,81 m/s² ; les mesures de l'accéléromètre sont exprimées dans cette unité."],
  ['Déf. — Te', "Période d'échantillonnage de la boucle d'acquisition."],
  ['Déf. — θ0', 'Cap de référence mesuré à l\'arrêt au démarrage, en degrés depuis le nord.'],
  ['Déf. — L', 'Longueur de foulée : distance parcourue à chaque pas, en mètres.'],
  ['Déf. — ‖a‖', "Norme du vecteur accélération, exprimée en g."],
  ['Déf. — X, Y', "Coordonnées cartésiennes dans le repère du plan : X vers l'est, Y vers le nord."],
  ['Déf. — PDR', 'Dead Reckoning : calcul de la position par intégration du cap et de la longueur de foulée.'],
  ['Déf. — MEMS', 'Microsystème électromécanique ; désigne ici les capteurs inertiels du smartphone.'],
  ['Déf. — WCET', "Worst-Case Execution Time : pire temps d'exécution d'une fonction."],
  ['Déf. — V1, V2', 'Deux versions de l\'algorithme de détection de pas, exécutées en parallèle sur les mêmes échantillons ; V2 est la version retenue pour la démonstration.'],
];

let nextId = 34;
const lexiqueId = String(nextId++);
const lexique = {
  id: lexiqueId,
  guid: randomUUID(),
  heading: '0. DÉFINITIONS ET LEXIQUE',
  history: [{ changedBy: author, changedOn: now, docId: 'SRS', structureAction: 'Create', affectedNodeId: '#' }],
  children: LEXIQUE.map(([heading, text]) => ({
    id: String(nextId++),
    guid: randomUUID(),
    heading,
    text: T(text),
    history: [
      { affectedNodeId: lexiqueId, changedBy: author, changedOn: now, docId: 'SRS', structureAction: 'Create' },
      { attributesChanged: { heading: null, text: null }, changedBy: author, changedOn: now },
    ],
  })),
};

doc.data.unshift(lexique);

// ---------------------------------------------------------------- métadonnées
doc.lastId = nextId - 1;
doc.lastChangedOn = now;
doc.lastChangedBy = author;

writeFileSync(OUT, JSON.stringify(j, null, 2) + '\n', 'utf8');
console.log('écrit: ' + OUT);
console.log('lastId = ' + doc.lastId);
