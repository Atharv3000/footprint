import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, View } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';
import { badgeRank, HEX, HEX_LEN, hexPath, medalShape, raysFor, SpinMedal, type Badge, type BadgeSet } from './badges';
import { haptic, T, useCoachColors } from './ui';

/**
 * The spinning badge as a real 3D object, drawn by the graphics chip: a thick metal medal with a
 * chamfered edge, a raised rim and the coloured hexagon pressed into it down sloped sides. Because it
 * is a true solid with a depth buffer, nothing shows through it from any angle, and its metal is lit
 * by a small studio of lights whose reflections slide across it as it turns.
 *
 * All sizes below are in badge units: the badge is 100 across, centred, with z towards you.
 */

type V3 = [number, number, number];
type Rgb = [number, number, number];

const THICK = 10;      // how thick the hexagon body is
const SINK = 3.6;      // how far the coloured face is pressed in
const BEAD = 0.7;      // how far the rim round the hollow stands up
const DIST = 500;      // how far away the eye is
const VIEW = 140;      // how much the picture covers, so a turned badge never touches its edge

// what a surface is made of
const POLISHED = 0, BRUSHED = 0.5, ENAMEL = 1, MATTE = 2;

const rgb = (hex: string): Rgb => [0, 1, 2].map(i => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** How each metal tints what it reflects. */
const METAL_TINT: Record<'bronze' | 'silver' | 'gold', Rgb> = { bronze: [0.95, 0.62, 0.41], silver: [0.93, 0.95, 0.98], gold: [1, 0.79, 0.34] };

interface Look { body: Rgb; bodyKind: number; rimKind: number; floor: Rgb; floorKind: number }

/** Every triangle of the medal, as position, facing, colour and material for each corner. */
function buildMedal(rank: number, k: number, look: Look): Float32Array {
  const out: number[] = [];
  const tri = (a: V3, b: V3, c: V3, hint: V3, col: Rgb, kind: number) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    // every face is wound so that it faces out of the solid
    if (n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0) { [b, c] = [c, b]; n = [-n[0], -n[1], -n[2]]; }
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    for (const p of [a, b, c]) out.push(p[0], p[1], p[2], n[0] / len, n[1] / len, n[2] / len, col[0], col[1], col[2], kind);
  };
  const quad = (a: V3, b: V3, c: V3, d: V3, hint: V3, col: Rgb, kind: number) => { tri(a, b, c, hint, col, kind); tri(a, c, d, hint, col, kind); };
  const hex = (scale: number, z: number): V3[] => HEX.map(([x, y]) => [(x - 50) * scale, (50 - y) * scale, z]);
  const away = (a: V3, b: V3, z = 0): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z];

  const plateK = k + 0.065, holeK = k * 0.86, floorK = k * 0.72;
  const top = THICK / 2, wallTop = top - 1.8, floorZ = top - SINK;

  // the hexagon body: its edge wall, then on each side a chamfer, a rim, the slopes and the floor
  const wallA = hex(plateK, -wallTop), wallB = hex(plateK, wallTop);
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    quad(wallA[i], wallA[j], wallB[j], wallB[i], away(wallA[i], wallA[j]), look.body, look.bodyKind);
  }
  for (const s of [1, -1]) {
    const edge = hex(plateK, s * wallTop), flat = hex(plateK - 0.05, s * top), bead = hex(holeK + 0.035, s * (top + BEAD));
    const floor = hex(floorK, s * floorZ);
    const gem = rank >= 4 && look.floorKind === ENAMEL;
    const inner = hex(floorK * 0.55, s * (floorZ + 1));
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      quad(edge[i], edge[j], flat[j], flat[i], away(edge[i], edge[j], s * 40), look.body, look.bodyKind);
      quad(flat[i], flat[j], bead[j], bead[i], [0, 0, s], look.body, look.rimKind);
      quad(bead[i], bead[j], floor[j], floor[i], [0, 0, s], look.body, look.bodyKind);
      if (gem) {
        // the last rung's face is cut like a gem: six facets round a raised table
        quad(floor[i], floor[j], inner[j], inner[i], [0, 0, s], look.floor, look.floorKind);
        tri([0, 0, s * (floorZ + 1)], inner[i], inner[j], [0, 0, s], look.floor, look.floorKind);
      } else {
        tri([0, 0, s * floorZ], floor[i], floor[j], [0, 0, s], look.floor, look.floorKind);
      }
    }
  }

  // the rays behind it: a thinner star whose every ray is a ridge, so the facets catch the light in turn
  const star = raysFor(rank)?.map(([x, y]) => [x - 50, 50 - y]);
  if (star) {
    const zOf = (i: number) => (i % 2 ? 0.35 : 2.4); // lower in the valleys than along a ray
    const front: V3[] = star.map(([x, y], i) => [x, y, zOf(i)]), back: V3[] = star.map(([x, y], i) => [x, y, -zOf(i)]);
    for (let i = 0; i < star.length; i++) {
      const j = (i + 1) % star.length;
      quad(back[i], back[j], front[j], front[i], away(front[i], front[j]), look.body, look.bodyKind);
      tri([0, 0, 0.15], front[i], front[j], [0, 0, 1], look.body, look.bodyKind);
      tri([0, 0, -0.15], back[i], back[j], [0, 0, -1], look.body, look.bodyKind);
    }
  }
  return new Float32Array(out);
}

