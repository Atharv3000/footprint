import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';

/** Fired whenever plan settings or a day's record change, so every screen can refresh. */
export const COACH_CHANGED = 'footprint:coach-changed';

export type Goal = 'energy' | 'weight' | 'strength' | 'habit' | 'mood';
export type Level = 'sitting' | 'some' | 'active' | 'trained' | 'athlete';
export type Feel = 'easy' | 'right' | 'hard';
export type Soreness = 'none' | 'legs' | 'arms' | 'back' | 'everywhere';

export interface PlanSettings {
  goal: Goal;
  level: Level;
  /** Most minutes the person has on an active day (walk plus any strength session). */
  minutes: number;
  /** Active weekdays, 0 = Monday … 6 = Sunday. */
  days: number[];
  foodTips: boolean;
  /** Walk length to start from. Missing on older plans: then it comes from `level`. */
  walkMinutes?: number;
  /** Step walks up or down by 5 minutes each week from how the week went. Default on. */
  adapt?: boolean;
  /** Active days with a walk. Missing: every active day. */
  walkDays?: number[];
  /** Show meal logging on Today. Missing: follows `foodTips`. */
  mealLog?: boolean;
  /** Show the water tracker on Today. Missing: follows `foodTips`. */
  water?: boolean;
  /** Active days that carry a strength session. Missing: picked automatically (1 a week, then 2–3). */
  strengthDays?: number[];
  /** How strength days are laid out (see SPLITS). 'rotate' cycles upper body, legs and core. */
  strengthFocus?: 'rotate' | 'full' | 'upperLower' | 'ppl' | 'upper' | 'lower' | 'core' | 'custom';
  /** A split of your own ('custom'): the sessions strength days take turns through, in order. */
  customSplit?: ('upper' | 'lower' | 'core' | 'push' | 'pull' | 'full' | 'stretch')[];
  /** What the person trains with. Missing: no equipment. */
  equipment?: 'none' | 'dumbbells' | 'gym';
  /** How long they've done strength training. Missing: worked out from `level`. */
  experience?: 'new' | 'under1' | 'oneToThree' | 'threePlus';
  /** Glasses of water a day. Missing: 8. */
  waterGoal?: number;
  /** Daily step target. */
  stepGoal?: number;
  /** Target weight in kg, if the person set one. */
  weightGoalKg?: number;
  /** Local date (YYYY-MM-DD) the plan started; week 1 is the week containing it. */
  startDate: string;
  reminderTime: string; // "08:00"
  checkinTime: string; // "21:00"
}

export interface Checkin {
  energy: 1 | 2 | 3 | 4 | 5;
  /** Last night's sleep, 1 (badly) to 4 (great). Older check-ins don't have it. */
  sleep?: 1 | 2 | 3 | 4;
  sore: Soreness;
  at: string;
}

export interface DayRecord {
  date: string;
  /** Task id → ISO time it was ticked off by hand. Walks and sessions can also complete on their own. */
  done: Record<string, string>;
  /** How the walk or session felt, by task id. */
  feel?: Record<string, Feel>;
  /** Minutes spent on a guided session, by task id (walk minutes come from saved walks). */
  minutes?: Record<string, number>;
  checkin?: Checkin;
  water?: number;
  /** "Do the full session" on a light day. */
  fullDay?: boolean;
}

const SETTINGS_KEY = (uid: string) => `@footprint_coach_plan_v1_${uid}`;
const DAYS_KEY = (uid: string) => `@footprint_coach_days_v1_${uid}`;
const CHEERS_KEY = (uid: string) => `@footprint_coach_cheers_v1_${uid}`;

export function localDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(s: string, n: number): string {
  const d = parseLocalDate(s);
  d.setDate(d.getDate() + n);
  return localDate(d);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(s: string): number {
  return (parseLocalDate(s).getDay() + 6) % 7;
}

export function mondayOf(s: string): string {
  return addDays(s, -weekdayIndex(s));
}

export async function loadPlanSettings(uid: string): Promise<PlanSettings | null> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY(uid));
    return raw ? (JSON.parse(raw) as PlanSettings) : null;
  } catch {
    return null;
  }
}

export async function savePlanSettings(uid: string, settings: PlanSettings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY(uid), JSON.stringify(settings));
  DeviceEventEmitter.emit(COACH_CHANGED);
}

export async function loadDayRecords(uid: string): Promise<Record<string, DayRecord>> {
  try {
    const raw = await AsyncStorage.getItem(DAYS_KEY(uid));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/** Read-modify-write one day. Writes are queued so quick taps never overwrite each other. */
let queue: Promise<unknown> = Promise.resolve();
export function updateDay(uid: string, date: string, change: (day: DayRecord) => DayRecord): Promise<void> {
  const run = queue.then(async () => {
    const all = await loadDayRecords(uid);
    const current = all[date] || { date, done: {} };
    all[date] = change({ ...current, done: { ...current.done } });
    await AsyncStorage.setItem(DAYS_KEY(uid), JSON.stringify(all));
    DeviceEventEmitter.emit(COACH_CHANGED);
  });
  queue = run.catch(() => {});
  return run;
}

/** Friend username → the date it was last cheered. */
export async function loadCheers(uid: string): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(CHEERS_KEY(uid));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export async function saveCheer(uid: string, username: string): Promise<void> {
  const all = await loadCheers(uid);
  all[username] = localDate();
  await AsyncStorage.setItem(CHEERS_KEY(uid), JSON.stringify(all));
  DeviceEventEmitter.emit(COACH_CHANGED);
}
