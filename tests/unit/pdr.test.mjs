// Tests unitaires des modules PDR purs (src/pdr/), sans téléphone.
//   npm test        (= node --test tests/unit)
// Les signaux sont synthétiques et déterministes (générateur pseudo-aléatoire à graine).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../../src/pdr/config.js';
import { MovingAverage, StepDetector, RateMeter } from '../../src/pdr/stepDetector.js';
import { HeadingFilter, HeadingReference, HeadingHistory, normDeg, wrap180 } from '../../src/pdr/heading.js';
import { DeadReckoning } from '../../src/pdr/deadReckoning.js';
import { StepLengthModel, calibrateK } from '../../src/pdr/stepLength.js';

const TE = CONFIG.SAMPLE_PERIOD_MS;

// PRNG à graine (mulberry32) + bruit gaussien (Box-Muller)
function rng(seed) {
  let a = seed >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
}

// Fait passer un signal |a|(t) (g) dans le détecteur, accélération portée par l'axe z.
function run(signal, seconds, det = new StepDetector()) {
  const n = Math.round((seconds * 1000) / TE);
  const v1T = [];
  const v2T = [];
  for (let i = 0; i < n; i++) {
    const t = i * TE;
    const r = det.process(0, 0, signal(t / 1000), t);
    if (r.v1) v1T.push(r.v1T);
    if (r.v2) v2T.push(r.v2T);
  }
  return { det, v1T, v2T };
}

describe('MovingAverage', () => {
  test('moyenne sur une fenêtre bornée', () => {
    const m = new MovingAverage(3);
    assert.equal(m.push(3), 3);
    assert.equal(m.push(6), 4.5);
    assert.equal(m.push(9), 6);
    assert.equal(m.full, true);
    assert.equal(m.push(12), 9); // le 3 est sorti de la fenêtre
  });
});

describe('StepDetector (REQ-FCT-03/04)', () => {
  test('marche régulière à 1,8 Hz : un pas par cycle (V2)', () => {
    const noise = rng(1);
    const sig = (t) => 1 + 0.3 * Math.sin(2 * Math.PI * 1.8 * t) + 0.01 * noise();
    const { det } = run(sig, 20);
    // 36 cycles, dont ~1 s de mise en route de la ligne de base 1 g
    assert.ok(det.stepsV2 >= 33 && det.stepsV2 <= 36, `V2 = ${det.stepsV2}`);
  });

  test('double pic par pas : V1 double compte, V2 fusionne', () => {
    const period = 1 / 1.8; // s
    const sig = (t) => {
      const tc = t % period;
      // deux bosses (σ = 40 ms) à 150 ms d'écart dans chaque cycle : talon puis pointe du pied
      const bump = (c) => 0.5 * Math.exp(-0.5 * ((tc - c) / 0.04) ** 2);
      return 1 + bump(0.1) + bump(0.25);
    };
    const { det } = run(sig, 20);
    assert.ok(det.stepsV1 >= 1.8 * det.stepsV2, `V1 = ${det.stepsV1}, V2 = ${det.stepsV2}`);
    assert.ok(det.stepsV2 >= 33 && det.stepsV2 <= 36, `V2 = ${det.stepsV2}`);
  });

  test('téléphone immobile 30 s : aucun pas (REQ-DR-EXT-11)', () => {
    const noise = rng(7);
    // bruit capteur réaliste au repos : ~0,01 g
    const { det } = run(() => 1 + 0.01 * noise(), 30);
    assert.equal(det.stepsV1, 0);
    assert.equal(det.stepsV2, 0);
  });

  test('V2 : deux pas confirmés espacés d’au moins la fenêtre de fusion', () => {
    const sig = (t) => 1 + 0.3 * Math.sin(2 * Math.PI * 2.5 * t);
    const { v2T } = run(sig, 10);
    for (let i = 1; i < v2T.length; i++) {
      assert.ok(v2T[i] - v2T[i - 1] >= CONFIG.MIN_STEP_INTERVAL_MS - 2 * TE, `écart ${v2T[i] - v2T[i - 1]} ms`);
    }
  });

  test('le pas V2 est daté par le pic d’amplitude maximale du groupe', () => {
    const det = new StepDetector();
    const t0 = 2000; // après le remplissage de la ligne de base
    const sig = (t) => {
      const ms = t * 1000;
      if (Math.abs(ms - t0) < 1) return 1.3;       // premier pic, plus faible
      if (Math.abs(ms - (t0 + 100)) < 1) return 1.9; // second pic, plus fort, même fenêtre
      return 1;
    };
    const { v2T } = run(sig, 3, det);
    assert.equal(v2T.length, 1);
    // le lissage 5 points décale le maximum de 2 échantillons
    assert.ok(Math.abs(v2T[0] - (t0 + 100 + 2 * TE)) <= 2 * TE, `v2T = ${v2T[0]}`);
  });
});

