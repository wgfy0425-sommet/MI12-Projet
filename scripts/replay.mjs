// scripts/replay.mjs — rejoue les journaux CSV de l'application (tests/data/*.csv) hors ligne.
//
//   node scripts/replay.mjs [fichier.csv ...]      (par défaut : tous les CSV de tests/data/)
//
// Pour chaque fichier : pas comptés par l'application (colonne « pas »), puis pas V2 et distance
// recalculés avec chaque variante de V2_ANCHOR et le modèle de longueur actuel (k du fichier).
// Sert à décider d'un changement d'algorithme sur des données réelles, pas sur une intuition.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG } from '../src/pdr/config.js';
import { StepDetector } from '../src/pdr/stepDetector.js';
import { StepLengthModel } from '../src/pdr/stepLength.js';

const dir = new URL('../tests/data/', import.meta.url);
const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(dir).filter((f) => f.endsWith('.csv')).map((f) => join(dir.pathname.replace(/^\/(\w:)/, '$1'), f));

function load(path) {
  const meta = {};
  const rows = [];
  let cols = null;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (!line) continue;
    if (line.startsWith('#')) {
      const m = /^#\s*(\S+)\s*=\s*(.*)$/.exec(line);
      if (m) meta[m[1]] = m[2];
      continue;
    }
    if (!cols) { cols = line.split(','); continue; }
    const v = line.split(',');
    const r = {};
    cols.forEach((c, i) => (r[c] = v[i]));
    rows.push(r);
  }
  return { meta, rows };
}

for (const f of files) {
  const { meta, rows } = load(f);
  const k = Number(/k = ([\d.]+)/.exec(meta.longueur ?? '')?.[1] ?? 1);
  const appSteps = rows.filter((r) => r.pas === '1').length;
  console.log(`\n${f.split(/[\/]/).pop()}  (k = ${k}, ${rows.length} échantillons, application : ${appSteps} pas, ${meta.distance_m ?? '?'} m)`);
  for (const anchor of ['first', 'max']) {
    const det = new StepDetector({ ...CONFIG, V2_ANCHOR: anchor });
    const slm = new StepLengthModel(k);
    let dist = 0;
    const Ls = [];
    for (const r of rows) {
      const out = det.process(+r.ax_g, +r.ay_g, +r.az_g, +r.t_ms);
      if (out.v2) {
        const L = slm.next(out.v2T);
        dist += L;
        Ls.push(L);
      }
    }
    const maxL = Ls.length ? Math.max(...Ls) : 0;
    console.log(`  V2_ANCHOR=${anchor.padEnd(5)} : ${String(det.stepsV2).padStart(4)} pas V2 (V1 ${det.stepsV1}), distance ${dist.toFixed(2)} m, L max ${maxL.toFixed(3)} m`);
  }
}
console.log('\nNB : le décompte inclut les pas détectés avant la fin de θ0 (l\'application ne les applique pas).');
