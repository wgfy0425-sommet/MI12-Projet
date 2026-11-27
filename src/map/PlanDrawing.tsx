import React from 'react';
import { Polygon, Circle, Text as SvgText, Line, G } from 'react-native-svg';
import type { PlanShape, PlanLabel, P } from './pg1Plan';

type Props = {
  shapes: PlanShape[];
  labels: PlanLabel[];
  toPx: (p: P) => { ix: number; iy: number };
  pxPerM: number; // facteur d'échelle du viewBox (pixels du plan par mètre)
  widthM: number;
};

const FILL = { building: '#e8ecf2', hall: '#fdf3d8', corridor: '#fdf3d8' } as const;
const STROKE = '#4a5568';

// Plan vectoriel (bâtiments, hall, étiquettes, barre d'échelle) dessiné dans le même
// repère que la trajectoire : aucun recalage image nécessaire.
export function PlanDrawing({ shapes, labels, toPx, pxPerM, widthM }: Props) {
  const sw = 0.25 * pxPerM; // trait de mur ≈ 25 cm
  const pts = (ps: P[]) =>
    ps
      .map((p) => {
        const q = toPx(p);
        return `${q.ix.toFixed(1)},${q.iy.toFixed(1)}`;
      })
      .join(' ');

  // Barre d'échelle de 10 m en bas à droite.
  const bar0 = toPx({ x: widthM - 14, y: 2.5 });
  const bar1 = toPx({ x: widthM - 4, y: 2.5 });
  const tick = 0.8 * pxPerM;

  return (
    <G>
      {shapes.map((s, i) =>
        s.kind === 'circle' ? (
          <Circle
            key={i}
            cx={toPx(s.c).ix}
            cy={toPx(s.c).iy}
            r={s.r * pxPerM}
            fill={FILL.building}
            stroke={STROKE}
            strokeWidth={sw}
          />
        ) : (
          <Polygon key={i} points={pts(s.pts)} fill={FILL[s.role]} stroke={STROKE} strokeWidth={sw} strokeLinejoin="round" />
        ),
      )}
      {labels.map((l, i) => {
        const q = toPx(l.at);
        const size = (l.size === 'big' ? 4.5 : 2.4) * pxPerM;
        return (
          <SvgText
            key={`t${i}`}
            x={q.ix}
            y={q.iy + size * 0.35}
            fontSize={size}
            fontWeight={l.size === 'big' ? 'bold' : 'normal'}
            fill="#2d3748"
            textAnchor="middle"
          >
            {l.text}
          </SvgText>
        );
      })}
      <Line x1={bar0.ix} y1={bar0.iy} x2={bar1.ix} y2={bar1.iy} stroke="#2d3748" strokeWidth={sw * 1.5} />
      <Line x1={bar0.ix} y1={bar0.iy - tick} x2={bar0.ix} y2={bar0.iy + tick} stroke="#2d3748" strokeWidth={sw} />
      <Line x1={bar1.ix} y1={bar1.iy - tick} x2={bar1.ix} y2={bar1.iy + tick} stroke="#2d3748" strokeWidth={sw} />
      <SvgText x={(bar0.ix + bar1.ix) / 2} y={bar0.iy - tick * 1.4} fontSize={2.2 * pxPerM} fill="#2d3748" textAnchor="middle">
        10 m
      </SvgText>
    </G>
  );
}
