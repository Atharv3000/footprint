import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme, BRAND_ROUNDED_FONT, BRAND_ROUNDED_FONT_EXTRA } from '@/constants/ThemeContext';

export interface InteractiveScaleRulerProps {
  value: number; // in current units (lbs or kg)
  min?: number;
  max?: number;
  step?: number;
  unit: string;
  onValueChange: (val: number) => void;
  accentColor?: string;
  hideReadout?: boolean;
  /** Text under the labelled (every tenth) ticks. Default: the value itself. */
  formatTick?: (val: number) => string;
  /** Long, labelled tick every this many units (default 10), and a medium tick every `midEvery` (default 5). */
  majorEvery?: number;
  midEvery?: number;
  /** Smaller number and shorter dial, for dials that sit inside a card (two can share a row). */
  compact?: boolean;
}

const TICK_WIDTH = 12; // width per whole unit tick
const NEEDLE_WIDTH = 3.5;
const SETTLE_MS = 110; // after scrolling stops this long, land exactly on a tick
const useNative = Platform.OS !== 'web';

/* ───────────────────────── Digit slot width ───────────────────────── */

const ALL_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * Width for one digit slot: the widest of the ten digits in the given text style, so no digit is ever
 * clipped by its slot. Returns [width, hidden element that does the measuring].
 *
 * Measuring only "0" once was not enough: the web can lay text out with a fallback font first and swap the
 * real (wider) font in afterwards, which left slots too narrow and cut the sides off digits. So all ten
 * digits are measured, and on web they are measured again when fonts finish loading.
 */
function useDigitSlotWidth(digitStyle: StyleProp<TextStyle>, fontSize: number): [number, React.ReactElement] {
  const [measured, setMeasured] = useState(0);
  const widest = useRef(0);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const fonts: any = (document as any).fonts;
    if (!fonts) return;
    let alive = true;
    const again = () => {
      if (!alive) return;
      widest.current = 0;
      setEpoch((e) => e + 1);
    };
    fonts.ready?.then(again).catch(() => {});
    fonts.addEventListener?.('loadingdone', again);
    return () => {
      alive = false;
      fonts.removeEventListener?.('loadingdone', again);
    };
  }, []);
  const element = (
    <View key={epoch} pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" style={rollStyles.measureBox}>
      {ALL_DIGITS.map((digit) => (
        <Text
          key={digit}
          style={[digitStyle, rollStyles.measure]}
          onLayout={(e) => {
            const w = Math.ceil(e.nativeEvent.layout.width);
            if (w > widest.current) {
              widest.current = w;
              setMeasured(w);
            }
          }}
        >
          {digit}
        </Text>
      ))}
    </View>
  );
  // +2: a hair of room so anti-aliased edges are not shaved
  return [(measured || Math.ceil(fontSize * 0.7)) + 2, element];
}

/* ───────────────────────── Rolling number readout ───────────────────────── */

const ROLL_MS = 200;

/**
 * One digit slot of fixed size. When the digit changes, the old one is pushed out through one edge of the
 * slot while the new one comes in through the other, both moving together and cross-fading, and both
 * clipped by the slot. Going up, digits move upward (like a counter); going down, downward.
 */
