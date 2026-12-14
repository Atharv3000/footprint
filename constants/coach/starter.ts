import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { getTodayDateKey, saveMealLog, type MealLog, type MealType } from '@/constants/nutritionStorage';
import type { WalkRecord } from '@/constants/walkStorage';
import { recordWeightLog, saveWorkoutLog, type WorkoutLogEntry } from '@/constants/workoutStorage';
import { isEnabled } from './flags';
import { addDays, localDate, parseLocalDate, weekdayIndex, type DayRecord, type PlanSettings } from './store';

/**
 * Starter history. A brand new account would open onto empty charts, an empty map and an empty
 * calendar, so the first plan comes with two weeks of sample past: walks (with paths when the
 * phone's location is already allowed), strength sessions, meals, water and weight.
 *
 * It is sample data, not the person's own. Every record has "starter" in its id so it can be told
 * apart, it is never counted in the steps friends and groups see, and it is written once per account.
 */
export const STARTER_DAYS = 14;
export const STARTER_ID = 'starter';
export const isStarter = (id: string | undefined) => !!id && id.includes(`_${STARTER_ID}_`);

const SEEDED_KEY = (uid: string) => `@footprint_coach_starter_v1_${uid}`;
const WALKS_KEY = (uid: string) => `@footprint_walks_${uid}`;
const DAYS_KEY = (uid: string) => `@footprint_coach_days_v1_${uid}`;

const MEALS: [MealType, string, number, number, number, number][] = [
  ['breakfast', 'Oatmeal with banana', 320, 10, 58, 6], ['breakfast', 'Eggs on toast', 360, 21, 28, 18], ['breakfast', 'Greek yogurt and berries', 240, 18, 26, 6],
  ['lunch', 'Chicken salad', 430, 38, 18, 22], ['lunch', 'Turkey sandwich', 460, 30, 48, 14], ['lunch', 'Rice bowl with vegetables', 520, 16, 82, 12],
  ['dinner', 'Salmon, rice and greens', 610, 40, 56, 22], ['dinner', 'Pasta with tomato sauce', 580, 20, 92, 12], ['dinner', 'Stir-fried chicken and noodles', 640, 38, 70, 20],
  ['snack', 'Apple and peanut butter', 210, 5, 26, 10], ['snack', 'Handful of almonds', 170, 6, 6, 15],
];

/** Repeatable "random" so the sample looks varied but is the same every time. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** A wobbly loop of about `metres` that starts and ends at `from`. */
function loop(from: { latitude: number; longitude: number }, metres: number, r: () => number) {
  const n = 28;
  const radius = metres / (2 * Math.PI) / 1.08;
  const heading = r() * Math.PI * 2;
  const squash = 0.55 + r() * 0.4;
  const wob = Array.from({ length: n }, () => 0.85 + r() * 0.3);
  const cx = Math.cos(heading) * radius, cy = Math.sin(heading) * radius; // the centre sits one radius away, so the loop passes through `from`
  const mLat = 111320, mLon = 111320 * Math.cos((from.latitude * Math.PI) / 180);
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const t = heading + Math.PI + (i / n) * Math.PI * 2;
    const k = i === 0 || i === n ? 1 : wob[i];
    const x = cx + Math.cos(t) * radius * k, y = cy + Math.sin(t) * radius * k * squash;
    return { latitude: from.latitude + y / mLat, longitude: from.longitude + x / mLon };
  });
  pts[0] = { ...from }; pts[n] = { ...from };
  return pts;
}

async function whereAmI() {
  try {
    const p = await Location.getForegroundPermissionsAsync();
    if (!p.granted) return null;
    const last = await Location.getLastKnownPositionAsync();
    return last ? { latitude: last.coords.latitude, longitude: last.coords.longitude } : null;
  } catch { return null; }
}

/**
 * Writes the sample past for an account that has none. Returns what was written (so the caller can
 * plan with it straight away), or null when the account already has walks or was seeded before.
 */
