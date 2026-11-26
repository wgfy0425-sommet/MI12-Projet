import React from 'react';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { Pt } from './mapSources';

export type Geo = { latitude: number; longitude: number };
export type MType = 'standard' | 'satellite' | 'hybrid';

type Props = {
  startGeo: Geo | null;
  trail: Pt[]; // déplacement en mètres depuis le départ (x = est, y = nord)
  mapType: MType;
  disabled: boolean;
  onPick: (g: Geo) => void;
};

// Mètres (est, nord) autour d'un point -> latitude / longitude (approximation locale).
const toGeo = (s: Geo, p: Pt): Geo => ({
  latitude: s.latitude + p.y / 111320,
  longitude: s.longitude + p.x / (111320 * Math.cos((s.latitude * Math.PI) / 180)),
});

// Carte native (Apple Plans dans Expo Go) : gratuite, sans clé, zoom et déplacement au doigt.
// Aucune localisation de l'appareil n'est utilisée (showsUserLocation = faux).
export function NativeMap({ startGeo, trail, mapType, disabled, onPick }: Props) {
  const coords = startGeo ? trail.map((p) => toGeo(startGeo, p)) : [];
  const last = coords.length > 1 ? coords[coords.length - 1] : null;

  return (
    <MapView
      style={{ width: '100%', height: 380, borderRadius: 8 }}
      initialRegion={{
        latitude: startGeo?.latitude ?? 49.40020289,
        longitude: startGeo?.longitude ?? 2.80016792,
        latitudeDelta: 0.0012,
        longitudeDelta: 0.0012,
      }}
      mapType={mapType}
      rotateEnabled={false}
      pitchEnabled={false}
      showsUserLocation={false}
      showsCompass={false}
      onPress={(e) => {
        if (!disabled) onPick(e.nativeEvent.coordinate);
      }}
    >
      {startGeo && <Marker coordinate={startGeo} pinColor="green" title="Départ" />}
      {coords.length > 1 && <Polyline coordinates={coords} strokeColor="#e11" strokeWidth={4} />}
      {last && <Marker coordinate={last} pinColor="red" title="Position estimée" />}
    </MapView>
  );
}