function RollingDigit({ char, direction, style, width, height, enter, leaving, maxSpan }: {
  char: string; direction: number; style: StyleProp<TextStyle>; width?: number; height: number;
  /** a digit the number just gained: it opens its slot and blurs in instead of popping in */
  enter?: boolean;
  /** a digit the number just lost: its slot closes while it blurs out */
  leaving?: boolean;
  maxSpan: number;
}) {
  const [pair, setPair] = useState<{ cur: string; prev: string | null; dir: number }>(() => ({ cur: char, prev: enter ? '' : null, dir: direction }));
  if (pair.cur !== char) {
    // derived state: remember the digit being replaced so it can slide out
    setPair({ cur: char, prev: pair.cur, dir: direction });
  }
  const progress = useRef(new Animated.Value(1)).current;
  // how open the slot is (1 = its full width); only gained and lost digits change it
  const span = useRef(new Animated.Value(enter ? 0 : 1)).current;
  useEffect(() => {
    if (!enter && !leaving) return;
    span.stopAnimation();
    Animated.timing(span, { toValue: leaving ? 0 : 1, duration: ROLL_MS * 1.6, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);
  useEffect(() => {
    if (pair.prev === null) return;
    progress.stopAnimation();
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: ROLL_MS, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pair]);
  const travel = reelPitch(style, height); // same ticker pitch as the dial readout
  const d = pair.dir;
  return (
    <Animated.View
      style={[
        rollStyles.slot,
        { height, overflow: 'hidden' },
        width ? { width } : null,
        { maxWidth: span.interpolate({ inputRange: [0, 1], outputRange: [0, maxSpan] }) },
        WEB_WINDOW,
      ]}
    >
      {pair.prev !== null && (
        <Animated.Text
          style={[
            style,
            rollStyles.outgoing,
            {
              // pushed out of the window by the digit coming in behind it
              opacity: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.6, 0] }),
              transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -d * travel] }) }],
            },
            Platform.OS === 'web' ? ({ filter: progress.interpolate({ inputRange: [0, 0.3, 1], outputRange: ['blur(0px)', 'blur(0.8px)', 'blur(6px)'] }) } as any) : null,
          ]}
        >
          {pair.prev}
        </Animated.Text>
      )}
      <Animated.Text
        style={[
          style,
          {
            opacity: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0.6, 1] }),
            transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [d * travel, 0] }) }],
          },
          Platform.OS === 'web' ? ({ filter: progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: ['blur(6px)', 'blur(0.8px)', 'blur(0px)'] }) } as any) : null,
        ]}
      >
        {pair.cur}
      </Animated.Text>
    </Animated.View>
  );
}

/**
 * A number shown as fixed-width digit slots. Only the digits that change move; the others stay exactly
 * where they are, because every digit slot has the same width (the measured width of "0").
 * Changed digits slide and blend through the slot edge (see RollingDigit).
 */
export function RollingNumber({ value, style }: { value: number | string; style?: StyleProp<TextStyle> }) {
  const text = String(value);
  const prev = useRef(text);
  const dir = useRef(1);
  // leading characters the number just lost (10,000 -> 8,000): kept briefly so they can blur out
  const leavingRef = useRef<string[]>([]);
  const mounted = useRef(false);
  const [, bump] = useState(0);
  if (prev.current !== text) {
    const a = Number(prev.current.replace(/,/g, ''));
    const b = Number(text.replace(/,/g, ''));
    dir.current = Number.isFinite(a) && Number.isFinite(b) ? (b >= a ? 1 : -1) : 1;
    const lost = prev.current.length - text.length;
    leavingRef.current = lost > 0 ? prev.current.slice(0, lost).split('') : [];
    prev.current = text;
  }
  useEffect(() => {
    mounted.current = true;
  }, []);
  useEffect(() => {
    if (!leavingRef.current.length) return;
    const t = setTimeout(() => {
      leavingRef.current = [];
      bump((n) => n + 1);
    }, ROLL_MS * 1.6 + 40);
    return () => clearTimeout(t);
  }, [text]);
  const flat = (StyleSheet.flatten(style) || {}) as TextStyle;
  const fontSize = (flat.fontSize as number) || 24;
  const height = Math.ceil((flat.lineHeight as number) || fontSize * 1.18);
  const digitStyle = [style, rollStyles.digit, { lineHeight: height }];
  const [slotWidth, measureEl] = useDigitSlotWidth(digitStyle, fontSize);
  const chars = text.split('');
  const lost = leavingRef.current;
  const total = lost.length + chars.length;
  const maxSpan = Math.max(slotWidth || 0, fontSize);
  return (
    <View style={rollStyles.row} accessible accessibilityLabel={text}>
      {measureEl}
      {lost.map((ch, i) => (
        // same key it had while shown, so it is the same slot closing rather than a new one
        <RollingDigit
          key={total - i}
          char=""
          leaving
          direction={dir.current}
          style={digitStyle}
          height={height}
          width={/\d/.test(ch) ? slotWidth : undefined}
          maxSpan={maxSpan}
        />
      ))}
      {chars.map((ch, i) => (
        // keyed from the right so the ones digit keeps its slot when the number gains or loses a digit
        <RollingDigit
          key={chars.length - i}
          char={ch}
          enter={mounted.current}
          direction={dir.current}
          style={digitStyle}
          height={height}
          width={/\d/.test(ch) ? slotWidth : undefined}
          maxSpan={maxSpan}
        />
      ))}
    </View>
  );
}

