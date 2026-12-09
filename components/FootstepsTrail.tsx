import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

// One foot: the left foot of the app's logo icon (Ionicons "footsteps"), traced from the icon font and
// turned upright, in a 183 x 398 box: the bean-shaped sole with the separate heel below. Right feet are mirrored.
const FOOT_RATIO = 398 / 183;
const FOOT_PATH = 'M123.2 6.3Q133.4 7.4 142.9 13.7Q163.0 26.4 172.8 59.6Q182.6 92.7 179.5 134.8Q175.5 205.9 144.2 234.7Q130.4 248.1 110.5 251.2Q85.9 255.9 60.5 246.6Q48.4 241.7 41.4 237.3Q0.0 206.1 16.2 119.9Q17.7 108.9 23.1 92.2Q28.4 75.5 32.1 67.3Q43.9 43.8 57.7 30.3Q87.4 0.0 123.2 6.3Z'
  + 'M114.8 270.4Q116.7 271.0 126.7 274.3Q136.7 277.5 140.5 281.9Q151.7 292.8 150.6 312.5Q150.7 318.8 146.4 332.1Q140.3 351.1 130.0 363.6Q113.7 384.6 91.3 388.9Q53.8 397.9 27.5 365.2Q12.5 346.7 9.4 323.7Q6.3 297.4 18.8 281.5Q26.6 270.4 38.6 267.4Q50.5 264.4 73.0 266.4Q87.0 268.8 99.8 269.8Q112.6 270.8 114.8 270.4Z';
const BLUR_PX = 3; // how soft a step is when it first appears (web only)
const PACE_MS = 560; // time between one step and the next: about 107 steps a minute, an easy walk
const TOE_OUT = (3 * Math.PI) / 180; // feet point almost straight ahead, just a touch outward

interface Step {
  x: number;
  y: number;
  heading: number;
  right: boolean;
  /** Small changes to when this step lands, so the rhythm isn't machine-perfect. */
  delay: number;
}

/** A path across the parent, as shares of its size: start, end, and how far the middle bows sideways. */
export interface TrailPath {
  from: [number, number];
  to: [number, number];
  /** Sideways bow of the curve's middle, as a share of the path's length (+ bows to the walker's right). */
  bend?: number;
  /** A second bow near the end, for an S-shaped meander. */
  bend2?: number;
}

/** A small seeded random generator, so a walk is the same on every render but different each crossing. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A different, believable route for each crossing: in at one edge, out at another, meandering a little. */
function randomPath(seed: number): TrailPath {
  const r = rng(seed * 7919 + 17);
  const between = (a: number, b: number) => a + (b - a) * r();
  const kind = r();
  let from: [number, number], to: [number, number];
  if (kind < 0.4) { from = [-0.08, between(0.45, 0.8)]; to = [1.08, between(0.05, 0.4)]; } // left, rising to the right
  else if (kind < 0.65) { from = [1.08, between(0.5, 0.8)]; to = [-0.08, between(0.08, 0.4)]; } // right, rising to the left
  else if (kind < 0.85) { from = [between(0.05, 0.45), 1.05]; to = [between(0.55, 0.95), -0.05]; } // up from the bottom
  else { from = [-0.08, between(0.15, 0.35)]; to = [1.08, between(0.45, 0.7)]; } // left, drifting down
  return { from, to, bend: between(-0.22, 0.22), bend2: between(-0.12, 0.12) };
}

/**
 * Steps along one smooth curve: points are spaced by real distance along it, feet alternate either side
 * of the line, each one faces the way the walker is going, and every step is a little different (where it
 * lands, its angle, its length, its timing), the way real footprints are.
 */
