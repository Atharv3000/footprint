import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DeviceEventEmitter, View } from 'react-native';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { bestStreak } from '@/constants/coach/milestones';
import { DEFAULT_STEP_GOAL, nextTask, tomorrowPreview, weekStates } from '@/constants/coach/plan';
import { addDays, localDate, mondayOf } from '@/constants/coach/store';
import {
  DEFAULT_NUTRITION_TARGETS, getTodayDateKey, loadMealLogs, loadNutritionTargets, MEAL_LOGS_CHANGED,
  type MealLog, type NutritionTargets,
} from '@/constants/nutritionStorage';
import { loadWeightLogs, type WeightLogEntry } from '@/constants/workoutStorage';
import { Sparkline, WeekDots } from './charts';
import { OPEN_MEAL_SHEET, useLauncher } from './launch';
import { Medal, useBadges } from './badges';
import { Bars } from './charts';
import { friendActiveToday, groupMembers, groupProgress, myWeeklySteps } from './social';
import { getOrCreateMyUsername, loadFriends, loadGroups, type FriendUser, type SocialGroup } from '@/constants/socialEngine';
import { GoalBar, haptic, Press, Ring, T, useCoachColors } from './ui';
import { Pip } from './Pip';
import { loadNutritionPetProfile, type NutritionPetProfile } from '@/constants/nutritionPetProfile';
import { PET_CHANGED, petFromDay } from './PetView';

export type WidgetId = 'calories' | 'protein' | 'steps' | 'water' | 'active' | 'week' | 'weight' | 'streak'
  | 'next' | 'tomorrow' | 'distance' | 'burned' | 'weekSteps' | 'group' | 'friends' | 'badge' | 'pet';
export type WidgetSize = 'small' | 'wide';
/** How a widget draws its progress. Every widget has 'bars'; most also have 'rings'. */
export type WidgetView = 'bars' | 'rings';
export interface PinnedWidget { id: WidgetId; size: WidgetSize; view?: WidgetView }

type Look = [WidgetView, WidgetSize];
const S: Look = ['bars', 'small'], W: Look = ['bars', 'wide'], RS: Look = ['rings', 'small'], RW: Look = ['rings', 'wide'];
/**
 * Every look each widget comes in. A wide look is only offered where it shows something the small one
 * can't (macros, a chart, people, tappable glasses); rings come small only, apart from calories.
 */
export const WIDGET_LOOKS: Record<WidgetId, Look[]> = {
  calories: [S, W, RS, RW], protein: [S, RS], steps: [S, W, RS], water: [S, W, RS],
  active: [S, RS], week: [S, W, RS], weight: [S, W], streak: [S],
  next: [S, RS], tomorrow: [S, W], distance: [S], burned: [S], weekSteps: [S, W, RS],
  group: [S, W, RS], friends: [S, W], badge: [S, W, RS], pet: [S, W],
};
export const WIDGET_VIEWS = Object.fromEntries(
  (Object.keys(WIDGET_LOOKS) as WidgetId[]).map(id => [id, [...new Set(WIDGET_LOOKS[id].map(l => l[0]))]]),
) as Record<WidgetId, WidgetView[]>;

/** A pinned widget in a look it no longer comes in falls back to the nearest one it does. */
export function fitLook(w: PinnedWidget): PinnedWidget {
  const looks = WIDGET_LOOKS[w.id];
  if (!looks) return w;
  const view = w.view ?? 'bars';
  if (looks.some(([v, sz]) => v === view && sz === w.size)) return { ...w, view };
  const same = looks.find(([v]) => v === view) ?? looks[0];
  return { ...w, view: same[0], size: same[1] };
}

/** What a view is called for a given widget ("Glasses", "Rings", ...). */
export function viewLabel(id: WidgetId, view: WidgetView = 'bars'): string {
  if (view === 'rings') return 'Rings';
  if (id === 'pet') return 'Pet';
  return id === 'water' ? 'Glasses' : id === 'week' ? 'Days' : id === 'weight' ? 'Trend' : (['streak', 'tomorrow', 'distance', 'burned', 'friends'] as WidgetId[]).includes(id) ? 'Simple' : 'Bars';
}

