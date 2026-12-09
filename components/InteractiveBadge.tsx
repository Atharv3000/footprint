import React, { useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Easing,
  PanResponder,
  Platform,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { BadgeDefinition, TIER_METALLIC } from '@/constants/badgesEngine';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Stop } from 'react-native-svg';

type TierKey = 'gold' | 'silver' | 'bronze' | null;

// Metal for each tier: highlight, body and shadow of the face, and the darker "engraved" colour for the icon.
const METAL = {
  gold: { light: '#fff1b8', mid: '#f5b82e', dark: '#b7700a', ink: '#6b3d02' },
  silver: { light: '#ffffff', mid: '#c9d3df', dark: '#7d8b9c', ink: '#2f3b4a' },
  bronze: { light: '#ffd3a8', mid: '#d98a43', dark: '#8a4515', ink: '#4a1f05' },
};

/**
 * A badge medallion: a metal face with a light rim (bevel), a recessed centre and the icon set into it.
 * Unearned badges are the same shape in a soft neutral, so the grid reads as one set.
 */
function metalFor(tier: TierKey, isDark: boolean) {
  if (tier) return METAL[tier];
  return isDark
    ? { light: '#4a4a52', mid: '#2e2e34', dark: '#1d1d21', ink: '#8b8b95' }
    : { light: '#ffffff', mid: '#eceef1', dark: '#c9cdd4', ink: '#9ca3af' };
}

function Medallion({ tier, icon, size, isDark, flat }: { tier: TierKey; icon: string; size: number; isDark: boolean; flat?: boolean }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, '');
  const m = metalFor(tier, isDark);
  // A coin seen slightly from above: its edge shows as a darker sliver under the face, the face has one
  // raised rim around a flat field, and the symbol is struck into the field. No outline rings.
  const r = size / 2;
  // coin thickness showing below the face (none when the coin is drawn in 3D, which has a real edge)
  const t = flat ? 0 : Math.max(1.5, size * 0.035);
  const faceR = r - t / 2 - 0.5;
  const faceCy = r - t / 2;
  const fieldR = faceR * 0.8;
  const iconSize = Math.round(size * 0.38);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill as any}>
        <Defs>
          <LinearGradient id={`f${uid}`} x1="0.15" y1="0" x2="0.85" y2="1">
            <Stop offset="0" stopColor={m.light} />
            <Stop offset="0.5" stopColor={m.mid} />
            <Stop offset="1" stopColor={m.dark} />
          </LinearGradient>
          <LinearGradient id={`c${uid}`} x1="0.15" y1="0" x2="0.85" y2="1">
            <Stop offset="0" stopColor={m.mid} />
            <Stop offset="1" stopColor={m.light} />
          </LinearGradient>
        </Defs>
        {/* edge (thickness) */}
        {t > 0 && <Circle cx={r} cy={faceCy + t} r={faceR} fill={m.dark} />}
        {/* rim */}
        <Circle cx={r} cy={faceCy} r={faceR} fill={`url(#f${uid})`} />
        {/* flat field inside the rim */}
        <Circle cx={r} cy={faceCy} r={fieldR} fill={`url(#c${uid})`} />
        {/* soft sheen across the upper face */}
        <Ellipse cx={r * 0.82} cy={faceCy * 0.62} rx={faceR * 0.5} ry={faceR * 0.22} fill="#ffffff" fillOpacity={tier ? 0.22 : isDark ? 0.04 : 0.45} transform={`rotate(-24 ${r * 0.82} ${faceCy * 0.62})`} />
      </Svg>
      {/* struck symbol: a light lip under a darker stamp reads as pressed into the metal */}
      {!!icon && (
        <>
          <View style={{ position: 'absolute', top: faceCy - iconSize / 2 + 0.8, left: r - iconSize / 2 + 0.5, opacity: tier ? 0.55 : isDark ? 0.08 : 0.7 }}>
            <Ionicons name={icon as any} size={iconSize} color="#ffffff" />
          </View>
          <View style={{ position: 'absolute', top: faceCy - iconSize / 2, left: r - iconSize / 2 }}>
            <Ionicons name={icon as any} size={iconSize} color={m.ink} />
          </View>
        </>
      )}
    </View>
  );
}

const AnimatedArc = Animated.createAnimatedComponent(Circle);
const useNativeAnim = Platform.OS !== 'web';

/**
 * Progress ring in metal rather than glass: a brushed-steel track, with the arc in the metal of the tier
 * being worked toward (bronze, then silver, then gold), shaded across like polished metal.
 */
