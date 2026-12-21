import type { Ionicons } from '@expo/vector-icons';
import type { Goal, Level } from './store';

export const GOALS: { v: Goal; title: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { v: 'energy', title: 'More energy', icon: 'flash' },
  { v: 'weight', title: 'Lose some weight', icon: 'trending-down' },
  { v: 'strength', title: 'Get stronger', icon: 'barbell' },
  { v: 'habit', title: 'Build a habit', icon: 'repeat' },
  { v: 'mood', title: 'Feel better overall', icon: 'happy' },
];

export const LEVELS: { v: Level; title: string; sub: string }[] = [
  { v: 'sitting', title: 'Mostly sitting', sub: 'Desk job, not much walking' },
  { v: 'some', title: 'Some walking', sub: 'Errands and the odd walk' },
  { v: 'active', title: 'Active a few days a week', sub: 'Sports, the gym or long walks' },
  { v: 'trained', title: 'Train most days', sub: 'Regular gym, runs or classes' },
  { v: 'athlete', title: 'Serious training', sub: 'Hard sessions, high volume' },
];

/** Setup is one flow: 5 profile pages (app/onboarding.tsx), then up to 6 plan pages (app/plan-setup.tsx). */
export const SETUP_PROFILE_STEPS = 5;
export const SETUP_PLAN_STEPS = 6;
export const SETUP_ALL_STEPS = SETUP_PROFILE_STEPS + SETUP_PLAN_STEPS;

export const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "Weekdays", "Every day", "Mon – Thu", "Mon, Wed, Fri". */
export function describeDays(days: number[]): string {
  const d = [...days].sort((a, b) => a - b);
  if (d.length === 7) return 'Every day';
  if (d.join() === '0,1,2,3,4') return 'Weekdays';
  if (d.join() === '5,6') return 'Weekends';
  if (d.length === 0) return 'None';
  const run = d.length > 2 && d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  return run ? `${SHORT[d[0]]} – ${SHORT[d[d.length - 1]]}` : d.map(x => SHORT[x]).join(', ');
}
