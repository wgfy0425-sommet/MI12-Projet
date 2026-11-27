import React from 'react';
import { View, Text, Pressable, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useTheme } from './theme';

const LIQUID = (() => {
  try {
    return isLiquidGlassAvailable();
  } catch {
    return false;
  }
})();

// Surface flottante : verre « Liquid Glass » sur iOS 26, sinon fond opaque légèrement translucide.
export function Glass({ style, children }: { style?: StyleProp<ViewStyle>; children?: React.ReactNode }) {
  const t = useTheme();
  if (LIQUID) {
    return <GlassView style={style} glassEffectStyle="regular">{children}</GlassView>;
  }
  return <View style={[{ backgroundColor: t.glassFallback }, k.shadow, style]}>{children}</View>;
}

// Contrôle segmenté (style iOS).
export function Segmented<T extends string | number>({
  options, value, onChange, disabled,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={[k.seg, { backgroundColor: t.fill }, disabled && k.off]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            disabled={disabled}
            onPress={() => onChange(o.value)}
            style={[k.segItem, on && [k.segOn, { backgroundColor: t.thumb }]]}
          >
            <Text style={[k.segText, { color: t.label }, on && k.segTextOn]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// Liste groupée (style Réglages iOS).
export function Section({ title, footer, children }: { title?: string; footer?: string; children: React.ReactNode }) {
  const t = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={k.section}>
      {title ? <Text style={[k.sectionTitle, { color: t.secondary }]}>{title.toUpperCase()}</Text> : null}
      <View style={[k.group, { backgroundColor: t.cell }]}>
        {items.map((c, i) => (
          <View key={i}>
            {i > 0 && <View style={[k.sep, { backgroundColor: t.separator }]} />}
            {c}
          </View>
        ))}
      </View>
      {footer ? <Text style={[k.footer, { color: t.secondary }]}>{footer}</Text> : null}
    </View>
  );
}

export function Row({ label, value, tag, warn }: { label: string; value: string; tag?: string; warn?: boolean }) {
  const t = useTheme();
  return (
    <View style={k.row}>
      <View style={k.rowLeft}>
        <Text style={[k.rowLabel, { color: t.label }]}>{label}</Text>
        {tag ? <Text style={[k.tag, { color: t.tertiary }]}>{tag}</Text> : null}
      </View>
      <Text style={[k.rowValue, { color: warn ? t.red : t.secondary }]}>{value}</Text>
    </View>
  );
}

export function RowView({ children }: { children: React.ReactNode }) {
  return <View style={k.rowPad}>{children}</View>;
}

export function Stepper({
  label, value, onMinus, onPlus, disabled,
}: { label: string; value: string; onMinus: () => void; onPlus: () => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <View style={k.row}>
      <Text style={[k.rowLabel, { color: t.label }]}>{label}</Text>
      <View style={[k.stepper, disabled && k.off]}>
        <Text style={[k.rowValue, { color: t.secondary, marginRight: 10 }]}>{value}</Text>
        <View style={[k.stepBox, { backgroundColor: t.fill }]}>
          <Pressable disabled={disabled} onPress={onMinus} style={k.stepBtn} hitSlop={6}>
            <Text style={[k.stepTxt, { color: t.label }]}>−</Text>
          </Pressable>
          <View style={[k.stepSep, { backgroundColor: t.separator }]} />
          <Pressable disabled={disabled} onPress={onPlus} style={k.stepBtn} hitSlop={6}>
            <Text style={[k.stepTxt, { color: t.label }]}>+</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function ActionRow({
  label, onPress, disabled, destructive,
}: { label: string; onPress: () => void; disabled?: boolean; destructive?: boolean }) {
  const t = useTheme();
  return (
    <Pressable disabled={disabled} onPress={onPress} style={({ pressed }) => [k.row, pressed && { opacity: 0.5 }]}>
      <Text style={[k.rowLabel, { color: disabled ? t.tertiary : destructive ? t.red : t.blue }]}>{label}</Text>
    </Pressable>
  );
}

const k = StyleSheet.create({
  shadow: {
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
  },
  off: { opacity: 0.4 },
  seg: { flexDirection: 'row', borderRadius: 9, padding: 2 },
  segItem: { flex: 1, paddingVertical: 6, borderRadius: 7, alignItems: 'center' },
  segOn: {
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  segText: { fontSize: 13, fontWeight: '500' },
  segTextOn: { fontWeight: '600' },
  section: { marginTop: 28 },
  sectionTitle: { fontSize: 13, marginLeft: 16, marginBottom: 7 },
  group: { borderRadius: 12, overflow: 'hidden' },
  sep: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  footer: { fontSize: 13, marginHorizontal: 16, marginTop: 7, lineHeight: 18 },
  row: {
    minHeight: 46, paddingHorizontal: 16, paddingVertical: 10,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  },
  rowPad: { paddingHorizontal: 12, paddingVertical: 10 },
  rowLeft: { flexShrink: 1 },
  rowLabel: { fontSize: 17 },
  rowValue: { fontSize: 17, fontVariant: ['tabular-nums'], textAlign: 'right', flexShrink: 1 },
  tag: { fontSize: 11, marginTop: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center' },
  stepBox: { flexDirection: 'row', alignItems: 'center', borderRadius: 8 },
  stepBtn: { width: 44, height: 32, alignItems: 'center', justifyContent: 'center' },
  stepTxt: { fontSize: 20, fontWeight: '500' },
  stepSep: { width: StyleSheet.hairlineWidth, height: 18 },
});