export const WIDGETS_CHANGED = 'footprint:widgets-changed';

/** What sits in the round spot on Today's top card: the day's count, or the pet. */
export type HeroLook = 'count' | 'pip';
const HERO_KEY = (uid: string) => `@footprint_today_hero_v1_${uid}`;
export function useHeroLook(): [HeroLook, (next: HeroLook) => void] {
  const { user } = useAuth();
  const [look, setLook] = useState<HeroLook>('count');
  useEffect(() => {
    if (!user) return;
    const load = () => { AsyncStorage.getItem(HERO_KEY(user.id)).then(v => setLook(v === 'pip' ? 'pip' : 'count')).catch(() => {}); };
    load();
    const sub = DeviceEventEmitter.addListener(WIDGETS_CHANGED, load);
    return () => sub.remove();
  }, [user]);
  const save = (next: HeroLook) => {
    setLook(next);
    if (user) AsyncStorage.setItem(HERO_KEY(user.id), next).then(() => DeviceEventEmitter.emit(WIDGETS_CHANGED)).catch(() => {});
  };
  return [look, save];
}
const KEY = (uid: string) => `@footprint_coach_widgets_v2_${uid}`;
const OLD_KEY = (uid: string) => `@footprint_coach_widgets_v1_${uid}`;
/** Room on Today, counted in small widgets (a wide one takes two). */
export const WIDGET_ROOM = 10;
/** Every widget, small or wide, is this tall so they line up in rows. */
export const WIDGET_HEIGHT = 140;
const DEFAULT_WATER_GOAL = 8;

export const WIDGET_INFO: Record<WidgetId, { title: string; icon: keyof typeof Ionicons.glyphMap }> = {
  calories: { title: 'Calories', icon: 'flame-outline' },
  protein: { title: 'Protein', icon: 'egg-outline' },
  steps: { title: 'Steps', icon: 'footsteps-outline' },
  water: { title: 'Water', icon: 'water-outline' },
  active: { title: 'Active time', icon: 'time-outline' },
  week: { title: 'This week', icon: 'calendar-outline' },
  weight: { title: 'Weight', icon: 'scale-outline' },
  streak: { title: 'Streak', icon: 'trending-up' },
  next: { title: 'Up next', icon: 'play-circle-outline' },
  tomorrow: { title: 'Tomorrow', icon: 'sunny-outline' },
  distance: { title: 'Distance', icon: 'navigate-outline' },
  burned: { title: 'Burned', icon: 'flame-outline' },
  weekSteps: { title: 'Steps this week', icon: 'bar-chart-outline' },
  group: { title: 'Group goal', icon: 'people-outline' },
  friends: { title: 'Friends', icon: 'person-outline' },
  badge: { title: 'Next badge', icon: 'medal-outline' },
  pet: { title: 'Pet', icon: 'paw-outline' },
};

export const widgetUnits = (list: PinnedWidget[]) => list.reduce((s, w) => s + (w.size === 'wide' ? 2 : 1), 0);

/** Which widgets are pinned, shared between Today and the editor. */
export function usePinnedWidgets() {
  const { user } = useAuth();
  const { settings } = useCoach();
  const [pinned, setPinned] = useState<PinnedWidget[] | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const raw = await AsyncStorage.getItem(KEY(user.id));
      if (raw) { setPinned((JSON.parse(raw) as PinnedWidget[]).filter(w => WIDGET_LOOKS[w.id]).map(fitLook)); return; }
      const old = await AsyncStorage.getItem(OLD_KEY(user.id));
      if (old) { setPinned((JSON.parse(old) as WidgetId[]).map(id => ({ id, size: 'small' }))); return; }
      const meals = settings ? settings.mealLog ?? settings.foodTips : true;
      setPinned(meals ? [{ id: 'calories', size: 'small' }, { id: 'steps', size: 'small' }] : [{ id: 'steps', size: 'wide' }]);
    } catch {
      setPinned([]);
    }
  }, [user, settings]);

  useEffect(() => {
    load();
    const sub = DeviceEventEmitter.addListener(WIDGETS_CHANGED, load);
    return () => sub.remove();
  }, [load]);

  const save = useCallback(async (next: PinnedWidget[]) => {
    setPinned(next);
    if (user) await AsyncStorage.setItem(KEY(user.id), JSON.stringify(next)).catch(() => {});
    DeviceEventEmitter.emit(WIDGETS_CHANGED);
  }, [user]);

  return { pinned, save };
}

