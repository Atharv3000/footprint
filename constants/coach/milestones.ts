import { planDay, type History } from './plan';
import { addDays, localDate, type PlanSettings } from './store';

export interface Milestone {
  id: string;
  title: string;
  earned: boolean;
  /** 0–1 towards the milestone. */
  progress: number;
  current: number;
  target: number;
}

/** Longest run of kept days since the plan started (rest days included, as in the streak). */
export function bestStreak(settings: PlanSettings, history: History, today = localDate()): number {
  let best = 0;
  let run = 0;
  let active = 0;
  for (let d = settings.startDate, i = 0; d <= today && i < 730; d = addDays(d, 1), i++) {
    const p = planDay(settings, history, d);
    if (p.kept) { run++; if (p.kind === 'active') active++; }
    else if (d !== today) { run = 0; active = 0; }
    if (active) best = Math.max(best, run);
  }
  return best;
}

export function milestones(settings: PlanSettings, history: History, today = localDate()): Milestone[] {
  const walks = history.walks.filter(w => w.activityType !== 'cycle').length;
  const sessions = Object.values(history.records).filter(r => r.done.strength).length;
  const km = history.walks.reduce((s, w) => s + w.distanceMeters, 0) / 1000;
  const streak = bestStreak(settings, history, today);

  const ladder = (prefix: string, value: number, steps: number[], title: (n: number) => string): Milestone[] =>
    steps.map(n => ({ id: `${prefix}-${n}`, title: title(n), earned: value >= n, progress: Math.min(1, value / n), current: Math.floor(value), target: n }));

  return [
    ...ladder('walk', walks, [1, 5, 10, 25, 50, 100], n => (n === 1 ? 'First walk' : `${n} walks`)),
    ...ladder('streak', streak, [3, 7, 14, 30, 60], n => `${n} days in a row`),
    ...ladder('session', sessions, [1, 5, 10, 25], n => (n === 1 ? 'First strength session' : `${n} strength sessions`)),
    ...ladder('km', km, [5, 25, 50, 100], n => `${n} km walked`),
  ];
}
