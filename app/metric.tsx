import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DeviceEventEmitter, Image, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { bestStreak } from '@/constants/coach/milestones';
import { planDay, weekStates, type DayPlan, type History, type WeekDayState } from '@/constants/coach/plan';
import { addDays, localDate, mondayOf, parseLocalDate, updateDay, type PlanSettings } from '@/constants/coach/store';
import { deleteMealLog, saveMealLog } from '@/constants/nutritionStorage';
import { deleteWalk, updateWalk } from '@/constants/walkStorage';
import { deleteWorkoutLogsByIds, editWeightLog, recordWeightLog, updateWorkoutLog } from '@/constants/workoutStorage';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { CompareLines, DayBars, Sparkline, WeekDots } from '@/components/coach/charts';
import { PhotoViewer, usePhotoDays, useProgressPhotos } from '@/components/coach/ProgressPhotos';
import { MetricCard } from '@/components/coach/MetricCard';
import { fmt, metricDef, METRICS, useMetrics, usePins, WEIGHT_CHANGED, type MetricId, type Range } from '@/components/coach/metrics';
import { Button, haptic, IconButton, Press, Segmented, Sheet, T, useCoachColors } from '@/components/coach/ui';

const RANGES: { value: Range; label: string }[] = [{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'all', label: 'All time' }];
const RANGE_TITLE: Record<Range, string> = { week: 'Last 7 days', month: 'Last 30 days', all: 'All time' };
const shortDate = (iso: string) => parseLocalDate(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const dayOf = (iso: string) => localDate(new Date(iso.length === 10 ? `${iso}T12:00:00` : iso));
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

interface Field { key: string; label: string; value: number; unit: string; decimals?: number }
interface Entry {
  id: string; date: string; title: string; sub: string; value: string;
  fields: Field[];
  save: (v: Record<string, number>) => Promise<void>;
  remove: () => Promise<void>;
}

export default function MetricScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const def = metricDef(id || '');
  const [range, setRange] = useState<Range>('week');
  const { pins, toggle } = usePins();
  const all = id === 'all';

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <IconButton icon={all ? 'close' : 'chevron-back'} label={all ? 'Close' : 'Back'} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/progress'))} size={38} tone="card" />
          <View style={{ flex: 1 }} />
          {all && (
            <Press onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/progress'))} accessibilityRole="button" hitSlop={10}>
              <T variant="headline" tone="accent">Done</T>
            </Press>
          )}
          {def && (
            <Press onPress={() => { haptic.select(); toggle(def.id); }} accessibilityRole="button" accessibilityState={{ selected: pins.includes(def.id) }}
              accessibilityLabel={pins.includes(def.id) ? 'Unpin from Progress' : 'Pin to Progress'}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 14, borderRadius: 19, backgroundColor: pins.includes(def.id) ? c.text : c.card }}>
              <Ionicons name={pins.includes(def.id) ? 'pin' : 'pin-outline'} size={16} color={pins.includes(def.id) ? c.bg : c.text} />
              <T variant="footnote" weight="semibold" color={pins.includes(def.id) ? c.bg : c.text}>{pins.includes(def.id) ? 'Pinned' : 'Pin'}</T>
            </Press>
          )}
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 48, gap: 12 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <T variant="large" style={{ paddingHorizontal: 4 }}>{all ? 'Stats' : def ? def.title : 'Your plan'}</T>
        {all ? <AllStats pins={pins} toggle={toggle} /> : (
          <>
            <Segmented<Range> value={range} onChange={setRange} options={RANGES} />
            {def ? <MetricDetail id={def.id} range={range} /> : <PlanDetail range={range} />}
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** The Progress editor, laid out like the Today one: what's pinned on top, everything else under it. Tap the pin to move a stat between them. */
function AllStats({ pins, toggle }: { pins: MetricId[]; toggle: (id: MetricId) => void }) {
  const c = useCoachColors();
  const m = useMetrics();
  const shown = METRICS.filter(d => m.available(d.id));
  const on = pins.map(id => shown.find(d => d.id === id)).filter((d): d is typeof shown[number] => !!d);
  const off = shown.filter(d => !pins.includes(d.id));
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, marginTop: 4 }}>
        <MaterialCommunityIcons name="pin" size={15} color={c.text3} style={{ transform: [{ rotate: '30deg' }] }} />
        <T variant="footnote" tone="secondary" weight="semibold">On Progress</T>
      </View>
      {on.length === 0 && (
        <View style={{ height: 96, borderRadius: 20, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.fillStrong, alignItems: 'center', justifyContent: 'center' }}>
          <T variant="callout" tone="secondary">Tap a pin below to add it</T>
        </View>
      )}
      {on.map(d => <MetricCard key={d.id} def={d} m={m} pinned onPin={() => toggle(d.id)} />)}
      {off.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, marginTop: 16 }}>
          <Ionicons name="grid-outline" size={14} color={c.text3} />
          <T variant="footnote" tone="secondary" weight="semibold">All stats</T>
        </View>
      )}
      {off.map(d => <MetricCard key={d.id} def={d} m={m} pinned={false} onPin={() => toggle(d.id)} />)}
    </>
  );
}

