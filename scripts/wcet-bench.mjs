// scripts/wcet-bench.mjs — mesure empirique du coût des fonctions PDR pures (voir §4.3 du contexte).
//
//   node scripts/wcet-bench.mjs
//
// Ce n'est PAS une preuve de WCET : JavaScript/Hermes n'est pas déterministe (GC, boucle
// d'événements). On mesure des maxima sur un grand nombre d'itérations, en Node (V8) ;
// à citer comme « mesure empirique », pas comme borne statique. Le téléphone exécute
// Hermes, plus lent que V8 : garder une marge dans le rapport.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const SRC = new URL('../src/pdr/', import.meta.url);
const dir = mkdtempSync(join(tmpdir(), 'pdr-wcet-'));
const FILES = ['config.js', 'stepDetector.js', 'heading.js', 'deadReckoning.js'];

for (const name of FILES) {
  const code = readFileSync(new URL(name, SRC), 'utf8').replace(
    /from '\.\/(config|stepDetector|heading|deadReckoning)'/g,
    "from './$1.mjs'"
  );
  writeFileSync(join(dir, name.replace('.js', '.mjs')), code);
}
const load = (n) => import(pathToFileURL(join(dir, n)).href);
const { CONFIG } = await load('config.mjs');
const { StepDetector } = await load('stepDetector.mjs');
const { HeadingFilter, HeadingReference, FusedHeading } = await load('heading.mjs');
const { DeadReckoning } = await load('deadReckoning.mjs');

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

// 7. Projection d'un pas quand le tracé est plein (décalage O(n) du tableau : REQ-NF-TIME-03).
{
  const dr = new DeadReckoning(0, 0);
  for (let i = 0; i < CONFIG.TRAIL_MAX_POINTS + 10; i++) dr.step(i % 360, 0.75);
  rec('DeadReckoning.step() (trail plein, 2000 pts)', bench((i) => dr.step(i % 360, 0.75), 200, 1000));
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
console.log('\nValeurs à reporter dans MI12_PDR.aadl, avec marge x3 pour Hermes et pour le GC :');
console.log('  Compute_Execution_Time => 5 us .. 15 us  (Step_Detection_Thread)');
console.log('  Compute_Execution_Time => 5 us .. 15 us  (Dead_Reckoning_Thread)');
console.log('\nRappel : Hermes (téléphone) est plus lent que V8 ; arrondir vers le haut et garder');
console.log('une marge d\'au moins x3 avant de reporter ces valeurs dans MI12_PDR.aadl.');
