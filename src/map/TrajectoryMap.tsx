import React, { useState } from 'react';
import { View, Image, Pressable, StyleSheet, LayoutChangeEvent } from 'react-native';
import Svg, { Polyline, Circle } from 'react-native-svg';
import { MapSource, Pt } from './mapSources';
import { PlanDrawing } from './PlanDrawing';
import { TRACK } from '../ui/theme';

type Props = {
  source: MapSource;
  trail: Pt[];
  start: Pt;
  disabled: boolean;
  onPick: (p: Pt) => void;
  onImageLoad?: () => void;
  onImageError?: () => void;
};

// Plan intérieur : occupe tout l'espace disponible en gardant ses proportions (centré).
export function TrajectoryMap({ source, trail, start, disabled, onPick, onImageLoad, onImageError }: Props) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const ratio = source.heightPx / source.widthPx;
  const w = box.h > 0 ? Math.min(box.w, box.h / ratio) : box.w;
  const h = w * ratio;

  // Mètres (origine = coin bas-gauche) -> pixels de l'image.
  const toPx = (p: Pt) => ({
    ix: p.x / source.metersPerPixel,
    iy: source.heightPx - p.y / source.metersPerPixel,
  });

  const onLayout = (e: LayoutChangeEvent) =>
    setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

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
  const r = source.widthPx * 0.014;

  return (
    <View style={st.fill} onLayout={onLayout}>
      {w > 0 && (
        <Pressable
          onPress={handlePress}
          style={{ width: w, height: h, backgroundColor: source.drawing ? 'transparent' : '#ddd' }}
        >
          {source.image ? (
            <Image
              source={source.image}
              style={StyleSheet.absoluteFill}
              resizeMode="stretch"
              onLoad={onImageLoad}
              onError={onImageError}
            />
          ) : null}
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
              <Polyline points={pts} fill="none" stroke={TRACK.line} strokeWidth={r * 0.5} strokeLinejoin="round" strokeLinecap="round" />
            )}
            <Circle cx={s.ix} cy={s.iy} r={r} fill={TRACK.start} stroke="#fff" strokeWidth={r * 0.3} />
            {trail.length > 1 && <Circle cx={cur.ix} cy={cur.iy} r={r * 1.2} fill={TRACK.current} stroke="#fff" strokeWidth={r * 0.35} />}
          </Svg>
        </Pressable>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