function MetricDetail({ id, range }: { id: MetricId; range: Range }) {
  const c = useCoachColors();
  const { user } = useAuth();
  const m = useMetrics();
  const def = metricDef(id)!;
  const color = def.color(c);
  const unit = def.unit(m.imperial);
  const [picked, setPicked] = useState<number | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [logging, setLogging] = useState(false);
  // how many weeks (or 30-day stretches) back from now is showing; swipe the card sideways to move
  const [back, setBack] = useState(0);
  useEffect(() => { setPicked(null); setBack(0); }, [range, id]);
  useEffect(() => setPicked(null), [back]);

  const bars = useMemo(() => m.buckets(id, range, back), [m, id, range, back]);
  const from = bars[0]?.from ?? m.today;
  const to = bars[bars.length - 1]?.to ?? m.today;
  const sel = picked != null ? bars[picked] : null;
  const filled = bars.filter(b => b.value > 0);
  const total = bars.reduce((s, b) => s + b.value, 0);
  const days = Math.round((parseLocalDate(to).getTime() - parseLocalDate(from).getTime()) / 86400000) + 1;
  const inRange = m.weights.filter(w => dayOf(w.date) >= from && dayOf(w.date) <= to);
  const latest = back ? inRange[inRange.length - 1] : m.weights[m.weights.length - 1];
  // Week and Month are a strip of pages, newest on the right: swipe the graph and it snaps to the one before
  const paged = range !== 'all';
  const size = range === 'week' ? 7 : 30;
  const reach = paged ? Math.min(24, Math.max(0, Math.floor((parseLocalDate(m.today).getTime() - parseLocalDate(m.firstData).getTime()) / 86400000 / size))) : 0;
  const period = back ? `${shortDate(from)} – ${shortDate(to)}` : RANGE_TITLE[range];
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [pageW, setPageW] = useState(0);
  const backRef = useRef(0);
  backRef.current = back;
  useEffect(() => {
    // start on the newest page whenever the strip is rebuilt
    if (pageW && paged) strip.current?.scrollTo({ x: reach * pageW, animated: false });
  }, [pageW, paged, reach, range, id]);
  const settle = (x: number) => {
    if (!pageW) return;
    const next = Math.max(0, Math.min(reach, reach - Math.round(x / pageW)));
    if (next !== backRef.current) { haptic.select(); setBack(next); }
  };

  // the number on top is always a typical day, so a week and a month can be compared at a glance
  let big: number, sub: string;
  if (sel) { big = sel.value; sub = sel.label; }
  else if (id === 'weight') { big = latest ? latest.weightKg * (m.imperial ? 2.20462 : 1) : 0; sub = latest ? `${back ? period : 'Latest'} · ${shortDate(dayOf(latest.date))}` : back ? `${period} · no weigh-ins` : 'No weigh-ins yet'; }
  else if (def.agg === 'sum') { big = total / Math.max(1, days); sub = `${period} · a day on average · ${fmt(total, def.decimals)} in total`; }
  else { big = filled.length ? total / filled.length : 0; sub = `${period} · ${id === 'energy' ? 'average' : 'daily average'}`; }

  // Trend: this stretch against the one right before it (for all time: the last 30 days against the 30 before)
  const trend = useMemo(() => {
    const nowB = range === 'all' ? m.buckets(id, 'month', 0) : bars;
    const beforeB = range === 'all' ? m.buckets(id, 'month', 1) : m.buckets(id, range, back + 1);
    const typical = (bs: { value: number }[]) => {
      const f = bs.filter(b => b.value > 0);
      return def.agg === 'sum' ? bs.reduce((s, b) => s + b.value, 0) / Math.max(1, bs.length) : f.length ? f.reduce((s, b) => s + b.value, 0) / f.length : 0;
    };
    // totals build up through the stretch; averages (weight, energy, calories) are drawn day by day, gaps carried over
    const draw = (bs: { value: number }[]) => {
      // days before the first reading take that reading, so the line does not start from nothing
      let run = 0, last = bs.find(b => b.value > 0)?.value ?? 0;
      return bs.map(b => { if (def.agg === 'sum') { run += b.value; return run; } if (b.value > 0) last = b.value; return last; });
    };
    const now = typical(nowB), before = typical(beforeB);
    const n = nowB.length;
    const word = range === 'week' ? 'week' : '30 days';
    return {
      now, before, has: beforeB.some(b => b.value > 0), any: nowB.some(b => b.value > 0),
      nowLine: draw(nowB), beforeLine: draw(beforeB),
      nowLabel: back && range !== 'all' ? `${shortDate(nowB[0].from)} – ${shortDate(nowB[n - 1].to)}` : range === 'week' ? 'This week' : 'Last 30 days',
      beforeLabel: `The ${word} before`,
    };
  }, [m, id, range, back, bars, def]);
  const change = trend.before > 0 ? (trend.now - trend.before) / trend.before : 0;
  // a body weight moves by a percent or two, so for it "about the same" is judged in kg or lb, not in percent
  const byAmount = id === 'weight';
  const steady = byAmount ? Math.abs(trend.now - trend.before) < 0.2 : Math.abs(change) < 0.03;
  // the same comparison said in plain words
  const per = def.agg === 'sum' ? ' a day' : '';
  const gap = `${fmt(Math.abs(trend.now - trend.before), def.decimals)} ${unit}${per}`;
  const than = trend.beforeLabel.toLowerCase();
  const best = bars.reduce<typeof bars[number] | null>((a, b) => (b.value > 0 && (!a || b.value > a.value) ? b : a), null);
  const trendText = [
    !trend.any ? 'Nothing logged in this stretch.'
      : !trend.has ? `${fmt(trend.now, def.decimals)} ${unit}${per} so far. Once there is an earlier stretch, it shows here to compare.`
        : steady ? `Holding steady at about ${fmt(trend.now, def.decimals)} ${unit}${per}, the same as ${than}.`
          : `${gap} ${trend.now > trend.before ? 'more' : 'less'} than ${than}.`,
    best && range !== 'all' && def.agg === 'sum' ? `Biggest day: ${best.label}, ${fmt(best.value, def.decimals)}.` : '',
  ].filter(Boolean).join(' ');
  const line = id === 'weight' ? inRange.map(w => w.weightKg * (m.imperial ? 2.20462 : 1)) : filled.map(b => b.value);

  const marks = range === 'week'
    ? bars.map((b, i) => ({ at: i, label: b.from === m.today ? 'Today' : parseLocalDate(b.from).toLocaleDateString(undefined, { weekday: 'narrow' }) }))
    : [0, Math.floor((bars.length - 1) / 2), bars.length - 1].filter((v, i, a) => a.indexOf(v) === i).map(at => ({ at, label: shortDate(bars[at].from) }));

  const entries = useMemo<Entry[]>(() => {
    if (!user) return [];
    const uid = user.id;
    const lo = sel ? sel.from : from;
    const hi = sel ? sel.to : to;
    const within = (d: string) => d >= lo && d <= hi;
    const out: Entry[] = [];
    const km = m.imperial ? 1609.34 : 1000;
    const dUnit = m.imperial ? 'mi' : 'km';

    if (id === 'active' || id === 'distance' || id === 'steps') {
      for (const w of m.history.walks) {
        const d = dayOf(w.date);
        if (!within(d)) continue;
        const mins = Math.round(w.durationSeconds / 60);
        out.push({
          id: w.id, date: w.date, title: w.label || 'Walk', sub: `${shortDate(d)} · ${timeOf(w.date)}`,
          value: id === 'active' ? `${mins} min` : id === 'steps' ? `${(w.steps || 0).toLocaleString()} steps` : `${(w.distanceMeters / km).toFixed(1)} ${dUnit}`,
          fields: [{ key: 'min', label: 'Minutes', value: mins, unit: 'min' }, { key: 'dist', label: 'Distance', value: +(w.distanceMeters / km).toFixed(2), unit: dUnit, decimals: 2 }],
          save: v => updateWalk(uid, w.id, { durationSeconds: Math.round(v.min * 60), distanceMeters: Math.round(v.dist * km) }),
          remove: () => deleteWalk(uid, w.id),
        });
      }
    }
    if (id === 'active') {
      for (const rec of Object.values(m.history.records)) {
        if (!within(rec.date)) continue;
        for (const [k, mins] of Object.entries(rec.minutes || {})) {
          out.push({
            id: `${rec.date}_${k}`, date: rec.done[k] || `${rec.date}T12:00:00`, title: k === 'stretch' ? 'Stretch' : 'Strength session', sub: shortDate(rec.date), value: `${mins} min`,
            fields: [{ key: 'min', label: 'Minutes', value: mins, unit: 'min' }],
            save: v => updateDay(uid, rec.date, day => ({ ...day, minutes: { ...(day.minutes || {}), [k]: Math.round(v.min) } })),
            remove: () => updateDay(uid, rec.date, day => {
              const minutes = { ...(day.minutes || {}) }; delete minutes[k];
              const done = { ...day.done }; delete done[k];
              return { ...day, minutes, done };
            }),
          });
        }
      }
    }
    if (id === 'strength' || id === 'lifted') {
      for (const l of m.history.logs) {
        const d = dayOf(l.date);
        if (!within(d) || (id === 'lifted' && !l.weight)) continue;
        out.push({
          id: l.id, date: l.date, title: l.exerciseName, sub: `${shortDate(d)} · ${timeOf(l.date)}`,
          value: l.weight ? `${l.reps} × ${l.weight} ${l.weightUnit}` : `${l.reps} reps`,
          fields: [{ key: 'reps', label: 'Reps', value: l.reps, unit: 'reps' }, { key: 'weight', label: 'Weight', value: l.weight, unit: l.weightUnit, decimals: 1 }],
          save: v => updateWorkoutLog(uid, l.id, { reps: Math.round(v.reps), weight: v.weight }),
          remove: () => deleteWorkoutLogsByIds(uid, [l.id]),
        });
      }
    }
    if (id === 'food' || id === 'protein') {
      for (const meal of m.meals) {
        if (!within(meal.dateKey)) continue;
        out.push({
          id: meal.id, date: new Date(meal.timestamp).toISOString(), title: meal.title || meal.mealType, sub: `${shortDate(meal.dateKey)} · ${meal.mealType}`,
          value: id === 'protein' ? `${Math.round(meal.proteinG)} g` : `${Math.round(meal.calories)} kcal`,
          fields: [
            { key: 'kcal', label: 'Calories', value: Math.round(meal.calories), unit: 'kcal' }, { key: 'p', label: 'Protein', value: Math.round(meal.proteinG), unit: 'g' },
            { key: 'cb', label: 'Carbs', value: Math.round(meal.carbsG), unit: 'g' }, { key: 'f', label: 'Fat', value: Math.round(meal.fatG), unit: 'g' },
          ],
          save: v => saveMealLog({ ...meal, calories: v.kcal, proteinG: v.p, carbsG: v.cb, fatG: v.f }),
          remove: () => deleteMealLog(meal.id),
        });
      }
    }
    if (id === 'water') {
      for (const rec of Object.values(m.history.records)) {
        if (!within(rec.date) || !rec.water) continue;
        out.push({
          id: `water_${rec.date}`, date: `${rec.date}T12:00:00`, title: rec.date === m.today ? 'Today' : parseLocalDate(rec.date).toLocaleDateString(undefined, { weekday: 'long' }),
          sub: shortDate(rec.date), value: `${rec.water} ${rec.water === 1 ? 'glass' : 'glasses'}`,
          fields: [{ key: 'n', label: 'Glasses', value: rec.water, unit: 'glasses' }],
          save: v => updateDay(uid, rec.date, day => ({ ...day, water: Math.max(0, Math.round(v.n)) })),
          remove: () => updateDay(uid, rec.date, day => ({ ...day, water: 0 })),
        });
      }
    }
    if (id === 'energy') {
      for (const rec of Object.values(m.history.records)) {
        const ci = rec.checkin;
        if (!within(rec.date) || !ci) continue;
        out.push({
          id: `energy_${rec.date}`, date: ci.at || `${rec.date}T21:00:00`, title: rec.date === m.today ? 'Today' : parseLocalDate(rec.date).toLocaleDateString(undefined, { weekday: 'long' }),
          sub: shortDate(rec.date), value: `${ci.energy} of 5`,
          fields: [{ key: 'e', label: 'Energy', value: ci.energy, unit: 'of 5' }],
          save: v => updateDay(uid, rec.date, day => (day.checkin ? { ...day, checkin: { ...day.checkin, energy: Math.max(1, Math.min(5, Math.round(v.e))) as 1 | 2 | 3 | 4 | 5 } } : day)),
          remove: () => updateDay(uid, rec.date, day => { const next = { ...day }; delete next.checkin; return next; }),
        });
      }
    }
    if (id === 'weight') {
      const k = m.imperial ? 2.20462 : 1;
      for (const w of m.weights) {
        const d = dayOf(w.date);
        if (!within(d)) continue;
        out.push({
          id: w.id, date: w.date, title: `${(w.weightKg * k).toFixed(1)} ${unit}`, sub: shortDate(d), value: '',
          fields: [{ key: 'w', label: 'Weight', value: +(w.weightKg * k).toFixed(1), unit, decimals: 1 }],
          save: async v => { await editWeightLog(uid, w.id, v.w / k); DeviceEventEmitter.emit(WEIGHT_CHANGED); },
          remove: async () => { await editWeightLog(uid, w.id, null); DeviceEventEmitter.emit(WEIGHT_CHANGED); },
        });
      }
    }
    return out.sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [user, m, id, from, to, sel, unit]);

  const chart = (bs: typeof bars, ln: number[], pk: number | null, onPick: (i: number | null) => void) => {
    const mk = range === 'week'
      ? bs.map((b, i) => ({ at: i, label: b.from === m.today ? 'Today' : parseLocalDate(b.from).toLocaleDateString(undefined, { weekday: 'narrow' }) }))
      : [0, Math.floor((bs.length - 1) / 2), bs.length - 1].filter((v, i, a) => a.indexOf(v) === i).map(at => ({ at, label: shortDate(bs[at].from) }));
    if (def.line) {
      return ln.length >= 2 ? <Sparkline values={ln} height={150} area color={color} />
        : <T variant="callout" tone="tertiary" style={{ paddingVertical: 48, textAlign: 'center' }}>{id === 'weight' ? 'Two weigh-ins draw a trend.' : 'Two check-ins draw a trend.'}</T>;
    }
    return bs.some(b => b.value > 0) ? <DayBars values={bs.map(b => b.value)} color={color} picked={pk} onPick={onPick} marks={mk} />
      : <T variant="callout" tone="tertiary" style={{ paddingVertical: 48, textAlign: 'center' }}>Nothing logged here.</T>;
  };

  return (
    <>
      <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <T variant="large" num style={{ fontSize: 34, lineHeight: 40 }}>{big ? fmt(big, def.decimals) : '–'}<T variant="callout" tone="secondary">{big ? ` ${unit}${!sel && def.agg === 'sum' ? ' a day' : ''}` : ''}</T></T>
            <T variant="footnote" tone="secondary" num numberOfLines={2}>{sub}</T>
          </View>
          {id === 'weight' && <Button compact kind="secondary" icon="add" label="Log" onPress={() => setLogging(true)} />}
        </View>
        <View onLayout={e => setPageW(e.nativeEvent.layout.width)}>
          {!paged || !pageW ? chart(bars, line, picked, setPicked) : (
            <ScrollView ref={strip} horizontal pagingEnabled showsHorizontalScrollIndicator={false} decelerationRate="fast" scrollEventThrottle={32} nestedScrollEnabled contentOffset={{ x: reach * pageW, y: 0 }}
              onScroll={e => settle(e.nativeEvent.contentOffset.x)} onMomentumScrollEnd={e => settle(e.nativeEvent.contentOffset.x)}>
              {Array.from({ length: reach + 1 }, (_, k) => {
                const b = reach - k;  // pages run oldest to newest
                if (Math.abs(b - back) > 1) return <View key={b} style={{ width: pageW }} />;
                const pb = b === back ? bars : m.buckets(id, range, b);
                const pl = id === 'weight'
                  ? m.weights.filter(w => dayOf(w.date) >= pb[0].from && dayOf(w.date) <= pb[pb.length - 1].to).map(w => w.weightKg * (m.imperial ? 2.20462 : 1))
                  : pb.filter(x => x.value > 0).map(x => x.value);
                return <View key={b} style={{ width: pageW }}>{chart(pb, pl, b === back ? picked : null, b === back ? setPicked : () => {})}</View>;
              })}
            </ScrollView>
          )}
          {paged && reach > 0 && (
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 5, marginTop: 10 }}>
              {Array.from({ length: Math.min(reach, 5) + 1 }, (_, k) => {
                const n = Math.min(reach, 5);
                const at = Math.min(back, n);
                return <View key={k} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: n - k === at ? c.text : c.fillStrong }} />;
              })}
            </View>
          )}
        </View>
      </View>

      {(trend.any || trend.has) && (
        <View style={{ backgroundColor: c.card, borderRadius: 22, paddingVertical: 14, paddingHorizontal: 16, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <T variant="footnote" tone="secondary" weight="semibold" style={{ flex: 1 }}>Trend</T>
            {trend.has && !steady && <Ionicons name={change > 0 ? 'trending-up' : 'trending-down'} size={15} color={color} />}
            <T variant="callout" weight="semibold" num>{!trend.has ? 'Nothing earlier yet' : steady ? 'About the same' : `${change > 0 ? 'Up' : 'Down'} ${byAmount ? `${fmt(Math.abs(trend.now - trend.before), def.decimals)} ${unit}` : `${Math.round(Math.abs(change) * 100)}%`}`}</T>
          </View>
          <T variant="callout" tone="secondary" num>{trendText}</T>
          <CompareLines now={trend.nowLine} before={trend.has ? trend.beforeLine : []} color={color} height={72} fromZero={def.agg === 'sum'} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {([[trend.nowLabel, trend.now, color], [trend.beforeLabel, trend.before, c.text3]] as [string, number, string][]).map(([label, value, dot]) => (
              <View key={label} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dot }} />
                <T variant="footnote" tone="secondary" num numberOfLines={1} style={{ flex: 1 }}>{label} · <T variant="footnote" weight="semibold" num>{value ? fmt(value, def.decimals) : '–'}</T></T>
              </View>
            ))}
          </View>
        </View>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8 }}>
        <T variant="title" style={{ fontSize: 18 }}>Entries</T>
        <T variant="footnote" tone="secondary" num>{entries.length}</T>
      </View>
      {entries.length === 0 && <T variant="callout" tone="tertiary" style={{ paddingHorizontal: 4 }}>None in this range.</T>}
      {/* one card, a thin line between rows */}
      {entries.length > 0 && <View style={{ backgroundColor: c.card, borderRadius: 20, overflow: 'hidden' }}>
      {entries.slice(0, 80).map((e, i) => (
        <SwipeRow key={e.id} line={i > 0} onEdit={() => setEditing(e)} onDelete={() => { haptic.tap(); e.remove(); }}>
          {open => <Pressable onPress={() => { haptic.select(); setEditing(e); }} onLongPress={() => { haptic.select(); open(); }} delayLongPress={280} accessibilityRole="button" accessibilityLabel={`Edit ${e.title}`} accessibilityHint="Swipe left or hold for edit and delete"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 62, paddingHorizontal: 14 }}>
            <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={def.icon} size={17} color={color} />
            </View>
            <View style={{ flex: 1 }}>
              <T variant="callout" weight="semibold" numberOfLines={1} style={{ textTransform: 'capitalize' }}>{e.title}</T>
              <T variant="footnote" tone="secondary" numberOfLines={1}>{e.sub}</T>
            </View>
            {!!e.value && <T variant="callout" weight="semibold" num>{e.value}</T>}
          </Pressable>}
        </SwipeRow>
      ))}
      </View>}

      <EditSheet entry={editing} onClose={() => setEditing(null)} />
      <NumberSheet visible={logging} title="Log weight" unit={unit} start={latest ? +(latest.weightKg * (m.imperial ? 2.20462 : 1)).toFixed(1) : undefined}
        onClose={() => setLogging(false)}
        onSave={async v => {
          if (!user) return;
          await recordWeightLog(user.id, m.imperial ? v / 2.20462 : v);
          DeviceEventEmitter.emit(WEIGHT_CHANGED);
          haptic.success();
          setLogging(false);
        }} />
    </>
  );
}

