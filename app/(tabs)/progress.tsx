import React, { useMemo } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { milestones as computeMilestones, type Milestone } from '@/constants/coach/milestones';
import { planDay, streak, weekStates, type History } from '@/constants/coach/plan';
import { addDays, localDate, mondayOf, parseLocalDate, type PlanSettings } from '@/constants/coach/store';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { WeekDots } from '@/components/coach/charts';
import { PathThumb } from '@/components/coach/PathThumb';
import { MetricCard, MetricTile, openMetric as open } from '@/components/coach/MetricCard';
import { METRICS, useMetrics, usePins } from '@/components/coach/metrics';
import { haptic, Press, T, useCoachColors } from '@/components/coach/ui';

/** Progress, the way a health app lays it out: one card per thing you track, each with the week at a glance. Tap one for the full history. */
export default function ProgressScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const m = useMetrics();
  const { pins } = usePins();
  const { settings, history, today, imperial } = m;

  const data = useMemo(() => {
    if (!settings) return null;
    const week = weekStates(settings, history, today, today);
    const planned = week.filter(d => d.plan.kind === 'active');
    return { week, planned: planned.length, kept: planned.filter(d => d.plan.kept && d.date <= today).length, milestones: computeMilestones(settings, history, today) };
  }, [settings, history, today]);

  if (!settings || !data) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  const shown = METRICS.filter(d => m.available(d.id));
  const pinned = pins.map(id => shown.find(d => d.id === id)).filter((d): d is typeof shown[number] => !!d);
  const rest = shown.filter(d => !pins.includes(d.id));
  const walks = [...history.walks].sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 12);
  const earned = data.milestones.filter(x => x.earned).slice(-2).reverse();
  const nextUp = data.milestones.filter(x => !x.earned).sort((x, y) => y.progress - x.progress).slice(0, 2);
  const monday = mondayOf(today);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 32, gap: 12 }} showsVerticalScrollIndicator={false}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}>
        <T variant="large" style={{ flex: 1 }}>Progress</T>
        <Press onPress={() => router.push({ pathname: '/tools', params: { section: 'progress' } } as any)} accessibilityRole="button" accessibilityLabel="Photo comparisons and insights" hitSlop={10}><Ionicons name="ellipsis-horizontal" size={26} color={c.text} /></Press>
      </View>

      <Press onPress={() => open('plan')} accessibilityRole="button" accessibilityLabel="Your plan this week" scaleTo={0.98}
        style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T variant="headline" style={{ flex: 1 }}>{`${shortDay(monday)} – ${shortDay(addDays(monday, 6))}`}</T>
          <T variant="footnote" weight="bold" tone="accent" num>{data.kept} of {data.planned} days</T>
          <Ionicons name="chevron-forward" size={16} color={c.text3} />
        </View>
        <WeekDots days={data.week} />
      </Press>

      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, gap: 6, marginTop: 4 }}>
        <MaterialCommunityIcons name="pin" size={15} color={c.text3} style={{ transform: [{ rotate: '30deg' }] }} />
        <T variant="footnote" tone="secondary" weight="semibold" style={{ flex: 1 }}>{pinned.length ? 'Pinned' : 'Nothing pinned'}</T>
        <Press onPress={() => open('all')} accessibilityRole="button" accessibilityLabel="Edit pinned stats" hitSlop={10}>
          <T variant="callout" tone="accent" weight="semibold">{pinned.length ? 'Edit' : 'Add'}</T>
        </Press>
      </View>
      {pinned.map(d => <MetricCard key={d.id} def={d} m={m} />)}

      {rest.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
          {rest.map(d => <MetricTile key={d.id} def={d} m={m} />)}
          <Press onPress={() => open('all')} accessibilityRole="button" accessibilityLabel="View all stats"
            style={{ width: 100, height: 100, borderRadius: 20, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Ionicons name="grid" size={22} color={c.text2} />
            <T variant="footnote" weight="semibold" tone="secondary">View all</T>
          </Press>
        </ScrollView>
      )}

      {walks.length > 0 && (
        <>
          <T variant="title" style={{ fontSize: 18, paddingHorizontal: 4, marginTop: 8 }}>Recent walks</T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
            {walks.map(w => {
              const hasPath = (w.routeCoordinates?.length ?? 0) > 1;
              const when = new Date(w.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
              const far = `${(w.distanceMeters / (imperial ? 1609.34 : 1000)).toFixed(1)} ${imperial ? 'mi' : 'km'}`;
              return (
                <Press key={w.id} onPress={() => open('distance')} accessibilityRole="button" accessibilityLabel={`${when}, ${far}`} scaleTo={0.97}
                  style={{ width: 148, borderRadius: 20, backgroundColor: c.card, padding: 10, gap: 8 }}>
                  <View style={{ height: 84, borderRadius: 14, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
                    {hasPath ? <PathThumb coords={w.routeCoordinates} color={c.accentInk} w={120} h={68} /> : <Ionicons name="footsteps" size={24} color={c.text3} />}
                  </View>
                  <View style={{ paddingHorizontal: 2 }}>
                    <T variant="headline" num numberOfLines={1}>{far}<T variant="footnote" tone="secondary">{` · ${Math.round(w.durationSeconds / 60)} min`}</T></T>
                    <T variant="footnote" tone="secondary" numberOfLines={1}>{when}</T>
                  </View>
                </Press>
              );
            })}
          </ScrollView>
        </>
      )}

      <Bests settings={settings} history={history} today={today} imperial={imperial} />

      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8 }}>
        <T variant="title" style={{ fontSize: 18 }}>Milestones</T>
        <T variant="footnote" tone="secondary" num>{data.milestones.filter(x => x.earned).length} of {data.milestones.length} earned</T>
      </View>
      {[...earned, ...nextUp].map(x => <MilestoneRow key={x.id} m={x} />)}

    </ScrollView>
  );
}

