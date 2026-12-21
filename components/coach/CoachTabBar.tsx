import React, { useEffect, useState } from 'react';
import { DeviceEventEmitter, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCoach } from '@/constants/coach/CoachContext';
import { buildSession } from '@/constants/coach/sessions';
import { formatClock, useWalkSession } from '@/constants/coach/WalkSession';
import { getTodayDateKey, loadMealLogs, type MealType } from '@/constants/nutritionStorage';
import { OPEN_MEAL_SHEET, useLauncher } from './launch';
import { MEAL_NAMES, MealSheet, nextMealType } from './MealSheet';
import { CoachTourTarget } from './CoachTour';
import { haptic, Press, Sheet, T, useCoachColors } from './ui';

const TABS: { name: string; label: string; icon: keyof typeof Ionicons.glyphMap; iconOn: keyof typeof Ionicons.glyphMap }[] = [
  { name: 'index', label: 'Today', icon: 'sunny-outline', iconOn: 'sunny' },
  { name: 'progress', label: 'Progress', icon: 'stats-chart-outline', iconOn: 'stats-chart' },
  { name: 'friends', label: 'Friends', icon: 'people-outline', iconOn: 'people' },
  { name: 'you', label: 'You', icon: 'person-circle-outline', iconOn: 'person-circle' },
];

/**
 * Today · Progress · [action] · Friends · You.
 * The middle button opens the map (start a walk, friends, your trails); holding it opens the quick sheet. While a walk runs, a bar sits above the tabs on every screen.
 */
type EventSource = { emit: (e: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented?: boolean } };

export function CoachTabBar({ state, emitter, navigateToTab, navigation }: {
  state: { index: number; routes: { name: string; key: string }[] };
  /** Expo Router's tabs pass `emitter` and `navigateToTab`; React Navigation passes `navigation`. */
  emitter?: EventSource;
  navigateToTab?: (routeKey: string) => void;
  navigation?: EventSource & { navigate: (name: string) => void };
}) {
  const c = useCoachColors();
  const insets = useSafeAreaInsets();
  const [sheet, setSheet] = useState(false);
  const [meal, setMeal] = useState(false);
  const current = state.routes[state.index]?.name;
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(OPEN_MEAL_SHEET, () => setMeal(true));
    return () => sub.remove();
  }, []);

  const go = (name: string) => {
    const route = state.routes.find(r => r.name === name);
    if (!route) return;
    haptic.select();
    const event = (emitter ?? navigation)?.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (current === name || event?.defaultPrevented) return;
    if (navigateToTab) navigateToTab(route.key);
    else if (navigation) navigation.navigate(name);
    else router.navigate(`/(tabs)/${name === 'index' ? '' : name}` as any);
  };

  return (
    <View style={{ flexShrink: 0 }} testID="coach-navigation">
      <LiveBar />
      <View style={{ minHeight: 56 + Math.max(insets.bottom, 10), flexDirection: 'row', alignItems: 'center', backgroundColor: c.isDark ? '#0e0e11' : '#ffffff', borderTopWidth: 1, borderTopColor: c.separator, paddingTop: 6, paddingBottom: Math.max(insets.bottom, 10), paddingHorizontal: 6 }}>
        {TABS.slice(0, 2).map(t => <CoachTourTarget key={t.name} id={t.name} activate={() => go(t.name)}><TabItem tab={t} on={current === t.name} onPress={() => go(t.name)} /></CoachTourTarget>)}
        <CoachTourTarget id="map" activate={() => router.push('/explore')}><ActionButton onLongPress={() => { haptic.heavy(); setSheet(true); }} onFallback={() => setSheet(true)} /></CoachTourTarget>
        {TABS.slice(2).map(t => <CoachTourTarget key={t.name} id={t.name} activate={() => go(t.name)}><TabItem tab={t} on={current === t.name} onPress={() => go(t.name)} /></CoachTourTarget>)}
      </View>
      <QuickSheet visible={sheet} onClose={() => setSheet(false)} onMeal={() => { setSheet(false); setTimeout(() => setMeal(true), 220); }} />
      <MealSheet visible={meal} onClose={() => setMeal(false)} />
    </View>
  );
}

function TabItem({ tab, on, onPress }: { tab: typeof TABS[number]; on: boolean; onPress: () => void }) {
  const c = useCoachColors();
  const color = on ? c.accentInk : c.text3;
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={tab.label}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', height: 50, gap: 3 }}>
      <Ionicons name={on ? tab.iconOn : tab.icon} size={24} color={color} />
      <T variant="footnote" weight="semibold" color={color} style={{ fontSize: 11, lineHeight: 13 }}>{tab.label}</T>
    </Pressable>
  );
}

