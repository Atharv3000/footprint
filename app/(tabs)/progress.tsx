import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DeviceEventEmitter, Pressable, ScrollView, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { milestones as computeMilestones, type Milestone } from '@/constants/coach/milestones';
import { activeMinutesOn, baseWalkMinutes, datesBack, planDay, weekStates, type DayPlan, type History, type WeekDayState } from '@/constants/coach/plan';
import { addDays, localDate, mondayOf, parseLocalDate, type PlanSettings } from '@/constants/coach/store';
import { loadWeightLogs, recordWeightLog, type WeightLogEntry } from '@/constants/workoutStorage';
import { loadMealLogs, MEAL_LOGS_CHANGED, type MealLog } from '@/constants/nutritionStorage';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { Bars, Sparkline, WeekDots } from '@/components/coach/charts';
import { Button, haptic, Segmented, Sheet, T, useCoachColors } from '@/components/coach/ui';

const WEIGHT_CHANGED = 'footprint:weight-changed';
type Range = 'week' | 'month' | 'all';

function shortRange(monday: string) {
  const a = parseLocalDate(monday);
  const b = parseLocalDate(addDays(monday, 6));
  const month = (d: Date) => d.toLocaleDateString(undefined, { month: 'short' });
  return a.getMonth() === b.getMonth() ? `${month(a)} ${a.getDate()} – ${b.getDate()}` : `${month(a)} ${a.getDate()} – ${month(b)} ${b.getDate()}`;
}

/** Totals for a set of dates. */
function totals(settings: PlanSettings, history: History, dates: string[]) {
  const set = new Set(dates);
  const walks = history.walks.filter(w => w.activityType !== 'cycle' && set.has(localDate(new Date(w.date))));
  const plans = dates.filter(d => d >= settings.startDate).map(d => planDay(settings, history, d)).filter(p => p.kind === 'active');
  return {
    minutes: dates.reduce((s, d) => s + activeMinutesOn(history, d), 0),
    walks: walks.length,
    meters: walks.reduce((s, w) => s + w.distanceMeters, 0),
    sessions: dates.filter(d => history.records[d]?.done.strength).length,
    kept: plans.filter(p => p.kept).length,
    planned: plans.length,
  };
}

function datesBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 800; d = addDays(d, 1)) out.push(d);
  return out;
}

