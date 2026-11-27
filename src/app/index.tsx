import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { Accelerometer, Gyroscope } from 'expo-sensors';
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
import { SessionLog } from '../log/sessionLog';
import { exportCsv, loadCalibration, saveCalibration } from '../log/files';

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
  trail: [START0], status: 'Prêt : touchez le plan pour placer le départ',
};

type Sub = { remove: () => void };
type LenMode = 'auto' | 'fixe';
const NEXT_TYPE: Record<MType, MType> = { satellite: 'hybrid', hybrid: 'standard', standard: 'satellite' };
const TYPE_LABEL: Record<MType, string> = { satellite: 'satellite', hybrid: 'hybride', standard: 'plan' };
const HEADING_SAMPLES = 20;     // fréquence du cap : fenêtre glissante
const LATENCY_MAX_MS = 250;     // REQ-DR-EXT-06
// Fusion gyro abandonnée (tests/2026-11-13-gyro-fusion.md) : le code reste, l'abonnement
// au gyroscope et les commandes ne sont actifs que si CONFIG.ENABLE_GYRO_FUSION = true.
const GYRO_ON = CONFIG.ENABLE_GYRO_FUSION;

export default function HomeScreen() {
  const [running, setRunning] = useState(false);
  const [L, setL] = useState<number>(CONFIG.STEP_LENGTH_M);
  const [lenMode, setLenMode] = useState<LenMode>('auto');
  const [k, setK] = useState(1);
  const [realDist, setRealDist] = useState(20);
  const [calibDone, setCalibDone] = useState(false);
  const [version, setVersion] = useState<1 | 2>(2);
  const [refDir, setRefDir] = useState<number>(PLAN.refDirectionDeg);
  const [start, setStart] = useState<Pt>(START0);
  const [ui, setUi] = useState<UiState>(EMPTY);

  // Carte : plan intérieur (image) ou carte du monde native (Apple Plans, outil de mise au point)
  const [kind, setKind] = useState<'plan' | 'map'>('map'); // carte du monde (Apple Plans) par défaut ; plan PG1 en option
  const [mapType, setMapType] = useState<MType>('satellite');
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
  const kindRef = useRef<'plan' | 'map'>(kind);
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
        ? 'Prêt : touchez le plan pour placer le départ'
        : `Prêt : départ ancré (${START_GEO_LABEL}) — touchez la carte pour le déplacer`,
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
      trail: dr.current.trail.slice(), status: 'Départ choisi : appuyez sur Démarrer',
    }));
  };

  const originNow = (): Pt => (kindRef.current === 'map' ? { x: 0, y: 0 } : startRef.current);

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
      status: href.current.done ? 'Marche : suivi actif' : 'Initialisation : restez immobile 1 s…',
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
      setUi((u) => ({ ...u, status: 'Touchez d’abord la carte pour choisir le départ' }));
      return;
    }
    try {
      // iOS lie la boussole à l'autorisation « localisation » ; aucune position n'est lue
      // (pas de getCurrentPosition / watchPosition) : REQ-DR-EXT-07.
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setUi((u) => ({ ...u, status: 'Autorisation du cap refusée (réglages iOS)' }));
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
            // Plan intérieur : soit calé sur le nord magnétique (PLAN.upBearingMagDeg),
            // soit relatif à θ0 (l'utilisateur regardait refDir sur le plan à l'initialisation).
            usedDeg =
              kindRef.current === 'map'
                ? normDeg(baseDeg + CONFIG.MAG_DECLINATION_DEG)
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

      // REQ-FCT-02 : cap magnétique (iOS le compense déjà en inclinaison).
      headSub.current = await Location.watchHeadingAsync((h) => {
        const deg = h.magHeading;
        if (deg == null || deg < 0) return;
        const t = Date.now();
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
        carte: kind === 'plan' ? 'plan intérieur' : 'carte du monde',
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

  const fmt = (v: number | null | undefined, d = 2) => (v == null ? '—' : v.toFixed(d));
  const closurePct = ui.distance > 0 ? (100 * ui.closure) / ui.distance : null;

  return (
    <ScrollView style={s.scroll} contentContainerStyle={s.root}>
      <Text style={s.title}>PDR — V{version} · {kind === 'plan' ? 'plan intérieur' : 'carte du monde'}</Text>
      <Text style={s.status}>{ui.status}</Text>

      {kind === 'plan' ? (
        <TrajectoryMap source={source} trail={ui.trail} start={start} disabled={running} onPick={pickStart} />
      ) : (
        <NativeMap startGeo={startGeo} trail={ui.trail} mapType={mapType} disabled={running} onPick={pickGeo} />
      )}
      {kind === 'map' && (
        <Text style={s.hint}>Départ ancré : {START_GEO.latitude.toFixed(8)}, {START_GEO.longitude.toFixed(8)} ({START_GEO_LABEL}). Touchez la carte pour déplacer le départ (avant Démarrer).</Text>
      )}

      <View style={s.row}>
        <Pressable style={[s.btn, running && s.btnStop]} onPress={running ? stopTracking : startTracking}>
          <Text style={s.btnText}>{running ? 'Arrêter' : 'Démarrer'}</Text>
        </Pressable>
        <Pressable style={s.btn} onPress={resetPos}>
          <Text style={s.btnText}>Remettre à zéro</Text>
        </Pressable>
      </View>

      <View style={s.card}>
        <Text style={s.big}>{ui.steps} pas</Text>
        <Text style={s.mono}>Détectés : V1 = {ui.v1}   V2 = {ui.v2}</Text>
        <Text style={s.mono}>{kind === 'map' ? 'ΔX (est)' : 'X'} = {fmt(ui.x)} m   {kind === 'map' ? 'ΔY (nord)' : 'Y'} = {fmt(ui.y)} m</Text>
        <Text style={s.mono}>Distance estimée = {fmt(ui.distance)} m   (REQ-DR-EXT-03)</Text>
        <Text style={s.mono}>Départ = ({fmt(ui.x0)}, {fmt(ui.y0)}) m   Fermeture = {fmt(ui.closure)} m ({fmt(closurePct, 1)} %)   (REQ-DR-EXT-04)</Text>
        <Text style={s.mono}>Pas : f = {fmt(ui.freq)} Hz   L = {fmt(ui.Lcur, 3)} m{lenMode === 'fixe' ? ` (appliqué : ${L.toFixed(2)} m fixe)` : ''}</Text>
        <Text style={s.mono}>Boussole = {fmt(ui.heading, 1)}°{GYRO_ON ? `   Fusion = ${fmt(ui.fused, 1)}°` : ''}   θ0 = {fmt(ui.theta0, 1)}°</Text>
        {GYRO_ON && <Text style={s.mono}>Cap utilisé : {useFusion ? 'fusion gyro' : 'boussole'}   recalages : {ui.resyncs}</Text>}
        <Text style={s.mono}>Accéléromètre = {fmt(ui.accHz, 1)} Hz (REQ-EXT-01 : 50 Hz)   Cap = {fmt(ui.headHz, 1)} Hz</Text>
        <Text style={[s.mono, ui.latOver > 0 && s.warn]}>
          Délai pas → affichage : {fmt(ui.latLast, 0)} ms (max {fmt(ui.latMax, 0)}, &gt; 250 ms : {ui.latOver})   (REQ-DR-EXT-06)
        </Text>
        <Text style={s.mono}>Depuis le pic : {fmt(ui.peakLat, 0)} ms (inclut la fenêtre V2)</Text>
        {GYRO_ON && (
          <>
            <Text style={s.mono}>Gyro : {fmt(ui.gRate, 1)} °/s   biais {fmt(ui.gBias, 1)} °/s   axe {fmt(ui.gAxis, 2)}</Text>
            <Text style={s.mono}>Écart fusion/boussole : {fmt(ui.gErr, 1)}°   rejets {ui.gReject}   replis {ui.fallbacks}</Text>
          </>
        )}
        <Text style={s.mono}>Acc. dyn. = {fmt(ui.dyn, 3)} g   Traitement max = {fmt(ui.maxUs, 0)} µs</Text>
        <Text style={s.mono}>Journal : {ui.logRows} échantillons</Text>
      </View>

      {kind === 'plan' && PLAN.upBearingMagDeg !== null ? (
        <Text style={s.hint}>Plan calé sur la boussole : haut du plan = {PLAN.upBearingMagDeg}° magnétique. Le regard initial est sans effet.</Text>
      ) : kind === 'plan' ? (
        <View style={s.row}>
          <Pressable style={s.btnSmall} disabled={running} onPress={() => setRefDir((v) => normDeg(v - 15))}>
            <Text style={s.btnText}>−15°</Text>
          </Pressable>
          <Text style={s.mono}>Regard initial sur le plan : {refDir}°</Text>
          <Pressable style={s.btnSmall} disabled={running} onPress={() => setRefDir((v) => normDeg(v + 15))}>
            <Text style={s.btnText}>+15°</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={s.hint}>Repère : nord en haut (cap magnétique + {CONFIG.MAG_DECLINATION_DEG}°)</Text>
      )}

      <Text style={s.section}>Longueur de pas (REQ-FCT-06)</Text>
      <View style={s.row}>
        <Pressable style={[s.btn, running && s.btnOff]} disabled={running} onPress={() => setLenMode((m) => (m === 'auto' ? 'fixe' : 'auto'))}>
          <Text style={s.btnText}>{lenMode === 'auto' ? `Automatique : L = k(A + B·f), k = ${k.toFixed(3)}` : 'Fixe (comparaison)'} (changer)</Text>
        </Pressable>
      </View>
      {lenMode === 'fixe' ? (
        <View style={s.row}>
          <Pressable style={[s.btnSmall, running && s.btnOff]} disabled={running} onPress={() => setL((v) => Math.max(0.5, +(v - 0.01).toFixed(2)))}>
            <Text style={s.btnText}>L −</Text>
          </Pressable>
          <Text style={s.mono}>L = {L.toFixed(2)} m</Text>
          <Pressable style={[s.btnSmall, running && s.btnOff]} disabled={running} onPress={() => setL((v) => Math.min(1.0, +(v + 0.01).toFixed(2)))}>
            <Text style={s.btnText}>L +</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={s.row}>
            <Pressable style={[s.btnSmall, running && s.btnOff]} disabled={running} onPress={() => setRealDist((v) => Math.max(1, v - 1))}>
              <Text style={s.btnText}>−1 m</Text>
            </Pressable>
            <Text style={s.mono}>Distance réelle parcourue : {realDist} m</Text>
            <Pressable style={[s.btnSmall, running && s.btnOff]} disabled={running} onPress={() => setRealDist((v) => Math.min(500, v + 1))}>
              <Text style={s.btnText}>+1 m</Text>
            </Pressable>
          </View>
          <View style={s.row}>
            <Pressable style={[s.btn, !canCalibrate && s.btnOff]} disabled={!canCalibrate} onPress={calibrate}>
              <Text style={s.btnText}>Calibrer k sur ce parcours</Text>
            </Pressable>
            <Pressable style={[s.btnSmall, running && s.btnOff]} disabled={running} onPress={resetK}>
              <Text style={s.btnText}>k = 1</Text>
            </Pressable>
          </View>
          <Text style={s.hint}>Marchez une distance connue (ex. 20 m), Arrêter, réglez la distance réelle puis Calibrer : k ← k × réelle / estimée. k est conservé sur le téléphone.</Text>
        </>
      )}

      <Text style={s.section}>Réglages</Text>
      <View style={s.row}>
        <Pressable style={[s.btn, running && s.btnOff]} disabled={running} onPress={() => setVersion((v) => (v === 1 ? 2 : 1))}>
          <Text style={s.btnText}>Algorithme de détection : V{version} (changer)</Text>
        </Pressable>
      </View>
      <View style={s.row}>
        <Pressable style={[s.btn, running && s.btnOff]} disabled={running} onPress={() => setKind((c) => (c === 'plan' ? 'map' : 'plan'))}>
          <Text style={s.btnText}>Carte : {kind === 'plan' ? 'plan intérieur' : 'carte du monde'} (changer)</Text>
        </Pressable>
      </View>
      {kind === 'map' && (
        <View style={s.row}>
          <Pressable style={s.btn} onPress={() => setMapType((t) => NEXT_TYPE[t])}>
            <Text style={s.btnText}>Affichage : {TYPE_LABEL[mapType]}</Text>
          </Pressable>
          <Pressable style={[s.btn, running && s.btnOff]} disabled={running} onPress={() => pickGeo(START_GEO)}>
            <Text style={s.btnText}>Départ = {START_GEO_LABEL}</Text>
          </Pressable>
        </View>
      )}
      {GYRO_ON && (
        <View style={s.row}>
          <Pressable style={s.btn} disabled={running} onPress={() => setUseFusion((v) => !v)}>
            <Text style={s.btnText}>Cap : {useFusion ? 'fusion gyro' : 'boussole seule'}</Text>
          </Pressable>
          <Pressable style={s.btn} disabled={running} onPress={() => setGyroSign((v) => (v === 1 ? -1 : 1))}>
            <Text style={s.btnText}>Gyro : sens {gyroSign === 1 ? '+' : '−'}</Text>
          </Pressable>
        </View>
      )}
      <View style={s.row}>
        <Pressable style={[s.btn, (running || ui.logRows === 0) && s.btnOff]} disabled={running || ui.logRows === 0} onPress={exportLog}>
          <Text style={s.btnText}>Exporter le journal CSV</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#fff' },
  root: { paddingTop: 60, paddingHorizontal: 20, paddingBottom: 60 },
  title: { fontSize: 20, fontWeight: '600' },
  status: { marginTop: 6, marginBottom: 12, color: '#555' },
  section: { marginTop: 20, fontSize: 15, fontWeight: '600', color: '#333' },
  hint: { marginTop: 6, color: '#666', fontSize: 12 },
  card: { marginTop: 14, padding: 14, borderRadius: 12, backgroundColor: '#f2f2f7', gap: 4 },
  big: { fontSize: 32, fontWeight: '600' },
  mono: { fontSize: 13, fontVariant: ['tabular-nums'], flexShrink: 1 },
  warn: { color: '#c33' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, gap: 10 },
  btn: { flex: 1, padding: 14, borderRadius: 10, backgroundColor: '#0a7', alignItems: 'center' },
  btnStop: { backgroundColor: '#c33' },
  btnOff: { opacity: 0.4 },
  btnSmall: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10, backgroundColor: '#555' },
  btnText: { color: '#fff', fontWeight: '600', textAlign: 'center' },
});
