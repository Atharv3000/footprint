import { useCallback, useEffect, useMemo, useState } from 'react';
import { DeviceEventEmitter } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { milestones } from '@/constants/coach/milestones';
import { baseWalkMinutes } from '@/constants/coach/plan';
import { mondayOf } from '@/constants/coach/store';
import {
  acceptFriendRequest, declineFriendRequest, getOrCreateMyUsername, loadFriendRequests, loadFriends, loadFriendsOf, loadGroups,
  type FriendRequest, type FriendUser, type SocialGroup,
} from '@/constants/socialEngine';
import { firstName, groupMembers, groupProgress, myWeeklySteps } from './social';

export const INBOX_CHANGED = 'footprint:inbox-changed';
const KEY = (uid: string) => `@footprint_coach_inbox_v1_${uid}`;

interface InboxState {
  /** Everything at or before this time has been seen. */
  seenAt: string;
  /** Item id → when the app first noticed it, for items with no time of their own. */
  firstSeen: Record<string, string>;
}

/** "Friends with Sarah", "Friends with Sarah and Alex", "3 mutual friends". */
export function mutualLine(names?: string[]): string {
  if (!names?.length) return '';
  return names.length <= 2 ? `Friends with ${names.join(' and ')}` : `${names.length} mutual friends`;
}

export type InboxTint = 'accent' | 'amber' | 'violet' | 'sky';

export interface InboxItem {
  id: string;
  kind: 'request' | 'walking' | 'milestone' | 'plan' | 'group';
  at: string;
  title: string;
  body?: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: InboxTint;
  request?: FriendRequest;
  friend?: FriendUser;
  /** Needs an answer, so it counts as unread until handled. */
  action?: boolean;
}

