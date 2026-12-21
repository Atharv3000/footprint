import React, { useEffect, useRef } from 'react';
import {
  Animated, Easing, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
  type PressableProps, type StyleProp, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import Svg, { Circle } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/constants/ThemeContext';
import { useScreenInsets } from '@/constants/useScreenInsets';

/**
 * The coach app's small design system. Rules it encodes (see design/coach-design-rules.md):
 * five type sizes, sentence case, one accent used only for actions and progress, fills instead of
 * borders, tabular figures for anything that counts.
 */

// ---------- colour ----------

export interface CoachColors {
  isDark: boolean;
  bg: string;
  card: string;
  fill: string;
  fillStrong: string;
  text: string;
  text2: string;
  text3: string;
  separator: string;
  accent: string;
  /** Accent for text and small icons, darker in light mode so it stays readable. */
  accentInk: string;
  accentSoft: string;
  onAccent: string;
  scrim: string;
  danger: string;
  /** Category tints: strength, food, stretch and rest. Icons and small tiles only. */
  violet: string;
  violetSoft: string;
  amber: string;
  amberSoft: string;
  sky: string;
  skySoft: string;
  /** Change for the better in a stat. */
  up: string;
}

const LIGHT: CoachColors = {
  isDark: false,
  bg: '#f3f3f5',
  card: '#ffffff',
  fill: '#ebebef',
  fillStrong: '#dcdce2',
  text: '#111113',
  text2: '#55555f',
  text3: '#71717c',
  separator: '#e6e6ea',
  accent: '#65a30d',
  accentInk: '#65a30d',
  accentSoft: '#edf5e1',
  onAccent: '#ffffff',
  scrim: 'rgba(10,10,12,0.36)',
  danger: '#c2410c',
  violet: '#6d28d9',
  violetSoft: '#f0ebfd',
  amber: '#b45309',
  amberSoft: '#fcf0dc',
  sky: '#0369a1',
  skySoft: '#e2f0fa',
  up: '#65a30d',
};

const DARK: CoachColors = {
  isDark: true,
  bg: '#09090b',
  card: '#151518',
  fill: '#1f1f23',
  fillStrong: '#2b2b31',
  text: '#f5f5f6',
  text2: '#a3a3ad',
  text3: '#7f7f89',
  separator: '#232328',
  accent: '#a3e635',
  accentInk: '#a3e635',
  accentSoft: 'rgba(163,230,53,0.13)',
  onAccent: '#0c1004',
  scrim: 'rgba(0,0,0,0.6)',
  danger: '#fb923c',
  violet: '#c4b5fd',
  violetSoft: 'rgba(167,139,250,0.15)',
  amber: '#fbbf24',
  amberSoft: 'rgba(251,191,36,0.14)',
  sky: '#7dd3fc',
  skySoft: 'rgba(125,211,252,0.13)',
  up: '#a3e635',
};

export function useCoachColors(): CoachColors {
  const { isDark } = useTheme();
  return isDark ? DARK : LIGHT;
}

// ---------- type ----------

const family = (name: string, css: string) =>
  Platform.select({ web: `${name}, "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`, default: name }) as string;

export const FONT = {
  regular: family('PlusJakartaSans_400Regular', ''),
  medium: family('PlusJakartaSans_500Medium', ''),
  semibold: family('PlusJakartaSans_600SemiBold', ''),
  bold: family('PlusJakartaSans_700Bold', ''),
};

const SIZES = {
  large: { fontSize: 32, lineHeight: 38, letterSpacing: -0.9, fontFamily: FONT.bold },
  display: { fontSize: 27, lineHeight: 33, letterSpacing: -0.7, fontFamily: FONT.bold },
  title: { fontSize: 19, lineHeight: 25, letterSpacing: -0.35, fontFamily: FONT.bold },
  headline: { fontSize: 15.5, lineHeight: 21, letterSpacing: -0.15, fontFamily: FONT.semibold },
  body: { fontSize: 15.5, lineHeight: 22, letterSpacing: -0.1, fontFamily: FONT.regular },
  callout: { fontSize: 14, lineHeight: 19, letterSpacing: -0.05, fontFamily: FONT.regular },
  footnote: { fontSize: 12.5, lineHeight: 17, letterSpacing: 0, fontFamily: FONT.medium },
} as const;

export type TextVariant = keyof typeof SIZES;
type Tone = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'onAccent' | 'danger';

export function T({
  variant = 'body', tone = 'primary', weight, num, color, style, ...rest
}: TextProps & { variant?: TextVariant; tone?: Tone; weight?: 'regular' | 'medium' | 'semibold' | 'bold'; num?: boolean; color?: string; style?: StyleProp<TextStyle> }) {
  const c = useCoachColors();
  const toneColor = { primary: c.text, secondary: c.text2, tertiary: c.text3, accent: c.accentInk, onAccent: c.onAccent, danger: c.danger }[tone];
  return (
    <Text
      {...rest}
      style={[
        SIZES[variant],
        { color: color ?? toneColor },
        weight && { fontFamily: FONT[weight] },
        num && { fontVariant: ['tabular-nums'] },
        style,
      ]}
    />
  );
}

// ---------- feedback ----------

export const haptic = {
  tap: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); },
  select: () => { Haptics.selectionAsync().catch(() => {}); },
  success: () => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); },
  heavy: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); },
};