const ACTIONS = 132;

/** A row you can drag left to show Edit and Delete. */
/** Swipe left, or hold the row and it slides open by itself. */
function SwipeRow({ children, onEdit, onDelete, line }: { children: (open: () => void) => React.ReactNode; onEdit: () => void; onDelete: () => void; line?: boolean }) {
  const c = useCoachColors();
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [w, setW] = useState(0);
  const close = () => ref.current?.scrollTo({ x: 0, animated: true });
  const open = () => ref.current?.scrollTo({ x: ACTIONS, animated: true });
  const action = (label: string, icon: keyof typeof Ionicons.glyphMap, bg: string, fg: string, run: () => void) => (
    <Press onPress={() => { close(); run(); }} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: ACTIONS / 2, height: 62, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: bg }}>
      <Ionicons name={icon} size={18} color={fg} />
      <T variant="footnote" weight="semibold" color={fg} style={{ fontSize: 11.5 }}>{label}</T>
    </Press>
  );
  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)} style={{ overflow: 'hidden', backgroundColor: c.card, borderTopWidth: line ? 1 : 0, borderTopColor: c.separator }}>
      {w === 0 ? children(open) : (
        <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} snapToOffsets={[0, ACTIONS]} decelerationRate="fast" bounces={false} keyboardShouldPersistTaps="handled"
          style={Platform.OS === 'web' ? ({ scrollSnapType: 'x mandatory' } as object) : undefined}>
          {/* in a browser the row comes to rest shut or fully open through CSS snapping; phones use snapToOffsets */}
          <View style={[{ width: w, height: 62 }, Platform.OS === 'web' && ({ scrollSnapAlign: 'start' } as object)]}>{children(open)}</View>
          {action('Edit', 'pencil', c.fillStrong, c.text, onEdit)}
          <View style={Platform.OS === 'web' ? ({ scrollSnapAlign: 'end' } as object) : undefined}>{action('Delete', 'trash', c.danger, '#ffffff', onDelete)}</View>
        </ScrollView>
      )}
    </View>
  );
}