const VERT = `
attribute vec3 aPos; attribute vec3 aNor; attribute vec3 aCol; attribute float aKind;
uniform mat4 uProj; uniform mat4 uModel; uniform float uDist;
varying vec3 vN; varying vec3 vW; varying vec3 vL; varying vec3 vCol; varying float vKind;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vW = w.xyz; vL = aPos; vCol = aCol; vKind = aKind;
  vN = (uModel * vec4(aNor, 0.0)).xyz;
  gl_Position = uProj * vec4(w.xy, w.z - uDist, 1.0);
}`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform mat4 uModel; uniform float uDist;
varying vec3 vN; varying vec3 vW; varying vec3 vL; varying vec3 vCol; varying float vKind;

float hash(float x) { return fract(sin(x * 12.9898) * 43758.5453); }
// soft streaks fanning out from the middle, for brushed metal
float streak(float a) { float x = a * 26.0; float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash(i), hash(i + 1.0), f); }

// the studio the medal sits in: what is seen in direction r
float lamps(vec3 r) {
  float e = 1.25 * smoothstep(0.80, 0.97, dot(r, normalize(vec3(-0.50, 0.62, 0.60))));   // a big soft light, up and to the left
  e += 0.85 * smoothstep(0.93, 0.995, dot(r, normalize(vec3(0.78, 0.12, 0.61))));        // a strip light on the right
  e += 0.30 * smoothstep(0.70, 1.0, dot(r, normalize(vec3(0.25, -0.85, 0.46))));         // a glow from below
  return e;
}
float room(vec3 r) {
  float g = smoothstep(-1.0, 1.0, r.y);
  float e = mix(0.30, 0.80, g);                                                          // dim floor up to a pale ceiling
  e *= 1.0 - 0.5 * exp(-pow((r.y + 0.34) / 0.11, 2.0));                                  // the dark line where they meet
  e += 0.34 * smoothstep(0.45, 1.0, dot(r, normalize(vec3(-0.18, 0.30, 0.94))));         // a broad fill from in front
  return e;
}

