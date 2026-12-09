import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DeviceEventEmitter, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { nextTask, tomorrowPreview } from '@/constants/coach/plan';
import { parseLocalDate } from '@/constants/coach/store';
import { loadMealLogs, MEAL_LOGS_CHANGED, type MealLog } from '@/constants/nutritionStorage';
import { getOrCreateMyUsername, loadFriends, loadGroups, type FriendUser, type SocialGroup } from '@/constants/socialEngine';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { CheckinCard } from '@/components/coach/CheckinCard';
import { OPEN_MEAL_SHEET, useLauncher } from '@/components/coach/launch';
import { MEAL_NAMES, nextMealType } from '@/components/coach/MealSheet';
import { firstName as first, friendActiveToday, groupMembers, groupProgress, myWeeklySteps } from '@/components/coach/social';
import { useInbox } from '@/components/coach/inbox';
import { TaskCard } from '@/components/coach/TaskRow';
import { useWidgetData, Widgets } from '@/components/coach/Widgets';
import { Confetti } from '@/components/coach/Confetti';
import { Avatar, Button, GoalBar, haptic, Ring, Sheet, T, useCoachColors } from '@/components/coach/ui';
import { buildSession, type SessionId } from '@/constants/coach/sessions';

const WATER_GOAL = 8;

function greeting(h: number) {
  if (h < 5) return 'Still up';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names.join('');
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

const MEAL_ORDER = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 } as const;

