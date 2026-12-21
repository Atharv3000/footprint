import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Polygon, RadialGradient, Stop } from 'react-native-svg';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { bestStreak } from '@/constants/coach/milestones';
import { localDate } from '@/constants/coach/store';
import { syncMyBadgeDates } from '@/constants/socialEngine';
import { haptic, T, useCoachColors } from './ui';

export interface Badge {
  id: string;
  set: string;
  /** The number to reach, e.g. 25 for "25 walks". */
  target: number;
  label: string;
  title: string;
  earned: boolean;
  progress: number;
  earnedAt?: string;
  /** Rung on its ladder, 0 = first, and how many rungs the ladder has. */
  tier: number;
  of: number;
}

export interface BadgeSet {
  key: string;
  title: string;
  /** One word for tight spaces. */
  short: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  unit: (n: number) => string;
  value: number;
  badges: Badge[];
  level: number;
  next?: Badge;
}

/** Users whose badge dates this run of the app has already shared. */
const shared = new Set<string>();
const EARNED_KEY = (uid: string) => `@footprint_coach_badges_earned_${uid}`;

export const shortNum = (n: number) => (n >= 1000000 ? `${n / 1000000}M` : n >= 1000 ? `${n / 1000}k` : String(n));

/** The totals badges are worked out from. A set whose total is missing (a friend's streak) is left out. */
export interface BadgeTotals { walks?: number; steps?: number; distanceM?: number; strength?: number; streak?: number }

/** The badge ladders for a set of totals: yours, or a friend's from what their app shares. */
export function badgeSets(v: BadgeTotals, us: boolean, dates: Record<string, string> = {}): BadgeSet[] {
  const du = us ? 'mi' : 'km';
  const defs: (Omit<BadgeSet, 'badges' | 'level' | 'next' | 'value'> & { value?: number; steps: number[] })[] = [
    { key: 'walks', title: 'Walks', short: 'Walks', icon: 'walk', color: '#65a30d', unit: n => (n === 1 ? 'First walk' : `${n} walks`), value: v.walks, steps: [1, 5, 10, 25, 50, 100] },
    { key: 'streak', title: 'Days in a row', short: 'Streak', icon: 'flame', color: '#f97316', unit: n => `${n} days in a row`, value: v.streak, steps: [3, 7, 14, 30, 60, 100] },
    { key: 'steps', title: 'Steps walked', short: 'Steps', icon: 'footsteps', color: '#0ea5e9', unit: n => `${shortNum(n)} steps`, value: v.steps, steps: [10000, 50000, 100000, 250000, 500000, 1000000] },
    { key: 'strength', title: 'Strength', short: 'Strength', icon: 'barbell', color: '#8b5cf6', unit: n => (n === 1 ? 'First session' : `${n} sessions`), value: v.strength, steps: [1, 5, 10, 25, 50, 100] },
    { key: 'distance', title: 'Distance', short: 'Distance', icon: 'navigate', color: '#e11d48', unit: n => `${n} ${du}`, value: v.distanceM == null ? undefined : v.distanceM / (us ? 1609.34 : 1000), steps: us ? [3, 15, 30, 60, 150, 300] : [5, 25, 50, 100, 250, 500] },
  ];
  return defs.filter(d => d.value != null).map(d => {
    const value = d.value as number;
    const badges: Badge[] = d.steps.map((n, tier) => {
      const id = `${d.key}-${n}`;
      const earned = value >= n;
      return {
        id, set: d.key, target: n, label: shortNum(n), title: d.unit(n), earned, tier, of: d.steps.length,
        progress: Math.min(1, value / n), earnedAt: earned ? dates[id] : undefined,
      };
    });
    const { steps: _s, ...rest } = d;
    return { ...rest, value, badges, level: badges.filter(b => b.earned).length, next: badges.find(b => !b.earned) };
  });
}