export async function seedStarterHistory(uid: string, settings: PlanSettings, weightKg?: number): Promise<{ records: Record<string, DayRecord>; walks: WalkRecord[]; logs: WorkoutLogEntry[] } | null> {
  if (!isEnabled('starterHistory')) return null;
  try {
    if (await AsyncStorage.getItem(SEEDED_KEY(uid))) return null;
    const existingWalks: WalkRecord[] = JSON.parse((await AsyncStorage.getItem(WALKS_KEY(uid))) || '[]');
    const existingDays: Record<string, DayRecord> = JSON.parse((await AsyncStorage.getItem(DAYS_KEY(uid))) || '{}');
    if (existingWalks.length || Object.keys(existingDays).length) { await AsyncStorage.setItem(SEEDED_KEY(uid), 'skipped'); return null; }

    const today = localDate();
    const r = rng(uid.split('').reduce((s, ch) => s + ch.charCodeAt(0), 7));
    const here = await whereAmI();
    const walkDays = settings.walkDays ?? settings.days;
    const liftDays = settings.strengthDays ?? [];
    const minutes = settings.walkMinutes ?? 20;
    const walks: WalkRecord[] = [];
    const records: Record<string, DayRecord> = {};
    const logs: WorkoutLogEntry[] = [];

    for (let back = STARTER_DAYS; back >= 1; back--) {
      const date = addDays(today, -back);
      const wd = weekdayIndex(date);
      const at = (h: number, m = 0) => { const d = parseLocalDate(date); d.setHours(h, m, 0, 0); return d; };
      const missed = r() < 0.14; // nobody keeps every day
      const done: Record<string, string> = {};
      const mins: Record<string, number> = {};

      if (walkDays.includes(wd) && !missed) {
        const m = Math.max(10, Math.round(minutes * (0.9 + r() * 0.3)));
        const metres = Math.round(m * (76 + r() * 10));
        const when = at(r() < 0.5 ? 7 : 18, Math.floor(r() * 50));
        const pace = m / (metres / 1000);
        walks.push({
          id: `walk_${STARTER_ID}_${date}`, userId: uid, date: when.toISOString(), label: when.getHours() < 11 ? 'Morning Walk' : 'Evening Walk', activityType: 'walk',
          durationSeconds: m * 60, distanceMeters: metres, calories: Math.round(metres * 0.055 * ((weightKg ?? 70) / 70)), steps: Math.round(metres * 1.31),
          avgPace: `${Math.floor(pace)}'${String(Math.round((pace % 1) * 60)).padStart(2, '0')}"`,
          routeCoordinates: here ? loop(here, metres, r) : [],
        });
        done.walk = when.toISOString();
      }
      if (liftDays.includes(wd) && !missed) {
        const when = at(19, 10);
        done.strength = when.toISOString();
        mins.strength = 15 + Math.floor(r() * 10);
        for (const [exerciseId, exerciseName, reps] of [['pushups', 'Pushups', 8], ['squats', 'Bodyweight Squat', 12], ['plank', 'Plank', 1]] as [string, string, number][]) {
          logs.push(await saveWorkoutLog(uid, { exerciseId, exerciseName, reps: reps + Math.floor(r() * 4), weight: 0, weightUnit: 'kg', date: when.toISOString(), notes: 'Sample' }));
        }
      }
      if (Object.keys(done).length) records[date] = { date, done, ...(mins.strength ? { minutes: mins } : {}), water: 4 + Math.floor(r() * 4) };

      // meals for the last week only
      if (back <= 7) {
        const pick = (type: MealType) => { const of = MEALS.filter(x => x[0] === type); return of[Math.floor(r() * of.length)]; };
        const types: MealType[] = r() < 0.5 ? ['breakfast', 'lunch', 'dinner'] : ['breakfast', 'lunch', 'dinner', 'snack'];
        for (const [i, type] of types.entries()) {
          const [, title, kcal, p, cb, f] = pick(type);
          const when = at([8, 13, 19, 16][i]);
          const meal: MealLog = {
            id: `meal_${STARTER_ID}_${date}_${type}`, timestamp: when.getTime(), dateKey: date, mealType: type, title,
            calories: kcal, proteinG: p, carbsG: cb, fatG: f, aiAnalyzed: false, notes: 'Sample',
            items: [{ id: `item_${STARTER_ID}_${date}_${type}`, name: title, portion: '1 serving', calories: kcal, proteinG: p, carbsG: cb, fatG: f }],
          };
          if (date !== getTodayDateKey()) await saveMealLog(meal);
        }
      }
    }

    if (weightKg) {
      for (const [back, extra] of [[14, 0.9], [9, 0.6], [4, 0.2]] as [number, number][]) {
        await recordWeightLog(uid, Math.round((weightKg + extra) * 10) / 10, parseLocalDate(addDays(today, -back)).toISOString());
      }
    }

    await AsyncStorage.setItem(WALKS_KEY(uid), JSON.stringify([...walks].reverse()));
    await AsyncStorage.setItem(DAYS_KEY(uid), JSON.stringify(records));
    await AsyncStorage.setItem(SEEDED_KEY(uid), today);
    return { records, walks, logs };
  } catch {
    return null;
  }
}
