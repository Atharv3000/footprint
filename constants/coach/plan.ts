import { computeMuscleRecoveryMap } from '@/constants/muscleRecoveryEngine';
import type { WalkRecord } from '@/constants/walkStorage';
import type { WorkoutLogEntry } from '@/constants/workoutStorage';
import { buildSession, rotationFor, type Session, type SessionId } from './sessions';
import {
  addDays, localDate, mondayOf, parseLocalDate, weekdayIndex,
  type DayRecord, type Goal, type PlanSettings,
} from './store';

/**
 * The plan engine. Pure functions: give it the settings and history, get back what a day holds and why.
 *
 * How it adapts:
 * - Week to week: finishing most of last week's active days adds 5 minutes of walking; a rough week
 *   takes 5 off. Capped by the time the person said they have.
 * - Day to day: last night's check-in (low energy, soreness) turns today into a lighter day, and a walk
 *   that felt hard yesterday trims today's walk.
 * - Strength: sessions rotate upper / legs / core, skipping any whose muscles are still recovering.
 */

export type TaskKind = 'walk' | 'strength' | 'habit' | 'stretch';

export interface Task {
  id: TaskKind;
  kind: TaskKind;
  title: string;
  minutes?: number;
  session?: Session;
  optional?: boolean;
  done: boolean;
  /** Ticked off by the app itself (a saved walk long enough to count). */
  auto?: boolean;
  /** Walk minutes recorded so far today. */
  progressMinutes?: number;
  /** A line that helps: how far, how many moves, how to make the habit easy. */
  note?: string;
  /** ISO time it was finished. */
  doneAt?: string;
}

export type DayKind = 'active' | 'rest' | 'before';

export interface DayPlan {
  date: string;
  kind: DayKind;
  week: number;
  light: boolean;
  /** One plain sentence describing the day. */
  headline: string;
  /** Why the day looks the way it does, when it differs from normal. */
  reason?: string;
  tasks: Task[];
  doneCount: number;
  total: number;
  complete: boolean;
  /** At least one planned task done (or a rest day): keeps the streak. */
  kept: boolean;
  activeMinutes: number;
  /** Rough minutes still to do today. */
  minutesLeft: number;
}

export interface History {
  records: Record<string, DayRecord>;
  walks: WalkRecord[];
  logs: WorkoutLogEntry[];
}

const BASE_WALK = { sitting: 15, some: 20, active: 30, trained: 40, athlete: 50 } as const;

/** One small habit a day, with a practical detail where there is one (empty = none shown). */
const HABITS: Record<Goal, [string, string][]> = {
  energy: [
    ['Vegetables with dinner', 'Any kind counts, frozen included'],
    ['A glass of water with each meal', 'Three glasses by the end of the day'],
    ['Get outside for 10 minutes', ''],
    ['Fruit instead of a sweet snack', 'Keep some where you can see it'],
    ['Protein with dinner', 'A palm-size portion is enough'],
    ['No coffee after 2 PM', 'Caffeine stays with you for about six hours'],
    ['Lights out by 11', 'Start winding down around 10:30'],
  ],
  weight: [
    ['Half the plate vegetables at dinner', 'Protein and carbs share the other half'],
    ['Water instead of a sugary drink', 'Sparkling water counts'],
    ['Protein with every meal', ''],
    ['Stop eating when you feel nearly full', 'Slow down for the last few bites'],
    ['Fruit for dessert', 'Berries, an apple, whatever you have'],
    ['Cook one meal at home', ''],
    ['Nothing to eat after dinner', 'A cup of tea helps'],
  ],
  strength: [
    ['Protein with every meal', ''],
    ['A handful of nuts as a snack', 'About what fits in your palm'],
    ['Yogurt or milk after the session', ''],
    ['A palm-size portion of protein at dinner', 'Chicken, fish, tofu or beans'],
    ['Eggs, beans or fish at lunch', ''],
    ['A glass of water with each meal', 'Three glasses by the end of the day'],
    ['Lights out by 11', ''],
  ],
  habit: [
    ['Put your walking shoes by the door', ''],
    ['Refill your water bottle twice', 'Keep it where you work'],
    ['Take the stairs once today', ''],
    ['Walk while you take a phone call', ''],
    ['Fruit instead of a sweet snack', 'Keep some where you can see it'],
    ['Water instead of a sugary drink', 'Sparkling water counts'],
    ['Plan tomorrow’s walk time', 'Put it in your calendar like a meeting'],
  ],
  mood: [
    ['10 minutes outside without your phone', ''],
    ['Eat lunch away from your desk', ''],
    ['Lights out by 11', ''],
    ['Message a friend', ''],
    ['No screens in the last half hour before bed', 'A book or music instead'],
    ['A slow cup of tea, nothing else', ''],
    ['Write down one good thing from today', ''],
  ],
};