/** Everything the widgets show, loaded once. */
export function useWidgetData() {
  const { user, profile } = useAuth();
  const { settings, history, today, plan, record, streak } = useCoach();
  const [meals, setMeals] = useState<MealLog[]>([]);
  const [targets, setTargets] = useState<NutritionTargets>(DEFAULT_NUTRITION_TARGETS);
  const [weights, setWeights] = useState<WeightLogEntry[]>([]);

  useEffect(() => {
    const loadMeals = () => loadMealLogs(getTodayDateKey()).then(ms => setMeals(ms.filter(m => !m.id.startsWith('demo_')))).catch(() => {});
    loadMeals();
    loadNutritionTargets().then(setTargets).catch(() => {});
    if (user) loadWeightLogs(user.id).then(setWeights).catch(() => {});
    const sub = DeviceEventEmitter.addListener(MEAL_LOGS_CHANGED, () => { loadMeals(); loadNutritionTargets().then(setTargets).catch(() => {}); });
    return () => sub.remove();
  }, [user, today]);

  const [friends, setFriends] = useState<FriendUser[]>([]);
  const [group, setGroup] = useState<SocialGroup | null>(null);
  const [me, setMe] = useState('');
  const badges = useBadges();
  const [pet, setPet] = useState<NutritionPetProfile | null>(null);
  useEffect(() => {
    if (!user) return;
    loadNutritionPetProfile(user.id).then(setPet).catch(() => {});
    const petSub = DeviceEventEmitter.addListener(PET_CHANGED, () => { loadNutritionPetProfile(user.id).then(setPet).catch(() => {}); });
    loadFriends(user.id).then(setFriends).catch(() => {});
    getOrCreateMyUsername(user.id, profile.name).then(u => {
      setMe(u);
      loadGroups(user.id).then(gs => setGroup(gs.find(g => g.memberUsernames.includes(u)) ?? null)).catch(() => {});
    }).catch(() => {});
    return () => petSub.remove();
  }, [user, profile.name]);

  const mealsOn = settings ? settings.mealLog ?? settings.foodTips : true;
  const waterOn = settings ? settings.water ?? settings.foodTips : true;

  return useMemo(() => {
    const sum = (k: 'calories' | 'proteinG' | 'carbsG' | 'fatG') => Math.round(meals.reduce((s, m) => s + (m[k] || 0), 0));
    const walksToday = history.walks.filter(w => localDate(new Date(w.date)) === today && w.activityType !== 'cycle');
    const us = profile.unitSystem === 'us_customary';
    const week = settings ? weekStates(settings, history, today) : [];
    const walkMinutes = Math.round(walksToday.reduce((s, w) => s + w.durationSeconds, 0) / 60);
    const available = (Object.keys(WIDGET_INFO) as WidgetId[]).filter(id =>
      ((id !== 'calories' && id !== 'protein') || mealsOn) && (id !== 'water' || waterOn));
    return {
      available,
      kcal: sum('calories'), protein: sum('proteinG'), carbs: sum('carbsG'), fat: sum('fatG'), mealCount: meals.length, targets,
      steps: walksToday.reduce((s, w) => s + (w.steps || 0), 0),
      distance: walksToday.reduce((s, w) => s + w.distanceMeters, 0) / (us ? 1609.34 : 1000),
      distUnit: us ? 'mi' : 'km',
      stepGoal: settings?.stepGoal ?? DEFAULT_STEP_GOAL,
      water: record.water ?? 0,
      active: plan?.activeMinutes ?? 0, walkMinutes, minutesLeft: plan?.minutesLeft ?? 0,
      week, planned: week.filter(d => d.plan.kind === 'active').length,
      kept: week.filter(d => d.state === 'done' || d.state === 'partial').length,
      weights, weightGoalKg: settings?.weightGoalKg, us,
      streak, best: settings ? bestStreak(settings, history, today) : 0,
      next: plan ? nextTask(plan) : undefined, planDone: !!plan?.complete, restDay: plan?.kind === 'rest',
      tomorrow: settings ? tomorrowPreview(settings, history, today) : null,
      burned: Math.round(walksToday.reduce((s, w) => s + (w.calories || 0), 0)),
      walkCount: walksToday.length,
      weekSteps: myWeeklySteps(history.walks, today),
      weekDays: Array.from({ length: 7 }, (_, i) => {
        const d = addDays(mondayOf(today), i);
        return { date: d, steps: history.walks.filter(w => localDate(new Date(w.date)) === d).reduce((s, w) => s + (w.steps || 0), 0) };
      }),
      group: group ? (() => {
        const members = groupMembers(group, friends, { username: me, name: profile.name }, myWeeklySteps(history.walks, today));
        return { name: group.name, members, ...groupProgress(group, members) };
      })() : null,
      friendsActive: friends.filter(friendActiveToday), friendsOut: friends.filter(f => f.isWalkingNow), friendCount: friends.length,
      badge: badges.sets.filter(b => b.next).sort((a, b) => b.next!.progress - a.next!.progress)[0] ?? null,
      pet: petFromDay(pet, plan, streak, { water: record.water ?? 0, waterGoal: settings?.waterGoal ?? 8, waterOn }),
    };
  }, [meals, targets, history, today, profile.unitSystem, profile.name, settings, record.water, plan, weights, streak, mealsOn, waterOn, friends, group, me, badges.sets, pet]);
}