function planWalk(width: number, height: number, size: number, path: TrailPath, seed: number): Step[] {
  const r = rng(seed * 104729 + 3);
  const jitter = (amount: number) => (r() * 2 - 1) * amount;
  const ax = path.from[0] * width, ay = path.from[1] * height;
  const bx = path.to[0] * width, by = path.to[1] * height;
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / len, ny = (bx - ax) / len; // sideways
  // two control points a third and two thirds along, each pushed sideways: a gentle S
  const b1 = (path.bend ?? 0) * len, b2 = (path.bend2 ?? 0) * len;
  const c1x = ax + (bx - ax) / 3 + nx * b1, c1y = ay + (by - ay) / 3 + ny * b1;
  const c2x = ax + (2 * (bx - ax)) / 3 + nx * b2, c2y = ay + (2 * (by - ay)) / 3 + ny * b2;
  const at = (t: number) => {
    const u = 1 - t;
    return {
      x: u * u * u * ax + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * bx,
      y: u * u * u * ay + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * by,
      dx: 3 * u * u * (c1x - ax) + 6 * u * t * (c2x - c1x) + 3 * t * t * (bx - c2x),
      dy: 3 * u * u * (c1y - ay) + 6 * u * t * (c2y - c1y) + 3 * t * t * (by - c2y),
    };
  };

  const stride = size * 2.3; // heel to heel of the next (opposite) foot
  const gap = size * 0.5; // half the distance between the two feet
  const steps: Step[] = [];
  let travelled = 0;
  let next = 0;
  let prev = at(0);
  for (let i = 1, n = 900; i <= n; i++) {
    const p = at(i / n);
    travelled += Math.hypot(p.x - prev.x, p.y - prev.y);
    if (travelled >= next) {
      const heading = Math.atan2(p.dy, p.dx);
      const right = steps.length % 2 === 1;
      const side = right ? 1 : -1;
      const rx = -Math.sin(heading), ry = Math.cos(heading); // the walker's right, on screen
      const fx = Math.cos(heading), fy = Math.sin(heading); // forward
      const w = gap * (1 + jitter(0.18));
      const f = jitter(size * 0.12);
      steps.push({
        x: p.x + rx * w * side + fx * f,
        y: p.y + ry * w * side + fy * f,
        heading: heading + side * TOE_OUT + jitter(0.025),
        right,
        delay: jitter(PACE_MS * 0.08),
      });
      next += stride * (1 + jitter(0.06));
    }
    prev = p;
  }
  return steps;
}

/**
 * Footprints walking across the parent, the way they do across the top of the Footprint website: one step
 * at a time, left foot then right foot. Each step softly comes into focus, stays a good while, then slowly
 * fades. Nothing bounces or springs.
 *
 * Decoration only: it sits behind the content (absolute fill, no touches) and is hidden from screen readers.
 * - `wander`: every crossing takes a new route (and the next walker sets off as the last one leaves).
 * - `path`: one fixed route instead.
 * - Neither: crosses left to right at `center` (a share of the height), bowing by `sway` pixels.
 * `size` is the width of one foot, `opacity` how dark a step is at its clearest, `life` how long one stays.
 */
export function FootstepsTrail({
  color,
  opacity = 0.2,
  size = 16,
  center = 0.5,
  sway = 7,
  path,
  wander = false,
  life = 6500,
}: {
  color: string;
  opacity?: number;
  size?: number;
  center?: number;
  sway?: number;
  path?: TrailPath;
  wander?: boolean;
  life?: number;
}) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  // the walkers on screen: usually one, two while the last one's trail is still fading
  const [walks, setWalks] = useState<number[]>(() => [wander ? Math.floor(Math.random() * 1000) : 0]);

  const fixed: TrailPath | undefined = useMemo(() => (wander ? undefined : path ?? {
    from: [-0.05, center],
    to: [1.05, center],
    bend: box.width ? sway / (box.width * 1.1) : 0,
  }), [wander, path, center, sway, box.width]);

  return (
    <View
      pointerEvents="none"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      {box.width > 0 && walks.map((seed) => (
        <Walk
          key={seed}
          seed={seed}
          box={box}
          route={fixed ?? randomPath(seed)}
          color={color}
          opacity={opacity}
          size={size}
          life={life}
          // a wandering walker is followed by the next one as soon as it has left; a fixed route repeats once it has faded
          onLeft={wander ? () => setWalks(w => (w.includes(seed + 1) ? w : [...w, seed + 1])) : undefined}
          onGone={() => setWalks(w => {
            const rest = w.filter(x => x !== seed);
            return rest.length ? rest : [seed + 1];
          })}
        />
      ))}
    </View>
  );
}