/** A rough step count for a walk of this length, for a sense of scale. */
export function stepsFor(minutes: number): number {
  return Math.round((minutes * 100) / 250) * 250;
}

export function weekNumber(settings: PlanSettings, date: string): number {
  const start = parseLocalDate(mondayOf(settings.startDate)).getTime();
  const here = parseLocalDate(mondayOf(date)).getTime();
  return Math.floor(Math.round((here - start) / 86400000) / 7) + 1;
}

function walksOn(walks: WalkRecord[], date: string): WalkRecord[] {
  return walks.filter(w => localDate(new Date(w.date)) === date && w.activityType !== 'cycle');
}

export function walkMinutesOn(walks: WalkRecord[], date: string): number {
  return Math.round(walksOn(walks, date).reduce((s, w) => s + w.durationSeconds, 0) / 60);
}

export const DEFAULT_STEP_GOAL = 8000;

/** Walk length the plan starts from before any weekly changes. */
export function startWalkMinutes(settings: PlanSettings): number {
  return settings.walkMinutes ?? BASE_WALK[settings.level];
}

function strengthCount(settings: PlanSettings, week: number): number {
  const n = settings.days.length;
  if (n <= 1) return 0;
  if (week <= 1) return 1;
  if (settings.goal === 'strength') return Math.min(3, n - 1);
  return Math.min(2, n - 1);
}

/** Which of the active days carry a strength session, spread through the week. */
export function strengthDays(settings: PlanSettings, week: number): number[] {
  if (settings.strengthDays) return settings.strengthDays.filter(d => settings.days.includes(d));
  const days = [...settings.days].sort((a, b) => a - b);
  const k = strengthCount(settings, week);
  if (!k) return [];
  const picks = new Set<number>();
  for (let i = 0; i < k; i++) picks.add(days[Math.min(days.length - 1, Math.floor(((i + 0.5) * days.length) / k))]);
  return [...picks];
}

/**
 * Walk step-ups earned before `week`: +1 for each finished week where most active days were kept,
 * −1 for weeks where under 40% were. Never below one step under the starting length.
 */
export function walkSteps(settings: PlanSettings, history: History, week: number): number {
  if (settings.adapt === false) return 0;
  let steps = 0;
  const firstMonday = mondayOf(settings.startDate);
  for (let w = 1; w < week; w++) {
    const monday = addDays(firstMonday, (w - 1) * 7);
    // only weeks that are over count; the future isn't a missed week
    if (addDays(monday, 6) >= localDate()) break;
    let planned = 0;
    let kept = 0;
    let hard = 0;
    for (const d of settings.days) {
      const date = addDays(monday, d);
      if (date < settings.startDate) continue;
      planned++;
      const rec = history.records[date];
      const walked = walkMinutesOn(history.walks, date) > 0;
      if (walked || (rec && Object.keys(rec.done).length > 0)) kept++;
      if (rec?.feel && Object.values(rec.feel).includes('hard')) hard++;
    }
    // a first week joined on a Thursday has too few days to judge
    if (planned < 2) continue;
    const rate = kept / planned;
    if (rate >= 0.8 && hard <= 1) steps++;
    else if (rate < 0.4) steps--;
  }
  return Math.max(-1, steps);
}

export function baseWalkMinutes(settings: PlanSettings, history: History, week: number): number {
  const minutes = startWalkMinutes(settings) + 5 * walkSteps(settings, history, week);
  return Math.max(10, Math.min(settings.minutes, minutes));
}