const rollStyles = StyleSheet.create({
  row: { flexDirection: 'row' },
  slot: { alignItems: 'center', justifyContent: 'center' },
  stacked: { position: 'absolute', left: 0, top: 0 },
  digit: { fontVariant: ['tabular-nums'], textAlign: 'center' },
  outgoing: { position: 'absolute', left: 0, right: 0 },
  measureBox: { position: 'absolute', left: 0, top: 0, width: 400, height: 0, opacity: 0, overflow: 'hidden' },
  measure: { position: 'absolute', left: 0, top: 0 },
  ghost: { position: 'absolute', left: 0, top: 0 },
});

/* ───────────────────────── Dial readout (odometer) ───────────────────────── */

// [progress through the unit, how far the digit has turned]: a smooth S-curve
const ROLL_EASE: [number, number][] = [[0.2, 0], [0.5, 0.5], [0.8, 1]];
const ODO_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0']; // trailing 0: 9 rolls into it, then wraps

/** Column position (0..10) for one decimal place, as a function of the value measured in dial pixels. */
function placePosition(valuePx: Animated.AnimatedNode, place: number): Animated.AnimatedInterpolation<number> {
  const unit = Math.pow(10, place); // 1, 10, 100
  const cycle = unit * 10 * TICK_WIDTH; // pixels for this digit to go 0 -> 9 -> 0
  const local = Animated.modulo(valuePx as any, cycle);
  const input: number[] = [0];
  const output: number[] = [0];
  for (let d = 0; d < 10; d++) {
    // The digit turns into the next one across the whole last unit before it changes, easing in and out
    // (slow near a whole value, fastest halfway), so it is always gliding and never snaps.
    const end = (d + 1) * unit; // value (in this cycle) at which the digit becomes d + 1
    for (const [u, e] of ROLL_EASE) {
      input.push((end - 1 + u) * TICK_WIDTH);
      output.push(d + e);
    }
  }
  input.push(cycle);
  output.push(10);
  return local.interpolate({ inputRange: input, outputRange: output, extrapolate: 'clamp' });
}

// Ticker spacing: the distance between one digit and the next one in the reel, as a share of the font
// size. Just over the height of a digit, so the next number sits directly under (or over) the current one
// with a small gap: it pushes the old one out and the two never overlap.
const REEL_PITCH = 0.9;

/** Distance in px between neighbouring digits in a reel, for a text style. */
function reelPitch(style: StyleProp<TextStyle>, fallbackHeight: number): number {
  const flat = (StyleSheet.flatten(style) || {}) as TextStyle;
  const size = (flat.fontSize as number) || fallbackHeight / 1.15;
  return Math.round(size * REEL_PITCH);
}

/**
 * One decimal place of the dial readout, as a ticker reel. The digits are stacked one under another at a
 * fixed pitch and the whole reel moves with the dial: going up, the next digit comes up from below and
 * pushes the current one out through the top of the window. A digit is solid in the window's centre and
 * fades toward its edges, so the neighbours are invisible at rest and nothing appears as a hard cut.
 */