describe('StepDetector V2_ANCHOR (fusion autour du pic maximal)', () => {
  // Démarrage de l'essai 5-3 : pics à 2300 (faible), 2600 (moyen), 2720 (fort) ms.
  const start = (t) => {
    const ms = t * 1000;
    const bump = (c, a) => a * Math.exp(-0.5 * ((ms - c) / 25) ** 2);
    return 1 + bump(2300, 0.35) + bump(2600, 0.5) + bump(2720, 1.0);
  };
  test("'first' : un seul pas physique compté deux fois", () => {
    const { v2T } = run(start, 4, new StepDetector({ ...CONFIG, V2_ANCHOR: 'first' }));
    assert.equal(v2T.length, 2);
  });
  test("'max' : fusionné en un seul pas, daté par le pic fort", () => {
    const { v2T } = run(start, 4, new StepDetector({ ...CONFIG, V2_ANCHOR: 'max' }));
    assert.equal(v2T.length, 1);
    assert.ok(Math.abs(v2T[0] - 2720) <= 3 * TE, `v2T = ${v2T[0]}`);
  });
  test("'max' : marche régulière inchangée", () => {
    const sig = (t) => 1 + 0.3 * Math.sin(2 * Math.PI * 1.8 * t);
    const a = run(sig, 20, new StepDetector({ ...CONFIG, V2_ANCHOR: 'first' })).det.stepsV2;
    const b = run(sig, 20, new StepDetector({ ...CONFIG, V2_ANCHOR: 'max' })).det.stepsV2;
    assert.equal(a, b);
  });
});

describe('RateMeter (REQ-EXT-01)', () => {
  test('flux à 20 ms → 50 Hz', () => {
    const r = new RateMeter(50);
    for (let i = 0; i < 200; i++) r.push(i * 20);
    assert.ok(Math.abs(r.hz - 50) < 1e-9);
  });
  test('moins de deux échantillons → 0', () => {
    const r = new RateMeter(10);
    r.push(5);
    assert.equal(r.hz, 0);
  });
});