function pickSession(settings: PlanSettings, history: History, date: string, avoid: SessionId[]): SessionId {
  // rotate through the sessions in order of how many have been done
  const doneCount = Object.values(history.records).filter(r => r.date < date && r.done.strength).length;
  // days ahead of today count the strength days planned before them, so a week ahead doesn't repeat one session
  let ahead = 0;
  for (let d = localDate(); d < date; d = addDays(d, 1)) {
    if (d >= settings.startDate && !history.records[d]?.done.strength && strengthDays(settings, weekNumber(settings, d)).includes(weekdayIndex(d))) ahead++;
  }
  // take turns through the chosen split; the rest are fallbacks if those muscles still need rest
  const turns = rotationFor(settings.strengthFocus, settings.customSplit);
  const rotation = turns.map((_, i) => turns[(doneCount + ahead + i) % turns.length]);
  const order: SessionId[] = [...rotation, ...(['upper', 'lower', 'core'] as SessionId[]).filter(id => !rotation.includes(id))];
  const today = date === localDate();
  const recovery = today ? computeMuscleRecoveryMap(history.logs) : null;
  for (const id of order) {
    if (avoid.includes(id)) continue;
    if (recovery) {
      const muscles = buildSession(id, settings).muscles;
      if (muscles.some(m => recovery[m].recoveryPercent < 70)) continue;
    }
    return id;
  }
  return order.find(id => !avoid.includes(id)) || 'core';
}

/** How a session is described: what it needs. */
function equipmentWord(settings: PlanSettings): string {
  return settings.equipment === 'gym' ? 'at the gym' : settings.equipment === 'dumbbells' ? 'with dumbbells' : 'no equipment';
}

export function planDay(settings: PlanSettings, history: History, date: string): DayPlan {
  const week = weekNumber(settings, date);
  const rec: DayRecord = history.records[date] || { date, done: {} };
  const walkedMinutes = walkMinutesOn(history.walks, date);
  const sessionMinutes = Object.values(rec.minutes || {}).reduce((s, m) => s + m, 0);

  if (date < settings.startDate) {
    return {
      date, kind: 'before', week, light: false, headline: 'Before your plan started', tasks: [],
      doneCount: 0, total: 0, complete: false, kept: false, activeMinutes: walkedMinutes + sessionMinutes, minutesLeft: 0,
    };
  }

  const isActive = settings.days.includes(weekdayIndex(date));
  const yesterday = history.records[addDays(date, -1)];
  const checkin = yesterday?.checkin;
  const habitList = HABITS[settings.goal];
  const [habitTitle, habitTip] = habitList[(weekdayIndex(date) + week) % habitList.length];
  const dayWalks = walksOn(history.walks, date);
  const lastWalkAt = dayWalks.length ? dayWalks.map(w => w.date).sort().pop() : undefined;
  const tasks: Task[] = [];

  let light = false;
  let reason: string | undefined;
  let headline: string;

  if (!isActive) {
    headline = 'Rest day.';
    const stretch = buildSession('stretch', settings);
    tasks.push({
      id: 'stretch', kind: 'stretch', title: `${stretch.minutes} min stretch`, minutes: stretch.minutes, session: stretch, optional: true,
      done: !!rec.done.stretch, doneAt: rec.done.stretch, note: `Optional, ${stretch.moves.length} gentle moves`,
    });
  } else {
    let walk = baseWalkMinutes(settings, history, week);
    const avoid: SessionId[] = [];
    const tired = checkin && (checkin.energy <= 2 || checkin.sore === 'everywhere' || checkin.sleep === 1);
    if (checkin?.sore === 'legs') avoid.push('lower');
    if (checkin?.sore === 'arms') avoid.push('upper');
    if (checkin?.sore === 'back') avoid.push('core', 'upper');

    if (tired && !rec.fullDay) {
      light = true;
      walk = Math.max(10, Math.round((walk * 0.6) / 5) * 5);
      reason = checkin!.energy <= 2 ? 'You were low on energy last night, so today is easier.' : checkin!.sleep === 1 ? 'You slept badly, so today is easier.' : 'You were sore all over last night, so today is easier.';
    } else if (checkin?.sore === 'legs' && !rec.fullDay) {
      light = true;
      walk = Math.max(10, walk - 5);
      reason = 'Your legs were sore last night, so the walk is a little shorter.';
    } else if (yesterday?.feel?.walk === 'hard' && !rec.fullDay) {
      walk = Math.max(10, walk - 5);
      reason = 'Yesterday’s walk felt hard, so today’s is 5 minutes shorter.';
    }

    const hasStrength = strengthDays(settings, week).includes(weekdayIndex(date));
    let session: Session | undefined;
    if (hasStrength) {
      session = light ? buildSession('stretch', settings) : buildSession(pickSession(settings, history, date, avoid), settings);
      walk = Math.max(10, Math.min(walk, settings.minutes - session.minutes));
    }
    const hasWalk = !settings.walkDays || settings.walkDays.includes(weekdayIndex(date)) || !session;

    const walkDoneAuto = walkedMinutes >= Math.round(walk * 0.75);
    if (hasWalk) tasks.push({
      id: 'walk', kind: 'walk', title: `${walk} min walk`, minutes: walk,
      done: walkDoneAuto || !!rec.done.walk, auto: walkDoneAuto && !rec.done.walk,
      progressMinutes: walkedMinutes,
      doneAt: rec.done.walk ?? (walkDoneAuto ? lastWalkAt : undefined),
      note: `About ${stepsFor(walk).toLocaleString()} steps`,
    });
    if (session) {
      tasks.push({
        id: 'strength', kind: session.id === 'stretch' ? 'stretch' : 'strength',
        title: session.id === 'stretch' ? `${session.minutes} min stretch` : `${session.minutes} min ${session.title.toLowerCase()}`,
        minutes: session.minutes, session, done: !!rec.done.strength, doneAt: rec.done.strength,
        note: session.id === 'stretch'
          ? `${session.moves.length} gentle moves in place of strength`
          : `${session.moves.length} moves, ${equipmentWord(settings)}`,
      });
    }
    headline = light
      ? 'A lighter day today.'
      : session
        ? hasWalk ? `A walk and a short ${session.title.toLowerCase()} session.` : `${session.title} session today.`
        : 'Just a walk today.';
  }

  if (settings.foodTips) tasks.push({ id: 'habit', kind: 'habit', title: habitTitle, note: habitTip, done: !!rec.done.habit, doneAt: rec.done.habit });

  const required = tasks.filter(t => !t.optional);
  const doneCount = required.filter(t => t.done).length;
  const complete = required.length > 0 && doneCount === required.length;
  const kept = !isActive || tasks.some(t => t.done && t.kind !== 'habit');

  if (isActive && complete) headline = 'Everything done for today.';
  const minutesLeft = required.filter(t => !t.done && t.minutes)
    .reduce((s, t) => s + Math.max(0, (t.minutes ?? 0) - (t.kind === 'walk' ? t.progressMinutes ?? 0 : 0)), 0);

  return {
    date, kind: isActive ? 'active' : 'rest', week, light, headline, reason, tasks,
    doneCount, total: required.length, complete, kept, activeMinutes: walkedMinutes + sessionMinutes, minutesLeft,
  };
}