export default function TodayScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user, profile } = useAuth();
  const { plan, settings, history, today, streak, record, toggleTask, setFullDay, addWater } = useCoach();
  const { startTask, startSession, walkActive } = useLauncher();
  const [pickWorkout, setPickWorkout] = useState(false);
  const inbox = useInbox();
  const [friends, setFriends] = useState<FriendUser[]>([]);
  const [group, setGroup] = useState<SocialGroup | null>(null);
  const [me, setMe] = useState('');
  const [meals, setMeals] = useState<MealLog[]>([]);
  const hour = new Date().getHours();

  useEffect(() => {
    if (!user) return;
    loadFriends(user.id).then(setFriends).catch(() => setFriends([]));
    getOrCreateMyUsername(user.id, profile.name).then(u => {
      setMe(u);
      loadGroups(user.id).then(gs => setGroup(gs.find(g => g.memberUsernames.includes(u)) ?? null)).catch(() => {});
    }).catch(() => {});
  }, [user, profile.name]);

  const loadMeals = useCallback(() => {
    loadMealLogs(today).then(ms => setMeals(ms.filter(m => !m.id.startsWith('demo_')).sort((a, b) => MEAL_ORDER[a.mealType] - MEAL_ORDER[b.mealType] || a.timestamp - b.timestamp))).catch(() => setMeals([]));
  }, [today]);
  useEffect(() => {
    loadMeals();
    const sub = DeviceEventEmitter.addListener(MEAL_LOGS_CHANGED, loadMeals);
    return () => sub.remove();
  }, [loadMeals]);

  // confetti and a buzz when the last task is ticked off
  const [confetti, setConfetti] = useState(0);
  const wasComplete = useRef<boolean | null>(null);
  useEffect(() => {
    if (!plan) return;
    if (wasComplete.current === false && plan.complete) { haptic.success(); setConfetti(n => n + 1); }
    wasComplete.current = plan.complete;
  }, [plan?.complete]);

  const tomorrow = useMemo(() => (settings ? tomorrowPreview(settings, history, today) : null), [settings, history, today]);
  const glance = useWidgetData();
  const groupInfo = useMemo(() => {
    if (!group) return null;
    const members = groupMembers(group, friends, { username: me, name: profile.name }, myWeeklySteps(history.walks, today));
    return { name: group.name, pct: Math.round(groupProgress(group, members).pct * 100) };
  }, [group, friends, me, profile.name, history.walks, today]);

  if (!plan || !settings) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  const next = nextTask(plan);
  const showCheckin = !record.checkin && (hour >= 18 || (plan.complete && hour >= 15));
  const activeFriends = friends.filter(friendActiveToday);
  const name = first(profile.name || user?.name || '').replace(/@.*/, '');
  const dateLabel = parseLocalDate(today).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });

  const water = record.water ?? 0;
  const showMeals = settings.mealLog ?? settings.foodTips;
  const showWater = settings.water ?? settings.foodTips;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 32, gap: 12 }} showsVerticalScrollIndicator={false}>
      {/* header */}
      <View style={{ paddingHorizontal: 4, marginBottom: 4, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T variant="callout" tone="secondary" style={{ flex: 1 }} numberOfLines={1}>{dateLabel}</T>
          {streak > 0 && (
            <Pressable onPress={() => router.navigate('/(tabs)/progress')} accessibilityRole="button" accessibilityLabel={`${streak} day streak`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, paddingHorizontal: 10, borderRadius: 16, backgroundColor: c.card }}>
              <Ionicons name="flame" size={14} color={c.amber} />
              <T variant="footnote" weight="bold" num color={c.amber}>{streak}</T>
            </Pressable>
          )}
          <Pressable onPress={() => { haptic.tap(); router.push('/inbox'); }} accessibilityRole="button"
            accessibilityLabel={inbox.unread ? `Notifications, ${inbox.unread} new` : 'Notifications'}
            style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.fillStrong : c.card })}>
            <Ionicons name={inbox.unread ? 'notifications' : 'notifications-outline'} size={19} color={c.text} />
            {inbox.unread > 0 && (
              <View style={{ position: 'absolute', top: -2, right: -3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: c.bg }}>
                <T variant="footnote" weight="bold" color="#fff" num style={{ fontSize: 10, lineHeight: 12 }}>{inbox.unread > 9 ? '9+' : inbox.unread}</T>
              </View>
            )}
          </Pressable>
          <Pressable onPress={() => router.navigate('/(tabs)/you')} accessibilityRole="button" accessibilityLabel="Your profile">
            <Avatar name={profile.name || 'You'} uri={profile.avatarUrl} size={36} />
          </Pressable>
        </View>
        <T variant="display" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{greeting(hour)}{name ? `, ${name}` : ''}</T>
      </View>

      {/* summary */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: c.card, borderRadius: 24, padding: 18 }}>
        <Ring size={88} stroke={9} progress={plan.total ? plan.doneCount / plan.total : plan.tasks.some(t => t.done) ? 1 : 0}>
          {plan.complete
            ? <Ionicons name="checkmark" size={32} color={c.accentInk} />
            : plan.kind === 'rest'
              ? <Ionicons name="moon" size={26} color={c.sky} />
              : <T variant="title" num>{`${plan.doneCount}/${plan.total}`}</T>}
        </Ring>
        <View style={{ flex: 1, gap: 9 }}>
          {[
            { icon: 'time-outline' as const, label: 'Active', value: plan.activeMinutes, target: plan.activeMinutes + plan.minutesLeft, unit: 'min' },
            { icon: 'footsteps-outline' as const, label: 'Steps', value: glance.steps, target: glance.stepGoal, unit: '' },
            { icon: 'calendar-outline' as const, label: 'This week', value: glance.kept, target: glance.planned, unit: glance.planned === 1 ? 'day' : 'days' },
          ].map(m => (
            <View key={m.label} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Ionicons name={m.icon} size={13} color={c.text2} />
                <T variant="footnote" tone="secondary" style={{ flex: 1 }}>{m.label}</T>
                <T variant="footnote" weight="semibold" num>{m.value.toLocaleString()}<T variant="footnote" tone="tertiary" num>{m.target ? ` / ${m.target.toLocaleString()}` : ''}{m.unit ? ` ${m.unit}` : ''}</T></T>
              </View>
              <GoalBar pct={m.target ? m.value / m.target : 0} height={5} />
            </View>
          ))}
          {(plan.reason || plan.light) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {!!plan.reason && <T variant="footnote" tone="secondary" style={{ flexShrink: 1 }}>{plan.reason}</T>}
              {plan.light && (
                <Pressable onPress={() => { haptic.tap(); setFullDay(true); }} hitSlop={8} accessibilityRole="button">
                  <T variant="footnote" tone="accent" weight="semibold">Do the full plan</T>
                </Pressable>
              )}
            </View>
          )}
        </View>
      </View>

      <Widgets />

      {showCheckin && <CheckinCard />}

      {/* plan */}
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8 }}>
        <T variant="title" style={{ fontSize: 18 }}>Today’s plan</T>
        <Pressable onPress={() => router.push('/week')} hitSlop={10} accessibilityRole="button">
          <T variant="callout" tone="accent" weight="semibold">This week</T>
        </Pressable>
      </View>
      {plan.tasks.map(t => (
        <TaskCard key={t.id} task={t} next={t === next} walking={walkActive}
          onToggle={() => toggleTask(t.id)}
          onStart={t.kind === 'walk' || t.session ? () => startTask(t) : undefined} />
      ))}
      {plan.kind === 'rest' && (
        <Button label="Go for a walk anyway" kind="secondary" icon="walk" onPress={() => startTask({ id: 'walk', kind: 'walk', title: 'Walk', minutes: 20, done: false })} />
      )}

      {/* shortcuts: badges, a workout of your own any time, and the plan */}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
        {([
          ['medal', 'Badges', () => router.push('/badges')],
          ['barbell', 'Workout', () => setPickWorkout(true)],
          ['options', 'Your plan', () => router.push('/plan-setup')],
        ] as [keyof typeof Ionicons.glyphMap, string, () => void][]).map(([icon, label, go]) => (
          <Pressable key={label} onPress={() => { haptic.tap(); go(); }} accessibilityRole="button" accessibilityLabel={label}
            style={({ pressed }) => ({ flex: 1, height: 46, borderRadius: 14, backgroundColor: c.fill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8, opacity: pressed ? 0.7 : 1 })}>
            <Ionicons name={icon} size={17} color={c.text2} />
            <T variant="footnote" weight="semibold" tone="secondary" numberOfLines={1}>{label}</T>
          </Pressable>
        ))}
      </View>

      {/* food and water */}
      {(showMeals || showWater) && (
        <View style={{ backgroundColor: c.card, borderRadius: 22, padding: 16, gap: 14 }}>
          {showMeals && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="restaurant" size={21} color={c.amber} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T variant="headline">{meals.length ? `${meals.length} ${meals.length === 1 ? 'meal' : 'meals'} logged` : 'Meals'}</T>
              <T variant="footnote" tone="secondary" numberOfLines={2}>
                {meals.length ? meals.map(m => m.title).join(', ') : 'Snap a photo or describe what you ate'}
              </T>
            </View>
            <Pressable onPress={() => { haptic.tap(); DeviceEventEmitter.emit(OPEN_MEAL_SHEET); }} accessibilityRole="button" accessibilityLabel={`Log ${MEAL_NAMES[nextMealType(meals, hour)]}`} hitSlop={6}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: c.fill, opacity: pressed ? 0.7 : 1 })}>
              <Ionicons name="add" size={18} color={c.text} />
              <T variant="callout" weight="semibold">Log {MEAL_NAMES[nextMealType(meals, hour)]}</T>
            </Pressable>
          </View>}
          {showMeals && showWater && <View style={{ height: 1, backgroundColor: c.separator }} />}
          {showWater && <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <T variant="callout" weight="semibold">Water</T>
              <T variant="callout" tone="secondary" num>{water} of {WATER_GOAL} glasses</T>
            </View>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {Array.from({ length: WATER_GOAL }, (_, i) => {
                const filled = i < water;
                return (
                  <Pressable key={i} onPress={() => { haptic.select(); addWater((i + 1 === water ? i : i + 1) - water); }}
                    accessibilityRole="button" accessibilityLabel={`${i + 1} ${i ? 'glasses' : 'glass'} of water`} hitSlop={4}
                    style={{ flex: 1, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: filled ? c.sky : c.fill }}>
                    <Ionicons name={filled ? 'water' : 'water-outline'} size={16} color={filled ? (c.isDark ? c.bg : '#fff') : c.text3} />
                  </Pressable>
                );
              })}
            </View>
          </View>}
        </View>
      )}

      {/* friends */}
      {(activeFriends.length > 0 || groupInfo) && (
        <Pressable onPress={() => router.navigate('/(tabs)/friends')} accessibilityRole="button"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: pressed ? c.fill : c.card, borderRadius: 22, padding: 16 })}>
          <View style={{ flexDirection: 'row' }}>
            {(activeFriends.length ? activeFriends : friends).slice(0, 3).map((f, i) => (
              <View key={f.username} style={{ marginLeft: i ? -10 : 0 }}><Avatar name={f.displayName} color={f.avatarColor} size={36} ring={c.card} /></View>
            ))}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="callout" weight="semibold">
              {activeFriends.length
                ? `${joinNames(activeFriends.map(f => first(f.displayName)))} ${activeFriends.length === 1 ? 'was' : 'were'} active today`
                : 'No one’s been out yet today'}
            </T>
            {groupInfo && (
              <T variant="footnote" tone="secondary" num>
                {groupInfo.pct >= 100 ? `${groupInfo.name} reached this week’s goal` : `${groupInfo.name} is ${groupInfo.pct}% of the way to this week’s goal`}
              </T>
            )}
          </View>
          <Ionicons name="chevron-forward" size={18} color={c.text3} />
        </Pressable>
      )}

      {/* tomorrow */}
      {tomorrow && !showCheckin && (
        <View style={{ backgroundColor: c.fill, borderRadius: 22, padding: 16, gap: 4 }}>
          <T variant="footnote" tone="secondary" weight="semibold">Tomorrow</T>
          <T variant="headline">{tomorrow.summary}</T>
          {!!tomorrow.reason && <T variant="callout" tone="secondary">{tomorrow.reason}</T>}
        </View>
      )}
    </ScrollView>
    <Sheet visible={pickWorkout} onClose={() => setPickWorkout(false)} title="Start a workout">
      <View style={{ gap: 8 }}>
        {([
          ['full', 'Full body', 'body'],
          ['upper', 'Upper body', 'barbell'],
          ['lower', 'Legs', 'walk'],
          ['push', 'Push', 'arrow-up-circle'],
          ['pull', 'Pull', 'arrow-down-circle'],
          ['core', 'Core', 'fitness'],
          ['stretch', 'Stretch', 'leaf'],
        ] as [SessionId, string, keyof typeof Ionicons.glyphMap][]).map(([id, label, icon]) => (
          <Pressable key={id} onPress={() => { haptic.tap(); setPickWorkout(false); startSession(id); }} accessibilityRole="button" accessibilityLabel={`Start ${label}`}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, height: 60, paddingHorizontal: 14, borderRadius: 16, backgroundColor: pressed ? c.fillStrong : c.fill })}>
            <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={icon} size={18} color={c.text} />
            </View>
            <T variant="headline" style={{ flex: 1 }}>{label}</T>
            <T variant="callout" tone="tertiary" num>{buildSession(id, settings ?? 'some').minutes} min</T>
            <Ionicons name="play-circle" size={24} color={c.accent} />
          </Pressable>
        ))}
      </View>
    </Sheet>
    <Confetti run={confetti} />
    </View>
  );
}
