// scripts/sim-gyro.mjs — vérifie le filtre de cap hors ligne (Node, sans téléphone).
//
// Les modules de src/pdr/ sont écrits en ESM sans extension d'import ; on les copie
// dans un dossier temporaire en .mjs avant de les importer.
//
//   node scripts/sim-gyro.mjs
//
// Trois scénarios, comparés entre les réglages du 2026-11-13 (avant) et les réglages
// actuels (après). Voir tests/2026-11-13-gyro-fusion.md.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const SRC = new URL('../src/pdr/', import.meta.url);
const dir = mkdtempSync(join(tmpdir(), 'pdr-sim-'));

for (const name of ['config.js', 'heading.js']) {
  const code = readFileSync(new URL(name, SRC), 'utf8').replace(/from '\.\/config'/g, "from './config.mjs'");
  writeFileSync(join(dir, name.replace('.js', '.mjs')), code);
}

const { CONFIG } = await import(pathToFileURL(join(dir, 'config.mjs')).href);
const { FusedHeading } = await import(pathToFileURL(join(dir, 'heading.mjs')).href);

const TE = CONFIG.SAMPLE_PERIOD_MS;
const RAD = Math.PI / 180;
const D2R = RAD;

const BEFORE = { GYRO_TAU_S: 120, GRAVITY_LP_TAU_S: 1, GYRO_AXIS_MIN_COS: 0, GYRO_GUARD_DEG: 60, GYRO_GUARD_S: 2, HEADING_FALLBACK_DEG: 999 };
const AFTER = {
  GYRO_TAU_S: CONFIG.GYRO_TAU_S,
  GRAVITY_LP_TAU_S: CONFIG.GRAVITY_LP_TAU_S,
  GYRO_AXIS_MIN_COS: CONFIG.GYRO_AXIS_MIN_COS,
  GYRO_GUARD_DEG: CONFIG.GYRO_GUARD_DEG,
  GYRO_GUARD_S: CONFIG.GYRO_GUARD_S,
  HEADING_FALLBACK_DEG: CONFIG.HEADING_FALLBACK_DEG,
};

// Garage : direction de la gravité pour un téléphone incliné de `pitch` autour de x.
const gravityForPitch = (pitchDeg) => [0, Math.sin(pitchDeg * D2R), -Math.cos(pitchDeg * D2R)];

function simulate({ durationS, pitchDeg = 0, pitchHz = 1.8, dynamicG = 0, gyroBiasDps = 0, yawTurn = null, splitBiasAtS = null }) {
  const fh = new FusedHeading();
  fh.sign = 1;
  let trueHeading = 0;
  let bias = gyroBiasDps;
  let t = 0;
  fh.noteMotion(0);

  for (let i = 0; t <= durationS * 1000; i++, t += TE) {
    const ts = t / 1000;
    if (splitBiasAtS !== null && ts >= splitBiasAtS) bias = 2.0;

    // --- mouvement simulé ---
    const pitchRateDps = pitchDeg * 2 * Math.PI * pitchHz * Math.cos(2 * Math.PI * pitchHz * ts);
    const pitch = pitchDeg * Math.sin(2 * Math.PI * pitchHz * ts);

    // rotation à appliquer (virage en place)
    let trueYawRate = 0;
    if (yawTurn && ts >= yawTurn.t0 && ts <= yawTurn.t0 + yawTurn.durS) {
      trueYawRate = yawTurn.deg / yawTurn.durS;
    }
    trueHeading += trueYawRate;
    trueHeading = ((trueHeading % 360) + 360) % 360;

    // --- capteurs ---
    const [gx, gy, gz] = gravityForPitch(pitch);
    // accélération brute = gravité (repère téléphone) + oscillation de marche
    const dyn = dynamicG * Math.sin(2 * Math.PI * pitchHz * ts);
    fh.setGravity(gx, gy, gz + dyn);
    fh.noteMotion(Math.abs(dyn));

    // lacet vrai autour de la verticale : rate = -wz/RAD avec g = (0,0,-1) ; on injecte
    // aussi le biais du gyroscope (en °/s) et le taux de tangage.
    const wz = -((trueYawRate + bias) * D2R);
    const wx = pitchRateDps * D2R;
    fh.pushGyro(wx, 0, wz, t);

    if (i === Math.round(1000 / TE)) fh.endCalibration(); // 1 s d'immobilité initiale
    if (i % 5 === 0) fh.pushCompass(trueHeading, t); // boussole à 10 Hz
  }

  const drift = ((fh.deg - trueHeading + 540) % 360) - 180;
  return { drift, bias: fh.bias, rejected: fh.rejected, resyncs: fh.resyncs, trueHeading };
}

function run(label, scenario) {
  Object.assign(CONFIG, BEFORE);
  const before = simulate(scenario);
  Object.assign(CONFIG, AFTER);
  const after = simulate(scenario);
  const f = (v) => (v >= 0 ? '+' : '') + v.toFixed(1);
  console.log(
    `${label.padEnd(38)} avant: dérive ${f(before.drift)}° biais ${before.bias.toFixed(2)}°/s rejets ${String(before.rejected).padStart(4)} | ` +
      `après: dérive ${f(after.drift)}° biais ${after.bias.toFixed(2)}°/s rejets ${String(after.rejected).padStart(4)}`
  );
}

console.log('Scénario                               ' + 'écart cap fusion vs vérité (60 s de marche/immobilité)');
run('A. immobile, biais 1 °/s constant', { durationS: 60, gyroBiasDps: 1.0 });
run('B. immobile, biais apparaît à t=5 s', { durationS: 60, gyroBiasDps: 0, splitBiasAtS: 5 });
run('C. marche, tangage ±15° (sans virage)', { durationS: 60, pitchDeg: 15, dynamicG: 0.3 });
run('D. marche, tangage ±25°', { durationS: 60, pitchDeg: 25, dynamicG: 0.4 });
run('E. virage 90° à droite en 1 s', { durationS: 20, yawTurn: { t0: 5, durS: 1, deg: 90 } });
run('F. marche + biais gyro 2 °/s', { durationS: 60, pitchDeg: 15, dynamicG: 0.3, gyroBiasDps: 2 });
run('G. marche + biais 2 °/s (apparaît à 20 s)', { durationS: 60, pitchDeg: 15, dynamicG: 0.3, gyroBiasDps: 0, splitBiasAtS: 20 });

// H. virage de 90° PENDANT la marche : combien de lacet le filtre récupère-t-il ?
console.log('\nH. virage 90° en 2 s pendant la marche — lacet récupéré selon le seuil d\'axe');
for (const gate of [0, 0.3, 0.5, 0.7, 0.9]) {
  Object.assign(CONFIG, AFTER, { GYRO_AXIS_MIN_COS: gate });
  const r = simulate({ durationS: 30, pitchDeg: 15, dynamicG: 0.3, yawTurn: { t0: 10, durS: 2, deg: 90 } });
  console.log(
    `   axe min ${gate.toFixed(1)} → lacet intégré ${(r.drift + 90).toFixed(1)}° / 90°  (rejets ${r.rejected}, recalages ${r.resyncs})`
  );
}
Object.assign(CONFIG, AFTER);

console.log('\nNote : la boussole est injectée à 10 Hz sans bruit ; ce banc mesure donc la');
console.log('cohérence interne du filtre, pas la précision réelle du cap sur le téléphone.');