/** Days in a row kept. Rest days count; today only counts once something is done. */
export function streak(settings: PlanSettings, history: History, today = localDate()): number {
  let count = 0;
  let activeDays = 0;
  // an active day that isn't done yet doesn't break anything
  let date = planDay(settings, history, today).kept ? today : addDays(today, -1);
  for (let i = 0; i < 400 && date >= settings.startDate; i++) {
    const plan = planDay(settings, history, date);
    if (!plan.kept) break;
    count++;
    if (plan.kind === 'active') activeDays++;
    date = addDays(date, -1);
  }
  // rest days extend a streak, they can't make one on their own
  return activeDays ? count : 0;
}

export type WeekDayState = 'done' | 'partial' | 'rest' | 'missed' | 'today' | 'upcoming' | 'before';

export function weekStates(settings: PlanSettings, history: History, anyDate: string, today = localDate()) {
  const monday = mondayOf(anyDate);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const plan = planDay(settings, history, date);
    let state: WeekDayState;
    if (plan.kind === 'before') state = 'before';
    else if (date > today) state = plan.kind === 'rest' ? 'rest' : 'upcoming';
    else if (plan.kind === 'rest') state = 'rest';
    else if (plan.complete) state = 'done';
    else if (plan.kept) state = 'partial';
    else state = date === today ? 'today' : 'missed';
    return { date, state, plan };
  });
}

export function activeMinutesOn(history: History, date: string): number {
  const rec = history.records[date];
  return walkMinutesOn(history.walks, date) + Object.values(rec?.minutes || {}).reduce((s, m) => s + m, 0);
}