function EditSheet({ entry, onClose }: { entry: Entry | null; onClose: () => void }) {
  const c = useCoachColors();
  const [text, setText] = useState<Record<string, string>>({});
  useEffect(() => {
    if (entry) setText(Object.fromEntries(entry.fields.map(f => [f.key, f.decimals ? String(f.value) : String(Math.round(f.value))])));
  }, [entry]);
  const values = Object.fromEntries(Object.entries(text).map(([k, v]) => [k, parseFloat(v.replace(',', '.'))]));
  const valid = !!entry && entry.fields.every(f => Number.isFinite(values[f.key]) && values[f.key] >= 0);
  return (
    <Sheet visible={!!entry} onClose={onClose} title={entry?.title}>
      {entry && (
        <View style={{ gap: 8 }}>
          {entry.fields.map(f => (
            <View key={f.key} style={{ flexDirection: 'row', alignItems: 'center', height: 52, borderRadius: 16, backgroundColor: c.fill, paddingHorizontal: 14, gap: 8 }}>
              <T variant="callout" weight="semibold" style={{ flex: 1 }}>{f.label}</T>
              <TextInput value={text[f.key] ?? ''} onChangeText={v => setText(t => ({ ...t, [f.key]: v }))} keyboardType="decimal-pad" selectTextOnFocus accessibilityLabel={f.label}
                style={{ minWidth: 80, textAlign: 'right', fontSize: 17, fontFamily: 'PlusJakartaSans_700Bold', color: c.text, fontVariant: ['tabular-nums'], outlineStyle: 'none' } as any} />
              <T variant="footnote" tone="secondary" style={{ width: 52 }}>{f.unit}</T>
            </View>
          ))}
          <Button label="Save" disabled={!valid} style={{ marginTop: 8 }} onPress={async () => { await entry.save(values); haptic.success(); onClose(); }} />
          <Button label="Delete" kind="plain" onPress={async () => { await entry.remove(); onClose(); }} />
        </View>
      )}
    </Sheet>
  );
}