// Web: the ticker window fades out at its top and bottom edges instead of ending in a hard line.
// (solid across the middle 64%, which is where a digit sits at rest, so a resting digit is never dimmed)
const EDGE_MASK = 'linear-gradient(to bottom, transparent 0%, black 18%, black 82%, transparent 100%)';
const WEB_WINDOW = Platform.OS === 'web' ? ({ maskImage: EDGE_MASK, WebkitMaskImage: EDGE_MASK } as any) : null;
// Phones cannot tie a real blur to the dial position, so the blur at the edges is built from two faint
// copies of the digit, slightly above and below it, that show only while it is near the top or bottom.
const EDGE_GHOSTS = Platform.OS === 'web' ? [] : [-0.09, 0.09];

function OdometerColumn({ pos, style, width, height }: { pos: Animated.AnimatedInterpolation<number>; style: StyleProp<TextStyle>; width: number; height: number }) {
  const pitch = reelPitch(style, height);
  const clamp = { extrapolate: 'clamp' as const };
  return (
    <View style={[{ width, height, overflow: 'hidden' }, WEB_WINDOW]}>
      {ODO_DIGITS.map((digit, j) => {
        const slide = [j - 1, j, j + 1];
        // sharp in the middle of the window, blurred and fading as it nears the top or bottom edge
        const webBlur = Platform.OS === 'web'
          ? ({ filter: pos.interpolate({ inputRange: [j - 1, j - 0.3, j, j + 0.3, j + 1], outputRange: ['blur(6px)', 'blur(0.8px)', 'blur(0px)', 'blur(0.8px)', 'blur(6px)'], ...clamp }) } as any)
          : null;
        return (
          <React.Fragment key={j}>
            {EDGE_GHOSTS.map((offset) => (
              <Animated.Text
                key={offset}
                aria-hidden
                importantForAccessibility="no"
                style={[
                  style,
                  rollStyles.stacked,
                  {
                    width,
                    height,
                    opacity: pos.interpolate({ inputRange: [j - 1, j - 0.7, j - 0.25, j, j + 0.25, j + 0.7, j + 1], outputRange: [0, 0.3, 0, 0, 0, 0.3, 0], ...clamp }),
                    transform: [{ translateY: pos.interpolate({ inputRange: slide, outputRange: [pitch + offset * height, offset * height, -pitch + offset * height], ...clamp }) }],
                  },
                ]}
              >
                {digit}
              </Animated.Text>
            ))}
            <Animated.Text
              style={[
                style,
                rollStyles.stacked,
                {
                  width,
                  height,
                  opacity: pos.interpolate({ inputRange: [j - 1, j - 0.5, j, j + 0.5, j + 1], outputRange: [0, 0.55, 1, 0.55, 0], ...clamp }),
                  transform: [{ translateY: pos.interpolate({ inputRange: slide, outputRange: [pitch, 0, -pitch], ...clamp }) }],
                },
                webBlur,
              ]}
            >
              {digit}
            </Animated.Text>
          </React.Fragment>
        );
      })}
    </View>
  );
}

/**
 * The dial's big number, driven directly by the dial position like a mechanical counter. While the dial
 * is between two values the old and new digits are both partly in view and blend; a tens or hundreds
 * digit turns together with the 9 -> 0 of the digit to its right. Leading zeros are hidden, and the
 * whole readout slides half a digit so it stays centred when a digit appears or disappears.
 * `children` is the unit label, which moves with the number.
 */