/** A pressable that dims and shrinks slightly under the finger. */
export function Press({ style, children, scaleTo = 0.97, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; scaleTo?: number; children?: React.ReactNode }) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: Platform.OS !== 'web', speed: 40, bounciness: 0 }).start();
  // layout props belong on the outer pressable so `flex: 1` and margins work inside rows
  const flat = (StyleSheet.flatten(style) || {}) as ViewStyle;
  const { flex, flexGrow, flexShrink, flexBasis, alignSelf, margin, marginTop, marginBottom, marginLeft, marginRight, marginHorizontal, marginVertical, position, top, left, right, bottom, ...inner } = flat;
  const outer = { flex, flexGrow, flexShrink, flexBasis, alignSelf, margin, marginTop, marginBottom, marginLeft, marginRight, marginHorizontal, marginVertical, position, top, left, right, bottom };
  style = [inner, flex != null || flexGrow != null ? { flexGrow: 1 } : null];
  return (
    <Pressable
      {...rest}
      style={outer}
      onPressIn={e => { to(scaleTo); rest.onPressIn?.(e); }}
      onPressOut={e => { to(1); rest.onPressOut?.(e); }}
    >
      {({ pressed }) => (
        <Animated.View style={[style, { transform: [{ scale }], opacity: pressed ? 0.85 : 1 }]}>{children}</Animated.View>
      )}
    </Pressable>
  );
}

// ---------- building blocks ----------

export function Card({ style, children, tone = 'card' }: { style?: StyleProp<ViewStyle>; children?: React.ReactNode; tone?: 'card' | 'fill' | 'accent' }) {
  const c = useCoachColors();
  const bg = tone === 'fill' ? c.fill : tone === 'accent' ? c.fill : c.card;
  return <View style={[{ backgroundColor: bg, borderRadius: 20, padding: 16 }, style]}>{children}</View>;
}

export function Button({
  label, onPress, kind = 'primary', icon, disabled, style, compact,
}: { label: string; onPress?: () => void; kind?: 'primary' | 'secondary' | 'plain'; icon?: keyof typeof Ionicons.glyphMap; disabled?: boolean; style?: StyleProp<ViewStyle>; compact?: boolean }) {
  const c = useCoachColors();
  const bg = kind === 'primary' ? c.accent : kind === 'secondary' ? c.fill : 'transparent';
  const fg = kind === 'primary' ? c.onAccent : kind === 'secondary' ? c.text : c.accentInk;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => { haptic.tap(); onPress?.(); }}
      style={[
        { height: compact ? 40 : 54, borderRadius: compact ? 12 : 16, backgroundColor: bg, paddingHorizontal: compact ? 14 : 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: disabled ? 0.4 : 1 },
        style,
      ]}
    >
      {icon && <Ionicons name={icon} size={compact ? 17 : 20} color={fg} />}
      <T variant={compact ? 'callout' : 'headline'} weight="semibold" color={fg}>{label}</T>
    </Press>
  );
}

export function IconButton({ icon, onPress, label, tone = 'fill', size = 40 }: { icon: keyof typeof Ionicons.glyphMap; onPress?: () => void; label: string; tone?: 'fill' | 'card' | 'plain'; size?: number }) {
  const c = useCoachColors();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => { haptic.tap(); onPress?.(); }}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: tone === 'fill' ? c.fill : tone === 'card' ? c.card : 'transparent' }}
    >
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={c.text} />
    </Press>
  );
}

