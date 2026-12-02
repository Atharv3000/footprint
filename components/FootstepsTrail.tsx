import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';

// One foot mark, drawn as two rounded shapes in the proportions of the Footprint logo / website mark
// (172 x 400: a tall ball-of-foot oval above a smaller heel). Plain views, so the colour is exact on every
// platform (tinting an image did not render on web).
const FOOT_RATIO = 400 / 172;
const BALL = { height: 0.62 }; // share of the foot's height taken by the front oval
const HEEL = { width: 0.86, height: 0.31 }; // heel: a little narrower, at the bottom
const PACE_MS = 360; // time between one step and the next (same as the website's hero trail)
const LIFE_MS = 4200; // how long a single step stays before it has fully faded

interface Step {
  x: number;
  y: number;
  heading: number;
  right: boolean;
}

/** A gently winding walk from the left edge to the right edge: alternating left and right feet. */
function planWalk(width: number, height: number, size: number, center: number, sway: number): Step[] {
  const stride = size * 2.4;
  const gap = size * 0.8;
  const steps: Step[] = [];
  const waves = Math.max(1, Math.round(width / 260)); // one S-curve per ~260 px
  for (let i = 0, x = -stride; x < width + stride; i++, x += stride) {
    const phase = (x / Math.max(width, 1)) * Math.PI * 2 * waves;
    const y = height * center + Math.sin(phase) * sway;
    // direction of travel: along the curve
    const heading = Math.atan2(Math.cos(phase) * sway * ((Math.PI * 2 * waves) / Math.max(width, 1)) * stride, stride);
    const right = i % 2 === 1;
    const offset = right ? gap : -gap;
    steps.push({ x: x - Math.sin(heading) * offset, y: y + Math.cos(heading) * offset, heading, right });
  }
  return steps;
}

/**
 * Footprints walking across the parent, the way they do across the top of the Footprint website: one step
 * at a time, left foot then right foot, along a gently winding path. Each step appears, holds, then
 * lightens and fades, and when the walker has crossed, the walk starts again.
 *
 * Decoration only: it sits behind the content (absolute fill, no touches) and is hidden from screen readers.
 * `center` is where the path runs, as a share of the parent's height (0.5 = through the middle);
 * `size` is the width of one foot; `opacity` is how strong a fresh step is.
 */
export function FootstepsTrail({
  color,
  opacity = 0.2,
  size = 16,
  center = 0.5,
  sway = 7,
}: {
  color: string;
  opacity?: number;
  size?: number;
  center?: number;
  sway?: number;
}) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const clock = useRef(new Animated.Value(0)).current;

  const steps = useMemo(() => (box.width > 0 ? planWalk(box.width, box.height, size, center, sway) : []), [box.width, box.height, size, center, sway]);
  const total = steps.length * PACE_MS + LIFE_MS; // one full crossing, including the last step fading out

  useEffect(() => {
    if (!steps.length) return;
    clock.setValue(0);
    const loop = Animated.loop(Animated.timing(clock, { toValue: 1, duration: total, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [clock, steps.length, total]);

  const footHeight = size * FOOT_RATIO;
  return (
    <View
      pointerEvents="none"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      {steps.map((step, i) => {
        const start = (i * PACE_MS) / total;
        const life = LIFE_MS / total;
        // appears quickly, holds, lightens, fades (the website's foot-step keyframes)
        const at = [0.07, 0.3, 0.65, 1].map((k) => Math.min(1, start + k * life));
        const input = [0, start, at[0], at[1], at[2], at[3], 1].map((v, k) => v + k * 1e-6); // strictly increasing
        const fade = clock.interpolate({ inputRange: input, outputRange: [0, 0, opacity, opacity, opacity * 0.2, 0, 0], extrapolate: 'clamp' });
        const press = clock.interpolate({ inputRange: [0, start + 1e-6, at[0] + 2e-6, 1 + 3e-6], outputRange: [0.82, 0.82, 1, 1], extrapolate: 'clamp' });
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: step.x - size / 2,
              top: step.y - footHeight / 2,
              width: size,
              height: footHeight,
              alignItems: 'center',
              justifyContent: 'space-between',
              opacity: fade,
              transform: [
                // toes point up; turn the foot to face along the path, and mirror every other step
                { rotate: `${step.heading + Math.PI / 2}rad` },
                { scaleX: step.right ? -1 : 1 },
                { scale: press },
              ],
            }}
          >
            <View style={{ width: size, height: footHeight * BALL.height, borderRadius: size / 2, backgroundColor: color }} />
            <View
              style={{
                width: size * HEEL.width,
                height: footHeight * HEEL.height,
                borderTopLeftRadius: size * 0.34,
                borderTopRightRadius: size * 0.34,
                borderBottomLeftRadius: size * 0.43,
                borderBottomRightRadius: size * 0.43,
                backgroundColor: color,
              }}
            />
          </Animated.View>
        );
      })}
    </View>
  );
}