function MetalRing({ size, stroke, percent, tier, isDark, children }: {
  size: number; stroke: number; percent: number; tier: TierKey; isDark: boolean; children?: React.ReactNode;
}) {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, '');
  const toward: Exclude<TierKey, null> = tier === null ? 'bronze' : tier === 'bronze' ? 'silver' : 'gold';
  const arc = METAL[tier === 'gold' ? 'gold' : toward];
  const steel = isDark
    ? { light: '#6b6b74', mid: '#3a3a41', dark: '#232328' }
    : { light: '#f4f4f6', mid: '#cfd2d8', dark: '#9aa0aa' };
  const clamped = Math.min(100, Math.max(0, percent));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, { toValue: clamped, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [clamped, anim]);
  const offset = anim.interpolate({ inputRange: [0, 100], outputRange: [c, 0], extrapolate: 'clamp' });
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill as any}>
        <Defs>
          <LinearGradient id={`t${uid}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={steel.light} />
            <Stop offset="0.5" stopColor={steel.mid} />
            <Stop offset="0.72" stopColor={steel.light} />
            <Stop offset="1" stopColor={steel.dark} />
          </LinearGradient>
          <LinearGradient id={`a${uid}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={arc.light} />
            <Stop offset="0.45" stopColor={arc.mid} />
            <Stop offset="0.7" stopColor={arc.light} />
            <Stop offset="1" stopColor={arc.dark} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={`url(#t${uid})`} strokeWidth={stroke} fill="none" />
        {clamped > 0 && (
          <AnimatedArc
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={`url(#a${uid})`}
            strokeWidth={stroke}
            strokeDasharray={c}
            strokeDashoffset={offset}
            fill="none"
            transform={`rotate(-90, ${size / 2}, ${size / 2})`}
          />
        )}
      </Svg>
      {children}
    </View>
  );
}

interface InteractiveBadgeProps {
  badge: BadgeDefinition;
  isDark?: boolean;
  onPress: () => void;
}

export const InteractiveBadge: React.FC<InteractiveBadgeProps> = ({
  badge,
  isDark = true,
  onPress,
}) => {
  const scale = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    Animated.spring(scale, {
      toValue: 0.94,
      friction: 6,
      tension: 140,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scale, {
      toValue: 1,
      friction: 6,
      tension: 100,
      useNativeDriver: true,
    }).start();
  };

  const tierInfo = badge.currentTier
    ? TIER_METALLIC[badge.currentTier]
    : TIER_METALLIC.unearned;

  const isGold = badge.currentTier === 'gold';
  const isSilver = badge.currentTier === 'silver';
  const isBronze = badge.currentTier === 'bronze';

  const badgeFaceBg = isGold
    ? (isDark ? '#261805' : '#fef3c7')
    : isSilver
    ? (isDark ? '#181e29' : '#f1f5f9')
    : isBronze
    ? (isDark ? '#231205' : '#ffedd5')
    : (isDark ? '#18181b' : '#f4f4f5');

  const badgeBorderColor = isGold
    ? '#f59e0b'
    : isSilver
    ? '#94a3b8'
    : isBronze
    ? '#d97706'
    : isDark ? '#27272a' : '#e4e4e7';

  return (
    <View style={styles.coinColWrapper}>
      <TouchableOpacity
        activeOpacity={0.82}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={() => {
          Haptics.selectionAsync().catch(() => {});
          onPress();
        }}
      >
        <Animated.View
          style={[
            styles.coinAnchor,
            {
              transform: [{ scale }],
            },
          ]}
        >
          {/* Subtle Ambient Glow for Earned Tiers */}
          {badge.currentTier && (
            <View
              style={[
                styles.coinRadiantGlow,
                {
                  backgroundColor: tierInfo.glow,
                  opacity: isDark ? 0.22 : 0.16,
                },
              ]}
            />
          )}

          {/* Outer Circular Progress Ring around the symbol */}
          <MetalRing size={74} stroke={4} percent={badge.progressPercent} tier={badge.currentTier as TierKey} isDark={isDark}>
            <Medallion tier={badge.currentTier as TierKey} icon={badge.icon} size={60} isDark={isDark} />
          </MetalRing>
        </Animated.View>
      </TouchableOpacity>

      {/* Label info below the badge */}
      <View style={styles.coinLabelBlock}>
        <Text style={[styles.badgeCoinTitle, { color: isDark ? '#ffffff' : '#09090b' }]} numberOfLines={1}>
          {badge.title}
        </Text>

        <Text style={[styles.coinProgressHint, { color: badge.currentTier === 'gold' ? tierInfo.base : (isDark ? '#a1a1aa' : '#71717a') }]}>
          {badge.currentTier === 'gold' ? '100% · Completed' : `${badge.progressPercent}%`}
        </Text>
      </View>
    </View>
  );
};

// ══════════════════════════════════════════════════════════════════════════
// 3D SPINNABLE COIN (detail view): tap to flip, drag to spin; the back shows when it was earned
// ══════════════════════════════════════════════════════════════════════════
interface SpinnableCoinHeroProps {
  badge: BadgeDefinition;
  userName?: string;
  isDark?: boolean;
}