describe('StepLengthModel (REQ-FCT-06)', () => {
  test('premier pas : fréquence par défaut → 0,715 m', () => {
    const m = new StepLengthModel();
    assert.ok(Math.abs(m.next(0) - 0.715) < 1e-9);
  });
  test('la longueur croît avec la fréquence de pas', () => {
    const slow = new StepLengthModel();
    const fast = new StepLengthModel();
    let Ls = 0;
    let Lf = 0;
    for (let i = 0; i < 10; i++) {
      Ls = slow.next(i * 700); // 1,43 Hz
      Lf = fast.next(i * 450); // 2,22 Hz
    }
    assert.ok(Lf > Ls, `${Lf} > ${Ls}`);
    assert.ok(Math.abs(slow.freq - 1000 / 700) < 1e-9);
    assert.ok(Math.abs(Lf - (CONFIG.STEP_LEN_A_M + CONFIG.STEP_LEN_B_M_PER_HZ * (1000 / 450))) < 1e-9);
  });
  test('un arrêt oublie la fréquence précédente', () => {
    const m = new StepLengthModel();
    for (let i = 0; i < 5; i++) m.next(i * 400);
    m.next(10000); // 8 s d'arrêt
    assert.equal(m.freq, CONFIG.STEP_FREQ_DEFAULT_HZ);
  });
  test('k multiplie la longueur ; valeurs bornées', () => {
    const m = new StepLengthModel(1.2);
    assert.ok(Math.abs(m.next(0) - 1.2 * 0.715) < 1e-9);
    m.setK(10);
    assert.equal(m.k, CONFIG.CALIB_K_MAX);
    assert.ok(m.lengthAt(100) <= CONFIG.STEP_LEN_MAX_M);
  });
  test('intervalle trop court (double pic au démarrage) : ignoré pour la fréquence', () => {
    const m = new StepLengthModel();
    m.next(0);
    const L = m.next(120); // essai 5-3 du 2026-11-27 : deux pics à 120 ms
    assert.equal(m.freq, CONFIG.STEP_FREQ_DEFAULT_HZ);
    assert.ok(Math.abs(L - 0.715) < 1e-9);
    m.next(120 + 540);
    assert.ok(Math.abs(m.freq - 1000 / 540) < 1e-9); // mesuré depuis le dernier pic
  });
  test('médiane : un intervalle aberrant ne déplace pas la fréquence', () => {
    const m = new StepLengthModel();
    for (const t of [0, 550, 1100, 1650]) m.next(t);
    m.next(1650 + 1400); // hésitation (< STEP_MAX_INTERVAL_MS)
    assert.ok(Math.abs(m.freq - 1000 / 550) < 1e-9);
  });
  test('calibrateK : distance réelle / estimée, bornée, refuse les essais vides', () => {
    assert.ok(Math.abs(calibrateK(1, 20, 18) - 20 / 18) < 1e-12);
    assert.equal(calibrateK(1, 20, 0), null);
    assert.equal(calibrateK(1, 100, 10), CONFIG.CALIB_K_MAX);
  });
});

describe('DeadReckoning (REQ-FCT-08, REQ-DR-EXT-03/04)', () => {
  test('cap 0 = nord (+Y), cap 90 = est (+X)', () => {
    const d = new DeadReckoning(0, 0);
    d.step(0, 1);
    assert.ok(Math.abs(d.y - 1) < 1e-12 && Math.abs(d.x) < 1e-12);
    d.step(90, 2);
    assert.ok(Math.abs(d.x - 2) < 1e-12);
    assert.equal(d.distance, 3);
  });
  test('boucle carrée fermée : fermeture nulle, distance = périmètre', () => {
    const d = new DeadReckoning(5, 5);
    for (const h of [0, 90, 180, 270]) for (let i = 0; i < 10; i++) d.step(h, 0.7);
    assert.ok(d.closure < 1e-9);
    assert.ok(Math.abs(d.distance - 28) < 1e-9);
  });
  test('un biais de cap constant ne crée pas d’erreur de fermeture (limite du critère)', () => {
    const d = new DeadReckoning(0, 0);
    for (const h of [0, 90, 180, 270]) for (let i = 0; i < 10; i++) d.step(h + 12, 0.7);
    assert.ok(d.closure < 1e-9);
  });
  test('mémoire bornée : le départ reste connu après TRAIL_MAX_POINTS pas', () => {
    const d = new DeadReckoning(1, 2);
    for (let i = 0; i < CONFIG.TRAIL_MAX_POINTS + 50; i++) d.step(0, 0.5);
    assert.equal(d.trail.length, CONFIG.TRAIL_MAX_POINTS);
    assert.equal(d.x0, 1);
    assert.equal(d.y0, 2);
    assert.ok(Math.abs(d.closure - (CONFIG.TRAIL_MAX_POINTS + 50) * 0.5) < 1e-6);
  });
});