const shortDay = (iso: string) => parseLocalDate(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** The streak now, with the best one and the other personal bests under it, each with its date. */
function Bests({ settings, history, today, imperial }: { settings: PlanSettings; history: History; today: string; imperial: boolean }) {
  const c = useCoachColors();
  const b = useMemo(() => {
    const now = streak(settings, history, today);
    let best = { n: 0, from: '', to: '' };
    let run = 0, active = 0, from = '';
    const start = settings.startDate > addDays(today, -400) ? settings.startDate : addDays(today, -400);
    for (let date = start; date <= today; date = addDays(date, 1)) {
      const plan = planDay(settings, history, date);
      if (plan.kind === 'before') continue;
      if (plan.kept) {
        if (!run) from = date;
        run++;
        if (plan.kind === 'active') active++;
        if (active && run > best.n) best = { n: run, from, to: date };
      } else if (date !== today) { run = 0; active = 0; }
    }
    const walk = history.walks.reduce<typeof history.walks[number] | null>((m, w) => (!m || w.distanceMeters > m.distanceMeters ? w : m), null);
    const lifted: Record<string, number> = {};
    for (const l of history.logs) {
      if (!l.weight || !l.reps) continue;
      const kg = l.weightUnit === 'lb' ? l.weight / 2.20462 : l.weight;
      const day = localDate(new Date(l.date));
      lifted[day] = (lifted[day] || 0) + kg * l.reps;
    }
    const lift = Object.entries(lifted).sort((x, y) => y[1] - x[1])[0];
    return { now, best, walk, lift };
  }, [settings, history, today]);

  const rows: { icon: keyof typeof Ionicons.glyphMap; color: string; label: string; value: string; when: string }[] = [];
  if (b.best.n) rows.push({ icon: 'trophy', color: c.amber, label: 'Best streak', value: `${b.best.n} ${b.best.n === 1 ? 'day' : 'days'}`,
    when: b.best.to === today ? 'Going now' : b.best.from === b.best.to ? shortDay(b.best.to) : `${shortDay(b.best.from)} – ${shortDay(b.best.to)}` });
  if (b.walk && b.walk.distanceMeters > 0) rows.push({ icon: 'walk', color: c.accentInk, label: 'Longest walk',
    value: imperial ? `${(b.walk.distanceMeters / 1609.34).toFixed(1)} mi` : `${(b.walk.distanceMeters / 1000).toFixed(1)} km`, when: shortDay(localDate(new Date(b.walk.date))) });
  if (b.lift) rows.push({ icon: 'barbell', color: c.violet, label: 'Most lifted in a day',
    value: `${Math.round(imperial ? b.lift[1] * 2.20462 : b.lift[1]).toLocaleString()} ${imperial ? 'lb' : 'kg'}`, when: shortDay(b.lift[0]) });

  return (
    <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Ionicons name="flame" size={26} color={b.now ? c.amber : c.text3} />
        <T variant="title" num style={{ fontSize: 23, lineHeight: 28 }}>{b.now}<T variant="callout" tone="secondary">{` ${b.now === 1 ? 'day' : 'days'} in a row`}</T></T>
      </View>
      {rows.map(r => (
        <View key={r.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 40 }}>
          <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={r.icon} size={17} color={r.color} />
          </View>
          <View style={{ flex: 1 }}>
            <T variant="callout" weight="semibold" numberOfLines={1}>{r.label}</T>
            <T variant="footnote" tone="secondary" numberOfLines={1}>{r.when}</T>
          </View>
          <T variant="headline" num>{r.value}</T>
        </View>
      ))}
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
