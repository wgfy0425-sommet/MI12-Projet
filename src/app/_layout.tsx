import { Stack } from 'expo-router';

// Application à écran unique : l'écran PDR (src/app/index.tsx).
export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
