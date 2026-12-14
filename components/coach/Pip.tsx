import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Rect } from 'react-native-svg';
import { DEFAULT_PET_APPEARANCE, PET_PALETTES, type PetAppearance } from '@/constants/petAppearance';

export type PipFace = 'happy' | 'calm' | 'eager' | 'thirsty' | 'sleepy' | 'stiff';

const INK = '#2b2a33';
const BLUSH = '#ff8fa6';

/** Pip: one chunky flat shape, no outlines, no shading. Species show in ears, tail and markings. */
export function Pip({ appearance = DEFAULT_PET_APPEARANCE, face = 'calm', size = 120, animate = true, petted = false }: {
  appearance?: PetAppearance; face?: PipFace; size?: number; animate?: boolean; petted?: boolean;
}) {
  const p = PET_PALETTES[appearance.color];
  const bob = useRef(new Animated.Value(0)).current;
  const hop = useRef(new Animated.Value(0)).current;
  const [blink, setBlink] = useState(false);
  const look: PipFace = petted ? 'happy' : face;

  useEffect(() => {
    if (!animate) { bob.setValue(0); return; }
    const slow = look === 'sleepy' || look === 'stiff';
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: slow ? 2200 : 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: slow ? 2200 : 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [animate, look, bob]);
  useEffect(() => {
    if (!animate) return;
    let open: ReturnType<typeof setTimeout>;
    const t = setInterval(() => { setBlink(true); open = setTimeout(() => setBlink(false), 130); }, 4200);
    return () => { clearInterval(t); clearTimeout(open); };
  }, [animate]);
  useEffect(() => {
    if (!petted) return;
    hop.setValue(0);
    Animated.sequence([
      Animated.timing(hop, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(hop, { toValue: 0, duration: 220, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [petted, hop]);

  const closed = blink || look === 'sleepy';
  const worried = look === 'thirsty' || look === 'stiff';
  const eye = (x: number) => look === 'happy'
    ? <Path key={x} d={`M ${x - 5.5} 62 Q ${x} 54.5 ${x + 5.5} 62`} stroke={INK} strokeWidth={3.4} strokeLinecap="round" fill="none" />
    : closed
      ? <Path key={x} d={`M ${x - 5.5} 60 Q ${x} 64 ${x + 5.5} 60`} stroke={INK} strokeWidth={3.4} strokeLinecap="round" fill="none" />
      : <G key={x}><Ellipse cx={x} cy={60} rx={look === 'eager' ? 4.8 : 4.2} ry={look === 'eager' ? 6 : 5.2} fill={INK} /><Circle cx={x + 1.4} cy={57.8} r={1.5} fill="#fff" /></G>;
  const mouth = look === 'happy' ? <Path d="M 53.5 70 Q 60 80 66.5 70 Z" fill={INK} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
    : look === 'eager' ? <Path d="M 55 70 Q 60 78 65 70 Z" fill={INK} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
    : look === 'thirsty' ? <><Path d="M 56 71.5 L 64 71.5" stroke={INK} strokeWidth={2.8} strokeLinecap="round" /><Path d="M 58 72 Q 60 79 62 72 Z" fill={BLUSH} stroke={BLUSH} strokeWidth={1.4} strokeLinejoin="round" /></>
    : look === 'sleepy' ? <Ellipse cx={60} cy={73} rx={2.4} ry={2.8} fill={INK} />
    : look === 'stiff' ? <Path d="M 54 73 Q 57 69.5 60 73 Q 63 76.5 66 73" stroke={INK} strokeWidth={2.8} strokeLinecap="round" fill="none" />
    : <Path d="M 54.5 70.5 Q 57.2 74.5 60 70.5 Q 62.8 74.5 65.5 70.5" stroke={INK} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />;

  const s = appearance.species;
  // Corners are rounded by stroking each flat shape in its own colour; nothing has an outline.
  const soft = (fill: string, w = 5) => ({ fill, stroke: fill, strokeWidth: w, strokeLinejoin: 'round' as const });
  const mirror = (k: number) => (k === -1 ? 'translate(120 0) scale(-1 1)' : undefined);
  return (
    <Animated.View style={{ width: size, height: size, transform: [
      { translateY: Animated.add(bob.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.025] }), hop.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.09] })) },
    ] }}>
      <Svg width={size} height={size} viewBox="0 0 120 120">
        {/* tail */}
        {s === 'cat' && <Path d="M 88 100 Q 112 102 107 76" stroke={p.dark} strokeWidth={9} strokeLinecap="round" fill="none" />}
        {s === 'fox' && <><Path d="M 86 102 Q 116 104 112 72 Q 102 86 88 90 Z" {...soft(p.dark, 4)} /><Path d="M 112 72 Q 115 82 111 89 Q 105 85 106.5 79 Z" {...soft(p.belly, 4)} /></>}
        {s === 'bunny' && <Circle cx={94} cy={99} r={7.5} fill={p.belly} />}

        {/* ears */}
        {s === 'cat' && [1, -1].map(k => (
          <G key={k} transform={mirror(k)}>
            <Path d="M 32 50 L 30 19 L 56 32 Z" {...soft(p.mid)} />
            <Path d="M 36 41 L 35 27 L 47 33 Z" {...soft(p.dark, 3)} />
          </G>
        ))}
        {s === 'fox' && [1, -1].map(k => (
          <G key={k} transform={mirror(k)}>
            <Path d="M 31 50 L 26 13 L 56 32 Z" {...soft(p.mid)} />
            <Path d="M 35 41 L 32 24 L 47 33 Z" {...soft(p.belly, 3)} />
          </G>
        ))}
        {s === 'bunny' && [1, -1].map(k => (
          <G key={k} transform={mirror(k)}>
            <Ellipse cx={45} cy={24} rx={9} ry={20} fill={p.mid} transform="rotate(-9 45 42)" />
            <Ellipse cx={45} cy={25} rx={4} ry={13} fill={BLUSH} opacity={0.8} transform="rotate(-9 45 42)" />
          </G>
        ))}

        {/* feet, then the one body shape */}
        <Ellipse cx={45} cy={107} rx={10.5} ry={6.5} fill={p.dark} />
        <Ellipse cx={75} cy={107} rx={10.5} ry={6.5} fill={p.dark} />
        <Path d="M 60 28 C 82 28 94 46 96 72 C 98 98 86 108 60 108 C 34 108 22 98 24 72 C 26 46 38 28 60 28 Z" fill={p.mid} />
        <Ellipse cx={60} cy={94} rx={18} ry={13} fill={p.belly} />

        {/* markings */}
        {s === 'fox' && <Ellipse cx={60} cy={72} rx={14} ry={9} fill={p.belly} />}
        {s === 'cat' && <Path d="M 53 33.5 L 53.5 39 M 60 32.5 L 60 41 M 67 33.5 L 66.5 39" stroke={p.dark} strokeWidth={3.2} strokeLinecap="round" />}
        <Circle cx={35.5} cy={69} r={4.6} fill={BLUSH} opacity={0.55} />
        <Circle cx={84.5} cy={69} r={4.6} fill={BLUSH} opacity={0.55} />

        {/* face */}
        {eye(46)}{eye(74)}
        {worried && <Path d="M 40.5 51 L 50 48.5 M 79.5 51 L 70 48.5" stroke={INK} strokeWidth={2.6} strokeLinecap="round" />}
        <Path d="M 57.4 65.6 L 62.6 65.6 Q 62.8 67.4 60 69 Q 57.2 67.4 57.4 65.6 Z" {...soft(s === 'bunny' ? '#e8798c' : INK, 1)} />
        {mouth}
        {s === 'bunny' && look === 'calm' && <Rect x={57.7} y={72.6} width={4.6} height={4.4} rx={1.2} fill="#fff" />}

        {/* what it's wearing */}
        {appearance.face === 'glasses' && <><Circle cx={46} cy={60} r={9.5} stroke={INK} strokeWidth={2.4} fill="none" /><Circle cx={74} cy={60} r={9.5} stroke={INK} strokeWidth={2.4} fill="none" /><Path d="M 55.5 59 Q 60 56.5 64.5 59" stroke={INK} strokeWidth={2.4} fill="none" /></>}
        {appearance.face === 'shades' && <><Rect x={35} y={53.5} width={22} height={13} rx={5.5} fill={INK} /><Rect x={63} y={53.5} width={22} height={13} rx={5.5} fill={INK} /><Line x1={57} y1={58} x2={63} y2={58} stroke={INK} strokeWidth={2.4} /></>}
        {appearance.neck === 'bowtie' && <><Path d="M 60 85 L 49 79.5 L 49 90.5 Z M 60 85 L 71 79.5 L 71 90.5 Z" {...soft('#e5484d', 3)} /><Circle cx={60} cy={85} r={3.4} fill="#b4262c" /></>}
        {appearance.neck === 'medal' && <><Path d="M 48 79 L 60 91 L 72 79" stroke="#3b82f6" strokeWidth={3.6} strokeLinejoin="round" strokeLinecap="round" fill="none" /><Circle cx={60} cy={94} r={6.5} fill="#f2b705" /><Circle cx={60} cy={94} r={2.6} fill="#c99400" /></>}
        {appearance.hat === 'cap' && <><Path d="M 39 38 Q 40 17 60 17 Q 80 17 81 38 Z" {...soft('#2f6fed', 3)} /><Path d="M 78 33.5 Q 97 32 99 39.5 L 78 39.5 Z" {...soft('#1f4fb5', 3)} /></>}
        {appearance.hat === 'beanie' && <><Circle cx={60} cy={12} r={5.5} fill="#f6a5a8" /><Path d="M 38 36 Q 39 13 60 13 Q 81 13 82 36 Z" {...soft('#e5484d', 3)} /><Rect x={34} y={32} width={52} height={9} rx={4.5} fill="#f6a5a8" /></>}
        {appearance.hat === 'crown' && <><Path d="M 43 38 L 43 20 L 51.5 28 L 60 16 L 68.5 28 L 77 20 L 77 38 Z" {...soft('#f2b705', 3)} /><Circle cx={60} cy={32} r={2.6} fill="#e5484d" /></>}
      </Svg>
    </Animated.View>
  );
}
