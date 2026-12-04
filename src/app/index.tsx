import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { SymbolView } from 'expo-symbols';
import { Accelerometer, Gyroscope, DeviceMotion, Magnetometer } from 'expo-sensors';
import * as Location from 'expo-location';
import { CONFIG } from '../pdr/config';
import { StepDetector, RateMeter } from '../pdr/stepDetector';
import { HeadingFilter, HeadingReference, HeadingHistory, FusedHeading, normDeg, wrap180 } from '../pdr/heading';
import { DeadReckoning } from '../pdr/deadReckoning';
import { StepLengthModel, calibrateK } from '../pdr/stepLength';
import { PLAN } from '../map/planConfig';
import { TrajectoryMap } from '../map/TrajectoryMap';
import { NativeMap, Geo, MType } from '../map/NativeMap';
import { START_GEO, START_GEO_LABEL } from '../map/startConfig';
import { Pt, planSource } from '../map/mapSources';
import { SessionLog, ExtraSensors } from '../log/sessionLog';
import { exportCsv, loadCalibration, saveCalibration } from '../log/files';
import { useTheme, Theme } from '../ui/theme';
import { Glass, Section, Row, ActionRow } from '../ui/kit';
import { SettingsSheet, LenMode, MapKind } from '../ui/SettingsSheet';
import { CanvasMap } from '../map/CanvasMap';

// Exigences : docs/Projet_Exigences_Mingrun_Li_et_Yu_Zhao.docx
type UiState = {
  steps: number;
  x: number;
  y: number;
  x0: number;
  y0: number;
  distance: number;   // Σ L_k (REQ-DR-EXT-03)
  closure: number;    // |position − départ| (REQ-DR-EXT-04)
  heading: number | null;
  fused: number | null;
  resyncs: number;
  theta0: number | null;
  dyn: number;
  v1: number;
  v2: number;
  maxUs: number;      // durée max du traitement d'un échantillon dans le callback (Hermes)
  accHz: number;      // fréquence réelle de l'accéléromètre (REQ-EXT-01)
  headHz: number;     // fréquence des événements de cap (iOS : événementiel)
  freq: number;       // fréquence de pas estimée (Hz)
  Lcur: number;       // longueur du dernier pas (m)
  latLast: number;    // délai pas confirmé → rendu (ms) (REQ-DR-EXT-06)
  latMax: number;
  latOver: number;    // nombre de pas au-delà de 250 ms
  peakLat: number;    // délai pic → rendu du dernier pas (ms), V2 inclus
  logRows: number;
  // diagnostic fusion gyro (tests/2026-11-13-gyro-fusion.md)
  gRate: number;
  gBias: number;
  gAxis: number;
  gErr: number;
  gReject: number;
  fallbacks: number;
  trail: Pt[];
  status: string;
};

const START0: Pt = planSource.defaultStart;
const EMPTY: UiState = {
  steps: 0, x: START0.x, y: START0.y, x0: START0.x, y0: START0.y, distance: 0, closure: 0,
  heading: null, fused: null, resyncs: 0, theta0: null,
  dyn: 0, v1: 0, v2: 0, maxUs: 0, accHz: 0, headHz: 0, freq: 0, Lcur: 0,
  latLast: 0, latMax: 0, latOver: 0, peakLat: 0, logRows: 0,
  gRate: 0, gBias: 0, gAxis: 0, gErr: 0, gReject: 0, fallbacks: 0,
  trail: [START0], status: 'Prêt · touchez le plan pour choisir le départ',
};

type Sub = { remove: () => void };
const HEADING_SAMPLES = 20;     // fréquence du cap : fenêtre glissante
const LATENCY_MAX_MS = 250;     // REQ-DR-EXT-06
// Fusion gyro abandonnée (tests/2026-11-13-gyro-fusion.md) : le code reste, l'abonnement
// au gyroscope et les commandes ne sont actifs que si CONFIG.ENABLE_GYRO_FUSION = true.
const GYRO_ON = CONFIG.ENABLE_GYRO_FUSION;
const EXTRA_ON = CONFIG.LOG_EXTRA_SENSORS;
const emptyExtra = (): ExtraSensors => ({ gyro: null, grav: null, yawRate: null, mag: null, headRaw: null, headAcc: null });