async function loadState(uid: string): Promise<InboxState | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY(uid));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Friend requests, friends out walking, milestones, plan changes and group goals, newest first. */
export function useInbox() {
  const { user, profile } = useAuth();
  const { settings, history, today, plan } = useCoach();
  const [me, setMe] = useState('');
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [friends, setFriends] = useState<FriendUser[]>([]);
  /** Sender's username → the friends you already share with them. */
  const [mutuals, setMutuals] = useState<Record<string, string[]>>({});
  const [group, setGroup] = useState<SocialGroup | null>(null);
  const [state, setState] = useState<InboxState | null>(null);

  const reload = useCallback(async () => {
    if (!user) return;
    const username = await getOrCreateMyUsername(user.id, profile.name).catch(() => '');
    setMe(username);
    const [reqs, fr, groups, st] = await Promise.all([
      loadFriendRequests(user.id).catch(() => [] as FriendRequest[]),
      loadFriends(user.id).catch(() => [] as FriendUser[]),
      loadGroups(user.id).catch(() => [] as SocialGroup[]),
      loadState(user.id),
    ]);
    const incoming = reqs.filter(r => r.status === 'pending' && r.toUsername === username);
    setRequests(incoming);
    Promise.all(incoming.map(async r => {
      const theirs = await loadFriendsOf(user.id, r.fromUsername).catch(() => []);
      return [r.fromUsername, fr.filter(f => theirs.some(t => t.username === f.username)).map(f => firstName(f.displayName))] as const;
    })).then(rows => setMutuals(Object.fromEntries(rows))).catch(() => {});
    setFriends(fr);
    setGroup(groups.find(g => g.memberUsernames.includes(username)) ?? null);
    // first run: start with nothing unread instead of a backlog
    setState(st ?? { seenAt: new Date().toISOString(), firstSeen: {} });
  }, [user, profile.name]);

  useEffect(() => {
    reload();
    const sub = DeviceEventEmitter.addListener(INBOX_CHANGED, reload);
    return () => sub.remove();
  }, [reload]);

  const raw = useMemo(() => {
    const items: (Omit<InboxItem, 'at'> & { at?: string })[] = [];
    for (const r of requests) {
      items.push({
        id: `request-${r.id}`, kind: 'request', at: r.sentAt, action: true, request: r,
        title: `${r.fromDisplayName || `@${r.fromUsername}`} wants to be friends`, body: mutualLine(mutuals[r.fromUsername]) || `@${r.fromUsername}`,
        icon: 'person-add', tint: 'violet',
      });
    }
    for (const f of friends.filter(x => x.isWalkingNow)) {
      items.push({
        id: `walking-${f.username}-${today}`, kind: 'walking', friend: f,
        title: `${firstName(f.displayName)} is out walking`,
        body: f.dailySteps ? `${f.dailySteps.toLocaleString()} steps so far today` : undefined,
        icon: 'walk', tint: 'accent',
      });
    }
    if (settings) {
      for (const m of milestones(settings, history, today).filter(x => x.earned)) {
        items.push({ id: `milestone-${m.id}`, kind: 'milestone', title: `New milestone: ${m.title}`, icon: 'medal', tint: 'amber' });
      }
      if (plan && plan.week > 1) {
        const now = baseWalkMinutes(settings, history, plan.week);
        const before = baseWalkMinutes(settings, history, plan.week - 1);
        if (now !== before) {
          items.push({
            id: `walk-length-week-${plan.week}`, kind: 'plan', at: `${mondayOf(today)}T06:00:00`,
            title: now > before ? `Walks go up to ${now} minutes this week` : `Walks drop to ${now} minutes this week`,
            body: now > before ? 'You did at least 4 of every 5 planned days last week.' : 'Last week you did fewer than 2 of every 5 planned days.',
            icon: now > before ? 'trending-up' : 'trending-down', tint: 'sky',
          });
        }
      }
      if (plan?.light && plan.reason) {
        items.push({ id: `light-${today}`, kind: 'plan', at: `${today}T06:00:00`, title: 'Today’s plan is lighter', body: plan.reason, icon: 'leaf', tint: 'sky' });
      }
    }
    if (group && me) {
      const members = groupMembers(group, friends, { username: me, name: profile.name }, myWeeklySteps(history.walks, today));
      const progress = groupProgress(group, members);
      if (progress.pct >= 1) {
        items.push({
          id: `group-${group.id}-${mondayOf(today)}`, kind: 'group', title: `${group.name} reached this week’s goal`,
          body: progress.line, icon: 'people', tint: 'accent',
        });
      }
    }
    return items;
  }, [requests, mutuals, friends, settings, history, today, plan, group, me, profile.name]);

  // give items without a time of their own the moment they first showed up
  useEffect(() => {
    if (!user || !state) return;
    const missing = raw.filter(i => !i.at && !state.firstSeen[i.id]);
    if (!missing.length) return;
    const now = new Date().toISOString();
    const next = { ...state, firstSeen: { ...state.firstSeen } };
    for (const i of missing) next.firstSeen[i.id] = now;
    setState(next);
    AsyncStorage.setItem(KEY(user.id), JSON.stringify(next)).catch(() => {});
  }, [raw, state, user]);

  const items: InboxItem[] = useMemo(() => {
    if (!state) return [];
    return raw
      .map(i => ({ ...i, at: i.at ?? state.firstSeen[i.id] ?? new Date().toISOString() }) as InboxItem)
      // older than two weeks is no longer news, unless it still needs an answer
      .filter(i => i.action || Date.parse(i.at) > Date.now() - 14 * 86400000)
      .sort((a, b) => Number(!!b.action) - Number(!!a.action) || Date.parse(b.at) - Date.parse(a.at));
  }, [raw, state]);

  const isUnread = useCallback((i: InboxItem) => !!i.action || (!!state && Date.parse(i.at) > Date.parse(state.seenAt)), [state]);
  const unread = items.filter(isUnread).length;

  const markSeen = useCallback(async () => {
    if (!user || !state) return;
    const next = { ...state, seenAt: new Date().toISOString() };
    await AsyncStorage.setItem(KEY(user.id), JSON.stringify(next)).catch(() => {});
    DeviceEventEmitter.emit(INBOX_CHANGED);
  }, [user, state]);

  const answer = useCallback(async (r: FriendRequest, accept: boolean) => {
    if (!user) return;
    await (accept ? acceptFriendRequest(user.id, r.id) : declineFriendRequest(user.id, r.id)).catch(() => {});
    DeviceEventEmitter.emit(INBOX_CHANGED);
  }, [user]);

  return { items, unread, isUnread, seenAt: state?.seenAt, markSeen, answer, reload };
}

/** "Just now", "12 min ago", "3 h ago", "Yesterday", "Mon 8 Dec". */
export function timeAgo(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const min = Math.round((now - t) / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  const d = new Date(t);
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  if (t >= todayStart.getTime()) return `${h} h ago`;
  if (t >= todayStart.getTime() - 86400000) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