export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 12, marginBottom: 2, paddingHorizontal: 4 }}>
      <T variant="title" style={{ fontSize: 18 }}>{title}</T>
      {action && (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
          <T variant="callout" tone="accent" weight="semibold">{action}</T>
        </Pressable>
      )}
    </View>
  );
}

/** A grouped list, iOS-settings style: rows inside one card with inset separators. */
export function List({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useCoachColors();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[{ backgroundColor: c.card, borderRadius: 20, overflow: 'hidden' }, style]}>
      {items.map((child, i) => (
        <View key={i}>
          {child}
          {i < items.length - 1 && <View style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: c.separator, marginLeft: 16 }} />}
        </View>
      ))}
    </View>
  );
}

export function Row({
  label, sub, value, icon, onPress, right, chevron = !!onPress, tone,
}: { label: string; sub?: string; value?: string; icon?: keyof typeof Ionicons.glyphMap; onPress?: () => void; right?: React.ReactNode; chevron?: boolean; tone?: 'danger' }) {
  const c = useCoachColors();
  const body = (
    <View style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 }}>
      {icon && <Ionicons name={icon} size={20} color={tone === 'danger' ? c.danger : c.text2} />}
      <View style={{ flex: 1, paddingVertical: sub ? 12 : 0, gap: 3 }}><T variant="body" tone={tone === 'danger' ? 'danger' : 'primary'}>{label}</T>{sub && <T variant="footnote" tone="secondary">{sub}</T>}</View>
      {value != null && <T variant="body" tone="tertiary" num>{value}</T>}
      {right}
      {chevron && <Ionicons name="chevron-forward" size={18} color={c.text3} />}
    </View>
  );
  if (!onPress) return body;
  return <Pressable accessibilityRole="button" onPress={() => { haptic.select(); onPress(); }} style={({ pressed }) => ({ backgroundColor: pressed ? c.fill : 'transparent' })}>{body}</Pressable>;
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const c = useCoachColors();
  const x = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => { Animated.timing(x, { toValue: value ? 1 : 0, duration: 160, useNativeDriver: false }).start(); }, [value, x]);
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }} onPress={() => { haptic.select(); onChange(!value); }} hitSlop={8}>
      <Animated.View style={{ width: 50, height: 30, borderRadius: 15, padding: 3, backgroundColor: x.interpolate({ inputRange: [0, 1], outputRange: [c.fillStrong, c.accent] }) }}>
        <Animated.View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: '#fff', transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }], shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } }} />
      </Animated.View>
    </Pressable>
  );
}