/**
 * Badges from what the app has recorded: walks, steps from those walks, the best run of kept days,
 * strength sessions and distance. Each set is a ladder; the date a rung was first seen earned on this
 * phone is kept so it can be shown later.
 */
export function useBadges(): { sets: BadgeSet[]; earned: number; total: number; recent: Badge[] } {
  const { user, profile } = useAuth();
  const { settings, history, today } = useCoach();
  const [dates, setDates] = useState<Record<string, string>>({});
  const us = profile.unitSystem === 'us_customary';

  const sets = useMemo<BadgeSet[]>(() => {
    const walks = history.walks.filter(w => w.activityType !== 'cycle');
    return badgeSets({
      walks: walks.length,
      steps: walks.reduce((s, w) => s + (w.steps || 0), 0),
      distanceM: history.walks.reduce((s, w) => s + w.distanceMeters, 0),
      strength: Object.values(history.records).filter(r => r.done?.strength).length,
      streak: settings ? bestStreak(settings, history, today ?? localDate()) : 0,
    }, us, dates);
  }, [history, settings, today, us, dates]);

  // the first time a badge shows as earned on this phone, keep today's date for it
  const earnedIds = sets.flatMap(s => s.badges.filter(b => b.earned).map(b => b.id)).join(',');
  useEffect(() => {
    if (!user) return;
    (async () => {
      let saved: Record<string, string> = {};
      try { saved = JSON.parse((await AsyncStorage.getItem(EARNED_KEY(user.id))) || '{}'); } catch { saved = {}; }
      const now = new Date().toISOString();
      let changed = false;
      for (const id of earnedIds ? earnedIds.split(',') : []) if (!saved[id]) { saved[id] = now; changed = true; }
      if (changed) AsyncStorage.setItem(EARNED_KEY(user.id), JSON.stringify(saved)).catch(() => {});
      setDates(saved);
      if ((changed || !shared.has(user.id)) && Object.keys(saved).length) { shared.add(user.id); syncMyBadgeDates(user.id, saved); }
    })();
  }, [user, earnedIds]);

  const all = sets.flatMap(s => s.badges);
  const recent = all.filter(b => b.earned).sort((a, b) => (b.earnedAt ?? '').localeCompare(a.earnedAt ?? '') || b.progress - a.progress);
  return { sets, earned: all.filter(b => b.earned).length, total: all.length, recent };
}