function NumberSheet({ visible, title, unit, start, onClose, onSave }: { visible: boolean; title: string; unit: string; start?: number; onClose: () => void; onSave: (v: number) => void }) {
  const c = useCoachColors();
  const [text, setText] = useState('');
  useEffect(() => { if (visible) setText(start ? String(start) : ''); }, [visible, start]);
  const value = parseFloat(text.replace(',', '.'));
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 8, paddingVertical: 12 }}>
        <TextInput value={text} onChangeText={setText} keyboardType="decimal-pad" autoFocus placeholder="0.0" placeholderTextColor={c.text3} accessibilityLabel={title}
          style={{ fontSize: 48, fontFamily: 'PlusJakartaSans_700Bold', color: c.text, minWidth: 140, textAlign: 'center', fontVariant: ['tabular-nums'], outlineStyle: 'none' } as any} />
        <T variant="title" tone="secondary">{unit}</T>
      </View>
      <Button label="Save" disabled={!(Number.isFinite(value) && value > 20 && value < 700)} onPress={() => onSave(value)} />
    </Sheet>
  );
}

/* ---------- the plan: a week of rings, a month you can tap through, or the totals ---------- */

const TASK_ICON: Record<string, keyof typeof Ionicons.glyphMap> = { walk: 'walk', strength: 'barbell', stretch: 'body', habit: 'leaf' };

