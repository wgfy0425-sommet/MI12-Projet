import React, { useState } from 'react';
import { View, Text, StyleSheet, LayoutChangeEvent } from 'react-native';
import Svg, { Line, Polyline, Circle } from 'react-native-svg';
import { Pt } from './mapSources';
import { TRACK, useTheme } from '../ui/theme';

type Props = {
  trail: Pt[]; // mètres depuis le départ (x à droite, y vers le haut)
  insets: { top: number; bottom: number }; // zones couvertes par les éléments flottants
};

const MIN_SPAN_M = 20;   // champ minimal affiché (m)
const MARGIN_M = 2;      // marge autour de la trajectoire (m)
const GRID_STEPS = [1, 2, 5, 10, 20, 50, 100];
const MIN_GRID_PX = 36;

// Canevas vierge : quadrillage métrique, départ au centre, zoom automatique sur la trajectoire.
// Sert aux essais n'importe où (pas de plan, pas de carte) : le haut = direction du regard au départ.
export function CanvasMap({ trail, insets }: Props) {
  const t = useTheme();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) =>
    setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  const pts = trail.length > 0 ? trail : [{ x: 0, y: 0 }];
  let minX = 0, maxX = 0, minY = 0, maxY = 0;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const spanX = Math.max(maxX - minX + 2 * MARGIN_M, MIN_SPAN_M);
  const spanY = Math.max(maxY - minY + 2 * MARGIN_M, MIN_SPAN_M);

  const pad = 16;
  const availW = Math.max(1, box.w - 2 * pad);
  const availH = Math.max(1, box.h - insets.top - insets.bottom - 2 * pad);
  const scale = Math.min(availW / spanX, availH / spanY); // px par mètre
  const midX = box.w / 2;
  const midY = insets.top + pad + availH / 2;
  const toPx = (p: Pt) => ({ px: midX + (p.x - cx) * scale, py: midY - (p.y - cy) * scale });

  const step = GRID_STEPS.find((s) => s * scale >= MIN_GRID_PX) ?? GRID_STEPS[GRID_STEPS.length - 1];
  // Lignes du quadrillage couvrant tout l'écran (multiples de step).
  const xMin = cx - midX / scale;
  const xMax = cx + (box.w - midX) / scale;
  const yMin = cy - (box.h - midY) / scale;
  const yMax = cy + midY / scale;
  const vLines: number[] = [];
  for (let x = Math.ceil(xMin / step) * step; x <= xMax; x += step) vLines.push(x);
  const hLines: number[] = [];
  for (let y = Math.ceil(yMin / step) * step; y <= yMax; y += step) hLines.push(y);

  const grid = t.dark ? '#FFFFFF14' : '#0000000F';
  const axis = t.dark ? '#FFFFFF33' : '#00000026';
  const o = toPx({ x: 0, y: 0 });
  const line = trail.map((p) => {
    const q = toPx(p);
    return `${q.px.toFixed(1)},${q.py.toFixed(1)}`;
  }).join(' ');
  const cur = trail.length > 1 ? toPx(trail[trail.length - 1]) : null;

  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {box.w > 0 && (
        <Svg width={box.w} height={box.h}>
          {vLines.map((x) => {
            const X = toPx({ x, y: 0 }).px;
            return <Line key={`v${x}`} x1={X} y1={0} x2={X} y2={box.h} stroke={x === 0 ? axis : grid} strokeWidth={1} />;
          })}
          {hLines.map((y) => {
            const Y = toPx({ x: 0, y }).py;
            return <Line key={`h${y}`} x1={0} y1={Y} x2={box.w} y2={Y} stroke={y === 0 ? axis : grid} strokeWidth={1} />;
          })}
          {trail.length > 1 && (
            <Polyline points={line} fill="none" stroke={TRACK.line} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />
          )}
          <Circle cx={o.px} cy={o.py} r={7} fill={TRACK.start} stroke="#fff" strokeWidth={2.5} />
          {cur && <Circle cx={cur.px} cy={cur.py} r={9} fill={TRACK.current} stroke="#fff" strokeWidth={3} />}
        </Svg>
      )}
      <Text style={[c.legend, { top: insets.top + 6, color: t.secondary }]}>
        Carreau = {step} m · haut = direction au départ
      </Text>
    </View>
  );
}

const c = StyleSheet.create({
  legend: { position: 'absolute', left: 0, right: 0, textAlign: 'center', fontSize: 12, fontWeight: '500' },
});
