import React, { useState } from 'react';
import { View, Image, Pressable, StyleSheet, LayoutChangeEvent } from 'react-native';
import Svg, { Polyline, Circle } from 'react-native-svg';
import { MapSource, Pt } from './mapSources';
import { PlanDrawing } from './PlanDrawing';

type Props = {
  source: MapSource;
  trail: Pt[];
  start: Pt;
  disabled: boolean;
  onPick: (p: Pt) => void;
  onImageLoad?: () => void;
  onImageError?: () => void;
};

export function TrajectoryMap({ source, trail, start, disabled, onPick, onImageLoad, onImageError }: Props) {
  const [w, setW] = useState(0);
  const h = (w * source.heightPx) / source.widthPx;

  // Mètres (origine = coin bas-gauche) -> pixels de l'image.
  const toPx = (p: Pt) => ({
    ix: p.x / source.metersPerPixel,
    iy: source.heightPx - p.y / source.metersPerPixel,
  });

  const onLayout = (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width);

  // REQ-FCT-05 : on choisit librement le départ en touchant le plan.
  const handlePress = (e: any) => {
    if (disabled || w === 0) return;
    const ix = (e.nativeEvent.locationX / w) * source.widthPx;
    const iy = (e.nativeEvent.locationY / h) * source.heightPx;
    onPick({ x: ix * source.metersPerPixel, y: (source.heightPx - iy) * source.metersPerPixel });
  };

  const pts = trail
    .map((p) => {
      const q = toPx(p);
      return `${q.ix.toFixed(1)},${q.iy.toFixed(1)}`;
    })
    .join(' ');
  const s = toPx(start);
  const cur = trail.length > 0 ? toPx(trail[trail.length - 1]) : s;
  const r = source.widthPx * 0.012;

  return (
    <Pressable
      onLayout={onLayout}
      onPress={handlePress}
      style={{ width: '100%', height: h || undefined, borderRadius: 8, overflow: 'hidden', backgroundColor: source.drawing ? '#fbfbf9' : '#ddd' }}
    >
      {source.image ? (
        <Image
          source={source.image}
          style={StyleSheet.absoluteFill}
          resizeMode="stretch"
          onLoad={onImageLoad}
          onError={onImageError}
        />
      ) : source.drawing ? null : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#ddd' }]} />
      )}
      {w > 0 && (
        <Svg
          style={StyleSheet.absoluteFill}
          width={w}
          height={h}
          viewBox={`0 0 ${source.widthPx} ${source.heightPx}`}
          pointerEvents="none"
        >
          {source.drawing && (
            <PlanDrawing
              shapes={source.drawing.shapes}
              labels={source.drawing.labels}
              widthM={source.drawing.widthM}
              toPx={(p) => toPx(p)}
              pxPerM={1 / source.metersPerPixel}
            />
          )}
          {trail.length > 1 && (
            <Polyline points={pts} fill="none" stroke="#e11" strokeWidth={r * 0.45} strokeLinejoin="round" strokeLinecap="round" />
          )}
          <Circle cx={s.ix} cy={s.iy} r={r} fill="#0a7" stroke="#fff" strokeWidth={r * 0.25} />
          {trail.length > 1 && <Circle cx={cur.ix} cy={cur.iy} r={r} fill="#e11" stroke="#fff" strokeWidth={r * 0.25} />}
        </Svg>
      )}
    </Pressable>
  );
}