export default function ProgressScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user, profile } = useAuth();
  const { settings, history, today } = useCoach();
  const imperial = profile.unitSystem === 'us_customary';
  const [range, setRange] = useState<Range>('week');
  const [weights, setWeights] = useState<WeightLogEntry[]>([]);
  const [weighSheet, setWeighSheet] = useState(false);

  // meals logged (photo, typed or repeated), for the food stats
  const [meals, setMeals] = useState<MealLog[]>([]);
  useEffect(() => {
    const load = () => loadMealLogs().then(ms => setMeals(ms.filter(m => !m.id.startsWith('demo_')))).catch(() => {});
    load();
    const sub = DeviceEventEmitter.addListener(MEAL_LOGS_CHANGED, load);
    return () => sub.remove();
  }, [user]);

  const loadWeights = useCallback(() => { if (user) loadWeightLogs(user.id).then(setWeights).catch(() => {}); }, [user]);
  useEffect(() => {
    loadWeights();
    const sub = DeviceEventEmitter.addListener(WEIGHT_CHANGED, loadWeights);
    return () => sub.remove();
  }, [loadWeights]);

  const data = useMemo(() => {
    if (!settings) return null;
    const week = weekStates(settings, history, today, today);
    const planned = week.filter(d => d.plan.kind === 'active');
    const weekNo = week.find(d => d.plan.kind !== 'before')?.plan.week ?? 1;

    let now: string[]; let before: string[]; let bars: number[]; let labels: string[]; let compare: string; let days: number;
    if (range === 'week') {
      now = datesBack(7, today);
      before = now.map(d => addDays(d, -7));
      bars = now.map(d => activeMinutesOn(history, d));
      labels = now.map((d, i) => (i === 6 ? 'Today' : parseLocalDate(d).toLocaleDateString(undefined, { weekday: 'narrow' })));
      compare = 'the 7 days before';
      days = 7;
    } else if (range === 'month') {
      now = datesBack(28, today);
      before = now.map(d => addDays(d, -28));
      bars = [0, 1, 2, 3].map(w => now.slice(w * 7, w * 7 + 7).reduce((s, d) => s + activeMinutesOn(history, d), 0));
      labels = ['3 wk ago', '2 wk ago', 'Last wk', 'This wk'];
      compare = 'the 4 weeks before';
      days = 28;
    } else {
      const start = settings.startDate < today ? settings.startDate : today;
      now = datesBetween(start, today);
      before = [];
      const weeks: string[][] = [];
      for (let m = mondayOf(start); m <= today; m = addDays(m, 7)) weeks.push(datesBetween(m, addDays(m, 6)).filter(d => d <= today));
      const recent = weeks.slice(-8);
      bars = recent.map(ws => ws.reduce((s, d) => s + activeMinutesOn(history, d), 0));
      labels = recent.map((_, i) => (i === recent.length - 1 ? 'Now' : `Wk ${weeks.length - recent.length + i + 1}`));
      compare = '';
      days = now.length;
    }
    const walkGoal = baseWalkMinutes(settings, history, weekNo);
    return {
      week, planned: planned.length, keptWeek: planned.filter(d => d.plan.kept && d.date <= today).length,
      now: totals(settings, history, now), before: before.length ? totals(settings, history, before) : null,
      bars, labels, compare, days, nowDates: now, beforeDates: before,
      goal: range === 'week' ? walkGoal : walkGoal * settings.days.length,
      milestones: computeMilestones(settings, history, today),
    };
  }, [settings, history, today, range]);

  if (!settings || !data) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  const dist = (m: number) => (imperial ? (m / 1609.34).toFixed(1) : (m / 1000).toFixed(1));
  const distUnit = imperial ? 'mi' : 'km';
  const toUnit = (kg: number) => (imperial ? kg * 2.20462 : kg);
  const wUnit = imperial ? 'lb' : 'kg';
  const latest = weights[weights.length - 1];
  const first = weights[0];
  const earned = data.milestones.filter(m => m.earned).slice(-2).reverse();
  const nextUp = data.milestones.filter(m => !m.earned).sort((a, b) => b.progress - a.progress).slice(0, 2);

  const delta = (now: number, before: number | undefined, unit: string, fmt: (n: number) => string = n => String(Math.round(n))) => {
    if (before == null) return null;
    const d = now - before;
    if (fmt(Math.abs(d)) === fmt(0)) return { text: 'Same as before', up: false };
    return { text: `${d > 0 ? '▲' : '▼'} ${fmt(Math.abs(d))}${unit ? ` ${unit}` : ''}`, up: d > 0 };
  };

  const food = (dates: string[]) => {
    const set = new Set(dates);
    const ms = meals.filter(m => set.has(m.dateKey));
    const days = new Set(ms.map(m => m.dateKey)).size;
    return { meals: ms.length, avg: days ? ms.reduce((t, m) => t + (m.calories || 0), 0) / days : 0, days };
  };
  const foodNow = food(data.nowDates);
  const foodBefore = data.beforeDates.length ? food(data.beforeDates) : undefined;

  const stats = [
    { label: 'Active minutes', value: String(data.now.minutes), unit: '', d: delta(data.now.minutes, data.before?.minutes, 'min') },
    { label: 'Days kept', value: `${data.now.kept}`, unit: `of ${data.now.planned}`, d: delta(data.now.kept, data.before?.kept, '') },
    { label: 'Walks', value: String(data.now.walks), unit: '', d: delta(data.now.walks, data.before?.walks, '') },
    { label: 'Distance', value: dist(data.now.meters), unit: distUnit, d: delta(data.now.meters, data.before?.meters, distUnit, n => dist(n)) },
    { label: 'Meals logged', value: String(foodNow.meals), unit: '', d: delta(foodNow.meals, foodBefore?.meals, '') },
    { label: 'Calories a day', value: foodNow.days ? Math.round(foodNow.avg).toLocaleString() : '–', unit: foodNow.days ? 'kcal' : '',
      d: foodNow.days && foodBefore?.days ? delta(foodNow.avg, foodBefore.avg, 'kcal') : null },
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 32, gap: 12 }} showsVerticalScrollIndicator={false}>
      <T variant="large" style={{ paddingHorizontal: 4 }}>Progress</T>
      <Segmented<Range> value={range} onChange={setRange}
        options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'all', label: 'All time' }]} />

      {range === 'month'
        ? <MonthCalendar settings={settings} history={history} today={today} />
        : (
          <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <T variant="headline">{shortRange(mondayOf(today))}</T>
              <View style={{ paddingHorizontal: 11, height: 28, borderRadius: 14, backgroundColor: c.fill, justifyContent: 'center' }}>
                <T variant="footnote" weight="bold" tone="accent" num>{data.keptWeek} of {data.planned} days</T>
              </View>
            </View>
            <WeekDots days={data.week} />
          </View>
        )}

      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8 }}>
        <T variant="title" style={{ fontSize: 18 }}>{range === 'week' ? 'Last 7 days' : range === 'month' ? 'Last 4 weeks' : 'Since you started'}</T>
        {!!data.compare && <T variant="footnote" tone="secondary">vs {data.compare}</T>}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {stats.map(s => (
          <View key={s.label} style={{ flexBasis: '45%', flexGrow: 1, backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 4 }}>
            <T variant="footnote" tone="secondary">{s.label}</T>
            <T variant="title" num style={{ fontSize: 23, lineHeight: 28 }}>{s.value}{s.unit ? <T variant="callout" tone="secondary">{` ${s.unit}`}</T> : null}</T>
            {s.d
              ? <T variant="footnote" weight="semibold" num color={s.d.up ? c.up : c.text3}>{s.d.text}</T>
              : <T variant="footnote" tone="tertiary">{range === 'all' ? 'Since you started' : 'Nothing to compare yet'}</T>}
          </View>
        ))}
      </View>

      <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
          <T variant="headline">Active minutes</T>
          <T variant="footnote" tone="secondary" num>{Math.round(data.now.minutes / Math.max(1, data.days))} a day on average</T>
        </View>
        {data.bars.some(Boolean)
          ? <Bars values={data.bars} labels={data.labels} goal={data.goal} />
          : <T variant="callout" tone="tertiary" style={{ paddingVertical: 32, textAlign: 'center' }}>Walks and sessions will fill this in.</T>}
        {data.bars.some(Boolean) && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 }}>
            <View style={{ width: 14, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: c.text3 }} />
            <T variant="footnote" tone="secondary" num>{range === 'week' ? `Daily walk, ${data.goal} min` : `Weekly plan, ${data.goal} min`}</T>
          </View>
        )}
      </View>

      <Pressable onPress={() => { haptic.tap(); setWeighSheet(true); }} accessibilityRole="button" accessibilityLabel="Log weight">
        <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <T variant="footnote" tone="secondary">Weight</T>
              {latest
                ? <T variant="title" num style={{ fontSize: 23, lineHeight: 28 }}>{toUnit(latest.weightKg).toFixed(1)}<T variant="callout" tone="secondary">{` ${wUnit}`}</T></T>
                : <T variant="headline">Add your first weigh-in</T>}
              {latest && first && latest !== first && (
                <T variant="footnote" weight="semibold" num color={latest.weightKg < first.weightKg ? c.up : c.text3}>
                  {`${latest.weightKg > first.weightKg ? '▲' : '▼'} ${Math.abs(toUnit(latest.weightKg - first.weightKg)).toFixed(1)} ${wUnit} since ${parseLocalDate(localDate(new Date(first.date.length === 10 ? `${first.date}T12:00:00` : first.date))).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`}
                </T>
              )}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: c.fill }}>
              <Ionicons name="add" size={18} color={c.text} />
              <T variant="callout" weight="semibold">Log</T>
            </View>
          </View>
          {weights.length >= 2 && <Sparkline values={weights.slice(-30).map(w => toUnit(w.weightKg))} height={80} area />}
          {settings?.weightGoalKg != null && (
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T variant="footnote" tone="secondary" num>Goal {toUnit(settings.weightGoalKg).toFixed(imperial ? 0 : 1)} {wUnit}</T>
                {latest && (
                  <T variant="footnote" weight="semibold" num color={Math.abs(latest.weightKg - settings.weightGoalKg) < 0.25 ? c.up : c.text2}>
                    {Math.abs(latest.weightKg - settings.weightGoalKg) < 0.25 ? 'Reached' : `${Math.abs(toUnit(latest.weightKg - settings.weightGoalKg)).toFixed(1)} ${wUnit} to go`}
                  </T>
                )}
              </View>
              {latest && first && first.weightKg !== settings.weightGoalKg && (
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.fill, overflow: 'hidden' }}>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: c.up, width: `${Math.max(0, Math.min(100, ((first.weightKg - latest.weightKg) / (first.weightKg - settings.weightGoalKg)) * 100))}%` }} />
                </View>
              )}
            </View>
          )}
        </View>
      </Pressable>

      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8 }}>
        <T variant="title" style={{ fontSize: 18 }}>Milestones</T>
        <T variant="footnote" tone="secondary" num>{data.milestones.filter(m => m.earned).length} of {data.milestones.length} earned</T>
      </View>
      {[...earned, ...nextUp].map(m => <MilestoneRow key={m.id} m={m} />)}

      <Pressable onPress={() => router.push('/stats')} accessibilityRole="button" style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 4, padding: 10 }}>
        <T variant="callout" weight="semibold" tone="accent">All stats and history</T>
        <Ionicons name="chevron-forward" size={16} color={c.accentInk} />
      </Pressable>

      <WeightSheet visible={weighSheet} onClose={() => setWeighSheet(false)} imperial={imperial} last={latest ? toUnit(latest.weightKg) : undefined}
        onSave={async v => {
          if (!user) return;
          await recordWeightLog(user.id, imperial ? v / 2.20462 : v);
          DeviceEventEmitter.emit(WEIGHT_CHANGED);
          haptic.success();
          setWeighSheet(false);
        }} />
    </ScrollView>
  );
}

