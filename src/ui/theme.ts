import { useColorScheme } from 'react-native';

// Palette inspirée des couleurs système iOS (clair / sombre).
const light = {
  dark: false,
  label: '#000000',
  secondary: '#3C3C4399',
  tertiary: '#3C3C434D',
  groupedBg: '#F2F2F7',
  cell: '#FFFFFF',
  separator: '#3C3C4349',
  fill: '#7676801F',
  thumb: '#FFFFFF',
  glassFallback: 'rgba(255,255,255,0.94)',
  blue: '#007AFF',
  green: '#34C759',
  orange: '#FF9500',
  red: '#FF3B30',
  gray: '#8E8E93',
};

const dark: typeof light = {
  dark: true,
  label: '#FFFFFF',
  secondary: '#EBEBF599',
  tertiary: '#EBEBF54D',
  groupedBg: '#000000',
  cell: '#1C1C1E',
  separator: '#54545899',
  fill: '#7676803D',
  thumb: '#636366',
  glassFallback: 'rgba(30,30,32,0.94)',
  blue: '#0A84FF',
  green: '#30D158',
  orange: '#FF9F0A',
  red: '#FF453A',
  gray: '#8E8E93',
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

// Couleurs du tracé, lisibles sur la carte et sur le plan.
export const TRACK = {
  line: '#007AFF',
  start: '#34C759',
  current: '#007AFF',
};