/** One walker crossing once: its steps appear in turn, linger, and fade. */
function Walk({ seed, box, route, color, opacity, size, life, onLeft, onGone }: {
  seed: number;
  box: { width: number; height: number };
  route: TrailPath;
  color: string;
  opacity: number;
  size: number;
  life: number;
  onLeft?: () => void;
  onGone: () => void;
}) {
  const clock = useRef(new Animated.Value(0)).current;
  const steps = useMemo(() => planWalk(box.width, box.height, size, route, seed),
    // the route object is rebuilt each render; its seed and the box pin it down
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [box.width, box.height, size, seed]);
  const total = steps.length * PACE_MS + life; // the whole crossing, including the last step fading out
  const done = useRef({ onLeft, onGone });
  done.current = { onLeft, onGone };

  useEffect(() => {
    if (!steps.length) { done.current.onGone(); return; }
    clock.setValue(0);
    const run = Animated.timing(clock, { toValue: 1, duration: total, easing: Easing.linear, useNativeDriver: false });
    run.start(({ finished }) => { if (finished) done.current.onGone(); });
    // the next walker sets off a moment after this one's last step
    const left = setTimeout(() => done.current.onLeft?.(), steps.length * PACE_MS + 900);
    return () => { run.stop(); clearTimeout(left); };
  }, [clock, steps, total]);

  const footHeight = size * FOOT_RATIO;
  const web = Platform.OS === 'web';
  return (
    <>
      {steps.map((step, i) => {
        const start = Math.max(0, i * PACE_MS + step.delay) / total;
        const span = life / total;
        // comes into focus over the first tenth, stays clear for most of its time, then fades gently
        const k = [0, 0.04, 0.1, 0.16, 0.62, 0.84, 1].map((f) => start + f * span);
        const input = [0, ...k, 1].map((v, j) => Math.min(1, v) + j * 1e-7); // strictly increasing
        const fade = clock.interpolate({
          inputRange: input,
          outputRange: [0, 0, opacity * 0.4, opacity * 0.85, opacity, opacity * 0.92, opacity * 0.5, 0, 0],
          extrapolate: 'clamp',
        });
        const blur = web
          ? clock.interpolate({
            inputRange: [0, k[0] + 1e-7, k[1] + 2e-7, k[2] + 3e-7, k[3] + 4e-7, 1 + 5e-7],
            outputRange: [`blur(${BLUR_PX}px)`, `blur(${BLUR_PX}px)`, `blur(${BLUR_PX * 0.5}px)`, `blur(${BLUR_PX * 0.15}px)`, 'blur(0px)', 'blur(0px)'],
            extrapolate: 'clamp',
          })
          : undefined;
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: step.x - size / 2,
              top: step.y - footHeight / 2,
              width: size,
              height: footHeight,
              opacity: fade,
              ...(web ? { filter: blur } : null),
              transform: [
                // toes point up; turn the foot to face along the path, and mirror every other step
                { rotate: `${step.heading + Math.PI / 2}rad` },
                { scaleX: step.right ? -1 : 1 },
              ],
            } as any}
          >
            <Svg width={size} height={footHeight} viewBox="0 0 183 398">
              <Path d={FOOT_PATH} fill={color} />
            </Svg>
          </Animated.View>
        );
      })}
    </>
  );
}