export const HEX = [[50, 5], [89, 27.5], [89, 72.5], [50, 95], [11, 72.5], [11, 27.5]];
export const HEX_LEN = HEX.reduce((s, p, i) => { const q = HEX[(i + 1) % HEX.length]; return s + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
const scaled = (k: number) => HEX.map(([x, y]) => [50 + (x - 50) * k, 50 + (y - 50) * k]);
const hexPoints = (k: number) => scaled(k).map(p => p.map(v => v.toFixed(2)).join(',')).join(' ');
/** The outline as a path that starts at the top point, so a dash can show progress clockwise. */
export const hexPath = (k: number) => `M${scaled(k).map(p => p.map(v => v.toFixed(2)).join(' ')).join(' L')} Z`;

/**
 * The sloping sides of the face, which is pressed into the badge: six strips between the outline and
 * a smaller copy of it. The light comes from the top left, so the far slopes catch it and the near
 * ones are in shade. Each is [points, colour, strength].
 */
const BEVEL_LIGHT: [string, number][] = [['#000000', 0.16], ['#ffffff', 0.08], ['#ffffff', 0.26], ['#ffffff', 0.16], ['#000000', 0.1], ['#000000', 0.26]];
function bevel(k: number, inner = 0.8): [string, string, number][] {
  const out = scaled(k), ins = scaled(k * inner);
  return out.map((p, i) => {
    const j = (i + 1) % out.length;
    return [[p, out[j], ins[j], ins[i]].map(q => q.map(v => v.toFixed(2)).join(',')).join(' '), BEVEL_LIGHT[i][0], BEVEL_LIGHT[i][1]];
  });
}

/** How big the hexagon and its coloured face are drawn for a rank, as a share of the badge. */
export function medalShape(rank: number): { metal: readonly [string, string] | null; k: number; face: number } {
  const metal = rank >= 3 ? METAL.gold : rank === 2 ? METAL.silver : rank === 1 ? METAL.bronze : null;
  // the hexagon shrinks a little to leave room for the rays on the top rungs
  const k = rank >= 3 ? 0.8 : rank === 2 ? 0.86 : 1;
  return { metal, k, face: metal ? k * 0.84 : k };
}

/** A star with n points, for the burst behind the higher badges. */
function burstPts(n: number, rOut: number, rIn: number, rot = 0): number[][] {
  const pts: number[][] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n - Math.PI / 2;
    const r = i % 2 ? rIn : rOut;
    pts.push([50 + Math.cos(a) * r, 50 + Math.sin(a) * r]);
  }
  return pts;
}
const asPoints = (pts: number[][]) => pts.map(q => q.map(v => v.toFixed(2)).join(',')).join(' ');
const burst = (n: number, rOut: number, rIn: number, rot = 0) => asPoints(burstPts(n, rOut, rIn, rot));
/** The rays behind a rank's hexagon, if it has any. */
export const raysFor = (rank: number): number[][] | null => (rank >= 3 ? burstPts(12, rank >= 4 ? 50 : 47, 36) : rank === 2 ? burstPts(6, 49, 34, Math.PI / 6) : null);
/** A small four-pointed sparkle centred at (x, y). */
const sparkle = (x: number, y: number, r: number) =>
  `M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z`;

/** Rim metals, from the first rungs up: bronze, silver, gold. */
const METAL = {
  bronze: ['#f3c29b', '#a7643a'],
  silver: ['#eef1f4', '#9ba7b4'],
  gold: ['#f6dc8a', '#cf9a1c'],
} as const;

function tint(hex: string, t: number, to = '#ffffff'): string {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map(i => Math.round(ch(hex, i) + (ch(to, i) - ch(hex, i)) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** 0 for the first rung of a ladder up to 4 for the last, so ladders of any length share the same looks. */
export function badgeRank(b: Pick<Badge, 'tier' | 'of'>): number {
  return b.of <= 1 ? 0 : Math.round((b.tier / (b.of - 1)) * 4);
}

/**
 * One badge, drawn as a hexagon in its set's colour. Higher rungs get more: a bronze, silver then gold
 * rim, then rays behind, then a full gold burst with a cut-gem face and sparkles for the last one.
 * Badges not earned yet keep their shape in grey, so you can see what's coming; the next one's edge
 * fills in as you get closer. `back` draws the plain reverse side, with `children` on it in place of
 * the icon.
 */
export function Medal({ set, badge, size = 56, isNext, back, children }: {
  set: Pick<BadgeSet, 'icon' | 'color'>; badge: Badge; size?: number; isNext?: boolean; back?: boolean; children?: React.ReactNode;
}) {
  const c = useCoachColors();
  const gid = `m${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const rank = badgeRank(badge);
  const on = badge.earned;
  const { metal, k, face } = medalShape(rank);
  const icon = size * 0.36 * face * (metal ? 1.1 : 1);
  const outline = `${set.icon}-outline` as keyof typeof Ionicons.glyphMap;
  const ghost = c.isDark ? '#3a4032' : '#dfe3d8';
  const nextRim = tint(set.color, c.isDark ? 0.75 : 0.82, c.isDark ? '#000000' : '#ffffff');

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', opacity: !on && !isNext ? 0.55 : 1 }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id={`${gid}f`} x1="0" y1="0" x2="0.4" y2="1">
            <Stop offset="0" stopColor={tint(set.color, rank >= 4 ? 0.4 : 0.28)} />
            <Stop offset="1" stopColor={tint(set.color, rank >= 4 ? 0.35 : 0.22, '#000000')} />
          </LinearGradient>
          {metal && (
            <LinearGradient id={`${gid}m`} x1="0.1" y1="0" x2="0.7" y2="1">
              <Stop offset="0" stopColor={metal[0]} />
              <Stop offset="0.55" stopColor={metal[1]} />
              <Stop offset="1" stopColor={tint(metal[1], 0.25, '#000000')} />
            </LinearGradient>
          )}
          {rank >= 4 && (
            <RadialGradient id={`${gid}g`} cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse">
              <Stop offset="0.55" stopColor={METAL.gold[0]} stopOpacity={0.28} />
              <Stop offset="1" stopColor={METAL.gold[0]} stopOpacity={0} />
            </RadialGradient>
          )}
        </Defs>

        {/* glow and rays behind */}
        {on && rank >= 4 && <Circle cx={50} cy={50} r={50} fill={`url(#${gid}g)`} />}
        {rank === 2 && <Polygon points={burst(6, 49, 34, Math.PI / 6)} fill={on ? `url(#${gid}m)` : ghost} />}
        {rank >= 3 && <Polygon points={burst(12, rank >= 4 ? 50 : 47, 36)} fill={on ? `url(#${gid}m)` : ghost} />}

        {on ? (
          <>
            {metal && <Polygon points={hexPoints(k)} fill={`url(#${gid}m)`} stroke={`url(#${gid}m)`} strokeWidth={6} strokeLinejoin="round" />}
            <Polygon points={hexPoints(face)} fill={`url(#${gid}f)`} stroke={metal ? undefined : `url(#${gid}f)`} strokeWidth={metal ? 0 : 8} strokeLinejoin="round" />
            {rank >= 4 && !back ? (
              // cut-gem face: lines from the centre to each corner, the top facets lit
              <>
                {scaled(face).map(([x, y], i) => (
                  <Line key={i} x1={50 + (x - 50) * 0.55} y1={50 + (y - 50) * 0.55} x2={x} y2={y} stroke="#ffffff" strokeOpacity={0.16} strokeWidth={1.4} />
                ))}
                <Polygon points={hexPoints(face * 0.55)} fill="none" stroke="#ffffff" strokeOpacity={0.16} strokeWidth={1.4} strokeLinejoin="round" />
                <Polygon points={`50,50 ${scaled(face).slice(5).concat(scaled(face).slice(0, 2)).map(p => p.join(',')).join(' ')}`} fill="#ffffff" fillOpacity={0.07} />
              </>
            ) : (
              // the slopes down into the face
              bevel(face).map(([pts, tone, a], i) => <Polygon key={i} points={pts} fill={tone} fillOpacity={a} />)
            )}
            {rank >= 3 && !back && <Path d={sparkle(80, 17, rank >= 4 ? 6 : 5)} fill="#ffffff" fillOpacity={0.7} />}
          </>
        ) : (
          <>
            {metal && <Polygon points={hexPoints(k)} fill={ghost} stroke={ghost} strokeWidth={6} strokeLinejoin="round" />}
            <Polygon points={hexPoints(face)} fill={c.fill} stroke={isNext && !metal ? nextRim : metal ? undefined : c.fill} strokeWidth={metal ? 0 : 8} strokeLinejoin="round" />
            {isNext && metal && <Path d={hexPath(k)} fill="none" stroke={nextRim} strokeWidth={6} strokeLinejoin="round" />}
            {isNext && badge.progress > 0 && (
              <Path d={hexPath(k)} fill="none" stroke={set.color} strokeWidth={metal ? 6 : 8} strokeLinejoin="round" strokeLinecap="round"
                strokeDasharray={`${Math.max(0.5, badge.progress * HEX_LEN * k)} ${HEX_LEN * k}`} />
            )}
          </>
        )}
      </Svg>
      {back ? children : <Ionicons name={on ? set.icon : outline} size={icon} color={on ? '#fff' : isNext ? c.text2 : c.text3} />}
    </View>
  );
}

/** A flat outline's corners in points from the badge's centre, for a badge `size` across. */
const fromCentre = (pts: number[][], size: number) => pts.map(([x, y]) => [((x - 50) * size) / 100, ((y - 50) * size) / 100]);

/**
 * The walls round an outline: one real rectangle per side, standing at right angles to the badge and
 * turning with it. `z` is where the wall's middle sits along the badge's depth (towards you is
 * positive) and `depth` how deep it is. Each wall is lit by which way it faces.
 */
function Walls({ outline, size, depth, z, spin, color, id }: { outline: number[][]; size: number; depth: number; z: number; spin: Animated.AnimatedInterpolation<string>; color: string; id: string }) {
  return (
    <>
      {outline.map((p, i) => {
        const q = outline[(i + 1) % outline.length];
        const dx = q[0] - p[0], dy = q[1] - p[1];
        const len = Math.hypot(dx, dy);
        // the outline runs clockwise, so this points outwards; the light comes from the top left
        const lit = (dy / len) * -0.6 + (-dx / len) * -0.8;
        return (
          <Animated.View key={`${id}${i}`} pointerEvents="none" style={{
            position: 'absolute', left: size / 2 - len / 2 - 0.4, width: len + 0.8, top: size / 2 - depth / 2 - 0.3, height: depth + 0.6,
            backgroundColor: lit > 0 ? tint(color, lit * 0.32) : tint(color, -lit * 0.38, '#000000'),
            transform: [{ perspective: size * 5 }, { rotateY: spin }, { translateX: (p[0] + q[0]) / 2 }, { translateY: (p[1] + q[1]) / 2 },
              { rotateZ: `${Math.atan2(dy, dx)}rad` }, { rotateX: '90deg' }, { translateY: z }] as any,
          }} />
        );
      })}
    </>
  );
}

const hexOutline = (k: number) => `M${scaled(k).map(q => q.map(v => v.toFixed(2)).join(' ')).join(' L')} Z`;
const outlineOf = (pts: number[][]) => `M${pts.map(q => q.map(v => v.toFixed(2)).join(' ')).join(' L')} Z`;

/** One side of the spinning badge's plate: the rays and the rim hexagon, with a hexagonal hole where the face is pressed in. */
function Plate({ rank, size, k, hole, on, metal, color }: { rank: number; size: number; k: number; hole: number; on: boolean; metal: readonly [string, string] | null; color: string }) {
  const c = useCoachColors();
  const gid = `p${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const ghost = c.isDark ? '#3a4032' : '#dfe3d8';
  const top = metal ? metal[0] : tint(color, 0.1, '#000000');
  const low = metal ? metal[1] : tint(color, 0.4, '#000000');
  const rays = raysFor(rank);
  const fill = on ? `url(#${gid})` : ghost;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id={gid} x1="10" y1="0" x2="70" y2="100" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={top} /><Stop offset="0.55" stopColor={low} /><Stop offset="1" stopColor={tint(low, 0.25, '#000000')} />
        </LinearGradient>
      </Defs>
      {rays && <Path d={`${outlineOf(rays)} ${hexOutline(hole)}`} fillRule="evenodd" fill={fill} />}
      <Path d={`${hexOutline(k)} ${hexOutline(hole)}`} fillRule="evenodd" fill={fill} />
    </Svg>
  );
}

/** The whole outline of the badge in one flat colour. It sits inside the solid, so nothing behind the badge can ever show through a join. */
function Core({ rank, size, k, color }: { rank: number; size: number; k: number; color: string }) {
  const rays = raysFor(rank);
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      {rays && <Polygon points={asPoints(rays)} fill={color} />}
      <Polygon points={hexPoints(k)} fill={color} />
    </Svg>
  );
}

/** The bottom of the pressed-in hexagon: the coloured face with its icon, or the back with what is written on it. */
function Floor({ set, badge, size, k, isNext, children }: { set: Pick<BadgeSet, 'icon' | 'color'>; badge: Badge; size: number; k: number; isNext?: boolean; children?: React.ReactNode }) {
  const c = useCoachColors();
  const gid = `r${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const rank = badgeRank(badge);
  const on = badge.earned;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id={gid} x1="0" y1="0" x2="0.4" y2="1">
            <Stop offset="0" stopColor={tint(set.color, rank >= 4 ? 0.4 : 0.28)} />
            <Stop offset="1" stopColor={tint(set.color, rank >= 4 ? 0.35 : 0.22, '#000000')} />
          </LinearGradient>
        </Defs>
        {/* a little bigger than the floor itself, so it runs under the slopes */}
        <Polygon points={hexPoints(k * 1.06)} fill={on ? `url(#${gid})` : c.fill} />
        {on && rank >= 4 && !children && (
          <>
            {scaled(k).map(([x, y], i) => (
              <Line key={i} x1={50 + (x - 50) * 0.55} y1={50 + (y - 50) * 0.55} x2={x} y2={y} stroke="#ffffff" strokeOpacity={0.16} strokeWidth={1.4} />
            ))}
            <Polygon points={hexPoints(k * 0.55)} fill="none" stroke="#ffffff" strokeOpacity={0.16} strokeWidth={1.4} strokeLinejoin="round" />
            <Polygon points={`50,50 ${scaled(k).slice(5).concat(scaled(k).slice(0, 2)).map(q => q.join(',')).join(' ')}`} fill="#ffffff" fillOpacity={0.07} />
          </>
        )}
        {!on && isNext && badge.progress > 0 && (
          <Path d={hexPath(k * 0.9)} fill="none" stroke={set.color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round"
            strokeDasharray={`${Math.max(0.5, badge.progress * HEX_LEN * k * 0.9)} ${HEX_LEN * k}`} />
        )}
      </Svg>
      {children ?? <Ionicons name={on ? set.icon : (`${set.icon}-outline` as keyof typeof Ionicons.glyphMap)} size={size * 0.4 * k} color={on ? '#fff' : isNext ? c.text2 : c.text3} />}
    </View>
  );
}

/**
 * The sloping sides of the pressed-in hexagon: six real surfaces running from the opening in the plate
 * (`outer`, at depth `zTop`) down and inwards to the floor (`inner`, at `zFloor`). Each is a four-sided
 * piece lying in its own tilted plane, lit by which way it faces.
 */
function Slopes({ outer, inner, size, zTop, zFloor, spin, color, shown }: { outer: number[][]; inner: number[][]; size: number; zTop: number; zFloor: number; spin: Animated.AnimatedInterpolation<string>; color: string; shown: boolean }) {
  return (
    <>
      {outer.map((p, i) => {
        const j = (i + 1) % outer.length;
        const q = outer[j], pi = inner[i], qi = inner[j];
        const dx = q[0] - p[0], dy = q[1] - p[1];
        const top = Math.hypot(dx, dy), bottom = Math.hypot(qi[0] - pi[0], qi[1] - pi[1]);
        const mo = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], mi = [(pi[0] + qi[0]) / 2, (pi[1] + qi[1]) / 2];
        const inset = Math.hypot(mi[0] - mo[0], mi[1] - mo[1]);   // how far in the slope runs across the badge
        const drop = zFloor - zTop;                               // and how far along its depth
        const slant = Math.hypot(inset, drop);
        // this side faces the middle of the badge; the light comes from the top left
        const lit = (-dy / top) * -0.6 + (dx / top) * -0.8;
        const w = top + 1, h = slant + 1;
        return (
          <Animated.View key={i} pointerEvents="none" style={{
            position: 'absolute', left: size / 2 - w / 2, top: size / 2 - h / 2, width: w, height: h, opacity: shown ? 1 : 0,
            transform: [{ perspective: size * 5 }, { rotateY: spin }, { rotateY: '-90deg' }, { translateX: (zTop + zFloor) / 2 }, { rotateY: '90deg' },
              { translateX: (mo[0] + mi[0]) / 2 }, { translateY: (mo[1] + mi[1]) / 2 }, { rotateZ: `${Math.atan2(dy, dx)}rad` }, { rotateX: `${Math.atan2(drop, inset)}rad` }] as any,
          }}>
            <Svg width={w} height={h}>
              <Polygon points={`0,0 ${w},0 ${w / 2 + bottom / 2 + 0.5},${h} ${w / 2 - bottom / 2 - 0.5},${h}`}
                fill={lit > 0 ? tint(color, lit * 0.34) : tint(color, -lit * 0.42, '#000000')} />
            </Svg>
          </Animated.View>
        );
      })}
    </>
  );
}

/**
 * A badge you can turn in your fingers. It is a real solid: a thick plate with walls all round its
 * outline, and on each side the coloured hexagon pressed into it, with sloping sides running down to
 * its floor. It spins as far as you flick it and settles flat on whichever side is nearer; a tap turns
 * it over. The back carries the day it was earned, or how far along it is.
 */
export function SpinMedal({ set, badge, size = 150, isNext }: { set: Pick<BadgeSet, 'icon' | 'color'>; badge: Badge; size?: number; isNext?: boolean }) {
  const c = useCoachColors();
  const native = Platform.OS !== 'web';
  const angle = useRef(new Animated.Value(-360)).current;
  const now = useRef(-360);
  const from = useRef(0);
  // which side faces you: only that side's hollow is shown
  const [front, setFront] = useState(true);
  const facing = useRef(true);

  useEffect(() => {
    const id = angle.addListener(({ value }) => {
      now.current = value;
      const f = Math.cos((value * Math.PI) / 180) >= 0;
      if (f !== facing.current) { facing.current = f; setFront(f); }
    });
    return () => angle.removeListener(id);
  }, [angle]);
  // one turn as it appears, so both sides are seen
  useEffect(() => {
    angle.setValue(-360);
    Animated.timing(angle, { toValue: 0, duration: 1200, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [angle, badge.id, native]);

  const pan = useMemo(() => {
    const perPx = 200 / size;
    const rest = (to: number) => Animated.spring(angle, { toValue: to, friction: 8, tension: 60, useNativeDriver: native }).start();
    const flat = (v: number) => Math.round(v / 180) * 180;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { angle.stopAnimation(); from.current = now.current; },
      onPanResponderMove: (_, g) => angle.setValue(from.current + g.dx * perPx),
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) { haptic.select(); rest(flat(from.current) + 180); return; }
        if (Math.abs(g.vx) < 0.05) { rest(flat(now.current)); return; }
        Animated.decay(angle, { velocity: g.vx * perPx, deceleration: 0.995, useNativeDriver: native })
          .start(({ finished }) => { if (finished) rest(flat(now.current)); });
      },
      onPanResponderTerminate: () => rest(flat(now.current)),
    });
  }, [angle, native, size]);

  const rank = badgeRank(badge);
  const { metal, k } = medalShape(rank);
  const on = badge.earned;
  const spin = angle.interpolate({ inputRange: [-3600, 3600], outputRange: ['-3600deg', '3600deg'] });
  // sharp-cornered outlines, so the walls and slopes meet the faces exactly
  const plateK = k + 0.065;   // the plate's hexagon
  const holeK = k * 0.86;     // the opening the face is pressed into
  const floorK = k * 0.72;    // the floor at the bottom of it
  const thick = size * 0.1;   // how thick the plate is
  const sink = size * 0.036;  // how deep the face is pressed in, each side
  const shapes = useMemo(() => {
    const rays = raysFor(rank);
    return { rays: rays && fromCentre(rays, size), hex: fromCentre(scaled(plateK), size), hole: fromCentre(scaled(holeK), size), floor: fromCentre(scaled(floorK), size) };
  }, [rank, size, plateK, holeK, floorK]);
  // a move towards you (or away, when negative) in the badge's own turned frame: a quarter turn, a slide, and the turn undone
  const turned = (depth: number, flip = false) => ({
    transform: [{ perspective: size * 5 }, { rotateY: spin }, { rotateY: '-90deg' }, { translateX: depth }, { rotateY: '90deg' }, ...(flip ? [{ rotateY: '180deg' }] : [])],
  }) as any;
  const at = { position: 'absolute', left: 0, top: 0 } as const;
  const ghost = c.isDark ? '#30352a' : '#cdd2c4';
  const plateWall = on ? (metal ? tint(metal[1], 0.12, '#000000') : tint(set.color, 0.3, '#000000')) : ghost;
  const slope = on ? tint(set.color, 0.12, '#000000') : c.isDark ? '#3a4032' : '#d6dacd';
  const ink = on ? '#ffffff' : c.text2;
  const w = size * 0.78 * floorK; // how wide the floor is
  const day = on && badge.earnedAt ? new Date(badge.earnedAt) : null;

  const written = (
    <View style={{ alignItems: 'center', width: w * 0.9 }}>
      {day ? (
        <>
          <T color={ink} weight="semibold" numberOfLines={1} style={{ fontSize: w * 0.1, lineHeight: w * 0.14, letterSpacing: w * 0.012, opacity: 0.8 }}>EARNED</T>
          <T color={ink} weight="bold" num numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: w * 0.21, lineHeight: w * 0.26 }}>{day.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</T>
          <T color={ink} weight="semibold" num numberOfLines={1} style={{ fontSize: w * 0.13, lineHeight: w * 0.17, opacity: 0.8 }}>{day.getFullYear()}</T>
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
  );
  /** One side of the badge, back to front: the floor of the hollow, its slopes, then the plate around it. */
  const sideOf = (dir: number) => {
    const shown = dir > 0 === front;
    const hide = { opacity: shown ? 1 : 0 };
    return (
      <React.Fragment key={dir}>
        <Animated.View pointerEvents="none" style={[at, hide, turned(dir * (thick / 2 - sink), dir < 0)]}>
          <Floor set={set} badge={badge} size={size} k={floorK} isNext={isNext}>{dir < 0 ? written : undefined}</Floor>
        </Animated.View>
        <Slopes outer={shapes.hole} inner={shapes.floor} size={size} zTop={dir * (thick / 2)} zFloor={dir * (thick / 2 - sink)} spin={spin} color={slope} shown={shown} />
        <Animated.View pointerEvents="none" style={[at, hide, turned(dir * (thick / 2), dir < 0)]}>
          <Plate rank={rank} size={size} k={plateK} hole={holeK} on={on} metal={metal} color={set.color} />
        </Animated.View>
      </React.Fragment>
    );
  };

  return (
    <View {...pan.panHandlers} accessible accessibilityRole="imagebutton" accessibilityHint="Drag to spin. Tap to turn over."
      accessibilityLabel={`${badge.title} badge${day ? `, earned ${day.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}`}
      style={{ width: size, height: size, ...(Platform.OS === 'web' ? ({ cursor: 'grab', touchAction: 'pan-y', userSelect: 'none' } as any) : null) }}>
      {/* the solid middle, at both faces of the plate and half way between, so no join can show what is behind the badge */}
      {[-0.5, 0, 0.5].map(f => (
        <Animated.View key={`core${f}`} pointerEvents="none" style={[at, turned(f * (thick - 1))]}>
          <Core rank={rank} size={size} k={plateK} color={plateWall} />
        </Animated.View>
      ))}
      {shapes.rays && <Walls id="rw" outline={shapes.rays} size={size} depth={thick} z={0} spin={spin} color={plateWall} />}
      <Walls id="hw" outline={shapes.hex} size={size} depth={thick} z={0} spin={spin} color={plateWall} />
      {sideOf(front ? -1 : 1)}
      {sideOf(front ? 1 : -1)}
    </View>
  );
}
