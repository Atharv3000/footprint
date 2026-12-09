import React, { useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

const COLORS = ['#65a30d', '#84cc16', '#f97316', '#0ea5e9', '#8b5cf6', '#e11d48', '#eab308'];
const PIECES = 70;

/**
 * A burst of confetti over the whole screen, played once each time `run` changes to a new value.
 * Pieces start from two points near the top, fly up and out, then tumble down and fade. Skipped when
 * the phone asks for reduced motion.
 */
export function Confetti({ run }: { run: number }) {
  const { width, height } = useWindowDimensions();
  const t = useRef(new Animated.Value(0)).current;
  const [active, setActive] = React.useState(false);

  // fresh random pieces for every burst
  const pieces = useMemo(() => Array.from({ length: PIECES }, (_, i) => {
    const left = i % 2 === 0;
    const startX = width * (left ? 0.22 : 0.78);
    const spread = (Math.random() - 0.5) * width * 0.9 + (left ? width * 0.08 : -width * 0.08);
    return {
      color: COLORS[i % COLORS.length],
      w: 6 + Math.random() * 5,
      h: 9 + Math.random() * 7,
      round: Math.random() < 0.25,
      startX,
      endX: startX + spread,
      rise: 80 + Math.random() * 160,
      fall: height * (0.65 + Math.random() * 0.45),
      spin: (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720),
      sway: 12 + Math.random() * 22,
      delay: Math.random() * 0.12,
    };
  }), [run, width, height]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!run) return;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then(reduce => {
      if (cancelled || reduce) return;
      setActive(true);
      t.setValue(0);
      Animated.timing(t, { toValue: 1, duration: 3200, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' })
        .start(() => { if (!cancelled) setActive(false); });
    });
    return () => { cancelled = true; };
  }, [run, t]);

  if (!active) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: 50 }]}>
      {pieces.map((p, i) => {
        const s = p.delay, e = Math.min(1, s + 0.88);
        const k = (x: number) => s + (e - s) * x;
        // up fast and slowing, then falling and speeding up a little (air resistance keeps it gentle)
        const translateY = t.interpolate({ inputRange: [0, s, k(0.18), k(0.3), k(1), 1], outputRange: [-20, -20, -p.rise, -p.rise * 0.92, p.fall, p.fall], extrapolate: 'clamp' });
        const translateX = t.interpolate({ inputRange: [0, s, k(0.25), k(0.5), k(0.75), k(1), 1], outputRange: [0, 0, (p.endX - p.startX) * 0.6, (p.endX - p.startX) * 0.8 + p.sway, (p.endX - p.startX) * 0.9 - p.sway, p.endX - p.startX, p.endX - p.startX], extrapolate: 'clamp' });
        const rotate = t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.spin}deg`] });
        const flip = t.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [1, -1, 1, -1, 1] });
        const opacity = t.interpolate({ inputRange: [0, s, s + 0.01, k(0.8), k(1)], outputRange: [0, 0, 1, 1, 0], extrapolate: 'clamp' });
        return (
          <Animated.View key={i} style={{
            position: 'absolute', left: p.startX, top: height * 0.12,
            width: p.w, height: p.round ? p.w : p.h, borderRadius: p.round ? p.w / 2 : 1.5, backgroundColor: p.color,
            opacity, transform: [{ translateX }, { translateY }, { rotate }, { scaleX: flip }],
          }} />
        );
      })}
    </View>
  );
}