function DialReadout({ scrollX, min, max, style, children, compact = false }: { scrollX: Animated.Value; min: number; max: number; style: StyleProp<TextStyle>; children?: React.ReactNode; compact?: boolean }) {
  const flat = (StyleSheet.flatten(style) || {}) as TextStyle;
  const fontSize = (flat.fontSize as number) || 24;
  const height = Math.ceil((flat.lineHeight as number) || fontSize * 1.18);
  const places = Math.max(1, String(Math.floor(Math.abs(max))).length);
  const digitStyle = [style, rollStyles.digit, { lineHeight: height }];
  const [width, measureEl] = useDigitSlotWidth(digitStyle, fontSize);

  const nodes = React.useMemo(() => {
    const valuePx = Animated.add(scrollX, min * TICK_WIDTH); // dial pixels from value 0
    const cols = [];
    const shifts: Animated.AnimatedInterpolation<number>[] = [];
    for (let place = places - 1; place >= 0; place--) {
      const pos = placePosition(valuePx, place);
      let visible: Animated.AnimatedInterpolation<number> | null = null;
      if (place > 0) {
        // this digit exists only from 10^place upward; it appears while the lower digits roll 9 -> 0
        const at = Math.pow(10, place);
        const range = [(at - 0.8) * TICK_WIDTH, (at - 0.2) * TICK_WIDTH];
        visible = valuePx.interpolate({ inputRange: range, outputRange: [0, 1], extrapolate: 'clamp' });
        shifts.push(valuePx.interpolate({ inputRange: range, outputRange: [-0.5, 0], extrapolate: 'clamp' }));
      }
      cols.push({ place, pos, visible });
    }
    let shift: any = null;
    for (const sft of shifts) shift = shift ? Animated.add(shift, sft) : sft;
    return { cols, shift };
  }, [scrollX, min, places]);

  const translateX = nodes.shift ? Animated.multiply(nodes.shift, width) : 0;
  return (
    <Animated.View style={[styles.readoutRow, compact && styles.readoutRowCompact, { transform: [{ translateX }] }]}>
      <View style={rollStyles.row}>
        {measureEl}
        {nodes.cols.map((c) => (
          <Animated.View key={c.place} style={c.visible ? { opacity: c.visible } : null}>
            <OdometerColumn pos={c.pos} style={digitStyle} width={width} height={height} />
          </Animated.View>
        ))}
      </View>
      {children}
    </Animated.View>
  );
}

/* ───────────────────────── Warped ticks ───────────────────────── */

/**
 * One tick whose look depends on how far it is from the needle, like marks on a drum seen from the front:
 * tallest (and slightly magnified) under the needle, then shorter, fainter, closer together and lower
 * toward the edges. Everything is driven by the scroll position, on the UI thread on phones.
 */
const WarpTick = React.memo(function WarpTick({
  val, x, scrollX, radius, isDark, label, majorEvery, midEvery, compact = false,
}: { val: number; x: number; scrollX: Animated.Value; radius: number; isDark: boolean; label?: string; majorEvery: number; midEvery: number; compact?: boolean }) {
  const isMajor = val % midEvery === 0;
  const isSuperMajor = val % majorEvery === 0;
  const r = Math.max(radius, 60);
  const wide = [x - r, x - r / 2, x, x + r / 2, x + r];
  const fine = [x - r, x - r / 2, x - TICK_WIDTH, x, x + TICK_WIDTH, x + r / 2, x + r];
  const clamp = { extrapolate: 'clamp' as const };
  const scaleY = scrollX.interpolate({ inputRange: fine, outputRange: [0.26, 0.68, 0.96, 1.24, 0.96, 0.68, 0.26], ...clamp });
  const opacity = scrollX.interpolate({ inputRange: wide, outputRange: [0.06, 0.6, 1, 0.6, 0.06], ...clamp });
  const bend = r * 0.12; // spread the middle, squeeze the edges (cylinder projection)
  const translateX = scrollX.interpolate({ inputRange: wide, outputRange: [0, bend, 0, -bend, 0], ...clamp });
  const translateY = scrollX.interpolate({ inputRange: wide, outputRange: [11, 2.75, 0, 2.75, 11], ...clamp });
  const labelScale = scrollX.interpolate({ inputRange: wide, outputRange: [0.7, 0.9, 1.12, 0.9, 0.7], ...clamp });
  return (
    <Animated.View style={[styles.tickWrapper, { opacity, transform: [{ translateX }, { translateY }] }]}>
      <Animated.View
        style={[
          styles.tickLine,
          {
            height: (isSuperMajor ? 32 : isMajor ? 22 : 12) * (compact ? 0.72 : 1),
            width: isSuperMajor ? 2.5 : isMajor ? 2 : 1,
            backgroundColor: isSuperMajor ? (isDark ? '#cbd5e1' : '#475569') : isMajor ? (isDark ? '#a1a1aa' : '#52525b') : (isDark ? '#52525b' : '#c4c4cc'),
            transform: [{ scaleY }],
            transformOrigin: 'top',
          } as any,
        ]}
      />
      {isSuperMajor && (
        // fixed-width box: a single-line Text on web is capped to its 12 px parent and showed "1.."
        <Animated.View pointerEvents="none" style={[styles.tickNumberBox, compact && { top: 40 }, { transform: [{ scale: labelScale }] }]}>
          <Text style={[styles.tickNumber, { color: isDark ? '#a1a1aa' : '#6b7280' }]}>{label ?? val}</Text>
        </Animated.View>
      )}
    </Animated.View>
  );
});

