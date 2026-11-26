// scripts/wcet-bench.mjs — mesure empirique du coût des fonctions PDR pures (voir §4.3 du contexte).
//
//   node scripts/wcet-bench.mjs
//
// Ce n'est PAS une preuve de WCET : JavaScript/Hermes n'est pas déterministe (GC, boucle
// d'événements). On mesure des maxima sur un grand nombre d'itérations, en Node (V8) ;
// à citer comme « mesure empirique », pas comme borne statique. Le téléphone exécute
// Hermes, plus lent que V8 : garder une marge dans le rapport.

import { performance } from 'node:perf_hooks';
import { CONFIG } from '../src/pdr/config.js';
import { StepDetector } from '../src/pdr/stepDetector.js';
import { HeadingFilter, HeadingReference, HeadingHistory, FusedHeading } from '../src/pdr/heading.js';
import { DeadReckoning } from '../src/pdr/deadReckoning.js';
import { StepLengthModel } from '../src/pdr/stepLength.js';

function stats(xs) {
  const s = xs.slice().sort((a, b) => a - b);
  const at = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return { n: s.length, mean, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: s[s.length - 1] };
}

function bench(fn, batch = 1000, batches = 2000, warmupBatches = 50) {
  // Mesure par lots : la granularité de performance.now() (~0,1 µs) noierait un appel
  // isolé ; on chronomètre `batch` appels et on divise. Le « max » d'un lot inclut donc
  // les pauses GC/scheduler, ce qui est justement ce qu'un WCET empirique doit montrer.
  for (let b = 0; b < warmupBatches; b++) for (let i = 0; i < batch; i++) fn(b * batch + i);
  const out = new Float64Array(batches);
  let k = 0;
  for (let b = 0; b < batches; b++) {
    const t0 = performance.now();
    for (let i = 0; i < batch; i++) fn(k++);
    out[b] = ((performance.now() - t0) * 1000) / batch; // µs par appel
  }
  return stats(Array.from(out));
}

// Signal de marche synthétique : |a| oscille autour de 1 g à ~1,8 Hz (pic toutes les 555 ms).
const accelAt = (i) => {
  const t = (i * CONFIG.SAMPLE_PERIOD_MS) / 1000;
  const s = Math.sin(2 * Math.PI * 1.8 * t);
  return { x: 0.05 * s, y: 0.05 * s, z: 1 + 0.35 * s };
};

const rows = [];
const rec = (name, st) => rows.push({ name, ...st });

// 1. Boucle d'acquisition + détection (un échantillon), avec pics donc avec les branches lourdes.
{
  const det = new StepDetector();
  let v1 = 0;
  rec(
    'StepDetector.process()',
    bench((i) => {
      const a = accelAt(i);
      const r = det.process(a.x, a.y, a.z, i * CONFIG.SAMPLE_PERIOD_MS);
      if (r.v1) v1 += 1;
    })
  );
}

// 2. Filtre de cap (un échantillon de boussole).
{
  const hf = new HeadingFilter();
  rec('HeadingFilter.push()', bench((i) => hf.push(120 + 3 * Math.sin(i / 10))));
}

// 3. θ0 (un échantillon).
{
  const hr = new HeadingReference();
  hr.start(0);
  rec('HeadingReference.push()', bench((i) => hr.push(120 + (i % 5), i * 20)));
}

// 4. Fusion : un échantillon gyro (branche « intégration + biais »).
{
  const fh = new FusedHeading();
  fh.setGravity(0, 0.2, -0.98);
  fh.noteMotion(0.3);
  fh.endCalibration();
  rec('FusedHeading.pushGyro()', bench((i) => fh.pushGyro(0.01, 0.02, 0.3, i * 20)));
}

// 5. Fusion : un échantillon boussole (branche correction + garde-fou).
{
  const fh = new FusedHeading();
  fh.setGravity(0, 0.2, -0.98);
  fh.endCalibration();
  fh.pushCompass(100, 0);
  rec('FusedHeading.pushCompass()', bench((i) => fh.pushCompass(100 + 10 * Math.sin(i / 7), i * 20)));
}

// 6. Projection d'un pas, tracé encore court.
{
  const dr = new DeadReckoning(0, 0);
  rec('DeadReckoning.step() (trail court)', bench((i) => dr.step(i % 360, 0.75)));
}

// 7. Projection d'un pas quand le tracé est plein (décalage O(n) du tableau, mémoire bornée).
{
  const dr = new DeadReckoning(0, 0);
  for (let i = 0; i < CONFIG.TRAIL_MAX_POINTS + 10; i++) dr.step(i % 360, 0.75);
  rec('DeadReckoning.step() (trail plein, 2000 pts)', bench((i) => dr.step(i % 360, 0.75), 200, 1000));
}

// 8. Longueur de pas (REQ-FCT-06) : un pas, fenêtre de fréquence pleine.
{
  const m = new StepLengthModel();
  rec('StepLengthModel.next()', bench((i) => m.next(i * 555)));
}

// 9. Cap à l'instant du pic : recherche dans l'historique plein (pire cas = plus ancien).
{
  const h = new HeadingHistory();
  for (let i = 0; i < CONFIG.HEADING_HISTORY; i++) h.push(i, i * 50);
  rec('HeadingHistory.at() (pire cas)', bench(() => h.at(-1)));
}

const f = (v) => (v < 1 ? v.toFixed(4) : v.toFixed(2)).padStart(9);
console.log('Coût par appel, mesuré par lots de 1000 (µs/appel)');
console.log('Fonction                                     lots     moyenne      p50      p95      p99      max');
for (const r of rows) {
  console.log(`${r.name.padEnd(42)}${String(r.n).padStart(6)}${f(r.mean)}${f(r.p50)}${f(r.p95)}${f(r.p99)}${f(r.max)}`);
}

// Synthèse pour l'AADL : coût d'un tour de boucle à 20 ms.
const row = (prefix, contains = '') => rows.find((r) => r.name.startsWith(prefix) && r.name.includes(contains));
const proc = row('StepDetector');
const hpush = row('HeadingFilter');
const step = row('DeadReckoning.step()', 'trail plein');
const u = (v) => v.toFixed(3) + ' µs';
console.log('\nSynthèse (par tour, V8) :');
console.log(`  Acquisition + Step_Detection (process + filtre cap) : moyenne ${u(proc.mean + hpush.mean)}, p99 ${u(proc.p99 + hpush.p99)}, max ${u(proc.max + hpush.max)}`);
console.log(`  Dead_Reckoning (1 pas, tracé plein)                : moyenne ${u(step.mean)}, p99 ${u(step.p99)}, max ${u(step.max)}`);
console.log(`  Occupation de la période 20 ms (sur le max)        : ${(((proc.max + hpush.max) / 20000) * 100).toFixed(3)} %`);
console.log('\nAttention : mesures V8 (avec JIT). Le téléphone exécute Hermes (sans JIT), bien plus lent :');
console.log("la référence pour l'AADL est le « Traitement max » mesuré dans l'application, sur l'iPhone");
console.log('(callback accéléromètre complet, GC compris). Voir docs/wcet.md.');
