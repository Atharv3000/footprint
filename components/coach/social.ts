import { DEFAULT_COMMUNITY_USERS, type FriendUser, type SocialGroup } from '@/constants/socialEngine';
import type { WalkRecord } from '@/constants/walkStorage';
import { addDays, localDate, mondayOf } from '@/constants/coach/store';
import { isStarter } from '@/constants/coach/starter';

export interface Member {
  username: string;
  name: string;
  color?: string;
  steps: number;
  isMe: boolean;
}

/** Steps from your own walks this week (the only step data this app records itself). Sample starter walks never count: friends see this. */
export function myWeeklySteps(walks: WalkRecord[], today = localDate()): number {
  const monday = mondayOf(today);
  const sunday = addDays(monday, 6);
  return walks.filter(w => { if (isStarter(w.id)) return false; const d = localDate(new Date(w.date)); return d >= monday && d <= sunday; }).reduce((s, w) => s + (w.steps || 0), 0);
}

export function groupMembers(group: SocialGroup, friends: FriendUser[], me: { username: string; name: string }, mySteps: number): Member[] {
  const known = new Map<string, FriendUser>();
  [...DEFAULT_COMMUNITY_USERS, ...friends].forEach(f => known.set(f.username, f));
  const others = group.memberUsernames.filter(u => u !== me.username).map(u => {
    const f = known.get(u);
    return { username: u, name: f?.displayName ?? u, color: f?.avatarColor, steps: f?.weeklySteps ?? 0, isMe: false };
  });
  // alphabetical, never by amount: the group is a team, not a table
  others.sort((a, b) => a.name.localeCompare(b.name));
  return [{ username: me.username, name: 'You', steps: mySteps, isMe: true }, ...others];
}

export const DEFAULT_GROUP_STEPS = 5000;

/** Steps per person per day the group aims for. */
export function groupStepsPerDay(group?: SocialGroup | null): number {
  return group?.goal?.stepsPerDay ?? DEFAULT_GROUP_STEPS;
}

/** The team's weekly step total to reach (what 'together' groups aim for). */
export function groupGoal(members: Member[], group?: SocialGroup | null): number {
  return members.length * groupStepsPerDay(group) * 7;
}

export function isAdmin(group: SocialGroup, userId?: string): boolean {
  return !!userId && (group.createdById === userId || !!group.adminIds?.includes(userId));
}

/**
 * Where the group stands this week. Together: share of the team total. Each: the average of how far
 * each member is towards their own target, plus how many have made it.
 */
export function groupProgress(group: SocialGroup, members: Member[]) {
  const each = groupStepsPerDay(group) * 7;
  const total = members.reduce((s, m) => s + m.steps, 0);
  if (group.goal?.kind === 'each') {
    const reached = members.filter(m => m.steps >= each).length;
    const pct = members.length ? members.reduce((s, m) => s + Math.min(1, m.steps / each), 0) / members.length : 0;
    return { kind: 'each' as const, pct, total, target: each, reached, line: `${reached} of ${members.length} reached ${each.toLocaleString()} steps` };
  }
  const target = members.length * each;
  return { kind: 'team' as const, pct: target ? total / target : 0, total, target, reached: total >= target ? members.length : 0, line: `${total.toLocaleString()} of ${target.toLocaleString()} steps` };
}

export const MIN_GROUP_STEPS = 2000;
export const MAX_GROUP_STEPS = 20000;

/**
 * Next week's daily target from how this week went. Met it: up 2.5%, plus a quarter of the overshoot,
 * at most 10%. Missed it: down 15% of the shortfall, at most 10%, so a near miss changes little.
 * Rounded to 250 steps; a change under that rounds to none.
 */
export function adjustGroupSteps(stepsPerDay: number, pct: number): number {
  const change = pct >= 1 ? Math.min(0.1, 0.025 + (pct - 1) * 0.25) : -Math.min(0.1, (1 - pct) * 0.15);
  const next = Math.round((stepsPerDay * (1 + change)) / 250) * 250;
  return Math.max(MIN_GROUP_STEPS, Math.min(MAX_GROUP_STEPS, next));
}

/** The target always moves each Monday; an admin can still set the number by hand at any time. */
export function isAdaptive(_group?: SocialGroup | null): boolean {
  return true;
}

/**
 * What to save for the group's week, or null if nothing changed. Keeps this week's progress and each
 * member's steps current; on the first look in a new week it files last week (adding each member's
 * steps to their all-time total) and sets the new target from how that week ended.
 */
export function rollGroupWeek(group: SocialGroup, pct: number, members: Member[], today = localDate()) {
  const week = mondayOf(today);
  const t = group.tracking;
  const rounded = Math.round(pct * 1000) / 1000;
  const steps = Object.fromEntries(members.map(m => [m.username, m.steps]));
  if (!t || t.week === week) {
    const same = t && Math.abs(t.pct - rounded) < 0.005 && JSON.stringify(t.steps ?? {}) === JSON.stringify(steps);
    return same ? null : { tracking: { week, pct: rounded, steps } };
  }
  const was = groupStepsPerDay(group);
  const goal = { kind: group.goal?.kind ?? 'team' as const, stepsPerDay: adjustGroupSteps(was, t.pct) };
  const goalLog = [...(group.goalLog ?? []), { week: t.week, stepsPerDay: was, pct: t.pct }].slice(-12);
  const memberTotals = { ...(group.memberTotals ?? {}) };
  for (const [u, n] of Object.entries(t.steps ?? {})) memberTotals[u] = (memberTotals[u] ?? 0) + n;
  // the new week starts from zero
  return { goal, goalLog, memberTotals, tracking: { week, pct: 0, steps: {} } };
}