/* ───────────────────────── Scale ruler ───────────────────────── */

export function InteractiveScaleRuler({
  value,
  min = 40,
  max = 450,
  step = 1,
  unit,
  onValueChange,
  accentColor,
  hideReadout = false,
  formatTick,
  majorEvery = 10,
  midEvery = 5,
  compact = false,
}: InteractiveScaleRulerProps) {
  const themeContext = useTheme();
  const colors = themeContext?.colors;
  const isDark = themeContext?.isDark ?? colors?.isDark ?? true;
  const activeAccent = accentColor || colors?.primary || '#a3e635';

  const scrollRef = useRef<any>(null);
  const [dialWidth, setDialWidth] = useState(0);
  const lastVal = useRef<number>(value); // last value this ruler showed or reported
  const centered = useRef(false);
  const dragging = useRef(false);
  const offsetX = useRef(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChange = useRef(onValueChange);
  onChange.current = onValueChange;

  const tickCount = Math.floor((max - min) / step) + 1;
  const indexOf = (v: number) => Math.round((Math.min(max, Math.max(min, v)) - min) / step);

  // Scroll position drives the warp. Only ticks near the visible part are mounted (window of ticks).
  const scrollX = useRef(new Animated.Value(indexOf(value) * TICK_WIDTH)).current;
  const [winCenter, setWinCenter] = useState(() => indexOf(value));
  const winRef = useRef(winCenter);
  const moveWindow = (idx: number) => {
    if (Math.abs(idx - winRef.current) >= 6) { winRef.current = idx; setWinCenter(idx); }
  };


  // Whole-pixel centre line: needle and the selected tick share it exactly.
  const center = Math.round(dialWidth / 2);
  const sidePadding = dialWidth > 0 ? Math.max(0, center - TICK_WIDTH / 2) : 0;

  const offsetFor = useCallback((v: number) => (Math.round((Math.min(max, Math.max(min, v)) - min) / step)) * TICK_WIDTH, [min, max, step]);

  /** Land exactly on the nearest tick (the web has no snap; on phones this only corrects a stray pixel). */
  const settle = useCallback(() => {
    if (dragging.current || !scrollRef.current) return;
    const target = Math.min((tickCount - 1) * TICK_WIDTH, Math.max(0, Math.round(offsetX.current / TICK_WIDTH) * TICK_WIDTH));
    if (Math.abs(offsetX.current - target) > 0.5) scrollRef.current.scrollTo({ x: target, animated: true });
  }, [tickCount]);

  const queueSettle = useCallback(() => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(settle, SETTLE_MS);
  }, [settle]);

  useEffect(() => () => { if (settleTimer.current) clearTimeout(settleTimer.current); }, []);

  // Centre once measured; follow the value when it is changed from outside (unit switch, +/- buttons).
  useEffect(() => {
    if (!scrollRef.current || dialWidth <= 0) return;
    const clamped = Math.min(max, Math.max(min, value));
    const target = offsetFor(clamped);
    if (!centered.current) {
      lastVal.current = clamped;
      offsetX.current = target;
      scrollX.setValue(target);
      winRef.current = Math.round(target / TICK_WIDTH);
      setWinCenter(winRef.current);
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ x: target, animated: false });
        centered.current = true;
      });
    } else if (!dragging.current && Math.abs(lastVal.current - clamped) > 0.01) {
      lastVal.current = clamped;
      scrollRef.current?.scrollTo({ x: target, animated: true });
    }
  }, [dialWidth, value, min, max, step, offsetFor]);

  const handleRef = useRef<(e: NativeSyntheticEvent<NativeScrollEvent>) => void>(() => {});
  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = Math.max(0, e.nativeEvent.contentOffset.x);
    offsetX.current = x;
    if (!centered.current) return;
    moveWindow(Math.round(x / TICK_WIDTH));
    const v = Math.min(max, Math.max(min, min + Math.round(x / TICK_WIDTH) * step));
    if (v !== lastVal.current) {
      lastVal.current = v;
      Haptics.selectionAsync().catch(() => {});
      onChange.current(v);
    }
    queueSettle();
  };
  handleRef.current = handleScroll;

  // Desktop web: drag the ruler with the mouse (a ScrollView only follows touch and the trackpad).
  useEffect(() => {
    if (Platform.OS !== 'web' || dialWidth <= 0) return;
    const node: any = scrollRef.current?.getScrollableNode?.() ?? scrollRef.current;
    if (!node || typeof node.addEventListener !== 'function') return;
    let startX = 0;
    let startLeft = 0;
    const move = (ev: MouseEvent) => { node.scrollLeft = startLeft - (ev.clientX - startX); };
    const up = () => {
      dragging.current = false;
      node.style.cursor = 'grab';
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      queueSettle();
    };
    const down = (ev: MouseEvent) => {
      if (ev.button !== 0) return;
      dragging.current = true;
      startX = ev.clientX;
      startLeft = node.scrollLeft;
      node.style.cursor = 'grabbing';
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      ev.preventDefault();
    };
    node.style.cursor = 'grab';
    node.addEventListener('mousedown', down);
    return () => {
      node.removeEventListener('mousedown', down);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, [dialWidth, queueSettle]);

  // Mounted ticks: what is visible plus a margin on each side; spacers keep the full scroll width.
  const half = dialWidth > 0 ? Math.ceil(dialWidth / 2 / TICK_WIDTH) + 16 : 0;
  const first = Math.max(0, winCenter - half);
  const last = Math.min(tickCount - 1, winCenter + half);
  const visible: number[] = [];
  if (dialWidth > 0) for (let i = first; i <= last; i++) visible.push(i);

  const onScroll = React.useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: useNative, listener: (e: any) => handleRef.current(e) }),
    [scrollX],
  );

  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      {/* Big Digital Readout */}
      {!hideReadout && (
        step === 1 && min >= 0 ? (
          // follows the dial position continuously (digits blend into each other while it moves)
          <View accessible accessibilityLabel={`${value} ${unit}`}>
            <DialReadout scrollX={scrollX} min={min} max={max} style={[styles.readoutNumber, compact && styles.readoutNumberCompact, { color: colors?.text || '#fff' }]} compact={compact}>
              <Text style={[styles.readoutUnit, compact && styles.readoutUnitCompact, { color: activeAccent }]}>{unit}</Text>
            </DialReadout>
          </View>
        ) : (
          <View style={[styles.readoutRow, compact && styles.readoutRowCompact]}>
            <RollingNumber value={value} style={[styles.readoutNumber, compact && styles.readoutNumberCompact, { color: colors?.text || '#fff' }]} />
            <Text style={[styles.readoutUnit, compact && styles.readoutUnitCompact, { color: activeAccent }]}>{unit}</Text>
          </View>
        )
      )}

      {/* Scale Dial Wrapper */}
      <View
        style={[styles.dialBox, compact && styles.dialBoxCompact]}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 0 && Math.abs(w - dialWidth) > 0.5) setDialWidth(w);
        }}
      >
        {/* Centre needle, placed on the same whole pixel as the selected tick */}
        {dialWidth > 0 && (
          <>
            <View pointerEvents="none" style={[styles.centerNeedle, compact && { height: 34 }, { backgroundColor: activeAccent, left: center - NEEDLE_WIDTH / 2 }]} />
            <View pointerEvents="none" style={[styles.centerTriangle, { borderTopColor: activeAccent, left: center - 6 }]} />
          </>
        )}

        <Animated.ScrollView
          ref={scrollRef}
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScrollBeginDrag={() => { dragging.current = true; }}
          onScrollEndDrag={() => { dragging.current = false; queueSettle(); }}
          onMomentumScrollEnd={() => { dragging.current = false; queueSettle(); }}
          onScroll={onScroll}
          style={styles.scroll}
          contentContainerStyle={[styles.scrollTrack, compact && styles.dialBoxCompact, { paddingHorizontal: sidePadding }]}
          snapToInterval={TICK_WIDTH}
          snapToAlignment="start"
          decelerationRate="fast"
          overScrollMode="never"
          bounces={false}
        >
          <View style={{ width: first * TICK_WIDTH }} />
          {visible.map((i) => (
            <WarpTick key={i} val={min + i * step} x={i * TICK_WIDTH} scrollX={scrollX} radius={dialWidth / 2} isDark={isDark} label={formatTick ? formatTick(min + i * step) : undefined} majorEvery={majorEvery} midEvery={midEvery} compact={compact} />
          ))}
          <View style={{ width: Math.max(0, tickCount - 1 - last) * TICK_WIDTH }} />
        </Animated.ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    marginVertical: 12,
  },
  readoutRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    marginBottom: 16,
  },
  readoutNumber: {
    fontFamily: BRAND_ROUNDED_FONT_EXTRA, // the heaviest cut: this number is the point of the screen
    fontSize: 54,
    lineHeight: 62,
    fontWeight: 'normal',
    letterSpacing: -1,
  },
  readoutUnit: {
    fontFamily: BRAND_ROUNDED_FONT,
    fontSize: 18,
    fontWeight: 'normal',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingBottom: 9,
  },
  containerCompact: { marginVertical: 0, width: '100%' },
  readoutRowCompact: { marginBottom: 4, gap: 4 },
  readoutNumberCompact: { fontSize: 30, lineHeight: 36, letterSpacing: -0.5 },
  readoutUnitCompact: { fontSize: 12, paddingBottom: 6 },
  dialBoxCompact: { height: 62 },
  dialBox: {
    width: '100%',
    height: 96,
    position: 'relative',
    overflow: 'hidden',
  },
  scroll: {
    width: '100%',
  },
  centerNeedle: {
    position: 'absolute',
    top: 6,
    width: NEEDLE_WIDTH,
    height: 48,
    borderRadius: 2,
    zIndex: 10,
  },
  centerTriangle: {
    position: 'absolute',
    top: 0,
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    zIndex: 11,
  },
  scrollTrack: {
    alignItems: 'flex-start',
    paddingTop: 8,
    height: 96,
  },
  tickWrapper: {
    width: TICK_WIDTH,
    alignItems: 'center',
    position: 'relative',
  },
  tickLine: {
    borderRadius: 1,
  },
  tickNumberBox: {
    position: 'absolute',
    top: 58, // below the needle, so the number under it stays readable
    left: TICK_WIDTH / 2 - 20,
    width: 40,
    alignItems: 'center',
  },
  tickNumber: {
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
});
