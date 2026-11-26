import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { Accelerometer, Gyroscope } from 'expo-sensors';
import * as Location from 'expo-location';
import { CONFIG } from '../pdr/config';
import { StepDetector } from '../pdr/stepDetector';
import { HeadingFilter, HeadingReference, FusedHeading, normDeg, wrap180 } from '../pdr/heading';
import { DeadReckoning } from '../pdr/deadReckoning';
import { PLAN } from '../map/planConfig';
import { TrajectoryMap } from '../map/TrajectoryMap';
import { NativeMap, Geo, MType } from '../map/NativeMap';
import { START_GEO, START_GEO_LABEL } from '../map/startConfig';
import { Pt, planSource } from '../map/mapSources';

type UiState = {
  steps: number;
  x: number;
  y: number;
  heading: number | null;
  fused: number | null;
  resyncs: number;
  theta0: number | null;
  dyn: number;
  v1: number;
  v2: number;
  maxUs: number;
  headHz: number;     // fréquence de rafraîchissement du cap (REQ-NF-TIME-04)
  // diagnostic fusion gyro (tests/2026-11-13-gyro-fusion.md)
  gRate: number;      // dernier taux de lacet corrigé du biais (°/s)
  gBias: number;      // biais estimé (°/s)
  gAxis: number;      // alignement rotation/verticale (1 = parfait)
  gErr: number;       // écart fusion - boussole (°)
  gReject: number;    // échantillons gyro rejetés (axe trop horizontal)
  fallbacks: number;  // pas où la position a utilisé la boussole au lieu de la fusion
  trail: Pt[];
  status: string;
};

const START0: Pt = planSource.defaultStart;
const EMPTY: UiState = {
  steps: 0, x: START0.x, y: START0.y, heading: null, fused: null, resyncs: 0, theta0: null,
  dyn: 0, v1: 0, v2: 0, maxUs: 0, headHz: 0, gRate: 0, gBias: 0, gAxis: 0, gErr: 0, gReject: 0, fallbacks: 0,
  trail: [START0], status: 'Prêt : touchez la carte pour placer le départ',
};

type Sub = { remove: () => void };
const NEXT_TYPE: Record<MType, MType> = { satellite: 'hybrid', hybrid: 'standard', standard: 'satellite' };
const TYPE_LABEL: Record<MType, string> = { satellite: 'satellite', hybrid: 'hybride', standard: 'plan' };
// Fréquence du cap : moyenne sur les HEADING_SAMPLES derniers échantillons (REQ-NF-TIME-04).
const HEADING_SAMPLES = 20;
// Fusion gyro abandonnée (tests/2026-11-13-gyro-fusion.md) : le code reste, l'abonnement
// au gyroscope et les commandes ne sont actifs que si CONFIG.ENABLE_GYRO_FUSION = true.
const GYRO_ON = CONFIG.ENABLE_GYRO_FUSION;