/** Steps since joining: finished weeks plus this one. */
export function allTimeSteps(group: SocialGroup, m: Member): number {
  return (group.memberTotals?.[m.username] ?? 0) + m.steps;
}

/** One line on how the target moved, for the goal card. */
export function goalChangeLine(group: SocialGroup): string | null {
  const last = group.goalLog?.[group.goalLog.length - 1];
  if (!last) return null;
  const now = groupStepsPerDay(group);
  const diff = now - last.stepsPerDay;
  const how = `Last week ${Math.round(last.pct * 100)}%`;
  return diff === 0 ? `${how}, so the target stayed at ${now.toLocaleString()} a day.`
    : `${how}, so the target went ${diff > 0 ? 'up' : 'down'} ${Math.abs(diff).toLocaleString()} to ${now.toLocaleString()} a day.`;
}

/** How much of the week (Monday 00:00 to Sunday 24:00) has gone, 0–1. */
export function weekElapsed(now = new Date()): number {
  const day = (now.getDay() + 6) % 7;
  return Math.min(1, (day + (now.getHours() + now.getMinutes() / 60) / 24) / 7);
}

/**
 * Whether the group will make it at its current pace. Together: the team total projected to Sunday.
 * Each: how many members are on pace for their own target.
 */
export function groupOutlook(group: SocialGroup, members: Member[], now = new Date()) {
  const p = groupProgress(group, members);
  const elapsed = Math.max(weekElapsed(now), 1 / 28);
  const daysLeft = Math.max(1, Math.ceil(7 - elapsed * 7));
  if (p.pct >= 1) return { reached: true, onTrack: true, line: 'Goal reached' };
  if (p.kind === 'each') {
    const onPace = members.filter(m => m.steps >= p.target || m.steps / elapsed >= p.target).length;
    const ok = onPace === members.length;
    return { reached: false, onTrack: ok, line: ok ? 'Everyone on track' : `${onPace} of ${members.length} on track` };
  }
  const projected = p.pct / elapsed;
  if (projected >= 1) return { reached: false, onTrack: true, line: `On track for ~${Math.round(Math.min(projected, 9.99) * 100)}%` };
  const each = Math.ceil((p.target - p.total) / daysLeft / Math.max(1, members.length) / 50) * 50;
  return { reached: false, onTrack: false, line: `Behind · ${each.toLocaleString()} a day each to catch up` };
}

/** Ranked for the leaderboard: by this week's steps or by steps since joining. */
export function orderMembers(group: SocialGroup, members: Member[], by: 'week' | 'all' = 'week'): Member[] {
  const v = (m: Member) => (by === 'all' ? allTimeSteps(group, m) : m.steps);
  return [...members].sort((a, b) => v(b) - v(a) || a.name.localeCompare(b.name));
}

const GROUP_COLORS = ['#f97316', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#eab308', '#6366f1'];
/** A steady colour per group for its initial when it has no picture. */
export function groupColor(group: Pick<SocialGroup, 'id' | 'name'>): string {
  const key = group.id || group.name;
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return GROUP_COLORS[h % GROUP_COLORS.length];
}

export function friendStatus(f: FriendUser): string {
  if (f.isWalkingNow) return f.currentActivity === 'run' ? 'Running now' : f.currentActivity === 'cycle' ? 'Cycling now' : 'Walking now';
  const t = Date.parse(f.lastActive);
  if (!Number.isNaN(t)) {
    const days = Math.floor((Date.now() - t) / 86400000);
    if (days <= 0) return 'Active today';
    if (days === 1) return 'Active yesterday';
    return `Active ${days} days ago`;
  }
  return f.lastActive ? `Active ${f.lastActive.toLowerCase()}` : '';
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

/** "Walking now · 3,600 steps today" or "6,400 steps today · active 2 hours ago". */
export function friendLine(f: FriendUser): string {
  const steps = f.dailySteps ? `${f.dailySteps.toLocaleString()} steps today` : '';
  if (f.isWalkingNow) {
    const what = f.currentActivity === 'run' ? 'Running now' : f.currentActivity === 'cycle' ? 'Cycling now' : 'Walking now';
    return steps ? `${what} · ${steps}` : what;
  }
  const status = friendStatus(f);
  return steps ? `${steps} · ${status.toLowerCase()}` : status || 'Not active yet today';
}

/** True when a friend has walked today (or is walking right now). */
export function friendActiveToday(f: FriendUser): boolean {
  if (f.isWalkingNow) return true;
  const t = Date.parse(f.lastActive);
  if (Number.isNaN(t)) return /just now|min|hour|today/i.test(f.lastActive || '') && (f.dailySteps ?? 0) > 0;
  return new Date(t).toDateString() === new Date().toDateString() && (f.dailySteps ?? 0) > 0;
}