function dayState(plan: DayPlan, date: string, today: string): WeekDayState {
  if (plan.kind === 'before') return 'before';
  if (date > today) return plan.kind === 'rest' ? 'rest' : 'upcoming';
  if (plan.kind === 'rest') return 'rest';
  if (plan.complete) return 'done';
  if (plan.kept) return 'partial';
  return date === today ? 'today' : 'missed';
}

function PlanDetail({ range }: { range: Range }) {
  const c = useCoachColors();
  const { settings, history, today } = useCoach();
  const [picked, setPicked] = useState(today);
  const week = useMemo(() => (settings ? weekStates(settings, history, today, today) : []), [settings, history, today]);
  const all = useMemo(() => {
    if (!settings) return { kept: 0, planned: 0, best: 0 };
    let kept = 0, planned = 0;
    const start = settings.startDate > addDays(today, -730) ? settings.startDate : addDays(today, -730);
    for (let d = start; d <= today; d = addDays(d, 1)) {
      const p = planDay(settings, history, d);
      if (p.kind !== 'active') continue;
      planned++;
      if (p.kept) kept++;
    }
    return { kept, planned, best: bestStreak(settings, history, today) };
  }, [settings, history, today]);
  const progress = useProgressPhotos();
  const photoDays = usePhotoDays(progress.photos);
  const [viewing, setViewing] = useState<string | null>(null);
  if (!settings) return null;

  if (range === 'all') {
    const tiles = [
      { label: 'Days kept', value: `${all.kept}`, unit: `of ${all.planned}` },
      { label: 'Kept', value: all.planned ? `${Math.round((all.kept / all.planned) * 100)}` : '–', unit: all.planned ? '%' : '' },
      { label: 'Best streak', value: `${all.best}`, unit: all.best === 1 ? 'day' : 'days' },
    ];
    return (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {tiles.map(t => (
          <View key={t.label} style={{ flex: 1, backgroundColor: c.card, borderRadius: 20, padding: 14, gap: 4 }}>
            <T variant="footnote" tone="secondary" numberOfLines={1}>{t.label}</T>
            <T variant="title" num style={{ fontSize: 23, lineHeight: 28 }}>{t.value}<T variant="footnote" tone="secondary">{t.unit ? ` ${t.unit}` : ''}</T></T>
          </View>
        ))}
      </View>
    );
  }

  const weekDates = week.map(d => d.date);
  const shown = range === 'week' && !weekDates.includes(picked) ? today : picked;
  return (
    <>
      {range === 'week' ? (
        <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 16 }}>
          <T variant="headline">{`${shortDate(mondayOf(today))} – ${shortDate(addDays(mondayOf(today), 6))}`}</T>
          <View>
            <WeekDots days={week} />
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-between' }}>
              {week.map(d => (
                <Pressable key={d.date} onPress={() => { haptic.select(); setPicked(d.date); }} accessibilityRole="button"
                  accessibilityLabel={parseLocalDate(d.date).toLocaleDateString(undefined, { weekday: 'long' })} style={{ width: 44 }} />
              ))}
            </View>
          </View>
        </View>
      ) : (
        <MonthCalendar settings={settings} history={history} today={today} picked={picked} onPick={setPicked} photoDays={photoDays} />
      )}
      <DayCard settings={settings} history={history} today={today} date={shown} />
      {photoDays[shown] ? (
        <Press onPress={() => { haptic.select(); setViewing(photoDays[shown].id); }} accessibilityRole="button" accessibilityLabel="Open progress photo" scaleTo={0.98}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.card, borderRadius: 20, padding: 10 }}>
          <Image source={{ uri: photoDays[shown].uri }} resizeMode="cover" style={{ width: 44, height: 58, borderRadius: 10, backgroundColor: c.fill }} />
          <View style={{ flex: 1 }}>
            <T variant="callout" weight="semibold">Progress photo</T>
            <T variant="footnote" tone="secondary" num>{progress.photos.length > 1 ? `${progress.photos.length} so far · open to replay` : 'Your first one'}</T>
          </View>
          <Ionicons name="chevron-forward" size={18} color={c.text3} />
        </Press>
      ) : progress.photos.length > 0 && (
        <Press onPress={() => { haptic.select(); setViewing(''); }} accessibilityRole="button" accessibilityLabel="Open progress photos" scaleTo={0.98}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.card, borderRadius: 20, height: 52, paddingHorizontal: 16 }}>
          <Ionicons name="images" size={18} color={c.sky} />
          <T variant="callout" weight="semibold" style={{ flex: 1 }} num>Progress photos · {progress.photos.length}</T>
          <Ionicons name="chevron-forward" size={18} color={c.text3} />
        </Press>
      )}
      <PhotoViewer visible={viewing != null} onClose={() => setViewing(null)} photos={progress.photos} startId={viewing || undefined} />
    </>
  );
}