const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function describe(plan: DayPlan): string {
  const titles = plan.tasks.filter(t => t.kind !== 'habit' && !t.optional).map(t => t.title);
  return titles.length ? titles.join(' and ') : 'Rest';
}

/** What tomorrow holds, and why it looks that way. */
export function tomorrowPreview(settings: PlanSettings, history: History, today = localDate()) {
  const date = addDays(today, 1);
  const plan = planDay(settings, history, date);
  const todayPlan = planDay(settings, history, today);
  let summary = plan.kind === 'rest' ? 'Rest day' : describe(plan).replace(/^./, c => c.toUpperCase());
  let reason = plan.reason;

  if (!reason && weekdayIndex(date) === 0) {
    const before = baseWalkMinutes(settings, history, plan.week - 1);
    const now = baseWalkMinutes(settings, history, plan.week);
    reason = now > before
      ? `A new week. Walks step up to ${now} minutes because this week went well.`
      : now < before
        ? `A new week. Walks ease back to ${now} minutes to help you get going again.`
        : settings.adapt === false
          ? `A new week. Walks stay at ${now} minutes.`
          : `A new week, still ${now} minutes. Do 4 of every 5 planned days and it goes up 5.`;
  }
  if (!reason && plan.kind === 'rest') {
    for (let i = 2; i <= 7; i++) {
      const d = addDays(today, i);
      const p = planDay(settings, history, d);
      if (p.kind === 'active') { reason = `Next up on ${DAY[weekdayIndex(d)]}: ${describe(p).toLowerCase()}.`; break; }
    }
  }
  if (!reason && plan.kind === 'active') {
    const walk = plan.tasks.find(t => t.kind === 'walk')?.minutes ?? 0;
    const todayWalk = todayPlan.tasks.find(t => t.kind === 'walk')?.minutes ?? 0;
    const strength = plan.tasks.find(t => t.kind === 'strength');
    if (strength?.session) reason = `${strength.session.title}: ${strength.session.moves.length} moves, ${equipmentWord(settings)}.`;
    else if (todayWalk && walk > todayWalk) reason = `${walk - todayWalk} minutes longer than today.`;
    else if (todayWalk && walk < todayWalk) reason = `${todayWalk - walk} minutes shorter than today.`;
  }
  return { date, plan, summary, reason };
}

/** A short, honest note about the week, written from the numbers. */
export function weeklyNote(settings: PlanSettings, history: History, today = localDate()): string {
  const monday = mondayOf(today);
  const thisWeek = Array.from({ length: weekdayIndex(today) + 1 }, (_, i) => activeMinutesOn(history, addDays(monday, i))).reduce((a, b) => a + b, 0);
  const lastWeekSameDays = Array.from({ length: weekdayIndex(today) + 1 }, (_, i) => activeMinutesOn(history, addDays(monday, i - 7))).reduce((a, b) => a + b, 0);
  const week = weekNumber(settings, today);
  const next = baseWalkMinutes(settings, history, week + 1);
  const now = baseWalkMinutes(settings, history, week);

  if (week === 1) {
    return thisWeek > 0
      ? `${thisWeek} active ${thisWeek === 1 ? 'minute' : 'minutes'} in your first week so far.${settings.adapt === false ? '' : ' Walk length is reviewed on Sunday.'}`
      : `Week 1, nothing logged yet.${settings.adapt === false ? '' : ' Walk length is reviewed on Sunday.'}`;
  }
  let note = lastWeekSameDays > 0
    ? thisWeek >= lastWeekSameDays
      ? `${thisWeek - lastWeekSameDays} more active ${thisWeek - lastWeekSameDays === 1 ? 'minute' : 'minutes'} than this point last week.`
      : `${lastWeekSameDays - thisWeek} fewer active minutes than this point last week.`
    : `${thisWeek} active ${thisWeek === 1 ? 'minute' : 'minutes'} so far this week.`;
  if (next > now) note += ` On this pace walks go to ${next} minutes next week.`;
  return note;
}

export function nextTask(plan: DayPlan): Task | undefined {
  return plan.tasks.find(t => !t.done && !t.optional && t.kind !== 'habit');
}

export function datesBack(n: number, today = localDate()): string[] {
  return Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));
}

export { localDate };