/** Options in a track; the white thumb slides to the one picked. */
export function Segmented<V extends string>({ options, value, onChange }: { options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  const c = useCoachColors();
  const [width, setWidth] = React.useState(0);
  const index = Math.max(0, options.findIndex(o => o.value === value));
  const x = useRef(new Animated.Value(index)).current;
  useEffect(() => {
    Animated.spring(x, { toValue: index, useNativeDriver: Platform.OS !== 'web', speed: 20, bounciness: 6 }).start();
  }, [index, x]);
  const seg = width > 0 ? (width - 6) / options.length : 0;
  return (
    <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', backgroundColor: c.fill, borderRadius: 12, padding: 3 }}>
      {seg > 0 && (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', top: 3, bottom: 3, left: 3, width: seg, borderRadius: 9, backgroundColor: c.isDark ? c.fillStrong : c.card,
          shadowColor: '#000', shadowOpacity: c.isDark ? 0 : 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 },
          transform: [{ translateX: x.interpolate({ inputRange: [0, Math.max(1, options.length - 1)], outputRange: [0, seg * Math.max(1, options.length - 1)] }) }],
        }} />
      )}
      {options.map(o => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={o.label}
            onPress={() => { if (!on) { haptic.select(); onChange(o.value); } }}
            style={{ flex: 1, height: 34, alignItems: 'center', justifyContent: 'center' }}>
            <T variant="callout" weight="semibold" tone={on ? 'primary' : 'secondary'}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A choice chip that turns solid dark (light in dark mode) when selected. */
export function Choice({ label, selected, onPress, icon, style }: { label?: string; selected: boolean; onPress: () => void; icon?: keyof typeof Ionicons.glyphMap; style?: StyleProp<ViewStyle> }) {
  const c = useCoachColors();
  return (
    <Press
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={() => { haptic.select(); onPress(); }}
      style={[{ minHeight: 48, borderRadius: 14, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, backgroundColor: selected ? c.text : c.fill }, style]}
    >
      {icon && <Ionicons name={icon} size={22} color={selected ? c.bg : c.text} />}
      {label && <T variant="callout" weight="semibold" color={selected ? c.bg : c.text}>{label}</T>}
    </Press>
  );
}

/** Progress ring. Fills in from empty on first show, then glides to each new value. */
// ---------- progress ----------

/** The green anything past 100% fades to: the accent, a few steps darker. */
export function overGreen(c: CoachColors): string {
  return c.isDark ? '#4d7c0f' : '#365314';
}

/** A colour mixed towards black (t > 0) — for "past the goal" in a member's own colour. */
export function shade(hex: string, t: number): string {
  return /^#[0-9a-f]{6}$/i.test(hex) ? mixHex(hex, '#000000', t) : hex;
}

function mixHex(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map(i => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Progress ring in the accent. With `overflow`, progress past 1 carries on round a second lap over
 * the first, fading from the accent to dark green as it goes.
 */
export function Ring({ size, stroke, progress, children, track, duration = 700, overflow, color }: { size: number; stroke: number; progress: number; children?: React.ReactNode; track?: string; duration?: number; overflow?: boolean; /** The first lap's colour; the accent green when left out. */ color?: string }) {
  const c = useCoachColors();
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const ctr = size / 2;
  const target = Math.max(0, Math.min(overflow ? 2 : 1, progress));
  const anim = useRef(new Animated.Value(0)).current;
  const [p, setP] = React.useState(0);
  useEffect(() => {
    const id = anim.addListener(({ value }) => setP(value));
    return () => anim.removeListener(id);
  }, [anim]);
  useEffect(() => {
    // driven in JS so the SVG updates the same way on web and on phones
    const a = Animated.timing(anim, { toValue: target, duration, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    a.start();
    return () => a.stop();
  }, [target, anim, duration]);
  const main = Math.min(1, p);
  const over = Math.max(0, p - 1);
  const rot = `rotate(-90 ${ctr} ${ctr})`;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={ctr} cy={ctr} r={r} stroke={track ?? c.fill} strokeWidth={stroke} fill="none" />
        {main > 0.002 && (
          <Circle cx={ctr} cy={ctr} r={r} stroke={color ?? c.accent} strokeWidth={stroke} fill="none" strokeLinecap={main >= 1 ? 'butt' : 'round'}
            strokeDasharray={`${len} ${len}`} strokeDashoffset={len * (1 - main)} transform={rot} />
        )}
        {over > 0.002 && (() => {
          // The second lap starts in exactly the ring's own colour and darkens only as far as it has gone:
          // a little over the goal is a barely darker tip, a full extra lap ends in the deep shade. So the
          // extra always blends into the ring instead of showing as a dark blob on top of it.
          const from = color ?? c.accent;
          const to = color ? shade(color, 0.45) : overGreen(c);
          const n = Math.max(12, Math.ceil(over * 120));
          const piece = over / n;
          const tipA = (p * 2 * Math.PI) - Math.PI / 2;
          return (
            <>
              {Array.from({ length: n }, (_, i) => (
                <Circle key={i} cx={ctr} cy={ctr} r={r} fill="none" strokeWidth={stroke}
                  stroke={mixHex(from, to, ((i + 1) / n) * Math.min(1, over))}
                  strokeDasharray={`${piece * len + (i < n - 1 ? 0.6 : 0)} ${len}`} strokeDashoffset={-i * piece * len} transform={rot} />
              ))}
              <Circle cx={ctr + r * Math.cos(tipA)} cy={ctr + r * Math.sin(tipA)} r={stroke / 2} fill={mixHex(from, to, Math.min(1, over))} />
            </>
          );
        })()}
      </Svg>
      {children}
    </View>
  );
}

/**
 * Horizontal progress bar. Past 100% it's full: the goal in the usual colour, then the extra fading
 * into a darker green, sized against the total so 105% shows a sliver and 150% a third.
 */
/**
 * A progress bar. Past 100% the whole width becomes "what you did": the part that met the goal shrinks
 * to 1/pct of the bar and the rest, one continuous run, fades towards `overColor` as the extra.
 */
export function GoalBar({ pct, height = 8, color, overColor, split }: { pct: number; height?: number; color?: string; overColor?: string; /** Past 100%: a line at the goal, then the extra in one solid, darker shade instead of a fade. */ split?: boolean }) {
  const c = useCoachColors();
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [anim]);
  const grow = anim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  const base = color ?? c.accent;
  const shown = Math.max(0, Math.min(pct, 20));
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: c.fill, overflow: 'hidden' }}>
      <Animated.View style={{ width: grow, height: '100%', flexDirection: 'row' }}>
        {shown <= 1
          ? <View style={{ width: `${shown * 100}%`, height: '100%', borderRadius: height / 2, backgroundColor: base }} />
          : (
            <>
              <View style={{ width: `${100 / shown}%`, height: '100%', backgroundColor: base }} />
              {split
                ? <><View style={{ width: 2, height: '100%', backgroundColor: c.card }} /><View style={{ flex: 1, height: '100%', backgroundColor: overColor ?? shade(base, 0.3) }} /></>
                : <LinearGradient colors={[base, /^#[0-9a-f]{6}$/i.test(base) && /^#[0-9a-f]{6}$/i.test(overColor ?? overGreen(c)) ? mixHex(base, overColor ?? overGreen(c), Math.min(1, shown - 1)) : overColor ?? overGreen(c)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1, height: '100%' }} />}
            </>
          )}
      </Animated.View>
    </View>
  );
}

export function Avatar({ name, color, size = 40, ring, uri }: { name: string; color?: string; size?: number; ring?: string; uri?: string }) {
  const c = useCoachColors();
  if (uri) {
    return (
      <Image source={{ uri }} accessibilityIgnoresInvertColors
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.fill, borderWidth: ring ? 2 : 0, borderColor: ring }} />
    );
  }
  const initial = (name.trim()[0] || '?').toUpperCase();
  const bg = color ?? c.fill;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: ring ? 2 : 0, borderColor: ring }}>
      <T variant="callout" weight="bold" color={color ? '#fff' : c.text} style={{ fontSize: size * 0.4, lineHeight: size * 0.5 }}>{initial}</T>
    </View>
  );
}