export default function HomeScreen() {
  const [running, setRunning] = useState(false);
  const [L, setL] = useState<number>(CONFIG.STEP_LENGTH_M);
  const [lenMode, setLenMode] = useState<LenMode>('auto');
  const [k, setK] = useState(1);
  const [realDist, setRealDist] = useState(20);
  const [calibDone, setCalibDone] = useState(false);
  const [version, setVersion] = useState<1 | 2>(2);
  const [refDir] = useState<number>(PLAN.refDirectionDeg);
  const [start, setStart] = useState<Pt>(START0);
  const [ui, setUi] = useState<UiState>(EMPTY);

  // Carte : Apple Plans (défaut), plan intérieur PG1, ou canevas vierge (essais n'importe où)
  const [kind, setKind] = useState<MapKind>('map'); // carte du monde (Apple Plans) par défaut ; plan PG1 en option
  const [mapType, setMapType] = useState<MType>('standard');
  const [showSettings, setShowSettings] = useState(false);
  const [focusKey, setFocusKey] = useState(0);
  const th = useTheme();
  const insets = useSafeAreaInsets();
  const [startGeo, setStartGeo] = useState<Geo | null>(START_GEO);
  const [useFusion, setUseFusion] = useState(false);
  const [gyroSign, setGyroSign] = useState<1 | -1>(1);
  const source = planSource;

  const det = useRef(new StepDetector());
  const hf = useRef(new HeadingFilter());
  const href = useRef(new HeadingReference());
  const hist = useRef(new HeadingHistory());
  const slm = useRef(new StepLengthModel());
  const accRate = useRef(new RateMeter());
  const log = useRef(new SessionLog());
  const fused = useRef(new FusedHeading());
  const gyroCalDone = useRef(false);
  const gyroSub = useRef<Sub | null>(null);
  // Capteurs de diagnostic (journal seulement, CONFIG.LOG_EXTRA_SENSORS).
  const extra = useRef<ExtraSensors>(emptyExtra());
  const motionSub = useRef<Sub | null>(null);
  const magSub = useRef<Sub | null>(null);
  const dr = useRef(new DeadReckoning(START0.x, START0.y));
  const lastTrailSteps = useRef(0);
  const maxProcMs = useRef(0);
  const lastDyn = useRef(0);
  const fusionFallbacks = useRef(0);
  const headTimes = useRef<number[]>([]);
  const headHz = useRef(0);
  const accSub = useRef<Sub | null>(null);
  const headSub = useRef<Sub | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  // REQ-DR-EXT-06 : instant de confirmation du dernier pas, puis statistiques de délai
  const pendingLat = useRef<{ steps: number; tConfirm: number; peakAge: number } | null>(null);
  const lat = useRef({ last: 0, max: 0, over: 0, peak: 0 });
  // k effectivement utilisé pendant la session (k peut être recalibré après l'arrêt)
  const kRun = useRef(1);

  // Copies des réglages lisibles depuis les callbacks capteurs (synchronisées après rendu).
  const Lref = useRef<number>(L);
  const lenModeRef = useRef<LenMode>(lenMode);
  const versionRef = useRef<1 | 2>(version);
  const refDirRef = useRef<number>(refDir);
  const startRef = useRef<Pt>(START0);
  const kindRef = useRef<MapKind>(kind);
  const startGeoRef = useRef<Geo | null>(START_GEO);
  const useFusionRef = useRef(false);
  const gyroSignRef = useRef<1 | -1>(1);
  useEffect(() => {
    Lref.current = L;
    lenModeRef.current = lenMode;
    versionRef.current = version;
    refDirRef.current = refDir;
    startRef.current = start;
    kindRef.current = kind;
    startGeoRef.current = startGeo;
    useFusionRef.current = useFusion;
    gyroSignRef.current = gyroSign;
  }, [L, lenMode, version, refDir, start, kind, startGeo, useFusion, gyroSign]);

  const stopSensors = () => {
    accSub.current?.remove();
    gyroSub.current?.remove();
    headSub.current?.remove();
    motionSub.current?.remove();
    magSub.current?.remove();
    motionSub.current = null;
    magSub.current = null;
    gyroSub.current = null;
    accSub.current = null;
    headSub.current = null;
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  useEffect(() => stopSensors, []);

  // Facteur de calibration de la longueur de pas, conservé sur le téléphone (REQ-FCT-06).
  useEffect(() => {
    const c = loadCalibration();
    if (c) {
      setK(c.k);
      slm.current.setK(c.k);
    }
  }, []);

  // REQ-DR-EXT-06 : le rendu qui affiche le nouveau pas vient d'être validé ; on mesure le
  // délai depuis la confirmation du pas (et, pour information, depuis le pic).
  useEffect(() => {
    const p = pendingLat.current;
    if (!p || ui.steps < p.steps) return;
    const d = performance.now() - p.tConfirm;
    const s = lat.current;
    s.last = d;
    if (d > s.max) s.max = d;
    if (d > LATENCY_MAX_MS) s.over += 1;
    s.peak = d + p.peakAge;
    pendingLat.current = null;
  }, [ui.steps]);

  // Changement de carte : on repart du départ par défaut.
  useEffect(() => {
    if (running) return;
    const p = kind === 'plan' ? source.defaultStart : { x: 0, y: 0 };
    setStart(p);
    startRef.current = p;
    setStartGeo(START_GEO);
    startGeoRef.current = START_GEO;
    dr.current.reset(p.x, p.y);
    lastTrailSteps.current = 0;
    setUi((u) => ({
      ...u, steps: 0, x: p.x, y: p.y, x0: p.x, y0: p.y, distance: 0, closure: 0,
      v1: 0, v2: 0, dyn: 0, trail: dr.current.trail.slice(),
      status: kind === 'plan'
        ? 'Prêt · touchez le plan pour choisir le départ'
        : kind === 'canvas'
          ? 'Prêt · canevas vierge'
          : `Prêt · départ : ${START_GEO_LABEL}`,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- uniquement au changement de carte
  }, [kind]);

  // REQ-FCT-05 : le départ (X0, Y0) est choisi en touchant le plan intérieur.
  const pickStart = (p: Pt) => {
    if (running) return;
    setStart(p);
    startRef.current = p;
    dr.current.reset(p.x, p.y);
    setUi((u) => ({ ...u, steps: 0, x: p.x, y: p.y, x0: p.x, y0: p.y, distance: 0, closure: 0, trail: dr.current.trail.slice() }));
  };

  // Carte du monde : le départ est un point (latitude, longitude) ; le calcul reste en mètres autour de lui.
  const pickGeo = (g: Geo) => {
    if (running) return;
    setStartGeo(g);
    startGeoRef.current = g;
    dr.current.reset(0, 0);
    lastTrailSteps.current = 0;
    setUi((u) => ({
      ...u, steps: 0, x: 0, y: 0, x0: 0, y0: 0, distance: 0, closure: 0,
      trail: dr.current.trail.slice(), status: 'Départ choisi',
    }));
  };

  const originNow = (): Pt => (kindRef.current === 'plan' ? startRef.current : { x: 0, y: 0 });

  // Instantané de l'état calculé, pour l'affichage. Calculé ici (pas dans un updater de
  // setState, qu'un rendu StrictMode peut appeler deux fois) ; trail = null si inchangée.
  const snapshot = (): Omit<UiState, 'trail'> & { trail: Pt[] | null } => {
    const changed = dr.current.steps !== lastTrailSteps.current;
    if (changed) lastTrailSteps.current = dr.current.steps;
    const d = dr.current;
    return {
      steps: d.steps,
      x: d.x,
      y: d.y,
      x0: d.x0,
      y0: d.y0,
      distance: d.distance,
      closure: d.closure,
      heading: hf.current.deg,
      fused: fused.current.deg,
      resyncs: fused.current.resyncs,
      theta0: href.current.theta0,
      dyn: lastDyn.current,
      v1: det.current.stepsV1,
      v2: det.current.stepsV2,
      maxUs: maxProcMs.current * 1000,
      accHz: accRate.current.hz,
      headHz: headHz.current,
      freq: slm.current.freq,
      Lcur: slm.current.length,
      latLast: lat.current.last,
      latMax: lat.current.max,
      latOver: lat.current.over,
      peakLat: lat.current.peak,
      logRows: log.current.length,
      gRate: fused.current.rate,
      gBias: fused.current.bias,
      gAxis: fused.current.axisCos,
      gErr: fused.current.err,
      gReject: fused.current.rejected,
      fallbacks: fusionFallbacks.current,
      trail: changed ? d.trail.slice() : null,
      status: href.current.done ? 'Suivi actif' : 'Restez immobile…',
    };
  };
  const publish = () => {
    const next = snapshot();
    setUi((u) => ({ ...next, trail: next.trail ?? u.trail }));
  };

  const resetMeasures = () => {
    det.current = new StepDetector();
    slm.current.reset();
    accRate.current = new RateMeter();
    log.current.clear();
    maxProcMs.current = 0;
    fusionFallbacks.current = 0;
    headTimes.current = [];
    headHz.current = 0;
    pendingLat.current = null;
    lat.current = { last: 0, max: 0, over: 0, peak: 0 };
  };

  // REQ-FCT-09 : démarrage de la session.
  const startTracking = async () => {
    if (kindRef.current === 'map' && !startGeoRef.current) {
      setUi((u) => ({ ...u, status: 'Touchez la carte pour choisir le départ' }));
      return;
    }
    try {
      // iOS lie la boussole à l'autorisation « localisation » ; aucune position n'est lue
      // (pas de getCurrentPosition / watchPosition) : REQ-DR-EXT-07.
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setUi((u) => ({ ...u, status: 'Boussole refusée · voir Réglages iOS' }));
        return;
      }
      hf.current = new HeadingFilter();
      hist.current = new HeadingHistory();
      const lastHeading = href.current.last;
      href.current = new HeadingReference();
      href.current.last = lastHeading;
      fused.current = new FusedHeading();
      fused.current.sign = gyroSignRef.current;
      gyroCalDone.current = false;
      resetMeasures();
      extra.current = emptyExtra();
      const o = originNow();
      dr.current.reset(o.x, o.y);
      lastTrailSteps.current = 0;
      setCalibDone(false);
      kRun.current = slm.current.k;

      href.current.start(Date.now());

      Accelerometer.setUpdateInterval(CONFIG.SAMPLE_PERIOD_MS);
      accSub.current = Accelerometer.addListener(({ x, y, z, timestamp }) => {
        const t0 = performance.now();
        const wall = Date.now();
        // Horloge du capteur (CoreMotion, s) : insensible aux retards du fil JS.
        const ts = timestamp > 0 ? timestamp * 1000 : wall;
        accRate.current.push(ts);
        href.current.tick(wall);

        const r = det.current.process(x, y, z, ts);
        lastDyn.current = r.smooth;
        if (GYRO_ON) {
          fused.current.setGravity(x, y, z);
          fused.current.noteMotion(Math.abs(r.smooth));
        }
        const stepNow = versionRef.current === 1 ? r.v1 : r.v2;
        const peakT = versionRef.current === 1 ? r.v1T : r.v2T;
        const th0 = href.current.theta0;

        let applied = false;
        let usedDeg: number | null = null;
        let Lk = 0;
        if (stepNow && href.current.done && th0 !== null) {
          // Cap à l'instant du pic (le pas V2 est confirmé jusqu'à 320 ms plus tard).
          const peakAge = Math.max(0, ts - peakT);
          const compassDeg = hist.current.at(wall - peakAge) ?? hf.current.deg;
          const fusedDeg = fused.current.deg;
          const fusionBad =
            useFusionRef.current && fusedDeg !== null && compassDeg !== null &&
            Math.abs(wrap180(fusedDeg - compassDeg)) > CONFIG.HEADING_FALLBACK_DEG;
          const baseDeg = useFusionRef.current && fusedDeg !== null && !fusionBad ? fusedDeg : compassDeg;
          if (baseDeg !== null) {
            if (fusionBad) fusionFallbacks.current += 1;
            // REQ-FCT-06 : longueur du pas selon la fréquence de marche (ou fixe, pour comparaison)
            const Lauto = slm.current.next(peakT);
            Lk = lenModeRef.current === 'auto' ? Lauto : Lref.current;
            // Carte du monde : haut = nord -> cap magnétique + déclinaison.
            // Canevas vierge : haut = direction du regard pendant l'initialisation (θ0).
            // Plan intérieur : soit calé sur le nord magnétique (PLAN.upBearingMagDeg),
            // soit relatif à θ0 (l'utilisateur regardait refDir sur le plan à l'initialisation).
            usedDeg =
              kindRef.current === 'map'
                ? normDeg(baseDeg + CONFIG.MAG_DECLINATION_DEG)
                : kindRef.current === 'canvas'
                  ? normDeg(baseDeg - th0)
                  : PLAN.upBearingMagDeg !== null
                  ? normDeg(baseDeg - PLAN.upBearingMagDeg)
                  : normDeg(baseDeg - th0 + refDirRef.current);
            dr.current.step(usedDeg, Lk); // REQ-FCT-08
            applied = true;
            pendingLat.current = { steps: dr.current.steps, tConfirm: performance.now(), peakAge };
          }
        }
        const dt = performance.now() - t0;
        if (dt > maxProcMs.current) maxProcMs.current = dt;

        log.current.add({
          t: ts, ax: x, ay: y, az: z, dyn: r.smooth, v1: r.v1, v2: r.v2, step: applied,
          compass: hf.current.deg, stepHeading: usedDeg, L: Lk, freq: slm.current.freq, x: dr.current.x, y: dr.current.y,
          extra: EXTRA_ON ? extra.current : null,
        });
        // REQ-DR-EXT-06 : affichage mis à jour tout de suite, sans attendre le rafraîchissement 10 Hz.
        if (applied) publish();
      });

      // Gyroscope (optionnel) : uniquement si la fusion est réactivée.
      if (GYRO_ON && (await Gyroscope.isAvailableAsync())) {
        Gyroscope.setUpdateInterval(CONFIG.SAMPLE_PERIOD_MS);
        gyroSub.current = Gyroscope.addListener(({ x, y, z }) => {
          const now = Date.now();
          if (href.current.done && !gyroCalDone.current) {
            fused.current.endCalibration();
            gyroCalDone.current = true;
          }
          fused.current.pushGyro(x, y, z, now);
        });
      }

      // Diagnostic seulement : gyroscope (biais retiré par iOS), gravité filtrée et champ
      // magnétique, pour la future correction du cap. Rien ici ne touche la position.
      if (EXTRA_ON && (await DeviceMotion.isAvailableAsync())) {
        DeviceMotion.setUpdateInterval(CONFIG.SAMPLE_PERIOD_MS);
        motionSub.current = DeviceMotion.addListener((m) => {
          const e = extra.current;
          const rr = m.rotationRate;
          // expo : alpha = rotation autour de z, beta = y, gamma = x (°/s)
          e.gyro = rr ? { x: rr.gamma, y: rr.beta, z: rr.alpha } : null;
          const a = m.acceleration;
          const ag = m.accelerationIncludingGravity;
          if (a && ag) {
            const G = 9.80665;
            const g = { x: (ag.x - a.x) / G, y: (ag.y - a.y) / G, z: (ag.z - a.z) / G };
            e.grav = g;
            const n = Math.hypot(g.x, g.y, g.z);
            // ĝ pointe vers le bas : une rotation positive autour de ĝ fait tourner le
            // téléphone dans le sens horaire vu de dessus, donc le cap augmente.
            e.yawRate = e.gyro && n > 0.5 ? (e.gyro.x * g.x + e.gyro.y * g.y + e.gyro.z * g.z) / n : null;
          }
        });
      }
      if (EXTRA_ON && (await Magnetometer.isAvailableAsync())) {
        Magnetometer.setUpdateInterval(CONFIG.SAMPLE_PERIOD_MS);
        magSub.current = Magnetometer.addListener(({ x, y, z }) => {
          extra.current.mag = { x, y, z };
        });
      }

      // REQ-FCT-02 : cap magnétique (iOS le compense déjà en inclinaison).
      headSub.current = await Location.watchHeadingAsync((h) => {
        const deg = h.magHeading;
        if (deg == null || deg < 0) return;
        const t = Date.now();
        if (EXTRA_ON) {
          extra.current.headRaw = deg;
          extra.current.headAcc = h.accuracy ?? null;
        }
        if (GYRO_ON) fused.current.pushCompass(deg, t);
        hf.current.push(deg);
        const smoothed = hf.current.deg;
        if (smoothed !== null) hist.current.push(smoothed, t);
        href.current.push(deg, t);
        const times = headTimes.current;
        times.push(t);
        if (times.length > HEADING_SAMPLES) times.shift();
        if (times.length >= 2) {
          const span = times[times.length - 1] - times[0];
          headHz.current = span > 0 ? ((times.length - 1) * 1000) / span : 0;
        }
      });

      timer.current = setInterval(publish, 100);
      setRunning(true);
    } catch (e: any) {
      stopSensors();
      setRunning(false);
      setUi((u) => ({ ...u, status: 'Erreur : ' + String(e?.message ?? e) }));
    }
  };

  const stopTracking = () => {
    stopSensors();
    setRunning(false);
    publish();
    setUi((u) => ({ ...u, status: `Terminé · ${u.steps} pas, ${u.distance.toFixed(1)} m` }));
  };

  // REQ-FCT-13 : réinitialisation avant un nouveau parcours (position, trajectoire, compteurs).
  const resetPos = () => {
    const o = originNow();
    dr.current.reset(o.x, o.y);
    lastTrailSteps.current = 0;
    resetMeasures();
    setCalibDone(false);
    setUi((u) => ({
      ...u, steps: 0, x: o.x, y: o.y, x0: o.x, y0: o.y, distance: 0, closure: 0,
      v1: 0, v2: 0, dyn: 0, maxUs: 0, fallbacks: 0, latLast: 0, latMax: 0, latOver: 0, peakLat: 0,
      logRows: 0, trail: dr.current.trail.slice(),
    }));
  };

  // REQ-FCT-06 : calibration sur un parcours de longueur connue (mode automatique).
  const canCalibrate = !running && !calibDone && lenMode === 'auto' && ui.distance > 0;
  const calibrate = () => {
    const k2 = calibrateK(k, realDist, dr.current.distance);
    if (k2 === null) return;
    setK(k2);
    slm.current.setK(k2);
    setCalibDone(true);
    try {
      saveCalibration({ k: k2 });
      setUi((u) => ({ ...u, status: `Calibration enregistrée : k = ${k2.toFixed(3)}` }));
    } catch (e: any) {
      setUi((u) => ({ ...u, status: `k = ${k2.toFixed(3)} (non enregistré : ${String(e?.message ?? e)})` }));
    }
  };
  const resetK = () => {
    setK(1);
    slm.current.setK(1);
    try {
      saveCalibration({ k: 1 });
    } catch {
      // sans effet sur le calcul : k = 1 reste appliqué pour cette session
    }
  };

  const exportLog = async () => {
    try {
      const csv = log.current.toCsv({
        date: new Date().toISOString(),
        carte: kind === 'plan' ? 'plan intérieur' : kind === 'canvas' ? 'canevas vierge (haut = θ0)' : 'carte du monde',
        algorithme: `V${version}`,
        longueur: lenMode === 'auto' ? `auto L = k(A + B f), k = ${kRun.current.toFixed(3)}, A = ${CONFIG.STEP_LEN_A_M}, B = ${CONFIG.STEP_LEN_B_M_PER_HZ}` : `fixe ${L.toFixed(2)} m`,
        k_apres_calibration: calibDone ? k.toFixed(3) : '',
        theta0_deg: ui.theta0 == null ? '' : ui.theta0.toFixed(1),
        orientation_plan: PLAN.upBearingMagDeg !== null ? `absolue, haut = ${PLAN.upBearingMagDeg}° mag` : `θ0, regard initial ${refDir}°`,
        depart_m: `${ui.x0.toFixed(2)} ; ${ui.y0.toFixed(2)}`,
        depart_geo: kind === 'map' && startGeo ? `${startGeo.latitude} ; ${startGeo.longitude}` : '',
        pas: ui.steps,
        distance_m: ui.distance.toFixed(2),
        fermeture_m: ui.closure.toFixed(2),
      });
      const name = await exportCsv(csv);
      setUi((u) => ({ ...u, status: `Journal exporté : ${name}` }));
    } catch (e: any) {
      setUi((u) => ({ ...u, status: 'Export impossible : ' + String(e?.message ?? e) }));
    }
  };


  const panel = (
    <SettingsSheet
      visible={showSettings}
      onClose={() => setShowSettings(false)}
      running={running}
      status={ui.status}
      kind={kind}
      setKind={setKind}
      mapType={mapType}
      setMapType={setMapType}
      startLabel={START_GEO_LABEL}
      onResetStart={() => pickGeo(START_GEO)}
      planUpDeg={PLAN.upBearingMagDeg}
      declinationDeg={CONFIG.MAG_DECLINATION_DEG}
      lenMode={lenMode}
      setLenMode={setLenMode}
      k={k}
      L={L}
      setL={setL}
      realDist={realDist}
      setRealDist={setRealDist}
      canCalibrate={canCalibrate}
      onCalibrate={calibrate}
      onResetK={resetK}
      version={version}
      setVersion={setVersion}
      d={ui}
      onExport={exportLog}
      extra={
        GYRO_ON ? (
          <Section title="Fusion gyroscope (expérimental)">
            <ActionRow label={`Cap : ${useFusion ? 'fusion gyro' : 'boussole seule'}`} onPress={() => setUseFusion((v) => !v)} disabled={running} />
            <ActionRow label={`Gyro : sens ${gyroSign === 1 ? '+' : '−'}`} onPress={() => setGyroSign((v) => (v === 1 ? -1 : 1))} disabled={running} />
            <Row label="Fusion" value={`${ui.fused == null ? '—' : ui.fused.toFixed(1)}° · recalages ${ui.resyncs}`} />
            <Row label="Gyro" value={`${ui.gRate.toFixed(1)} °/s · biais ${ui.gBias.toFixed(1)}`} />
            <Row label="Écart / rejets / replis" value={`${ui.gErr.toFixed(1)}° · ${ui.gReject} · ${ui.fallbacks}`} />
          </Section>
        ) : null
      }
    />
  );

  // Pastille d'état : immobile (orange), suivi (vert), sinon message court.
  const initializing = running && ui.theta0 === null;
  const pill = running
    ? initializing
      ? { color: th.orange, text: 'Restez immobile…' }
      : { color: th.green, text: 'Suivi actif' }
    : { color: th.gray, text: ui.status };
  const topPad = insets.top + 8;
  const cardH = 196;

  return (
    <View style={[s.root, { backgroundColor: kind === 'plan' ? PLAN_BG : th.groupedBg }]}>
      <StatusBar style={kind === 'plan' || !th.dark ? 'dark' : 'light'} />

      {kind === 'plan' ? (
        <View style={[s.planArea, { paddingTop: topPad + 52, paddingBottom: insets.bottom + cardH + 16 }]}>
          <TrajectoryMap source={source} trail={ui.trail} start={start} disabled={running} onPick={pickStart} />
        </View>
      ) : kind === 'canvas' ? (
        <CanvasMap trail={ui.trail} insets={{ top: topPad + 52, bottom: insets.bottom + cardH + 16 }} />
      ) : (
        <NativeMap
          startGeo={startGeo}
          trail={ui.trail}
          mapType={mapType}
          disabled={running}
          onPick={pickGeo}
          focusKey={focusKey}
          insets={{ top: topPad + 44, bottom: insets.bottom + cardH }}
        />
      )}

      {/* Barre du haut : état + accès aux réglages */}
      <View style={[s.top, { top: topPad }]} pointerEvents="box-none">
        <Glass style={s.pill}>
          <View style={[s.dot, { backgroundColor: pill.color }]} />
          <Text style={[s.pillText, { color: th.label }]} numberOfLines={1}>{pill.text}</Text>
        </Glass>
        <Pressable onPress={() => setShowSettings(true)} hitSlop={8} accessibilityLabel="Réglages et essais">
          <Glass style={s.round}>
            <SymbolView name="slider.horizontal.3" size={19} tintColor={th.label} />
          </Glass>
        </Pressable>
      </View>

      {/* Carte du bas : chiffres clés + commandes */}
      <Glass style={[s.card, { bottom: insets.bottom + 10 }]}>
        <View style={s.metrics}>
          <Metric value={String(ui.steps)} unit="" label="Pas" t={th} />
          <View style={[s.vsep, { backgroundColor: th.separator }]} />
          <Metric value={ui.distance.toFixed(1).replace('.', ',')} unit="m" label="Distance" t={th} />
          <View style={[s.vsep, { backgroundColor: th.separator }]} />
          <Metric
            value={ui.heading == null ? '—' : `${Math.round(ui.heading)}°`}
            unit={ui.heading == null ? '' : cardinal(ui.heading)}
            label="Cap"
            t={th}
          />
        </View>

        <View style={s.controls}>
          <Pressable
            onPress={resetPos}
            style={({ pressed }) => [s.side, { backgroundColor: th.fill }, pressed && s.pressed]}
            accessibilityLabel="Remettre à zéro"
          >
            <SymbolView name="arrow.counterclockwise" size={20} tintColor={th.label} />
          </Pressable>

          <Pressable
            onPress={running ? stopTracking : startTracking}
            style={({ pressed }) => [s.main, { backgroundColor: running ? th.red : th.blue }, pressed && s.pressed]}
          >
            <SymbolView name={running ? 'stop.fill' : 'figure.walk'} size={20} tintColor="#fff" />
            <Text style={s.mainText}>{running ? 'Arrêter' : 'Démarrer'}</Text>
          </Pressable>

          {kind === 'map' ? (
            <Pressable
              onPress={() => setFocusKey((n) => n + 1)}
              style={({ pressed }) => [s.side, { backgroundColor: th.fill }, pressed && s.pressed]}
              accessibilityLabel="Recentrer"
            >
              <SymbolView name="location.fill" size={19} tintColor={th.blue} />
            </Pressable>
          ) : (
            <View style={s.side} />
          )}
        </View>
      </Glass>

      {panel}
    </View>
  );
}

const PLAN_BG = '#F7F7F5';

// Point cardinal (français) d'un cap en degrés.
function cardinal(deg: number) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  return names[Math.round(normDeg(deg) / 45) % 8];
}

function Metric({ value, unit, label, t }: { value: string; unit: string; label: string; t: Theme }) {
  return (
    <View style={s.metric}>
      <Text style={[s.metricValue, { color: t.label }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
        {unit ? <Text style={[s.metricUnit, { color: t.secondary }]}> {unit}</Text> : null}
      </Text>
      <Text style={[s.metricLabel, { color: t.secondary }]}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  planArea: { flex: 1, paddingHorizontal: 16 },
  top: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: {
    flex: 1, height: 44, borderRadius: 22, paddingHorizontal: 16,
    flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { flex: 1, fontSize: 15, fontWeight: '600' },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  card: { position: 'absolute', left: 12, right: 12, borderRadius: 30, paddingTop: 18, paddingBottom: 14, paddingHorizontal: 14 },
  metrics: { flexDirection: 'row', alignItems: 'center' },
  metric: { flex: 1, alignItems: 'center' },
  metricValue: { fontSize: 32, fontWeight: '600', fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
  metricUnit: { fontSize: 17, fontWeight: '500', letterSpacing: 0 },
  metricLabel: { marginTop: 2, fontSize: 12, fontWeight: '500', letterSpacing: 0.4, textTransform: 'uppercase' },
  vsep: { width: StyleSheet.hairlineWidth, height: 36 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 18 },
  side: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  main: { flex: 1, height: 54, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  mainText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  pressed: { opacity: 0.7, transform: [{ scale: 0.97 }] },
});