function dayState(plan: DayPlan, date: string, today: string): WeekDayState {
  if (plan.kind === 'before') return 'before';
  if (date > today) return plan.kind === 'rest' ? 'rest' : 'upcoming';
  if (plan.kind === 'rest') return 'rest';
  if (plan.complete) return 'done';
  if (plan.kept) return 'partial';
  return date === today ? 'today' : 'missed';
}

/**
 * A real month: every day of it in a Monday-first grid, coloured by how it went (or what's planned),
 * with small marks for a walk and a strength session. Arrows move between months; tap a day to see it.
 */
function MonthCalendar({ settings, history, today }: { settings: PlanSettings; history: History; today: string }) {
  const c = useCoachColors();
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState(today);
  const t = parseLocalDate(today);
  const first = new Date(t.getFullYear(), t.getMonth() + offset, 1);
  const firstIso = localDate(first);
  const daysIn = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday first

  const days = useMemo(() => Array.from({ length: daysIn }, (_, i) => {
    const date = addDays(firstIso, i);
    const plan = planDay(settings, history, date);
    return { date, plan, state: dayState(plan, date, today) };
  }), [settings, history, today, firstIso, daysIn]);

  const pastPlanned = days.filter(d => d.plan.kind === 'active' && d.date <= today);
  const kept = pastPlanned.filter(d => d.plan.kept).length;
  const sel = days.find(d => d.date === picked);
  const selTasks = sel ? sel.plan.tasks.filter(x => !x.optional && x.kind !== 'habit') : [];
  const cells: (typeof days[number] | null)[] = [...Array(lead).fill(null), ...days];
  while (cells.length % 7) cells.push(null);

  const move = (by: number) => {
    haptic.select();
    const n = offset + by;
    setOffset(n);
    const f = new Date(t.getFullYear(), t.getMonth() + n, 1);
    setPicked(n === 0 ? today : localDate(f));
  };

  return (
    <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable onPress={() => move(-1)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Previous month"
          style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={17} color={c.text} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <T variant="headline">{first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</T>
          {pastPlanned.length > 0 && <T variant="footnote" tone="accent" weight="semibold" num>{kept} of {pastPlanned.length} {pastPlanned.length === 1 ? 'day' : 'days'} kept</T>}
        </View>
        <Pressable onPress={() => move(1)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Next month"
          style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-forward" size={17} color={c.text} />
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row' }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((l, i) => (
          <T key={i} variant="footnote" tone="tertiary" weight="semibold" style={{ flex: 1, textAlign: 'center' }}>{l}</T>
        ))}
      </View>

      <View style={{ gap: 4 }}>
        {Array.from({ length: cells.length / 7 }, (_, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 4 }}>
            {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
              if (!d) return <View key={i} style={{ flex: 1, aspectRatio: 1 }} />;
              const n = parseLocalDate(d.date).getDate();
              const isToday = d.date === today;
              const isSel = d.date === picked;
              const walk = d.plan.tasks.some(x => x.kind === 'walk' && !x.optional);
              const lift = d.plan.tasks.some(x => x.kind === 'strength' && !x.optional);
              const fill = d.state === 'done' ? c.accent : d.state === 'partial' ? c.accentSoft : d.state === 'missed' ? c.fill : 'transparent';
              const ink = d.state === 'done' ? c.onAccent : d.state === 'before' ? c.text3 : d.state === 'missed' ? c.text3 : d.state === 'rest' && d.date <= today ? c.text3 : c.text;
              return (
                <Pressable key={i} onPress={() => { haptic.select(); setPicked(d.date); }} accessibilityRole="button"
                  accessibilityLabel={`${parseLocalDate(d.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}: ${d.state}`}
                  style={{ flex: 1, aspectRatio: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: fill,
                    borderWidth: isSel ? 2 : isToday ? 1.5 : 0, borderColor: isSel ? c.text : c.accent }}>
                  <T variant="callout" weight={isToday || d.state === 'done' ? 'bold' : 'semibold'} num color={ink} style={{ fontSize: 14, lineHeight: 17 }}>{n}</T>
                  <View style={{ flexDirection: 'row', gap: 3, height: 4 }}>
                    {walk && <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: d.state === 'done' ? c.onAccent : c.accent, opacity: d.state === 'missed' ? 0.4 : 1 }} />}
                    {lift && <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: d.state === 'done' ? c.onAccent : c.sky, opacity: d.state === 'missed' ? 0.4 : 1 }} />}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 14, flexWrap: 'wrap' }}>
        {[['Done', c.accent], ['Walk', c.accent, true], ['Strength', c.sky, true], ['Missed', c.fillStrong]].map(([l, col, dot]) => (
          <View key={l as string} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <View style={{ width: dot ? 6 : 10, height: dot ? 6 : 10, borderRadius: dot ? 3 : 3, backgroundColor: col as string }} />
            <T variant="footnote" tone="tertiary">{l as string}</T>
          </View>
        ))}
      </View>

      {sel && (
        <View style={{ borderTopWidth: 1, borderTopColor: c.separator, paddingTop: 12, gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <T variant="headline">{sel.date === today ? 'Today' : parseLocalDate(sel.date).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</T>
            {sel.plan.kind === 'active' && sel.date <= today && (
              <T variant="footnote" tone="secondary" num>{selTasks.filter(x => x.done).length}/{selTasks.length} done</T>
            )}
          </View>
          {sel.plan.kind === 'before'
            ? <T variant="callout" tone="tertiary">Before your plan started</T>
            : sel.plan.kind === 'rest'
              ? <T variant="callout" tone="tertiary">Rest day</T>
              : selTasks.map(x => (
                <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name={x.done ? 'checkmark-circle' : sel.date < today ? 'close-circle' : 'ellipse-outline'} size={18}
                    color={x.done ? c.accent : c.text3} />
                  <T variant="callout" style={{ flex: 1 }}>{x.kind === 'strength' && x.session ? `${x.session.title} · ${x.minutes ?? x.session.minutes} min` : x.title}</T>
                </View>
              ))}
        </View>
      )}
    </View>
  );
}

const MILESTONE_ICON: Record<string, keyof typeof Ionicons.glyphMap> = { walk: 'walk', streak: 'flame', session: 'barbell', km: 'map' };

function MilestoneRow({ m }: { m: Milestone }) {
  const c = useCoachColors();
  const kind = m.id.split('-')[0];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.card, borderRadius: 20, padding: 14 }}>
      <View style={{ width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: c.fill }}>
        <Ionicons name={m.earned ? 'medal' : MILESTONE_ICON[kind] ?? 'lock-closed'} size={22} color={m.earned ? c.amber : c.text3} />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T variant="headline">{m.title}</T>
          {!m.earned && <T variant="footnote" tone="secondary" num>{m.current}/{m.target}</T>}
        </View>
        {m.earned
          ? <T variant="footnote" tone="secondary">Earned</T>
          : (
            <View style={{ height: 6, borderRadius: 3, backgroundColor: c.fill, overflow: 'hidden' }}>
              <View style={{ width: `${Math.max(3, m.progress * 100)}%`, height: '100%', backgroundColor: c.accent, borderRadius: 3 }} />
            </View>
          )}
      </View>
    </View>
  );
}

