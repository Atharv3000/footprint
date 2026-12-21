import { useCallback, useEffect, useMemo, useState } from 'react';
import { DeviceEventEmitter } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { activeMinutesOn, strengthDays, weekNumber } from '@/constants/coach/plan';
import { addDays, localDate, parseLocalDate } from '@/constants/coach/store';
import { loadMealLogs, MEAL_LOGS_CHANGED, type MealLog } from '@/constants/nutritionStorage';
import { loadWeightLogs, type WeightLogEntry } from '@/constants/workoutStorage';
import type { CoachColors } from './ui';

export type MetricId = 'active' | 'steps' | 'distance' | 'strength' | 'lifted' | 'food' | 'protein' | 'water' | 'weight' | 'energy';
export type Range = 'week' | 'month' | 'all';
export const WEIGHT_CHANGED = 'footprint:weight-changed';

export interface MetricDef {
  id: MetricId;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: (c: CoachColors) => string;
  /** 'sum' adds days up; 'avg' is the average of the days that have something. */
  agg: 'sum' | 'avg';
  unit: (imperial: boolean) => string;
  decimals?: number;
  /** Drawn as a line (a level that drifts) instead of bars (an amount per day). */
  line?: boolean;
}

export const METRICS: MetricDef[] = [
  { id: 'active', title: 'Active minutes', icon: 'flame', color: c => c.accentInk, agg: 'sum', unit: () => 'min' },
  { id: 'steps', title: 'Steps', icon: 'footsteps', color: c => c.accentInk, agg: 'sum', unit: () => 'steps' },
  { id: 'distance', title: 'Distance', icon: 'walk', color: c => c.sky, agg: 'sum', unit: i => (i ? 'mi' : 'km'), decimals: 1 },
  { id: 'strength', title: 'Reps', icon: 'barbell', color: c => c.violet, agg: 'sum', unit: () => 'reps' },
  { id: 'lifted', title: 'Weight lifted', icon: 'trending-up', color: c => c.violet, agg: 'sum', unit: i => (i ? 'lb' : 'kg') },
  { id: 'food', title: 'Calories', icon: 'restaurant', color: c => c.amber, agg: 'avg', unit: () => 'kcal' },
  { id: 'protein', title: 'Protein', icon: 'fish', color: c => c.sky, agg: 'avg', unit: () => 'g' },
  { id: 'water', title: 'Water', icon: 'water', color: c => c.sky, agg: 'avg', unit: () => 'glasses', decimals: 1 },
  { id: 'weight', title: 'Weight', icon: 'scale', color: c => c.violet, agg: 'avg', unit: i => (i ? 'lb' : 'kg'), decimals: 1, line: true },
  { id: 'energy', title: 'Energy', icon: 'flash', color: c => c.amber, agg: 'avg', unit: () => 'of 5', decimals: 1, line: true },
];
export const metricDef = (id: string) => METRICS.find(m => m.id === id);

export interface Bucket { from: string; to: string; label: string; value: number }

