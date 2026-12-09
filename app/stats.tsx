import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { localDate, parseLocalDate } from '@/constants/coach/store';
import { loadWeightLogs, type WeightLogEntry } from '@/constants/workoutStorage';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { Sparkline } from '@/components/coach/charts';
import { IconButton, Segmented, T, useCoachColors } from '@/components/coach/ui';

type View_ = 'walks' | 'strength' | 'weight';

function dayLabel(date: string, today: string) {
  if (date === today) return 'Today';
  const d = parseLocalDate(date);
  const y = new Date(parseLocalDate(today).getTime() - 86400000);
  if (localDate(y) === date) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function monthLabel(date: string) {
  return parseLocalDate(date).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** Groups items into month sections, newest first. */
function byMonth<T>(items: T[], dateOf: (t: T) => string) {
  const out: { month: string; items: T[] }[] = [];
  for (const it of items) {
    const m = monthLabel(dateOf(it));
    const last = out[out.length - 1];
    if (last && last.month === m) last.items.push(it);
    else out.push({ month: m, items: [it] });
  }
  return out;
}

export default function StatsScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const params = useLocalSearchParams<{ view?: string }>();
  const { user, profile } = useAuth();
  const { history, today } = useCoach();
  const imperial = profile.unitSystem === 'us_customary';
  const [view, setView] = useState<View_>((params.view as View_) || 'walks');
  const [weights, setWeights] = useState<WeightLogEntry[]>([]);
  useEffect(() => { if (user) loadWeightLogs(user.id).then(setWeights).catch(() => {}); }, [user]);

  const dist = (m: number) => (imperial ? `${(m / 1609.34).toFixed(2)} mi` : `${(m / 1000).toFixed(2)} km`);
  const wUnit = imperial ? 'lb' : 'kg';
  const toUnit = (kg: number) => Math.round((imperial ? kg * 2.20462 : kg) * 10) / 10;

  const walks = useMemo(() => [...history.walks].sort((a, b) => b.date.localeCompare(a.date)), [history.walks]);
  const sessions = useMemo(() => {
    // one entry per day: guided sessions save a log per move
    const days = new Map<string, { date: string; moves: string[]; minutes: number }>();
    for (const l of history.logs) {
      const d = localDate(new Date(l.date));
      const e = days.get(d) ?? { date: d, moves: [], minutes: 0 };
      if (!e.moves.includes(l.exerciseName)) e.moves.push(l.exerciseName);
      days.set(d, e);
    }
    for (const [date, r] of Object.entries(history.records)) {
      const mins = (r.minutes?.strength ?? 0) + (r.minutes?.stretch ?? 0);
      if (!mins && !r.done.strength && !r.done.stretch) continue;
      const e = days.get(date) ?? { date, moves: [], minutes: 0 };
      e.minutes = mins;
      days.set(date, e);
    }
    return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [history.logs, history.records]);
  const weightRows = useMemo(() => [...weights].reverse(), [weights]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/progress'));

  const totals = view === 'walks'
    ? [
      { label: 'Walks', value: String(walks.length) },
      { label: 'Distance', value: dist(walks.reduce((s, w) => s + w.distanceMeters, 0)).replace('.00', '') },
      { label: 'Time', value: (() => { const m = Math.round(walks.reduce((s, w) => s + w.durationSeconds, 0) / 60); return m >= 60 ? `${(m / 60).toFixed(1)} h` : `${m} min`; })() },
    ]
    : view === 'strength'
      ? [
        { label: 'Sessions', value: String(sessions.length) },
        { label: 'Moves logged', value: String(history.logs.length) },
      ]
      : weights.length
        ? [
          { label: 'Latest', value: `${toUnit(weights[weights.length - 1].weightKg)} ${wUnit}` },
          { label: 'Change', value: `${(() => { const d = toUnit(weights[weights.length - 1].weightKg - weights[0].weightKg); return `${d > 0 ? '+' : ''}${d}`; })()} ${wUnit}` },
        ]
        : [];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 40, gap: 14 }}>
        <View style={{ flexDirection: 'row' }}>
          <IconButton icon="chevron-back" label="Back" onPress={back} />
        </View>
        <T variant="large" style={{ paddingHorizontal: 4 }}>History</T>
        <Segmented<View_>
          value={view}
          onChange={setView}
          options={[{ value: 'walks', label: 'Walks' }, { value: 'strength', label: 'Strength' }, { value: 'weight', label: 'Weight' }]}
        />

        {totals.length > 0 && (
          <View style={{ flexDirection: 'row', backgroundColor: c.card, borderRadius: 20, paddingVertical: 16 }}>
            {totals.map((t, i) => (
              <View key={t.label} style={{ flex: 1, alignItems: 'center', borderLeftWidth: i ? 1 : 0, borderLeftColor: c.separator }}>
                <T variant="title" num>{t.value}</T>
                <T variant="footnote" tone="secondary">{t.label}</T>
              </View>
            ))}
          </View>
        )}

        {view === 'weight' && weights.length >= 2 && (
          <View style={{ backgroundColor: c.card, borderRadius: 20, padding: 16 }}>
            <Sparkline values={weights.map(w => toUnit(w.weightKg))} height={120} />
          </View>
        )}

        {view === 'walks' && (walks.length === 0
          ? <Empty text="Walks you finish will show up here." />
          : byMonth(walks, w => localDate(new Date(w.date))).map(g => (
            <Section key={g.month} title={g.month}>
              {g.items.map(w => (
                <Line key={w.id}
                  title={dayLabel(localDate(new Date(w.date)), today)}
                  detail={new Date(w.date).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                  value={`${Math.max(1, Math.round(w.durationSeconds / 60))} min`}
                  sub={w.distanceMeters > 0 ? dist(w.distanceMeters) : `${w.steps.toLocaleString()} steps`} />
              ))}
            </Section>
          )))}

        {view === 'strength' && (sessions.length === 0
          ? <Empty text="Sessions you finish will show up here." />
          : byMonth(sessions, s => s.date).map(g => (
            <Section key={g.month} title={g.month}>
              {g.items.map(s => (
                <Line key={s.date}
                  title={dayLabel(s.date, today)}
                  detail={s.moves.length ? s.moves.slice(0, 3).join(', ') + (s.moves.length > 3 ? ` and ${s.moves.length - 3} more` : '') : undefined}
                  value={s.minutes ? `${s.minutes} min` : ''} />
              ))}
            </Section>
          )))}

        {view === 'weight' && (weights.length === 0
          ? <Empty text="Add your weight from the Progress tab to see it here." />
          : byMonth(weightRows, w => localDate(new Date(w.date.length === 10 ? `${w.date}T12:00:00` : w.date))).map(g => (
            <Section key={g.month} title={g.month}>
              {g.items.map(w => (
                <Line key={w.id}
                  title={dayLabel(localDate(new Date(w.date.length === 10 ? `${w.date}T12:00:00` : w.date)), today)}
                  value={`${toUnit(w.weightKg)} ${wUnit}`} />
              ))}
            </Section>
          )))}
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const c = useCoachColors();
  const items = React.Children.toArray(children);
  return (
    <View style={{ gap: 8 }}>
      <T variant="callout" weight="semibold" tone="secondary" style={{ paddingHorizontal: 4, marginTop: 6 }}>{title}</T>
      <View style={{ backgroundColor: c.card, borderRadius: 20, overflow: 'hidden' }}>
        {items.map((child, i) => (
          <View key={i} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: c.separator }}>{child}</View>
        ))}
      </View>
    </View>
  );
}

function Line({ title, detail, value, sub }: { title: string; detail?: string; value: string; sub?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 13, gap: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T variant="body" weight="semibold">{title}</T>
        {!!detail && <T variant="footnote" tone="secondary" numberOfLines={1}>{detail}</T>}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        {!!value && <T variant="body" num>{value}</T>}
        {!!sub && <T variant="footnote" tone="secondary" num>{sub}</T>}
      </View>
    </View>
  );
}

function Empty({ text }: { text: string }) {
  return <T variant="body" tone="secondary" style={{ textAlign: 'center', paddingVertical: 40, paddingHorizontal: 24 }}>{text}</T>;
}