function WeightSheet({ visible, onClose, onSave, imperial, last }: { visible: boolean; onClose: () => void; onSave: (v: number) => void; imperial: boolean; last?: number }) {
  const c = useCoachColors();
  const [text, setText] = useState('');
  useEffect(() => { if (visible) setText(last ? last.toFixed(1) : ''); }, [visible, last]);
  const value = parseFloat(text.replace(',', '.'));
  const valid = Number.isFinite(value) && value > (imperial ? 60 : 25) && value < (imperial ? 700 : 320);
  return (
    <Sheet visible={visible} onClose={onClose} title="Log weight">
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 8, paddingVertical: 12 }}>
        <TextInput value={text} onChangeText={setText} keyboardType="decimal-pad" autoFocus placeholder="0.0" placeholderTextColor={c.text3}
          accessibilityLabel={`Weight in ${imperial ? 'pounds' : 'kilograms'}`}
          style={{ fontSize: 48, fontFamily: 'PlusJakartaSans_700Bold', color: c.text, minWidth: 140, textAlign: 'center', fontVariant: ['tabular-nums'], outlineStyle: 'none' } as any} />
        <T variant="title" tone="secondary">{imperial ? 'lb' : 'kg'}</T>
      </View>
      <T variant="callout" tone="tertiary" style={{ textAlign: 'center', marginBottom: 18 }}>Weigh at the same time of day for a fair trend.</T>
      <Button label="Save" disabled={!valid} onPress={() => onSave(value)} />
    </Sheet>
  );
}