/** The pet widget: the pet itself, its name and how it's feeling. Tap it on Today to give it a pat. */
function PetWidget({ data, wide, live, style }: { data: WidgetData; wide: boolean; live: boolean; style: object }) {
  const c = useCoachColors();
  const [petted, setPetted] = useState(false);
  const p = data.pet;
  useEffect(() => { if (!petted) return; const t = setTimeout(() => setPetted(false), 1600); return () => clearTimeout(t); }, [petted]);
  const art = (size: number) => (
    <View pointerEvents="none" style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <Pip appearance={p.appearance} face={p.face} size={size} animate={live} petted={petted} />
    </View>
  );
  const text = (
    <View style={{ gap: 2, flex: wide ? 1 : undefined, alignItems: wide ? 'flex-start' : 'center' }}>
      <T variant="headline" numberOfLines={1}>{p.name}<T variant="footnote" tone="tertiary" num>{`  Lv ${p.level}`}</T></T>
      <T variant="footnote" tone="secondary" numberOfLines={1}>{petted ? 'Loves that' : p.mood}</T>
      {wide && <View style={{ alignSelf: 'stretch', marginTop: 6 }}><GoalBar pct={p.pct} height={6} color={p.pct >= 1 ? c.up : c.text} split /></View>}
    </View>
  );
  const body = wide
    ? <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 }}>{art(96)}{text}</View>
    : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 0 }}>{art(70)}{text}</View>;
  if (!live) return <View style={style}>{body}</View>;
  return (
    <Press onPress={() => { haptic.success(); setPetted(true); }} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.mood}. Pat`} scaleTo={0.97} style={style}>
      {body}
    </Press>
  );
}

export type WidgetData = ReturnType<typeof useWidgetData>;

/** One widget. `live` makes it tappable; previews in the editor pass false. */
export function WidgetCard({ w, data, live = true, width }: { w: PinnedWidget; data: WidgetData; live?: boolean; width?: number | '100%' }) {
  const c = useCoachColors();
  const { addWater, settings: planSettings } = useCoach();
  const WATER_GOAL = planSettings?.waterGoal ?? DEFAULT_WATER_GOAL;
  const { startTask } = useLauncher();
  const wide = w.size === 'wide';
  const rings = w.view === 'rings' && WIDGET_VIEWS[w.id].includes('rings');
  const info = WIDGET_INFO[w.id];
  const wUnit = data.us ? 'lb' : 'kg';
  const toUnit = (kg: number) => (data.us ? Math.round(kg * 2.20462) : Math.round(kg * 10) / 10);
  const latest = data.weights[data.weights.length - 1];

  let value = '';
  let unit: string | undefined;
  let sub = '';
  let progress: number | undefined;
  let extra: React.ReactNode = null;
  // past the target the bar fills and the extra shows in a darker green
  // past the goal the bar keeps the goal part, then a line, then the extra in a darker shade
  const bar = (p: number, color?: string) => <GoalBar pct={p} height={6} color={color ?? (p >= 1 ? c.up : c.text)} split />;
  let corner: string | undefined;
  let textValue = false;

  switch (w.id) {
    case 'calories': {
      const t = data.targets.dailyCalories;
      value = data.kcal.toLocaleString(); unit = 'kcal'; progress = data.kcal / t;
      const left = data.kcal > t ? `${(data.kcal - t).toLocaleString()} over` : `${(t - data.kcal).toLocaleString()} left`;
      corner = wide ? `${left} of ${t.toLocaleString()}` : left;
      if (wide && !rings) {
        const macros: [string, keyof typeof MaterialCommunityIcons.glyphMap, number, number, string][] = [
          ['Protein', 'food-drumstick-outline', data.protein, data.targets.proteinGrams, c.sky],
          ['Carbs', 'barley', data.carbs, data.targets.carbsGrams, c.amber],
          ['Fat', 'peanut-outline', data.fat, data.targets.fatGrams, c.violet],
        ];
        extra = (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {macros.map(([l, icon, v, g, tint]) => (
              <View key={l} style={{ flex: 1, gap: 5 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <MaterialCommunityIcons name={icon} size={13} color={tint} />
                  <T variant="footnote" weight="semibold" num numberOfLines={1} style={{ flexShrink: 1 }}>{v}<T variant="footnote" tone="tertiary" num>/{g} g</T></T>
                </View>
                {bar(v / g, tint)}
              </View>
            ))}
          </View>
        );
      }
      break;
    }
    case 'protein':
      value = String(data.protein); unit = 'g'; progress = data.protein / data.targets.proteinGrams;
      sub = wide ? `of ${data.targets.proteinGrams} g · from ${data.mealCount} ${data.mealCount === 1 ? 'meal' : 'meals'}` : `of ${data.targets.proteinGrams} g`;
      break;
    case 'steps':
      value = data.steps.toLocaleString(); progress = data.steps / data.stepGoal;
      if (wide) {
        corner = `of ${data.stepGoal.toLocaleString()}`;
        extra = (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {([
              ['navigate-outline', data.distance.toFixed(data.distance < 10 ? 1 : 0), data.distUnit],
              ['flame-outline', data.burned.toLocaleString(), 'kcal'],
              ['walk-outline', String(data.walkCount), data.walkCount === 1 ? 'walk' : 'walks'],
            ] as [keyof typeof Ionicons.glyphMap, string, string][]).map(([icon, v, u]) => (
              <View key={icon} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Ionicons name={icon} size={14} color={c.text2} />
                <T variant="callout" weight="semibold" num numberOfLines={1}>{v}<T variant="footnote" tone="tertiary">{` ${u}`}</T></T>
              </View>
            ))}
          </View>
        );
      } else sub = `of ${data.stepGoal.toLocaleString()}`;
      break;
    case 'water':
      value = String(data.water); unit = data.water === 1 ? 'glass' : 'glasses'; sub = `of ${WATER_GOAL}`;
      if (wide && !rings) {
        extra = (
          <View style={{ flexDirection: 'row', gap: 5 }}>
            {Array.from({ length: WATER_GOAL }, (_, i) => {
              const filled = i < data.water;
              const glass = (
                <View style={{ height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: filled ? c.sky : c.fill }}>
                  <Ionicons name={filled ? 'water' : 'water-outline'} size={14} color={filled ? (c.isDark ? c.bg : '#fff') : c.text3} />
                </View>
              );
              return live
                ? <Press key={i} style={{ flex: 1 }} onPress={() => { haptic.select(); addWater((i + 1 === data.water ? i : i + 1) - data.water); }} accessibilityRole="button" accessibilityLabel={`${i + 1} glasses of water`}>{glass}</Press>
                : <View key={i} style={{ flex: 1 }}>{glass}</View>;
            })}
          </View>
        );
      } else progress = data.water / WATER_GOAL;
      break;
    case 'active':
      value = String(data.active); unit = 'min';
      if (rings) progress = data.active + data.minutesLeft ? data.active / (data.active + data.minutesLeft) : 0;
      sub = wide
        ? `${data.walkMinutes} min walking · ${Math.max(0, data.active - data.walkMinutes)} min sessions${data.minutesLeft ? ` · about ${data.minutesLeft} planned left` : ''}`
        : data.minutesLeft ? `About ${data.minutesLeft} min left` : 'Today';
      break;
    case 'week':
      value = `${data.kept}/${data.planned}`; sub = 'planned days done';
      if (wide && !rings) extra = <WeekDots days={data.week} />;
      else progress = data.planned ? data.kept / data.planned : 0;
      break;
    case 'weight':
      value = latest ? String(toUnit(latest.weightKg)) : '–'; unit = latest ? wUnit : undefined;
      sub = data.weightGoalKg != null ? `Goal ${toUnit(data.weightGoalKg)} ${wUnit}` : latest ? `Logged ${new Date(latest.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'No weigh-ins yet';
      if (wide && data.weights.length >= 2) extra = <Sparkline values={data.weights.slice(-20).map(x => toUnit(x.weightKg))} height={44} area />;
      break;
    case 'streak':
      value = String(data.streak); unit = data.streak === 1 ? 'day' : 'days';
      sub = wide ? `in a row · best ${data.best} ${data.best === 1 ? 'day' : 'days'}` : 'in a row';
      break;
    case 'next': {
      const t = data.next;
      textValue = true;
      value = t ? t.title : data.planDone ? 'All done' : data.restDay ? 'Rest day' : 'Nothing left';
      if (t?.minutes) {
        progress = (t.progressMinutes ?? 0) / t.minutes;
        sub = t.progressMinutes ? `${t.progressMinutes} of ${t.minutes} min so far` : `${t.minutes} min · tap to start`;
      } else sub = t ? 'Tap to start' : data.planDone ? 'Everything on today’s plan' : '';
      break;
    }
    case 'tomorrow':
      textValue = true;
      value = data.tomorrow ? (data.tomorrow.plan.kind === 'rest' ? 'Rest day' : data.tomorrow.summary) : '–';
      sub = data.tomorrow?.plan.kind === 'active' ? `About ${data.tomorrow.plan.tasks.filter(t => !t.optional && t.kind !== 'habit').reduce((s, t) => s + (t.minutes ?? 0), 0)} min` : 'Nothing planned';
      break;
    case 'distance':
      value = data.distance.toFixed(data.distance < 10 ? 2 : 1); unit = data.distUnit;
      sub = data.walkCount ? `from ${data.walkCount} ${data.walkCount === 1 ? 'walk' : 'walks'} today` : 'No walks yet today';
      break;
    case 'burned':
      value = data.burned.toLocaleString(); unit = 'kcal';
      sub = data.walkCount ? 'from walks today' : 'No walks yet today';
      break;
    case 'weekSteps': {
      const goal = data.stepGoal * 7;
      value = data.weekSteps.toLocaleString();
      if (wide && !rings) {
        // a bar a day, with the daily goal as a line
        corner = `of ${goal.toLocaleString()}`;
        extra = <Bars values={data.weekDays.map(d => d.steps)} labels={['M', 'T', 'W', 'T', 'F', 'S', 'S']} goal={data.stepGoal} height={34} highlightLast={false} />;
      } else { progress = data.weekSteps / goal; sub = `of ${goal.toLocaleString()} this week`; }
      break;
    }
    case 'group':
      if (data.group) {
        textValue = true;
        value = data.group.name; progress = data.group.pct;
        if (wide && !rings) {
          corner = `${Math.round(data.group.pct * 100)}%`;
          // everyone in it, with this week's steps
          extra = (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {data.group.members.slice(0, 4).map(m => (
                <View key={m.username} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 }}>
                  <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: m.isMe ? c.accent : m.color ?? c.fillStrong, alignItems: 'center', justifyContent: 'center' }}>
                    <T variant="footnote" weight="bold" color="#fff" style={{ fontSize: 10 }}>{m.name[0]?.toUpperCase()}</T>
                  </View>
                  <T variant="footnote" weight="semibold" num numberOfLines={1} style={{ flexShrink: 1 }}>{m.steps >= 1000 ? `${(m.steps / 1000).toFixed(1)}k` : m.steps}</T>
                </View>
              ))}
            </View>
          );
        } else sub = `${Math.round(data.group.pct * 100)}% of the week’s goal`;
      } else { textValue = true; value = 'No group yet'; sub = 'Start one on Friends'; }
      break;
    case 'friends':
      value = String(data.friendsActive.length); unit = `of ${data.friendCount} active`;
      sub = data.friendsOut.length ? `${data.friendsOut.map(f => f.displayName.split(' ')[0]).join(', ')} out now` : 'today';
      if (wide && data.friendsActive.length) {
        extra = (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {data.friendsActive.slice(0, 6).map(f => (
              <View key={f.id} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: f.avatarColor, alignItems: 'center', justifyContent: 'center', borderWidth: f.isWalkingNow ? 2 : 0, borderColor: c.accent }}>
                <T variant="footnote" weight="bold" color="#fff" style={{ fontSize: 11 }}>{f.displayName[0]}</T>
              </View>
            ))}
          </View>
        );
      }
      break;
    case 'badge':
      if (data.badge?.next) {
        textValue = true;
        value = data.badge.next.title; progress = data.badge.next.progress;
        sub = `${Math.round(data.badge.next.progress * 100)}% there`;
      } else { textValue = true; value = 'All earned'; }
      break;
  }

  const over = w.id === 'calories' && (progress ?? 0) > 1;
  // food widgets get a colour of their own: calories amber, protein blue
  const tint = w.id === 'calories' ? c.amber : w.id === 'protein' ? c.sky : undefined;
  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Ionicons name={info.icon} size={15} color={tint ?? c.text2} />
      <T variant="footnote" tone="secondary" weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{info.title}</T>
      {!!corner && <T variant="footnote" tone={over ? 'primary' : 'tertiary'} weight={over ? 'semibold' : undefined} num numberOfLines={1}>{corner}</T>}
    </View>
  );
  const pctText = (p: number) => `${Math.round(p * 100)}%`;
  const ringed = rings && progress != null;
  let body = !ringed ? (
    <>
      {header}
      <View style={{ flex: 1, justifyContent: 'flex-end', gap: 7 }}>
        {textValue
          ? <T variant="headline" numberOfLines={wide ? 1 : 2}>{value}</T>
          : <T variant="title" num numberOfLines={1}>{value}{unit ? <T variant="footnote" tone="secondary">{` ${unit}`}</T> : null}</T>}
        {progress != null && bar(progress, tint)}
        {extra}
        {!!sub && <T variant="footnote" tone="tertiary" num numberOfLines={1}>{sub}</T>}
      </View>
    </>
  ) : w.id === 'calories' && wide ? (
    // calories, expanded: the day's ring and one for each macro
    <>
      {header}
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        {([
          ['kcal', undefined, data.kcal, data.targets.dailyCalories, 62, c.amber],
          ['Protein', 'food-drumstick-outline', data.protein, data.targets.proteinGrams, 46, c.sky],
          ['Carbs', 'barley', data.carbs, data.targets.carbsGrams, 46, c.amber],
          ['Fat', 'peanut-outline', data.fat, data.targets.fatGrams, 46, c.violet],
        ] as [string, keyof typeof MaterialCommunityIcons.glyphMap | undefined, number, number, number, string][]).map(([l, icon, v, g, size, col]) => (
          <View key={l} style={{ alignItems: 'center', gap: 5 }}>
            <Ring size={size} stroke={size > 50 ? 7 : 5} progress={v / g} overflow={false} color={col}>
              {icon
                ? <MaterialCommunityIcons name={icon} size={18} color={col} />
                : <T variant="headline" num style={{ fontSize: 14 }}>{v.toLocaleString()}</T>}
            </Ring>
            <T variant="footnote" tone="secondary" num numberOfLines={1}>{icon ? `${v}/${g} g` : `of ${g.toLocaleString()}`}</T>
          </View>
        ))}
      </View>
    </>
  ) : (
    <>
      {header}
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: wide ? 16 : 10 }}>
        <Ring size={wide ? 68 : 52} stroke={wide ? 8 : 6} progress={progress!} overflow={!tint} color={tint}>
          <T variant="footnote" weight="bold" num style={{ fontSize: wide ? 13 : 11 }}>{pctText(progress!)}</T>
        </Ring>
        <View style={{ flex: 1, gap: 2 }}>
          {textValue
            ? <T variant="headline" numberOfLines={2}>{value}</T>
            : <T variant="title" num numberOfLines={1}>{value}{unit ? <T variant="footnote" tone="secondary">{` ${unit}`}</T> : null}</T>}
          {!!sub && <T variant="footnote" tone="tertiary" num numberOfLines={2}>{sub}</T>}
        </View>
      </View>
    </>
  );
  if (w.id === 'badge' && wide && !rings && data.badge?.next) {
    // the medal itself, beside what it's for and how close you are
    const b = data.badge;
    body = (
      <>
        {header}
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Medal set={b} badge={b.next!} size={70} isNext />
          <View style={{ flex: 1, gap: 6 }}>
            <T variant="headline" numberOfLines={1}>{b.next!.title}</T>
            {bar(b.next!.progress)}
            <T variant="footnote" tone="tertiary" num numberOfLines={1}>{b.title} · {Math.round(b.next!.progress * 100)}% there</T>
          </View>
        </View>
      </>
    );
  }
  const style = { width: width ?? (wide ? '100%' : '48%'), height: WIDGET_HEIGHT, overflow: 'hidden', backgroundColor: c.card, borderRadius: 20, padding: 14, gap: 8 } as const;
  if (w.id === 'pet') return <PetWidget data={data} wide={wide} live={live} style={style} />;

  // the wide water widget has its own buttons, so the card itself can't be one
  if (!live || (w.id === 'water' && wide && !rings)) return <View style={style}>{body}</View>;
  const onPress = () => {
    haptic.tap();
    if (w.id === 'water') addWater(1);
    else if (w.id === 'calories' || w.id === 'protein') DeviceEventEmitter.emit(OPEN_MEAL_SHEET);
    else if (w.id === 'week') router.push('/week');
    else if (w.id === 'next') { if (data.next) startTask(data.next); }
    else if (w.id === 'tomorrow') router.push('/week');
    else if (w.id === 'group' || w.id === 'friends') router.navigate('/(tabs)/friends');
    else if (w.id === 'badge') router.push('/badges');
    else if (w.id === 'distance' || w.id === 'burned') router.push('/explore');
    else router.navigate('/(tabs)/progress');
  };
  return (
    <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={`${info.title}: ${value} ${unit ?? ''}`} scaleTo={0.97} style={style}>
      {body}
    </Press>
  );
}