/** One day, on its own: what was planned, what got done, and the numbers for it. */
function DayCard({ settings, history, today, date }: { settings: PlanSettings; history: History; today: string; date: string }) {
  const c = useCoachColors();
  const m = useMetrics();
  const plan = planDay(settings, history, date);
  const tasks = plan.tasks.filter(t => !t.optional || t.done);
  const hue: Record<string, string> = { walk: c.accentInk, strength: c.violet, stretch: c.sky, habit: c.amber };
  const facts = [
    plan.activeMinutes ? `${plan.activeMinutes} min active` : '',
    m.valueOn('distance', date) ? `${m.valueOn('distance', date).toFixed(1)} ${m.imperial ? 'mi' : 'km'}` : '',
    m.valueOn('food', date) ? `${Math.round(m.valueOn('food', date)).toLocaleString()} kcal` : '',
    m.valueOn('water', date) ? `${m.valueOn('water', date)} glasses` : '',
  ].filter(Boolean);
  return (
    <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <T variant="headline">{date === today ? 'Today' : parseLocalDate(date).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</T>
        {plan.kind === 'active' && plan.total > 0 && date <= today && <T variant="footnote" tone="secondary" num>{plan.doneCount} of {plan.total}</T>}
      </View>
      {plan.kind === 'before' ? <T variant="callout" tone="tertiary">Before your plan started</T>
        : tasks.length === 0 ? <T variant="callout" tone="tertiary">Rest day</T>
          : tasks.map(t => (
            <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 40 }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={TASK_ICON[t.kind] ?? 'ellipse'} size={17} color={t.done ? hue[t.kind] ?? c.accentInk : c.text3} />
              </View>
              <T variant="callout" weight="semibold" numberOfLines={1} style={{ flex: 1 }} tone={t.done || date >= today ? 'primary' : 'secondary'}>{t.title}</T>
              <T variant="footnote" tone={t.done ? 'accent' : 'tertiary'} weight={t.done ? 'semibold' : undefined}>{t.done ? 'Done' : date > today ? 'Planned' : date === today ? 'To do' : 'Not done'}</T>
            </View>
          ))}
      {facts.length > 0 && <T variant="footnote" tone="secondary" num numberOfLines={1}>{facts.join(' · ')}</T>}
    </View>
  );
}

