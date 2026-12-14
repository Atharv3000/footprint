import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { addDays, localDate, parseLocalDate } from '@/constants/coach/store';
import { Sparkline } from './charts';
import { fmt, type MetricDef, type useMetrics } from './metrics';
import { haptic, Press, T, useCoachColors } from './ui';

export const openMetric = (id: string) => { haptic.tap(); router.push({ pathname: '/metric', params: { id } }); };
const shortDay = (iso: string) => parseLocalDate(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** This week's number for a stat and how it compares with last week. */
export function metricInsight(def: MetricDef, m: ReturnType<typeof useMetrics>): { value: number; unit: string; insight: string } {
  const unit = def.unit(m.imperial);
  if (def.id === 'weight') {
    const k = m.imperial ? 2.20462 : 1;
    const first = m.weights[0], last = m.weights[m.weights.length - 1];
    const d = last && first ? (last.weightKg - first.weightKg) * k : 0;
    return {
      value: last ? last.weightKg * k : 0, unit,
      insight: !last ? 'Add your first weigh-in'
        : last === first || Math.abs(d) < 0.05 ? 'Holding steady'
          : `${d < 0 ? 'Down' : 'Up'} ${Math.abs(d).toFixed(1)} ${unit} since ${shortDay(localDate(new Date(first.date.length === 10 ? `${first.date}T12:00:00` : first.date)))}`,
    };
  }
  const now = m.fold(def.id, addDays(m.today, -6), m.today);
  const before = m.fold(def.id, addDays(m.today, -13), addDays(m.today, -7));
  const d = now - before;
  const each = def.agg === 'avg' && def.id !== 'energy' ? ' a day' : '';
  return {
    value: now, unit: `${unit}${each}`,
    insight: !now ? 'Nothing this week yet'
      : !before ? (def.agg === 'avg' ? 'Average this week' : 'This week so far')
        : fmt(Math.abs(d), def.decimals) === fmt(0, def.decimals) ? 'Same as last week'
          : `${fmt(Math.abs(d), def.decimals)} ${d > 0 ? 'more' : 'less'} than last week`,
  };
}

/** Seven days at a glance: bars for amounts, a line for levels like weight. */
function Mini({ def, m, color }: { def: MetricDef; m: ReturnType<typeof useMetrics>; color: string }) {
  const c = useCoachColors();
  if (def.line) {
    const k = m.imperial ? 2.20462 : 1;
    const values = def.id === 'weight'
      ? m.weights.slice(-12).map(w => w.weightKg * k)
      : Array.from({ length: 30 }, (_, i) => m.valueOn(def.id, addDays(m.today, i - 29))).filter(v => v > 0).slice(-12);
    return <View style={{ width: 84 }}>{values.length >= 2 ? <Sparkline values={values} height={44} color={color} dot={3.5} /> : null}</View>;
  }
  const days = Array.from({ length: 7 }, (_, i) => m.valueOn(def.id, addDays(m.today, i - 6)));
  const max = Math.max(...days, 1);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 44 }}>
      {days.map((v, i) => (
        <View key={i} style={{ width: 7, borderRadius: 3.5, height: v > 0 ? Math.max(5, (v / max) * 44) : 5, backgroundColor: v > 0 ? color : c.fill, opacity: v > 0 && i < 6 ? 0.55 : 1 }} />
      ))}
    </View>
  );
}

/** One stat as a wide card. With `onPin` it carries a pin button in place of the arrow. */
export function MetricCard({ def, m, pinned, onPin }: { def: MetricDef; m: ReturnType<typeof useMetrics>; pinned?: boolean; onPin?: () => void }) {
  const c = useCoachColors();
  const color = def.color(c);
  const { value, unit, insight } = metricInsight(def, m);
  return (
    <View>
      <Press onPress={() => openMetric(def.id)} accessibilityRole="button" accessibilityLabel={`${def.title}: ${insight}`} scaleTo={0.98}
        style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 22 }}>
          <Ionicons name={def.icon} size={16} color={color} />
          <T variant="callout" weight="semibold" color={color} style={{ flex: 1 }}>{def.title}</T>
          {!onPin && <Ionicons name="chevron-forward" size={16} color={c.text3} />}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="title" num style={{ fontSize: 26, lineHeight: 32 }}>{value ? fmt(value, def.decimals) : '–'}<T variant="callout" tone="secondary">{value ? ` ${unit}` : ''}</T></T>
            <T variant="footnote" tone="secondary" num numberOfLines={1}>{insight}</T>
          </View>
          <Mini def={def} m={m} color={color} />
        </View>
      </Press>
      {/* beside the card, not inside it: a button inside a button swallows the tap */}
      {onPin && (
        <Press onPress={() => { haptic.select(); onPin(); }} hitSlop={6} accessibilityRole="button" accessibilityState={{ selected: !!pinned }} accessibilityLabel={pinned ? `Unpin ${def.title}` : `Pin ${def.title}`}
          style={{ position: 'absolute', top: 10, right: 10, width: 38, height: 38, borderRadius: 19, backgroundColor: pinned ? c.text : c.fill, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={pinned ? 'pin' : 'pin-outline'} size={17} color={pinned ? c.bg : c.text2} />
        </Press>
      )}
    </View>
  );
}

/** A stat as a small tile, for the row of ones that aren't pinned. */
export function MetricTile({ def, m }: { def: MetricDef; m: ReturnType<typeof useMetrics> }) {
  const c = useCoachColors();
  const color = def.color(c);
  const { value, unit } = metricInsight(def, m);
  return (
    <Press onPress={() => openMetric(def.id)} accessibilityRole="button" accessibilityLabel={def.title}
      style={{ width: 132, height: 100, borderRadius: 20, backgroundColor: c.card, padding: 12, justifyContent: 'space-between' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <Ionicons name={def.icon} size={14} color={color} />
        <T variant="footnote" weight="semibold" color={color} numberOfLines={1} style={{ flex: 1 }}>{def.title}</T>
      </View>
      <View>
        <T variant="title" num numberOfLines={1} style={{ fontSize: 21, lineHeight: 26 }}>{value ? fmt(value, def.decimals) : '–'}</T>
        <T variant="footnote" tone="secondary" numberOfLines={1}>{value ? unit : 'Nothing yet'}</T>
      </View>
    </Press>
  );
}
