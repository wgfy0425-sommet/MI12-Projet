import React, { useEffect, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { Pt } from './mapSources';
import { TRACK } from '../ui/theme';

export type Geo = { latitude: number; longitude: number };
export type MType = 'standard' | 'satellite' | 'hybrid';

type Props = {
  startGeo: Geo | null;
  trail: Pt[]; // déplacement en mètres depuis le départ (x = est, y = nord)
  mapType: MType;
  disabled: boolean;
  onPick: (g: Geo) => void;
  /** Incrémenté pour recentrer la carte sur la position estimée. */
  focusKey?: number;
  /** Marges (px) occupées par les éléments flottants, pour le recentrage. */
  insets?: { top: number; bottom: number };
};

// Mètres (est, nord) autour d'un point -> latitude / longitude (approximation locale).
const toGeo = (s: Geo, p: Pt): Geo => ({
  latitude: s.latitude + p.y / 111320,
  longitude: s.longitude + p.x / (111320 * Math.cos((s.latitude * Math.PI) / 180)),
});

function Dot({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <View
      style={[
        m.dot,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color },
      ]}
    />
  );
}

// Carte native (Apple Plans dans Expo Go) : gratuite, sans clé, zoom et déplacement au doigt.
// Aucune localisation de l'appareil n'est utilisée (showsUserLocation = faux).
export function NativeMap({ startGeo, trail, mapType, disabled, onPick, focusKey = 0, insets }: Props) {
  const ref = useRef<MapView>(null);
  const coords = startGeo ? trail.map((p) => toGeo(startGeo, p)) : [];
  const last = coords.length > 1 ? coords[coords.length - 1] : null;
  const center = last ?? startGeo;

  useEffect(() => {
    if (focusKey === 0 || !center) return;
    ref.current?.animateCamera({ center, heading: 0 }, { duration: 450 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement sur demande
  }, [focusKey]);

  return (
    <MapView
      ref={ref}
      style={StyleSheet.absoluteFill}
      initialRegion={{
        latitude: startGeo?.latitude ?? 49.40020289,
        longitude: startGeo?.longitude ?? 2.80016792,
        latitudeDelta: 0.0012,
        longitudeDelta: 0.0012,
      }}
      mapPadding={{ top: insets?.top ?? 0, bottom: insets?.bottom ?? 0, left: 0, right: 0 }}
      mapType={mapType}
      rotateEnabled={false}
      pitchEnabled={false}
      showsUserLocation={false}
      showsCompass={false}
      showsPointsOfInterests={false}
      onPress={(e) => {
        if (!disabled) onPick(e.nativeEvent.coordinate);
      }}
    >
      {coords.length > 1 && (
        <Polyline coordinates={coords} strokeColor={TRACK.line} strokeWidth={5} lineCap="round" lineJoin="round" />
      )}
      {startGeo && (
        <Marker coordinate={startGeo} anchor={{ x: 0.5, y: 0.5 }} title="Départ" tracksViewChanges={false}>
          <Dot color={TRACK.start} size={16} />
        </Marker>
      )}
      {last && (
        <Marker coordinate={last} anchor={{ x: 0.5, y: 0.5 }} title="Position estimée">
          <Dot color={TRACK.current} size={20} />
        </Marker>
      )}
    </MapView>
  );
}

const m = StyleSheet.create({
  dot: {
    borderWidth: 3,
    borderColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
});