/** The pinned widgets on Today, under a small "Pinned · Edit" header. */
export function Widgets() {
  const c = useCoachColors();
  const { pinned } = usePinnedWidgets();
  const data = useWidgetData();
  if (!pinned) return null;
  const shown = pinned.filter(w => data.available.includes(w.id));

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, gap: 6 }}>
        <MaterialCommunityIcons name="pin" size={15} color={c.text3} style={{ transform: [{ rotate: '30deg' }] }} />
        <T variant="footnote" tone="secondary" weight="semibold" style={{ flex: 1 }}>{shown.length ? 'Pinned' : 'Nothing pinned'}</T>
        <Press onPress={() => { haptic.tap(); router.push('/widgets'); }} accessibilityRole="button" accessibilityLabel="Edit widgets" hitSlop={10}>
          <T variant="callout" tone="accent" weight="semibold">{shown.length ? 'Edit' : 'Add'}</T>
        </Press>
      </View>
      {shown.length > 0 && <WidgetGrid items={shown} render={(w, width) => <WidgetCard key={w.id} w={w} data={data} width={width} />} />}
    </View>
  );
}

export const GRID_GAP = 10;

/** Lays widgets out two to a row; wide ones take a whole row. */
export function WidgetGrid<T extends { size: WidgetSize }>({ items, render }: { items: T[]; render: (item: T, width: number, index: number) => React.ReactNode }) {
  const [w, setW] = useState(0);
  const half = (w - GRID_GAP) / 2;
  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP }}>
      {w > 0 && items.map((it, i) => render(it, it.size === 'wide' ? w : half, i))}
    </View>
  );
}