function MonthCalendar({ settings, history, today, picked, onPick, photoDays }: { settings: PlanSettings; history: History; today: string; picked: string; onPick: (d: string) => void; photoDays: Record<string, { uri: string }> }) {
  const c = useCoachColors();
  const [offset, setOffset] = useState(0);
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
  const cells: (typeof days[number] | null)[] = [...Array(lead).fill(null), ...days];
  while (cells.length < 42) cells.push(null);

  const move = (by: number) => {
    haptic.select();
    const n = offset + by;
    setOffset(n);
    onPick(n === 0 ? today : localDate(new Date(t.getFullYear(), t.getMonth() + n, 1)));
  };
  const arrow = (by: number, icon: 'chevron-back' | 'chevron-forward', label: string) => (
    <Pressable onPress={() => move(by)} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={15} color={c.text} />
    </Pressable>
  );

  return (
    <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 14, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T variant="headline" style={{ flex: 1 }}>{first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</T>
        {pastPlanned.length > 0 && <T variant="footnote" tone="accent" weight="semibold" num>{kept}/{pastPlanned.length} days</T>}
        {arrow(-1, 'chevron-back', 'Previous month')}
        {arrow(1, 'chevron-forward', 'Next month')}
      </View>
      <View style={{ flexDirection: 'row' }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((l, i) => (
          <T key={i} variant="footnote" tone="tertiary" weight="semibold" style={{ flex: 1, textAlign: 'center', fontSize: 11, lineHeight: 14 }}>{l}</T>
        ))}
      </View>
      <View style={{ gap: 3 }}>
        {Array.from({ length: 6 }, (_, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 3 }}>
            {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
              if (!d) return <View key={i} style={{ flex: 1, height: 34 }} />;
              const isToday = d.date === today;
              const isSel = d.date === picked;
              const fill = d.state === 'done' ? c.accent : d.state === 'partial' ? c.accentSoft : d.state === 'missed' ? c.fill : 'transparent';
              const shot = photoDays[d.date];
              const ink = shot ? '#ffffff' : d.state === 'done' ? c.onAccent : d.state === 'before' || d.state === 'missed' || d.state === 'rest' ? c.text3 : c.text;
              return (
                <Pressable key={i} onPress={() => { haptic.select(); onPick(d.date); }} accessibilityRole="button"
                  accessibilityLabel={`${parseLocalDate(d.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}: ${d.state}`}
                  style={{ flex: 1, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: fill, overflow: 'hidden' }}>
                  {shot && <Image source={{ uri: shot.uri }} resizeMode="cover" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' }} />}
                  {shot && <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.28)' }} />}
                  {(isSel || isToday) && <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 10, borderWidth: isSel ? 2 : 1.5, borderColor: isSel ? c.text : c.accent }} />}
                  <T variant="footnote" weight="semibold" num color={ink}>{parseLocalDate(d.date).getDate()}</T>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}