function ActionButton({ onLongPress }: { onLongPress: () => void; onFallback?: () => void }) {
  const c = useCoachColors();
  const { settings } = useCoach();
  const onPress = () => {
    haptic.select();
    if (!settings) { router.push('/plan-setup'); return; }
    router.push('/explore');
  };
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={350} accessibilityRole="button" accessibilityLabel="Map" accessibilityHint="Hold for quick actions"
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', height: 50, gap: 3 }}>
      <Ionicons name="map-outline" size={24} color={c.text3} />
      <T variant="footnote" weight="semibold" color={c.text3} style={{ fontSize: 11, lineHeight: 13 }}>Map</T>
    </Pressable>
  );
}

/** The walk, shrunk to one line above the tab bar. Tap to open it; one control to pause. */
function LiveBar() {
  const c = useCoachColors();
  const walk = useWalkSession();
  if (walk.status !== 'running' && walk.status !== 'paused') return null;
  const paused = walk.status === 'paused';
  return (
    <View style={{ paddingHorizontal: 10, paddingTop: 6, paddingBottom: 8, backgroundColor: c.bg }}>
      <View style={{ height: 56, borderRadius: 18, backgroundColor: c.isDark ? '#1c1c20' : '#18181b', flexDirection: 'row', alignItems: 'center', paddingRight: 8, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }}>
        <Pressable onPress={() => router.push('/walk')} accessibilityRole="button" accessibilityLabel={`${walk.activity}, ${formatClock(walk.elapsedSeconds)}. Open`}
          style={{ flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 12, gap: 12 }}>
          <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="walk" size={19} color={c.isDark ? c.onAccent : '#0c1004'} />
          </View>
          <T variant="callout" weight="semibold" color="#fafafa" style={{ flex: 1 }}>{paused ? 'Paused' : walk.activity === 'cycle' ? 'Cycling' : walk.activity === 'run' ? 'Running' : 'Walking'}</T>
          <T variant="headline" num color="#fafafa">{formatClock(walk.elapsedSeconds)}</T>
        </Pressable>
        <Pressable onPress={() => { haptic.tap(); if (paused) walk.resume(); else walk.pause(); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={paused ? 'Resume walk' : 'Pause walk'}
          style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' }}>
          <Ionicons name={paused ? 'play' : 'pause'} size={18} color="#fafafa" />
        </Pressable>
      </View>
    </View>
  );
}

function QuickSheet({ visible, onClose, onMeal }: { visible: boolean; onClose: () => void; onMeal: () => void }) {
  const c = useCoachColors();
  const { plan, settings, addWater, record } = useCoach();
  const { startWalk, startSession, walkActive } = useLauncher();
  const [water, setWater] = useState<number | null>(null);
  const [nextMeal, setNextMeal] = useState<MealType>(nextMealType([]));
  useEffect(() => {
    if (!visible) return;
    loadMealLogs(getTodayDateKey()).then(ms => setNextMeal(nextMealType(ms.filter(m => !m.id.startsWith('demo_'))))).catch(() => {});
  }, [visible]);
  const strength = plan?.tasks.find(t => t.id === 'strength' && t.kind === 'strength' && !t.done);
  const nextSession = strength?.session ?? buildSession('upper', settings ?? 'some');

  const showMeals = settings ? settings.mealLog ?? settings.foodTips : true;
  const showWater = settings ? settings.water ?? settings.foodTips : true;
  const all: ({ icon: keyof typeof Ionicons.glyphMap; title: string; value?: string; onPress: () => void } | false)[] = [
    { icon: 'walk', title: walkActive ? 'Back to the walk' : 'Start a walk', onPress: () => { onClose(); startWalk(); } },
    { icon: 'barbell', title: `${nextSession.title} session`, value: `${nextSession.minutes} min`, onPress: () => { onClose(); startSession(nextSession.id, strength ? 'strength' : undefined); } },
    showMeals && { icon: 'restaurant', title: `Log ${MEAL_NAMES[nextMeal]}`, onPress: onMeal },
    showWater && {
      icon: 'water', title: 'Add a glass of water', value: water != null ? `${water} today` : record.water ? `${record.water} today` : undefined,
      onPress: () => { const n = (record.water || 0) + 1; addWater(1); haptic.success(); setWater(n); },
    },
  ];
  const items = all.filter(Boolean) as Exclude<(typeof all)[number], false>[];

  return (
    <Sheet visible={visible} onClose={() => { setWater(null); onClose(); }}>
      <View style={{ gap: 8 }}>
        {items.map(it => (
          <Press key={it.title} onPress={() => { haptic.tap(); it.onPress(); }} accessibilityRole="button" accessibilityLabel={it.title}
            style={{ height: 64, borderRadius: 18, backgroundColor: c.fill, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 14 }}>
            <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={it.icon} size={21} color={c.text} />
            </View>
            <T variant="headline" style={{ flex: 1 }}>{it.title}</T>
            {it.value && <T variant="callout" tone="tertiary" num>{it.value}</T>}
          </Press>
        ))}
      </View>
    </Sheet>
  );
}