/** Bottom sheet: slides up over a dimmed backdrop; tap outside or the close button to dismiss. */
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: React.ReactNode }) {
  const c = useCoachColors();
  const { height } = useWindowDimensions();
  const insets = useScreenInsets();
  const y = useRef(new Animated.Value(1)).current;
  const [mounted, setMounted] = React.useState(visible);
  useEffect(() => {
    if (visible) setMounted(true);
    Animated.timing(y, { toValue: visible ? 0 : 1, duration: visible ? 280 : 200, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' })
      .start(() => { if (!visible) setMounted(false); });
  }, [visible, y]);
  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim, opacity: y.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }} pointerEvents="box-none">
      <Animated.View style={{ transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [0, 700] }) }] }}>
        <View style={{ maxHeight: Math.max(180, height - insets.top - 16), backgroundColor: c.isDark ? '#141417' : c.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 8, paddingHorizontal: 20, paddingBottom: Math.max(36, insets.bottom + 16) }}>
          <View style={{ alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: c.fillStrong, marginBottom: 12 }} />
          {title && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <T variant="title">{title}</T>
              <IconButton icon="close" label="Close" onPress={onClose} size={32} />
            </View>
          )}
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>{children}</ScrollView>
        </View>
      </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** A value with − and + buttons, for numbers picked in fixed steps. */
export function Stepper({ label, sub, value, unit, min, max, step, onChange, format }: {
  label: string; sub?: string; value: number; unit?: string; min: number; max: number; step: number;
  onChange: (v: number) => void; format?: (v: number) => string;
}) {
  const c = useCoachColors();
  const set = (v: number) => { const n = Math.min(max, Math.max(min, Math.round(v / step) * step)); if (n !== value) { haptic.select(); onChange(n); } };
  const btn = (icon: 'remove' | 'add', delta: number, disabled: boolean) => (
    <Press onPress={() => set(value + delta)} disabled={disabled} accessibilityRole="button" accessibilityLabel={`${icon === 'add' ? 'More' : 'Less'} ${label.toLowerCase()}`}
      style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1 }}>
      <Ionicons name={icon} size={18} color={c.text} />
    </Press>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T variant="headline">{label}</T>
        {!!sub && <T variant="footnote" tone="secondary">{sub}</T>}
      </View>
      {btn('remove', -step, value <= min)}
      <T variant="headline" num style={{ minWidth: 64, textAlign: 'center' }}>{format ? format(value) : value}{unit ? ` ${unit}` : ''}</T>
      {btn('add', step, value >= max)}
    </View>
  );
}