const day = (iso: string) => localDate(new Date(iso.length === 10 ? `${iso}T12:00:00` : iso));
const shortDate = (iso: string) => parseLocalDate(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Everything the Progress cards and the detail page read, loaded once. */
export function useMetrics() {
  const { user, profile } = useAuth();
  const { settings, history, today } = useCoach();
  const imperial = profile.unitSystem === 'us_customary';
  const [meals, setMeals] = useState<MealLog[]>([]);
  const [weights, setWeights] = useState<WeightLogEntry[]>([]);

  const loadMeals = useCallback(() => { loadMealLogs().then(ms => setMeals(ms.filter(m => !m.id.startsWith('demo_')))).catch(() => {}); }, []);
  const loadWeights = useCallback(() => { if (user) loadWeightLogs(user.id).then(setWeights).catch(() => {}); }, [user]);
  useEffect(() => {
    loadMeals(); loadWeights();
    const subs = [DeviceEventEmitter.addListener(MEAL_LOGS_CHANGED, loadMeals), DeviceEventEmitter.addListener(WEIGHT_CHANGED, loadWeights)];
    return () => subs.forEach(s => s.remove());
  }, [loadMeals, loadWeights]);

  return useMemo(() => {
    const metres: Record<string, number> = {};
    for (const w of history.walks) { const d = day(w.date); metres[d] = (metres[d] || 0) + (w.distanceMeters || 0); }
    const steps: Record<string, number> = {};
    for (const w of history.walks) { const d = day(w.date); steps[d] = (steps[d] || 0) + (w.steps || 0); }
    const reps: Record<string, number> = {};
    const liftedKg: Record<string, number> = {};
    for (const l of history.logs) {
      const d = day(l.date);
      reps[d] = (reps[d] || 0) + (l.reps || 0);
      if (l.weight) liftedKg[d] = (liftedKg[d] || 0) + (l.weightUnit === 'lb' ? l.weight / 2.20462 : l.weight) * (l.reps || 0);
    }
    const protein: Record<string, number> = {};
    for (const m of meals) protein[m.dateKey] = (protein[m.dateKey] || 0) + (m.proteinG || 0);
    const kcal: Record<string, number> = {};
    for (const m of meals) kcal[m.dateKey] = (kcal[m.dateKey] || 0) + (m.calories || 0);
    const kg: Record<string, number> = {};
    for (const w of weights) kg[day(w.date)] = w.weightKg;

    const valueOn = (id: MetricId, date: string): number => {
      switch (id) {
        case 'active': return activeMinutesOn(history, date);
        case 'distance': return (metres[date] || 0) / (imperial ? 1609.34 : 1000);
        case 'steps': return steps[date] || 0;
        case 'strength': return reps[date] || 0;
        case 'lifted': return (liftedKg[date] || 0) * (imperial ? 2.20462 : 1);
        case 'protein': return protein[date] || 0;
        case 'energy': return history.records[date]?.checkin?.energy || 0;
        case 'food': return kcal[date] || 0;
        case 'water': return history.records[date]?.water || 0;
        case 'weight': return kg[date] ? kg[date] * (imperial ? 2.20462 : 1) : 0;
      }
    };

    const firstData = [settings?.startDate, ...Object.keys(metres), ...Object.keys(reps), ...Object.keys(kcal), ...Object.keys(kg), ...Object.keys(history.records)]
      .filter((d): d is string => !!d).sort()[0] ?? today;

    const fold = (id: MetricId, from: string, to: string): number => {
      const def = metricDef(id)!;
      let total = 0, n = 0;
      for (let d = from; d <= to; d = addDays(d, 1)) { const v = valueOn(id, d); if (v > 0) { total += v; n++; } }
      return def.agg === 'sum' ? total : n ? total / n : 0;
    };

    /** The bars for a range: a day each for a week or a month, weeks or months for all time. */
    const buckets = (id: MetricId, range: Range, back = 0): Bucket[] => {
      const one = (d: string): Bucket => ({ from: d, to: d, label: d === today ? 'Today' : parseLocalDate(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }), value: valueOn(id, d) });
      // `back` steps to the week (or 30 days) before, and the one before that
      if (range === 'week') return Array.from({ length: 7 }, (_, i) => one(addDays(today, i - 6 - 7 * back)));
      if (range === 'month') return Array.from({ length: 30 }, (_, i) => one(addDays(today, i - 29 - 30 * back)));
      const span = Math.round((parseLocalDate(today).getTime() - parseLocalDate(firstData).getTime()) / 86400000) + 1;
      if (span <= 14) { const n = Math.max(7, span); return Array.from({ length: n }, (_, i) => one(addDays(today, i - (n - 1)))); }
      const out: Bucket[] = [];
      if (span <= 120) {
        for (let to = today; to >= firstData; to = addDays(to, -7)) {
          const from = addDays(to, -6);
          out.unshift({ from, to, label: `${shortDate(from)} – ${shortDate(to)}`, value: fold(id, from, to) });
        }
        return out;
      }
      const t = parseLocalDate(today);
      for (let m = 0; m < 24; m++) {
        const first = new Date(t.getFullYear(), t.getMonth() - m, 1);
        const last = new Date(t.getFullYear(), t.getMonth() - m + 1, 0);
        const from = localDate(first), to = localDate(last) > today ? today : localDate(last);
        if (to < firstData) break;
        out.unshift({ from, to, label: first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), value: fold(id, from, to) });
      }
      return out;
    };

    /** Whether a stat belongs on screen: its tracking is switched on, or there is something to show for it. */
    const foodOn = settings ? settings.mealLog ?? settings.foodTips : false;
    const waterOn = settings ? settings.water ?? settings.foodTips : false;
    const strengthOn = !!settings && (strengthDays(settings, weekNumber(settings, today)).length > 0 || history.logs.length > 0);
    const available = (id: MetricId): boolean => {
      switch (id) {
        case 'food': case 'protein': return foodOn;
        case 'water': return waterOn;
        case 'strength': return strengthOn;
        case 'lifted': return strengthOn && Object.keys(liftedKg).length > 0;
        case 'energy': return Object.values(history.records).some(r => r.checkin);
        default: return true;
      }
    };

    return { settings, history, today, imperial, meals, weights, valueOn, fold, buckets, firstData, available, reloadWeights: loadWeights };
  }, [settings, history, today, imperial, meals, weights, loadWeights]);
}

export const fmt = (v: number, decimals = 0) =>
  decimals ? v.toFixed(decimals) : Math.round(v).toLocaleString();

const PINS_KEY = (uid: string) => `@footprint_progress_pins_v1_${uid}`;
const PINS_CHANGED = 'footprint:progress-pins-changed';
const DEFAULT_PINS: MetricId[] = ['active', 'steps', 'weight'];

/** The stats kept at the top of Progress, in the order they were pinned. */
export function usePins() {
  const { user } = useAuth();
  const [pins, setPins] = useState<MetricId[]>(DEFAULT_PINS);
  useEffect(() => {
    if (!user) return;
    const load = () => AsyncStorage.getItem(PINS_KEY(user.id)).then(raw => { if (raw) setPins((JSON.parse(raw) as MetricId[]).filter(id => metricDef(id))); }).catch(() => {});
    load();
    const sub = DeviceEventEmitter.addListener(PINS_CHANGED, load);
    return () => sub.remove();
  }, [user]);
  const toggle = useCallback((id: MetricId) => {
    if (!user) return;
    const next = pins.includes(id) ? pins.filter(x => x !== id) : [...pins, id];
    setPins(next);
    AsyncStorage.setItem(PINS_KEY(user.id), JSON.stringify(next)).then(() => DeviceEventEmitter.emit(PINS_CHANGED)).catch(() => {});
  }, [user, pins]);
  return { pins, toggle };
}
