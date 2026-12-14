import React, { useEffect, useId, useMemo, useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Polygon, RadialGradient, Stop } from 'react-native-svg';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { bestStreak } from '@/constants/coach/milestones';
import { localDate } from '@/constants/coach/store';
import { useCoachColors } from './ui';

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
    })();
  }, [user, earnedIds]);

  const all = sets.flatMap(s => s.badges);
  const recent = all.filter(b => b.earned).sort((a, b) => (b.earnedAt ?? '').localeCompare(a.earnedAt ?? '') || b.progress - a.progress);
  return { sets, earned: all.filter(b => b.earned).length, total: all.length, recent };
}

const HEX = [[50, 5], [89, 27.5], [89, 72.5], [50, 95], [11, 72.5], [11, 27.5]];
const HEX_LEN = HEX.reduce((s, p, i) => { const q = HEX[(i + 1) % HEX.length]; return s + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
const scaled = (k: number) => HEX.map(([x, y]) => [50 + (x - 50) * k, 50 + (y - 50) * k]);
const hexPoints = (k: number) => scaled(k).map(p => p.map(v => v.toFixed(2)).join(',')).join(' ');
/** The outline as a path that starts at the top point, so a dash can show progress clockwise. */
const hexPath = (k: number) => `M${scaled(k).map(p => p.map(v => v.toFixed(2)).join(' ')).join(' L')} Z`;

/** A star with n points, for the burst behind the higher badges. */
function burst(n: number, rOut: number, rIn: number, rot = 0): string {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n - Math.PI / 2;
    const r = i % 2 ? rIn : rOut;
    pts.push(`${(50 + Math.cos(a) * r).toFixed(2)},${(50 + Math.sin(a) * r).toFixed(2)}`);
  }
  return pts.join(' ');
}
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
 * fills in as you get closer.
 */
export function Medal({ set, badge, size = 56, isNext }: { set: Pick<BadgeSet, 'icon' | 'color'>; badge: Badge; size?: number; isNext?: boolean }) {
  const c = useCoachColors();
  const gid = `m${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const rank = badgeRank(badge);
  const on = badge.earned;
  const metal = rank >= 3 ? METAL.gold : rank === 2 ? METAL.silver : rank === 1 ? METAL.bronze : null;
  // the hexagon shrinks a little to leave room for the rays on the top rungs
  const k = rank >= 3 ? 0.8 : rank === 2 ? 0.86 : 1;
  const face = metal ? k * 0.84 : k;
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
            {rank >= 4 ? (
              // cut-gem face: lines from the centre to each corner, the top facets lit
              <>
                {scaled(face).map(([x, y], i) => (
                  <Line key={i} x1={50 + (x - 50) * 0.55} y1={50 + (y - 50) * 0.55} x2={x} y2={y} stroke="#ffffff" strokeOpacity={0.16} strokeWidth={1.4} />
                ))}
                <Polygon points={hexPoints(face * 0.55)} fill="none" stroke="#ffffff" strokeOpacity={0.16} strokeWidth={1.4} strokeLinejoin="round" />
                <Polygon points={`50,50 ${scaled(face).slice(5).concat(scaled(face).slice(0, 2)).map(p => p.join(',')).join(' ')}`} fill="#ffffff" fillOpacity={0.07} />
              </>
            ) : (
              <Polygon points={hexPoints(face * 0.78)} fill="none" stroke="#ffffff" strokeOpacity={0.2} strokeWidth={2.5} strokeLinejoin="round" />
            )}
            {rank >= 3 && <Path d={sparkle(80, 17, rank >= 4 ? 6 : 5)} fill="#ffffff" fillOpacity={0.7} />}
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
      <Ionicons name={on ? set.icon : outline} size={icon} color={on ? '#fff' : isNext ? c.text2 : c.text3} />
    </View>
  );
}