void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vec3(0.0, 0.0, uDist) - vW);
  if (vKind > 0.25 && vKind < 0.75) {
    vec3 t = (uModel * vec4(normalize(vec3(-vL.y, vL.x, 0.0001)), 0.0)).xyz;
    n = normalize(n + t * (streak(atan(vL.y, vL.x)) - 0.5) * 0.20);
  }
  vec3 r = reflect(-v, n);
  float ndv = max(dot(n, v), 0.0);
  float key = max(dot(n, normalize(vec3(-0.45, 0.60, 0.66))), 0.0);
  vec3 col;
  if (vKind < 0.75) {
    // metal: it has no colour of its own, only a tinted reflection
    float e = room(r) + lamps(r);
    col = vCol * e + (1.0 - vCol) * pow(1.0 - ndv, 5.0) * e * 0.5;
  } else if (vKind < 1.5) {
    // enamel: coloured glass over the metal, with a clear glossy top
    float f = 0.05 + 0.55 * pow(1.0 - ndv, 4.0);
    col = vCol * (0.50 + 0.62 * key) + vec3(room(r) * f + lamps(r) * 0.42);
  } else {
    col = vCol * (0.80 + 0.26 * key);
  }
  // roll the brightest parts off gently instead of cutting them flat
  col = min(col, 0.75) + 0.25 * (1.0 - exp(-max(col - 0.75, 0.0) * 2.4));
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

interface Gpu { gl: ExpoWebGLRenderingContext; uModel: WebGLUniformLocation | null; buffer: WebGLBuffer | null; count: number }