const HERO_COIN = 100;
const HERO_THICKNESS = 9; // how thick the coin is, in px, seen side-on
const HERO_EDGE_LAYERS = 14; // discs stacked through the thickness, which together make the edge
const SIN_IN = Array.from({ length: 25 }, (_, i) => i * 15);
const SIN_OUT = SIN_IN.map((deg) => Math.sin((deg * Math.PI) / 180));

// 1,500 -> 1.5k, 1,000,000 -> 1M: short enough to fit across the coin
function compact(n: number) {
  const v = Math.round(n);
  if (v >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${+(v / 1e3).toFixed(1)}k`;
  return String(v);
}

function formatEarned(iso?: string) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** The back of the coin: the same metal, with when it was earned (or how far along it is) struck into it. */
function CoinBack({ badge, size, isDark }: { badge: BadgeDefinition; size: number; isDark: boolean }) {
  const m = metalFor(badge.currentTier as TierKey, isDark);
  const earned = formatEarned(badge.earnedDate);
  const label = badge.currentTier ? TIER_METALLIC[badge.currentTier].label : 'IN PROGRESS';
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Medallion tier={badge.currentTier as TierKey} icon="" size={size} isDark={isDark} flat />
      <View style={StyleSheet.absoluteFill as any} pointerEvents="none">
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: size * 0.16 }}>
          {badge.currentTier ? (
            <>
              <Text style={[styles.coinBackEyebrow, { color: m.ink }]}>EARNED</Text>
              <Text style={[styles.coinBackMain, { color: m.ink }]} numberOfLines={1} adjustsFontSizeToFit>
                {earned ?? 'Earned'}
              </Text>
              <Text style={[styles.coinBackEyebrow, { color: m.ink, marginTop: 3, opacity: 0.75 }]}>{label}</Text>
            </>
          ) : (
            <>
              <Text style={[styles.coinBackEyebrow, { color: m.ink }]}>NOT EARNED YET</Text>
              <Text style={[styles.coinBackMain, { color: m.ink }]}>{badge.progressPercent}%</Text>
              <Text style={[styles.coinBackEyebrow, { color: m.ink, marginTop: 3, opacity: 0.75, letterSpacing: 0.3 }]} numberOfLines={1}>
                {compact(badge.currentValue)} / {compact(badge.nextTierTarget)} {badge.unit}
              </Text>
            </>
          )}
        </View>
      </View>
    </View>
  );
}

export const SpinnableCoinHero: React.FC<SpinnableCoinHeroProps> = ({ badge, isDark = true }) => {
  const tierInfo = badge.currentTier ? TIER_METALLIC[badge.currentTier] : TIER_METALLIC.unearned;
  const m = metalFor(badge.currentTier as TierKey, isDark);

  // the coin's turn in degrees (unbounded; it can spin round several times)
  const angle = useRef(new Animated.Value(0)).current;
  const current = useRef(0);
  useEffect(() => {
    const id = angle.addListener(({ value }) => {
      current.current = value;
    });
    // spins in once when the detail opens
    Animated.timing(angle, { toValue: 360, duration: 1200, easing: Easing.out(Easing.cubic), useNativeDriver: useNativeAnim }).start();
    return () => angle.removeListener(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const settleTo = (target: number, velocity = 0) => {
    Animated.spring(angle, { toValue: target, velocity, friction: 7, tension: 28, useNativeDriver: useNativeAnim }).start(({ finished }) => {
      if (finished) Haptics.selectionAsync().catch(() => {});
    });
  };

  const start = useRef(0);
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 3,
      onPanResponderGrant: () => {
        angle.stopAnimation((v) => {
          start.current = v;
        });
      },
      onPanResponderMove: (_, g) => {
        angle.setValue(start.current + g.dx * 1.3);
      },
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) < 4 && Math.abs(g.dy) < 4) {
          // tap: flip over to the other face with a full turn on the way
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          const face = Math.round(current.current / 180) * 180;
          Animated.timing(angle, { toValue: face + 540, duration: 1100, easing: Easing.out(Easing.cubic), useNativeDriver: useNativeAnim }).start(({ finished }) => {
            if (finished) Haptics.selectionAsync().catch(() => {});
          });
          return;
        }
        // drag: carries on with the flick, then comes to rest on a face
        const projected = current.current + g.vx * 260;
        settleTo(Math.round(projected / 180) * 180, g.vx * 30);
      },
    }),
  ).current;

  const mod = Animated.modulo(angle, 360);
  const rotateY = mod.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'] });
  const backRotateY = mod.interpolate({ inputRange: [0, 360], outputRange: ['180deg', '540deg'] });
  const sin = mod.interpolate({ inputRange: SIN_IN, outputRange: SIN_OUT });
  const layer = (z: number) => ({ transform: [{ perspective: 900 }, { translateX: Animated.multiply(sin, z) }, { rotateY }] });

  const edges = [];
  for (let k = 0; k < HERO_EDGE_LAYERS; k++) {
    const z = -HERO_THICKNESS / 2 + (HERO_THICKNESS * k) / (HERO_EDGE_LAYERS - 1);
    // lighter through the middle of the edge, darker at the corners: reads as a rounded metal rim
    const mid = 1 - Math.abs(k / (HERO_EDGE_LAYERS - 1) - 0.5) * 2;
    edges.push(
      <Animated.View
        key={k}
        style={[styles.heroCoinLayer, { backgroundColor: mid > 0.55 ? m.mid : m.dark }, layer(z)]}
      />,
    );
  }

  return (
    <View style={styles.heroWrapper}>
      <View style={styles.heroCoinContainer}>
        {badge.currentTier && (
          <View style={[styles.heroCoinRadiantGlow, { backgroundColor: tierInfo.glow, opacity: isDark ? 0.24 : 0.18 }]} />
        )}
        <MetalRing size={124} stroke={6} percent={badge.progressPercent} tier={badge.currentTier as TierKey} isDark={isDark}>
          <View style={styles.heroCoinStage} {...pan.panHandlers} accessibilityRole="button" accessibilityLabel="Coin. Tap to flip it over.">
            {edges}
            <Animated.View
              style={[
                styles.heroCoinFaceLayer,
                { backfaceVisibility: 'hidden', transform: [{ perspective: 900 }, { translateX: Animated.multiply(sin, -HERO_THICKNESS / 2) }, { rotateY: backRotateY }] },
              ]}
            >
              <CoinBack badge={badge} size={HERO_COIN} isDark={isDark} />
            </Animated.View>
            <Animated.View style={[styles.heroCoinFaceLayer, { backfaceVisibility: 'hidden' }, layer(HERO_THICKNESS / 2)]}>
              <Medallion tier={badge.currentTier as TierKey} icon={badge.icon} size={HERO_COIN} isDark={isDark} flat />
            </Animated.View>
          </View>
        </MetalRing>
      </View>
      <Text style={[styles.heroHint, { color: isDark ? '#71717a' : '#a1a1aa' }]}>Tap or spin the coin</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  coinColWrapper: {
    width: '31.5%',
    alignItems: 'center',
    marginBottom: 20,
    paddingVertical: 2,
  },
  coinAnchor: {
    width: 86,
    height: 86,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  coinRadiantGlow: {
    position: 'absolute',
    width: 76,
    height: 76,
    borderRadius: 38,
    filter: Platform.OS === 'web' ? 'blur(12px)' : undefined,
  },
  coinEdgeDepth: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 2,
    top: 5,
    opacity: 0.7,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 4,
  },
  coinEdgeDepthLayer2: {
    position: 'absolute',
    width: 82,
    height: 82,
    borderRadius: 41,
    borderWidth: 1.5,
    top: 3,
    opacity: 0.6,
  },
  coinEdgeDepthLayer3: {
    position: 'absolute',
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 1,
    top: 1,
    opacity: 0.45,
  },
  coinFaceCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  iconCoreCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 3,
  },
  iconCoreHighlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 21,
    borderTopLeftRadius: 21,
    borderTopRightRadius: 21,
    opacity: 0.6,
  },
  coinLabelBlock: {
    alignItems: 'center',
    marginTop: 6,
    width: '100%',
    paddingHorizontal: 2,
  },
  badgeCoinTitle: {
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  coinProgressHint: {
    fontSize: 10,
    fontWeight: '700',
    marginTop: 2,
    letterSpacing: -0.1,
  },

  /* ── Hero Showcase Badge In Detail Modal ── */
  heroWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  heroCoinStage: {
    width: HERO_COIN,
    height: HERO_COIN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCoinLayer: {
    position: 'absolute',
    width: HERO_COIN - 2,
    height: HERO_COIN - 2,
    borderRadius: (HERO_COIN - 2) / 2,
  },
  heroCoinFaceLayer: {
    position: 'absolute',
    width: HERO_COIN,
    height: HERO_COIN,
  },
  heroHint: { fontSize: 11.5, fontWeight: '500', marginTop: 8 },
  coinBackEyebrow: { fontSize: 8.5, fontWeight: '800', letterSpacing: 1.4, textAlign: 'center' },
  coinBackMain: { fontSize: 15, fontWeight: '800', letterSpacing: -0.3, marginTop: 2, textAlign: 'center' },
  heroCoinContainer: {
    width: 130,
    height: 130,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  heroCoinRadiantGlow: {
    position: 'absolute',
    width: 100,
    height: 100,
    borderRadius: 50,
  },
  heroCoinFace: {
    width: 102,
    height: 102,
    borderRadius: 51,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  heroCoinCore: {
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