export default function HomeScreen() {
  const [running, setRunning] = useState(false);
  const [L, setL] = useState<number>(CONFIG.STEP_LENGTH_M);
  const [version, setVersion] = useState<1 | 2>(2);
  const [refDir, setRefDir] = useState<number>(PLAN.refDirectionDeg);
  const [start, setStart] = useState<Pt>(START0);
  const [ui, setUi] = useState<UiState>(EMPTY);

  // Carte : plan local (image) ou carte du monde native (Apple Plans, gratuite)
  const [kind, setKind] = useState<'plan' | 'map'>('plan');
  const [mapType, setMapType] = useState<MType>('satellite');
  const [startGeo, setStartGeo] = useState<Geo | null>(START_GEO);
  const [useFusion, setUseFusion] = useState(false); // cap : boussole seule (faux) ou fusion gyroscope (vrai)
  const [gyroSign, setGyroSign] = useState<1 | -1>(1);
  const source = planSource;

  const det = useRef(new StepDetector());
  const hf = useRef(new HeadingFilter());
  const href = useRef(new HeadingReference());
  const fused = useRef(new FusedHeading());
  const useFusionRef = useRef(false);
  const gyroSignRef = useRef<1 | -1>(1);
  const gyroCalDone = useRef(false);
  const gyroSub = useRef<Sub | null>(null);
  const dr = useRef(new DeadReckoning(START0.x, START0.y));
  const Lref = useRef<number>(L);
  const versionRef = useRef<1 | 2>(2);
  const refDirRef = useRef<number>(refDir);
  const startRef = useRef<Pt>(START0);
  const kindRef = useRef<'plan' | 'map'>(kind);
  const startGeoRef = useRef<Geo | null>(null);
  const lastTrailSteps = useRef(0);
  const maxProcMs = useRef(0);
  const lastDyn = useRef(0);
  const fusionFallbacks = useRef(0);
  const headTimes = useRef<number[]>([]);
  const headHz = useRef(0);
  const accSub = useRef<Sub | null>(null);
  const headSub = useRef<Sub | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  Lref.current = L;
  versionRef.current = version;
  refDirRef.current = refDir;
  startRef.current = start;
  kindRef.current = kind;
  useFusionRef.current = useFusion;
  gyroSignRef.current = gyroSign;
  startGeoRef.current = startGeo;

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

  // Quand on change de type de carte, on repart d'un départ vide ou par défaut.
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
      ...u, steps: 0, x: p.x, y: p.y, v1: 0, v2: 0, dyn: 0, trail: dr.current.trail.slice(),
      status: kind === 'plan'
        ? 'Prêt : touchez le plan pour placer le départ'
        : `Prêt : départ ancré (${START_GEO_LABEL}) — touchez la carte pour le déplacer`,
    }));
  }, [kind]);

  // REQ-F-INIT-01 : le départ (X0, Y0) est choisi en touchant la carte.
  const pickStart = (p: Pt) => {
    if (running) return;
    setStart(p);
    startRef.current = p;
    dr.current.reset(p.x, p.y);
    setUi((u) => ({ ...u, steps: 0, x: p.x, y: p.y, trail: dr.current.trail.slice() }));
  };

  // Carte du monde : le départ est un point (latitude, longitude) ; le calcul reste en mètres autour de lui.
  const pickGeo = (g: Geo) => {
    if (running) return;
    setStartGeo(g);
    startGeoRef.current = g;
    dr.current.reset(0, 0);
    lastTrailSteps.current = 0;
    setUi((u) => ({ ...u, steps: 0, x: 0, y: 0, trail: dr.current.trail.slice(), status: 'Départ choisi : appuyez sur Démarrer' }));
  };

  const originNow = (): Pt => (kindRef.current === 'map' ? { x: 0, y: 0 } : startRef.current);

  const startTracking = async () => {
    if (kindRef.current === 'map' && !startGeoRef.current) {
      setUi((u) => ({ ...u, status: 'Touchez d’abord la carte pour choisir le départ' }));
      return;
    }
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setUi((u) => ({ ...u, status: 'Autorisation du cap refusée (réglages iOS)' }));
        return;
      }
      det.current = new StepDetector();
      hf.current = new HeadingFilter();
      href.current = new HeadingReference();
      fused.current = new FusedHeading();
      fused.current.sign = gyroSignRef.current;
      gyroCalDone.current = false;
      const o = originNow();
      dr.current.reset(o.x, o.y);
      lastTrailSteps.current = 0;
      maxProcMs.current = 0;
      fusionFallbacks.current = 0;
      headTimes.current = [];
      headHz.current = 0;

      href.current.start(Date.now());

      Accelerometer.setUpdateInterval(CONFIG.SAMPLE_PERIOD_MS);
      accSub.current = Accelerometer.addListener(({ x, y, z }) => {
        const t0 = performance.now();
        const r = det.current.process(x, y, z, Date.now());
        lastDyn.current = r.smooth;
        fused.current.setGravity(x, y, z);
        fused.current.noteMotion(Math.abs(r.smooth));
        const stepNow = versionRef.current === 1 ? r.v1 : r.v2;
        const th0 = href.current.theta0;
        // Repli : si la fusion s'écarte franchement de la boussole, on calcule la position
        // avec la boussole. (Le 2026-11-13, la fusion a dérivé de 58° sans que le garde-fou
        // à 60° ne se déclenche : voir tests/2026-11-13-gyro-fusion.md.)
        const fusedDeg = fused.current.deg;
        const compassDeg = hf.current.deg;
        const fusionBad =
          useFusionRef.current &&
          fusedDeg !== null &&
          compassDeg !== null &&
          Math.abs(wrap180(fusedDeg - compassDeg)) > CONFIG.HEADING_FALLBACK_DEG;
        const baseDeg =
          useFusionRef.current && fusedDeg !== null && !fusionBad ? fusedDeg : compassDeg;
        if (stepNow && href.current.done && baseDeg !== null && th0 !== null) {
          if (fusionBad) fusionFallbacks.current += 1;
          // Carte du monde : le haut de l'écran est le nord -> cap magnétique + déclinaison.
          // Plan local : repère libre -> θ0 correspond à refDir sur le plan.
          const planDeg =
            kindRef.current === 'map'
              ? normDeg(baseDeg + CONFIG.MAG_DECLINATION_DEG)
              : normDeg(baseDeg - th0 + refDirRef.current);
          dr.current.step(planDeg, Lref.current);
        }
        const dt = performance.now() - t0;
        if (dt > maxProcMs.current) maxProcMs.current = dt;
      });

      // Gyroscope (optionnel) : uniquement si la fusion est réactivée.
      if (GYRO_ON && (await Gyroscope.isAvailableAsync())) {
        Gyroscope.setUpdateInterval(CONFIG.SAMPLE_PERIOD_MS);
        gyroSub.current = Gyroscope.addListener(({ x, y, z }) => {
          const now = Date.now();
          if (href.current.done && !gyroCalDone.current) {
            fused.current.endCalibration(); // biais du gyroscope mesuré pendant l'immobilité initiale
            gyroCalDone.current = true;
          }
          fused.current.pushGyro(x, y, z, now);
        });
      }

      headSub.current = await Location.watchHeadingAsync((h) => {
        const deg = h.magHeading;
        if (deg == null || deg < 0) return;
        const t = Date.now();
        fused.current.pushCompass(deg, t);
        hf.current.push(deg);
        href.current.push(deg, t);
        // REQ-NF-TIME-04 : fréquence réelle des mises à jour du cap, sur une fenêtre glissante.
        const times = headTimes.current;
        times.push(t);
        if (times.length > HEADING_SAMPLES) times.shift();
        if (times.length >= 2) {
          const span = times[times.length - 1] - times[0];
          headHz.current = span > 0 ? ((times.length - 1) * 1000) / span : 0;
        }
      });

      timer.current = setInterval(() => {
        const changed = dr.current.steps !== lastTrailSteps.current;
        if (changed) lastTrailSteps.current = dr.current.steps;
        setUi((u) => ({
          steps: dr.current.steps,
          x: dr.current.x,
          y: dr.current.y,
          heading: hf.current.deg,
          fused: fused.current.deg,
          resyncs: fused.current.resyncs,
          theta0: href.current.theta0,
          dyn: lastDyn.current,
          v1: det.current.stepsV1,
          v2: det.current.stepsV2,
          maxUs: maxProcMs.current * 1000,
          headHz: headHz.current,
          gRate: fused.current.rate,
          gBias: fused.current.bias,
          gAxis: fused.current.axisCos,
          gErr: fused.current.err,
          gReject: fused.current.rejected,
          fallbacks: fusionFallbacks.current,
          trail: changed ? dr.current.trail.slice() : u.trail,
          status: href.current.done ? 'Marche : suivi actif' : 'Initialisation : restez immobile 1 s…',
        }));
      }, 100);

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
  };

  const resetPos = () => {
    const o = originNow();
    dr.current.reset(o.x, o.y);
    lastTrailSteps.current = 0;
    det.current = new StepDetector();
    maxProcMs.current = 0;
    fusionFallbacks.current = 0;
    headTimes.current = [];
    headHz.current = 0;
    setUi((u) => ({
      ...u, steps: 0, x: o.x, y: o.y,
      v1: 0, v2: 0, dyn: 0, maxUs: 0, fallbacks: 0, trail: dr.current.trail.slice(),
    }));
  };

  const fmt = (v: number | null | undefined, d = 2) => (v == null ? '—' : v.toFixed(d));

  // Écart de fermeture (PERF-02) calculé en direct : distance entre le départ
  // (premier point de la trace) et la position courante, rapportée au chemin estimé.
  const p0 = ui.trail[0] ?? { x: 0, y: 0 };
  const closure = Math.hypot(ui.x - p0.x, ui.y - p0.y);
  const pathLen = ui.steps * L;
  const closurePct = pathLen > 0 ? (100 * closure) / pathLen : null;

  return (
    <ScrollView style={s.scroll} contentContainerStyle={s.root}>
      <Text style={s.title}>PDR — Version {version} · {kind === 'plan' ? 'plan local' : 'carte du monde'}</Text>
      <Text style={s.status}>{ui.status}</Text>

      {kind === 'plan' ? (
        <TrajectoryMap source={source} trail={ui.trail} start={start} disabled={running} onPick={pickStart} />
      ) : (
        <NativeMap startGeo={startGeo} trail={ui.trail} mapType={mapType} disabled={running} onPick={pickGeo} />
      )}
      {kind === 'map' && (
        <Text style={s.hint}>Départ ancré : {START_GEO.latitude.toFixed(8)}, {START_GEO.longitude.toFixed(8)} ({START_GEO_LABEL}). Pincez pour zoomer, touchez la carte pour déplacer le départ (avant Démarrer).</Text>
      )}

      <View style={s.row}>
        <Pressable style={s.btn} disabled={running} onPress={() => setKind((k) => (k === 'plan' ? 'map' : 'plan'))}>
          <Text style={s.btnText}>Carte : {kind === 'plan' ? 'plan local' : 'carte du monde'} (changer)</Text>
        </Pressable>
      </View>
      {kind === 'map' && (
        <View style={s.row}>
          <Pressable style={s.btn} onPress={() => setMapType((t) => NEXT_TYPE[t])}>
            <Text style={s.btnText}>Affichage : {TYPE_LABEL[mapType]} (changer)</Text>
          </Pressable>
        </View>
      )}
      {kind === 'map' && (
        <View style={s.row}>
          <Pressable style={s.btn} disabled={running} onPress={() => pickGeo(START_GEO)}>
            <Text style={s.btnText}>Départ = ancre {START_GEO_LABEL} (recentrer)</Text>
          </Pressable>
        </View>
      )}

      <View style={s.card}>
        <Text style={s.big}>{ui.steps} pas</Text>
        <Text style={s.mono}>Détectés : V1 = {ui.v1}   V2 = {ui.v2}</Text>
        <Text style={s.mono}>{kind === 'map' ? 'ΔX (est)' : 'X'} = {fmt(ui.x)} m   {kind === 'map' ? 'ΔY (nord)' : 'Y'} = {fmt(ui.y)} m</Text>
        <Text style={s.mono}>Départ = ({fmt(p0.x)}, {fmt(p0.y)}) m   Fermeture = {fmt(closure)} m ({fmt(closurePct, 1)} % de {fmt(pathLen, 1)} m)</Text>
        <Text style={s.mono}>Boussole = {fmt(ui.heading, 1)}°{GYRO_ON ? `   Fusion = ${fmt(ui.fused, 1)}°` : ''}   θ0 = {fmt(ui.theta0, 1)}°</Text>
        <Text style={s.mono}>Cap utilisé : {GYRO_ON && useFusion ? 'fusion gyro' : 'boussole'}{GYRO_ON ? `   recalages : ${ui.resyncs}` : ''}</Text>
        <Text style={s.mono}>Fréquence du cap = {fmt(ui.headHz, 1)} Hz   (REQ-NF-TIME-04 : ≥ 10 Hz)</Text>
        {GYRO_ON && (
          <>
            <Text style={s.mono}>Gyro : {fmt(ui.gRate, 1)} °/s   biais {fmt(ui.gBias, 1)} °/s   axe {fmt(ui.gAxis, 2)}</Text>
            <Text style={s.mono}>Écart fusion/boussole : {fmt(ui.gErr, 1)}°   rejets {ui.gReject}   replis {ui.fallbacks}</Text>
          </>
        )}
        <Text style={s.mono}>Acc. dyn. = {fmt(ui.dyn, 3)} g   Traitement max = {fmt(ui.maxUs, 0)} µs</Text>
      </View>

      {kind === 'plan' ? (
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

      <View style={s.row}>
        <Pressable style={s.btnSmall} onPress={() => setL((v) => Math.max(0.7, +(v - 0.01).toFixed(2)))}>
          <Text style={s.btnText}>L −</Text>
        </Pressable>
        <Text style={s.mono}>L = {L.toFixed(2)} m</Text>
        <Pressable style={s.btnSmall} onPress={() => setL((v) => Math.min(0.9, +(v + 0.01).toFixed(2)))}>
          <Text style={s.btnText}>L +</Text>
        </Pressable>
      </View>

      {GYRO_ON && (
        <View style={s.row}>
          <Pressable style={s.btn} disabled={running} onPress={() => setUseFusion((v) => !v)}>
            <Text style={s.btnText}>Cap : {useFusion ? 'fusion gyro' : 'boussole seule'} (changer)</Text>
          </Pressable>
        </View>
      )}
      {GYRO_ON && (
        <View style={s.row}>
          <Pressable style={s.btn} disabled={running} onPress={() => setGyroSign((v) => (v === 1 ? -1 : 1))}>
            <Text style={s.btnText}>Gyro : sens {gyroSign === 1 ? '+' : '−'} (inverser)</Text>
          </Pressable>
        </View>
      )}
      {GYRO_ON && (
        <Text style={s.hint}>Test gyro (mode expérimental) : ① immobile 60 s → « Fusion » doit rester collée à « Boussole ». ② 20 m droit → écart &lt; 15°. ③ 90° à droite sur place → « Fusion » doit augmenter de 90°. « axe » ≈ 1 = rotation verticale ; « rejets » = échantillons écartés ; « replis » = pas calculés avec la boussole.</Text>
      )}

      <View style={s.row}>
        <Pressable style={s.btn} onPress={() => setVersion((v) => (v === 1 ? 2 : 1))}>
          <Text style={s.btnText}>Algorithme actif : V{version} (changer)</Text>
        </Pressable>
      </View>

      <View style={s.row}>
        <Pressable style={[s.btn, running && s.btnStop]} onPress={running ? stopTracking : startTracking}>
          <Text style={s.btnText}>{running ? 'Arrêter' : 'Démarrer'}</Text>
        </Pressable>
        <Pressable style={s.btn} onPress={resetPos}>
          <Text style={s.btnText}>Remettre à zéro</Text>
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
  hint: { marginTop: 6, color: '#666', fontSize: 12 },
  panel: { marginTop: 4 },
  card: { marginTop: 14, padding: 14, borderRadius: 12, backgroundColor: '#f2f2f7', gap: 4 },
  big: { fontSize: 32, fontWeight: '600' },
  mono: { fontSize: 14, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, gap: 10 },
  input: { flex: 1, borderWidth: 1, borderColor: '#bbb', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  btn: { flex: 1, padding: 14, borderRadius: 10, backgroundColor: '#0a7', alignItems: 'center' },
  btnStop: { backgroundColor: '#c33' },
  btnSmall: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10, backgroundColor: '#555' },
  btnText: { color: '#fff', fontWeight: '600' },
});
