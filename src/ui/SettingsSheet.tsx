import React from 'react';
import { Modal, View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
import { useTheme } from './theme';
import { Section, Row, RowView, Segmented, Stepper, ActionRow } from './kit';
import type { MType } from '../map/NativeMap';

export type MapKind = 'plan' | 'map' | 'canvas';
export type LenMode = 'auto' | 'fixe';

export type Diag = {
  steps: number;
  v1: number;
  v2: number;
  x: number;
  y: number;
  x0: number;
  y0: number;
  distance: number;
  closure: number;
  freq: number;
  Lcur: number;
  heading: number | null;
  theta0: number | null;
  accHz: number;
  headHz: number;
  latLast: number;
  latMax: number;
  latOver: number;
  peakLat: number;
  dyn: number;
  maxUs: number;
  logRows: number;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  running: boolean;
  status: string;
  // carte
  kind: MapKind;
  setKind: (k: MapKind) => void;
  mapType: MType;
  setMapType: (t: MType) => void;
  startLabel: string;
  onResetStart: () => void;
  planUpDeg: number | null;
  declinationDeg: number;
  // longueur de pas
  lenMode: LenMode;
  setLenMode: (m: LenMode) => void;
  k: number;
  L: number;
  setL: (f: (v: number) => number) => void;
  realDist: number;
  setRealDist: (f: (v: number) => number) => void;
  canCalibrate: boolean;
  onCalibrate: () => void;
  onResetK: () => void;
  // détection
  version: 1 | 2;
  setVersion: (v: 1 | 2) => void;
  // mesures + journal
  d: Diag;
  onExport: () => void;
  extra?: React.ReactNode; // réglages expérimentaux (gyro) si activés
};

const fmt = (v: number | null | undefined, n = 2) => (v == null ? '—' : v.toFixed(n).replace('.', ','));

// Écran secondaire « Réglages et essais » : tout ce qui sert aux essais et à la mise au point,
// pour garder l'écran principal épuré.
export function SettingsSheet(p: Props) {
  const t = useTheme();
  const d = p.d;
  const closurePct = d.distance > 0 ? (100 * d.closure) / d.distance : null;
  const locked = p.running;

  return (
    <Modal visible={p.visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={p.onClose}>
      <View style={[s.root, { backgroundColor: t.groupedBg }]}>
        <View style={s.header}>
          <View style={s.grabber}><View style={[s.grabberBar, { backgroundColor: t.tertiary }]} /></View>
          <View style={s.headerRow}>
            <Text style={[s.title, { color: t.label }]}>Réglages et essais</Text>
            <Pressable onPress={p.onClose} hitSlop={10}>
              <Text style={[s.done, { color: t.blue }]}>OK</Text>
            </Pressable>
          </View>
          {locked && (
            <Text style={[s.lockNote, { color: t.orange }]}>Session en cours : réglages verrouillés jusqu’à l’arrêt.</Text>
          )}
        </View>

        <ScrollView contentContainerStyle={s.content}>
          <Section
            title="Carte"
            footer={
              p.kind === 'map'
                ? `Nord en haut ; cap = boussole + ${p.declinationDeg}° (déclinaison). Touchez la carte pour déplacer le départ.`
                : p.kind === 'canvas'
                  ? 'Canevas vierge pour les essais n’importe où : départ au centre, zoom automatique. Le haut = la direction où vous regardez pendant l’initialisation (θ0).'
                  : p.planUpDeg !== null
                  ? `Plan calé sur la boussole : haut du plan = ${p.planUpDeg}° magnétique. Touchez le plan pour placer le départ.`
                  : 'Touchez le plan pour placer le départ.'
            }
          >
            <RowView>
              <Segmented
                options={[{ value: 'map', label: 'Apple Plans' }, { value: 'plan', label: 'Plan PG1' }, { value: 'canvas', label: 'Vierge' }]}
                value={p.kind}
                onChange={p.setKind}
                disabled={locked}
              />
            </RowView>
            {p.kind === 'map' && (
              <RowView>
                <Segmented
                  options={[
                    { value: 'standard', label: 'Standard' },
                    { value: 'satellite', label: 'Satellite' },
                    { value: 'hybrid', label: 'Hybride' },
                  ]}
                  value={p.mapType}
                  onChange={p.setMapType}
                />
              </RowView>
            )}
            {p.kind === 'map' && <ActionRow label={`Départ : revenir à « ${p.startLabel} »`} onPress={p.onResetStart} disabled={locked} />}
          </Section>

          <Section
            title="Longueur de pas · REQ-FCT-06"
            footer={
              p.lenMode === 'auto'
                ? 'Calibration : marchez une distance connue (ex. 20 m), Arrêter, réglez la distance réelle puis Calibrer. k ← k × réelle / estimée, conservé sur le téléphone.'
                : 'Mode fixe : pour comparer avec le modèle automatique.'
            }
          >
            <RowView>
              <Segmented
                options={[{ value: 'auto', label: 'Automatique' }, { value: 'fixe', label: 'Fixe' }]}
                value={p.lenMode}
                onChange={p.setLenMode}
                disabled={locked}
              />
            </RowView>
            {p.lenMode === 'auto' ? (
              <>
                <Row label="Modèle" value={`L = k(A + B·f)`} />
                <Row label="Facteur k" value={p.k.toFixed(3).replace('.', ',')} />
                <Stepper
                  label="Distance réelle"
                  value={`${p.realDist} m`}
                  onMinus={() => p.setRealDist((v) => Math.max(1, v - 1))}
                  onPlus={() => p.setRealDist((v) => Math.min(500, v + 1))}
                  disabled={locked}
                />
                <ActionRow label="Calibrer k sur ce parcours" onPress={p.onCalibrate} disabled={!p.canCalibrate} />
                <ActionRow label="Réinitialiser k = 1" onPress={p.onResetK} disabled={locked} destructive />
              </>
            ) : (
              <Stepper
                label="Longueur fixe"
                value={`${p.L.toFixed(2).replace('.', ',')} m`}
                onMinus={() => p.setL((v) => Math.max(0.5, +(v - 0.01).toFixed(2)))}
                onPlus={() => p.setL((v) => Math.min(1.0, +(v + 0.01).toFixed(2)))}
                disabled={locked}
              />
            )}
          </Section>

          <Section title="Détection des pas · REQ-FCT-03" footer="V2 fusionne les doubles pics à moins de 320 ms (version retenue).">
            <RowView>
              <Segmented
                options={[{ value: 1, label: 'V1 · pic simple' }, { value: 2, label: 'V2 · fusion' }]}
                value={p.version}
                onChange={p.setVersion}
                disabled={locked}
              />
            </RowView>
          </Section>

          <Section title="Mesures de la session">
            <Row label="Pas détectés" value={`V1 ${d.v1} · V2 ${d.v2}`} tag="REQ-FCT-04" />
            <Row label="Distance estimée" value={`${fmt(d.distance)} m`} tag="REQ-DR-EXT-03" />
            <Row label="Fermeture" value={`${fmt(d.closure)} m (${fmt(closurePct, 1)} %)`} tag="REQ-DR-EXT-04" />
            <Row label={p.kind !== 'plan' ? 'Position ΔX · ΔY' : 'Position X · Y'} value={`${fmt(d.x)} · ${fmt(d.y)} m`} />
            <Row label="Départ" value={`${fmt(d.x0)} · ${fmt(d.y0)} m`} tag="REQ-FCT-05" />
            <Row label="Fréquence de pas" value={`${fmt(d.freq)} Hz`} />
            <Row label="Dernier pas L" value={`${fmt(d.Lcur, 3)} m`} />
            <Row label="Boussole · θ0" value={`${fmt(d.heading, 1)}° · ${fmt(d.theta0, 1)}°`} tag="REQ-FCT-02" />
            <Row label="Accéléromètre · cap" value={`${fmt(d.accHz, 1)} Hz · ${fmt(d.headHz, 1)} Hz`} tag="REQ-EXT-01 : 50 Hz" />
            <Row
              label="Délai pas → affichage"
              value={`${fmt(d.latLast, 0)} ms (max ${fmt(d.latMax, 0)})`}
              tag={`REQ-DR-EXT-06 : ≤ 250 ms · dépassements ${d.latOver}`}
              warn={d.latOver > 0}
            />
            <Row label="Depuis le pic" value={`${fmt(d.peakLat, 0)} ms`} tag="inclut la fenêtre V2" />
            <Row label="Accélération dyn." value={`${fmt(d.dyn, 3)} g`} />
            <Row label="Traitement max" value={`${fmt(d.maxUs, 0)} µs`} tag="WCET mesuré" />
          </Section>

          {p.extra}

          <Section title="Journal" footer={`${d.logRows} échantillons enregistrés. Export disponible après l’arrêt.`}>
            <ActionRow label="Exporter le journal CSV" onPress={p.onExport} disabled={p.running || d.logRows === 0} />
          </Section>

          <Text style={[s.status, { color: t.secondary }]}>{p.status}</Text>
          <Text style={[s.about, { color: t.tertiary }]}>MI12 · UTC — Localisation par dead reckoning{'\n'}Sans GPS (REQ-DR-EXT-07)</Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingHorizontal: 20, paddingBottom: 4 },
  grabber: { alignItems: 'center', paddingTop: 6, paddingBottom: 10 },
  grabberBar: { width: 36, height: 5, borderRadius: 3 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 28, fontWeight: '700', letterSpacing: 0.3 },
  done: { fontSize: 17, fontWeight: '600' },
  lockNote: { marginTop: 6, fontSize: 13 },
  content: { paddingHorizontal: 16, paddingBottom: 48 },
  status: { marginTop: 24, textAlign: 'center', fontSize: 13 },
  about: { marginTop: 8, textAlign: 'center', fontSize: 12, lineHeight: 17 },
});