describe('Cap (REQ-FCT-02/07)', () => {
  test('normDeg / wrap180', () => {
    assert.equal(normDeg(-10), 350);
    assert.equal(normDeg(370), 10);
    assert.equal(wrap180(350), -10);
    assert.equal(wrap180(190), -170);
  });
  test('HeadingFilter : pas de saut 359° → 1°', () => {
    const f = new HeadingFilter(0.5);
    f.push(359);
    f.push(1);
    const d = f.deg;
    assert.ok(d > 359 || d < 1, `deg = ${d}`);
  });
  test('θ0 : moyenne circulaire autour de 0°', () => {
    const r = new HeadingReference(1000);
    r.start(0);
    r.push(358, 100);
    r.push(2, 1000);
    assert.equal(r.done, true);
    assert.ok(Math.abs(wrap180(r.theta0)) < 1e-9);
  });
  test('θ0 : terminé à l’échéance même sans nouvel échantillon de cap (iOS événementiel)', () => {
    const r = new HeadingReference(1000);
    r.push(42, -500); // cap reçu avant le démarrage
    r.start(0);
    r.tick(500);
    assert.equal(r.done, false);
    r.tick(1000);
    assert.equal(r.done, true);
    assert.ok(Math.abs(r.theta0 - 42) < 1e-9);
  });
  test('θ0 : pas de fin sans aucun cap connu', () => {
    const r = new HeadingReference(1000);
    r.start(0);
    r.tick(5000);
    assert.equal(r.done, false);
  });
  test('HeadingHistory : cap tenu entre deux événements', () => {
    const h = new HeadingHistory(4);
    assert.equal(h.at(0), null);
    h.push(10, 100);
    h.push(20, 200);
    h.push(30, 300);
    assert.equal(h.at(250), 20);
    assert.equal(h.at(300), 30);
    assert.equal(h.at(50), 10); // avant l'historique : le plus ancien
    h.push(40, 400);
    h.push(50, 500); // 10 est sorti du tampon
    assert.equal(h.at(50), 20);
  });
});

describe('Plan PG1 (REQ-FCT-05/11/12)', async () => {
  const { PG1, inPoly, SCALE_REF_M } = await import('../../src/map/pg1Plan.ts');
  test("le repère d'échelle mesure bien SCALE_REF_M (35,5 m)", () => {
    const [a, b] = PG1.scaleRef;
    assert.ok(Math.abs(Math.hypot(b.x - a.x, b.y - a.y) - SCALE_REF_M) < 1e-9);
  });
  test('toutes les formes sont dans le cadre du plan', () => {
    for (const s of PG1.shapes) {
      const pts = s.kind === 'poly' ? s.pts : [{ x: s.c.x - s.r, y: s.c.y - s.r }, { x: s.c.x + s.r, y: s.c.y + s.r }];
      for (const p of pts) assert.ok(p.x >= 0 && p.y >= 0 && p.x <= PG1.widthM && p.y <= PG1.heightM, JSON.stringify(p));
    }
  });
  test("le départ est dans le hall d'accueil", () => {
    const hall = PG1.shapes.find((s) => s.kind === 'poly' && s.role === 'hall');
    assert.ok(hall && hall.kind === 'poly' && inPoly(PG1.start, hall.pts));
  });
  // Cadastre (OSM, bâtiment Joliot) : emprise 57,2 m × 17,6 m.
  test('ordre de grandeur : aile J ≈ 57 m de long (cadastre)', () => {
    const J = PG1.shapes[3];
    assert.ok(J.kind === 'poly');
    const xs = J.pts.map((p) => p.x);
    const len = Math.max(...xs) - Math.min(...xs);
    assert.ok(len > 52 && len < 60, `J = ${len.toFixed(1)} m`);
  });
});