function startGpu(gl: ExpoWebGLRenderingContext): Gpu {
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`badge shader: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
  for (const [i, name] of ['aPos', 'aNor', 'aCol', 'aKind'].entries()) gl.bindAttribLocation(prog, i, name);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`badge program: ${gl.getProgramInfoLog(prog)}`);
  gl.useProgram(prog);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const stride = 40;
  [3, 3, 3, 1].reduce((offset, size, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, offset); return offset + size * 4; }, 0);

  const near = 100, far = 1000, f = (2 * DIST) / VIEW;
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uProj'), false, new Float32Array([f, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]));
  gl.uniform1f(gl.getUniformLocation(prog, 'uDist'), DIST);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.clearColor(0, 0, 0, 0);
  return { gl, uModel: gl.getUniformLocation(prog, 'uModel'), buffer, count: 0 };
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
type Mode = 'intro' | 'drag' | 'free' | 'settle' | 'rest';

export function SpinMedal3D({ set, badge, size = 150, isNext }: { set: Pick<BadgeSet, 'icon' | 'color'>; badge: Badge; size?: number; isNext?: boolean }) {
  const c = useCoachColors();
  const [failed, setFailed] = useState(false);
  const rank = badgeRank(badge);
  const { metal, k } = medalShape(rank);
  const on = badge.earned;
  const floorK = k * 0.72;

  const geometry = useMemo(() => {
    if (!on) {
      const ghost = rgb(c.isDark ? '#3a4032' : '#dfe3d8');
      return buildMedal(rank, k, { body: ghost, bodyKind: MATTE, rimKind: MATTE, floor: rgb(c.isDark ? '#4a5140' : '#eef0ea'), floorKind: MATTE });
    }
    const color = rgb(set.color);
    const body = rank >= 3 ? METAL_TINT.gold : rank === 2 ? METAL_TINT.silver : rank === 1 ? METAL_TINT.bronze : mix(color, [1, 1, 1], 0.22);
    return buildMedal(rank, k, { body, bodyKind: POLISHED, rimKind: BRUSHED, floor: metal ? color : mix(color, [0, 0, 0], 0.16), floorKind: ENAMEL });
  }, [on, rank, k, metal, set.color, c.isDark]);

  // where it is in its turn, in degrees, and how the two flat pictures laid on it should show
  const spin = useRef(new Animated.Value(-360)).current;
  const showFront = useRef(new Animated.Value(1)).current;
  const showBack = useRef(new Animated.Value(0)).current;
  const gpu = useRef<Gpu | null>(null);
  const st = useRef({ a: -360, v: 0, mode: 'intro' as Mode, t0: 0, target: 0, from: 0, last: 0, raf: 0 as number }).current;

  const show = useCallback(() => {
    const rad = (st.a * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    spin.setValue(st.a);
    // the rim hides the icon and the writing when the badge is nearly edge-on, so they fade out just before
    showFront.setValue(clamp01((cos - 0.24) / 0.14));
    showBack.setValue(clamp01((-cos - 0.44) / 0.14));
    const g = gpu.current;
    if (!g || !g.count) return;
    const { gl } = g;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(g.uModel, false, new Float32Array([cos, 0, -sin, 0, 0, 1, 0, 0, sin, 0, cos, 0, 0, 0, 0, 1]));
    gl.drawArrays(gl.TRIANGLES, 0, g.count);
    gl.flush();
    gl.endFrameEXP();
  }, [spin, showFront, showBack, st]);

  const tick = useCallback((now: number) => {
    st.raf = 0;
    const dt = Math.min(0.05, Math.max(0, (now - st.last) / 1000));
    st.last = now;
    if (st.mode === 'intro') {
      // one turn as it appears, so both sides are seen
      if (!st.t0) st.t0 = now;
      const p = Math.min(1, (now - st.t0) / 1300);
      st.a = -360 * Math.pow(1 - p, 3);
      if (p >= 1) { st.a = 0; st.mode = 'rest'; }
    } else if (st.mode === 'free') {
      st.a += st.v * dt;
      st.v *= Math.exp(-1.7 * dt);
      if (Math.abs(st.v) < 150) { st.target = Math.round((st.a + st.v * 0.22) / 180) * 180; st.mode = 'settle'; }
    } else if (st.mode === 'settle') {
      st.v += (-130 * (st.a - st.target) - 17 * st.v) * dt;
      st.a += st.v * dt;
      if (Math.abs(st.a - st.target) < 0.15 && Math.abs(st.v) < 2) { st.a = st.target; st.v = 0; st.mode = 'rest'; }
    }
    show();
    if (st.mode !== 'rest' && st.mode !== 'drag') st.raf = requestAnimationFrame(tick);
  }, [show, st]);
  const run = useCallback(() => { if (!st.raf) { st.last = globalThis.performance?.now?.() ?? Date.now(); st.raf = requestAnimationFrame(tick); } }, [st, tick]);

  // a new badge, or a new look for this one: load its shape and play the opening turn
  useEffect(() => {
    const g = gpu.current;
    if (g) { g.gl.bindBuffer(g.gl.ARRAY_BUFFER, g.buffer); g.gl.bufferData(g.gl.ARRAY_BUFFER, geometry, g.gl.STATIC_DRAW); g.count = geometry.length / 10; }
    show();
  }, [geometry, show]);
  useEffect(() => { st.a = -360; st.v = 0; st.t0 = 0; st.mode = 'intro'; run(); }, [badge.id, run, st]);
  useEffect(() => () => { if (st.raf) cancelAnimationFrame(st.raf); st.raf = 0; gpu.current = null; }, [st]);

  const onContextCreate = useCallback((gl: ExpoWebGLRenderingContext) => {
    try {
      const g = startGpu(gl);
      gl.bufferData(gl.ARRAY_BUFFER, geometry, gl.STATIC_DRAW);
      g.count = geometry.length / 10;
      gpu.current = g;
      show();
    } catch (e) {
      console.warn('3D badge could not start, using the flat one', e);
      setFailed(true);
    }
  }, [geometry, show]);

  const pan = useMemo(() => {
    const perPx = 200 / size;
    const flat = (v: number) => Math.round(v / 180) * 180;
    const settle = (to: number) => { st.target = to; st.mode = 'settle'; run(); };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { st.mode = 'drag'; st.v = 0; st.from = st.a; },
      onPanResponderMove: (_, g) => { st.a = st.from + g.dx * perPx; show(); },
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) { haptic.select(); settle(flat(st.from) + 180); return; }
        st.v = Math.max(-2600, Math.min(2600, g.vx * 1000 * perPx));
        if (Math.abs(st.v) < 150) { settle(flat(st.a)); return; }
        st.mode = 'free'; run();
      },
      onPanResponderTerminate: () => settle(flat(st.a)),
    });
  }, [run, show, size, st]);

  if (failed) return <SpinMedal set={set} badge={badge} size={size} isNext={isNext} />;

  const turn = spin.interpolate({ inputRange: [-36000, 36000], outputRange: ['-36000deg', '36000deg'] });
  // the icon and the writing lie flat on the floor of the hollow, turning with the medal; the eye is the same distance away as in the 3D picture
  const depth = ((THICK / 2 - SINK + (on && rank >= 4 ? 1 : 0)) * size) / 100;
  const laid = (dir: number) => ({
    position: 'absolute', left: 0, top: 0, width: size, height: size, alignItems: 'center', justifyContent: 'center', backfaceVisibility: 'hidden',
    transform: [{ perspective: (DIST * size) / 100 }, { rotateY: turn }, { rotateY: '-90deg' }, { translateX: dir * depth }, { rotateY: '90deg' }, ...(dir < 0 ? [{ rotateY: '180deg' }] : [])],
  }) as any;
  const ink = on ? '#ffffff' : c.text2;
  const w = size * 0.78 * floorK;
  const day = on && badge.earnedAt ? new Date(badge.earnedAt) : null;
  const canvas = (size * VIEW) / 100;

  return (
    <View {...pan.panHandlers} accessible accessibilityRole="imagebutton" accessibilityHint="Drag to spin. Tap to turn over."
      accessibilityLabel={`${badge.title} badge${day ? `, earned ${day.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}`}
      style={{ width: size, height: size, ...(Platform.OS === 'web' ? ({ cursor: 'grab', touchAction: 'pan-y', userSelect: 'none' } as any) : null) }}>
      <GLView pointerEvents="none" onContextCreate={onContextCreate}
        style={{ position: 'absolute', left: (size - canvas) / 2, top: (size - canvas) / 2, width: canvas, height: canvas, backgroundColor: 'transparent' }} />
      <Animated.View pointerEvents="none" style={[laid(1), { opacity: showFront }]}>
        {!on && isNext && badge.progress > 0 && (
          <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }}>
            <Path d={hexPath(floorK * 0.88)} fill="none" stroke={set.color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round"
              strokeDasharray={`${Math.max(0.5, badge.progress * HEX_LEN * floorK * 0.88)} ${HEX_LEN * floorK}`} />
          </Svg>
        )}
        <Ionicons name={on ? set.icon : (`${set.icon}-outline` as keyof typeof Ionicons.glyphMap)} size={size * 0.42 * floorK} color={on ? '#fff' : isNext ? c.text2 : c.text3} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[laid(-1), { opacity: showBack }]}>
        <View style={{ alignItems: 'center', width: w * 0.9 }}>
          {day ? (
            <>
              <T color={ink} weight="semibold" numberOfLines={1} style={{ fontSize: w * 0.1, lineHeight: w * 0.14, letterSpacing: w * 0.012, opacity: 0.85 }}>EARNED</T>
              <T color={ink} weight="bold" num numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: w * 0.21, lineHeight: w * 0.26 }}>{day.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</T>
              <T color={ink} weight="semibold" num numberOfLines={1} style={{ fontSize: w * 0.13, lineHeight: w * 0.17, opacity: 0.85 }}>{day.getFullYear()}</T>
            </>
          ) : on ? (
            <T color={ink} weight="bold" numberOfLines={1} style={{ fontSize: w * 0.17, lineHeight: w * 0.22 }}>Earned</T>
          ) : (
            <>
              <T color={ink} weight="bold" num numberOfLines={1} style={{ fontSize: w * 0.24, lineHeight: w * 0.29 }}>{Math.round(badge.progress * 100)}%</T>
              <T color={c.text3} weight="semibold" numberOfLines={1} style={{ fontSize: w * 0.1, lineHeight: w * 0.14, letterSpacing: w * 0.012 }}>SO FAR</T>
            </>
          )}
        </View>
      </Animated.View>
    </View>
  );
}
