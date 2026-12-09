import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import type { WeekDayState } from '@/constants/coach/plan';
import { T, useCoachColors } from './ui';

/** Seven bars with an optional goal line. Labels sit under the bars; today is highlighted. */
export function Bars({ values, labels, goal, height = 140, highlightLast = true }: { values: number[]; labels: string[]; goal?: number; height?: number; highlightLast?: boolean }) {
  const c = useCoachColors();
  const max = Math.max(goal ?? 0, ...values, 1) * 1.15;
  const [w, setW] = React.useState(0);
  const n = values.length;
  const barW = Math.min(28, (w / n) * 0.55);
  return (
    <View>
      <View style={{ height }} onLayout={e => setW(e.nativeEvent.layout.width)}>
        {w > 0 && (
          <Svg width={w} height={height}>
            {values.map((v, i) => {
              const h = Math.max(v > 0 ? 4 : 2, (v / max) * height);
              const x = (w / n) * i + (w / n - barW) / 2;
              const isLast = highlightLast && i === n - 1;
              const met = goal != null && v >= goal;
              return <Rect key={i} x={x} y={height - h} width={barW} height={h} rx={Math.min(8, barW / 2)}
                fill={v === 0 ? c.fill : met || isLast ? c.accent : c.fillStrong} opacity={isLast && !met ? 0.55 : 1} />;
            })}
            {goal != null && goal > 0 && (
              <Line x1={0} x2={w} y1={height - (goal / max) * height} y2={height - (goal / max) * height} stroke={c.text3} strokeWidth={1} strokeDasharray="4 5" />
            )}
          </Svg>
        )}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 8 }}>
        {labels.map((l, i) => (
          <T key={i} variant="footnote" tone={highlightLast && i === n - 1 ? 'accent' : 'tertiary'} weight={highlightLast && i === n - 1 ? 'semibold' : undefined}
            style={{ flex: 1, textAlign: 'center' }}>{l}</T>
        ))}
      </View>
    </View>
  );
}

/** A small line chart for weight, with the latest point marked. */
export function Sparkline({ values, height = 90, area }: { values: number[]; height?: number; area?: boolean }) {
  const c = useCoachColors();
  const [w, setW] = React.useState(0);
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.5, max - min);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (w - 12) + 6, 8 + (1 - (v - min) / span) * (height - 16)]);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return (
    <View style={{ height }} onLayout={e => setW(e.nativeEvent.layout.width)}>
      {w > 0 && (
        <Svg width={w} height={height}>
          {area && <Path d={`${d} L${last[0].toFixed(1)} ${height} L${pts[0][0].toFixed(1)} ${height}Z`} fill={c.accentSoft} />}
          <Path d={d} stroke={c.accent} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          <Circle cx={last[0]} cy={last[1]} r={5} fill={c.accent} stroke={c.card} strokeWidth={2} />
        </Svg>
      )}
    </View>
  );
}

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** The week as seven circles. Missed days are left empty, never crossed out. */
export function WeekDots({ days }: { days: { state: WeekDayState; date: string; plan?: { doneCount: number; total: number } }[] }) {
  const c = useCoachColors();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {days.map((d, i) => {
        const base = { width: 38, height: 38, borderRadius: 19, alignItems: 'center' as const, justifyContent: 'center' as const };
        let style: object = { borderWidth: 2, borderColor: c.fillStrong, borderStyle: 'dashed' };
        let icon: React.ReactNode = null;
        if (d.state === 'done') { style = { backgroundColor: c.accent }; icon = <Ionicons name="checkmark" size={20} color={c.onAccent} />; }
        else if (d.state === 'partial') {
          style = { backgroundColor: c.card, borderWidth: 2, borderColor: c.accent };
          icon = d.plan && d.plan.total ? <T variant="footnote" weight="bold" tone="accent" num style={{ fontSize: 12 }}>{d.plan.doneCount}/{d.plan.total}</T> : <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.accent }} />;
        }
        else if (d.state === 'rest') { style = { backgroundColor: c.fill }; icon = <Ionicons name="moon" size={14} color={c.text3} />; }
        else if (d.state === 'today') { style = { borderWidth: 2, borderColor: c.accent }; }
        else if (d.state === 'missed') { style = { borderWidth: 2, borderColor: c.fillStrong }; }
        else if (d.state === 'before') { style = { backgroundColor: 'transparent' }; icon = <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.fillStrong }} />; }
        return (
          <View key={d.date} style={{ alignItems: 'center', gap: 6 }} accessible accessibilityLabel={`${LETTERS[i]}: ${d.state}`}>
            <View style={[base, style]}>{icon}</View>
            <T variant="footnote" tone={d.state === 'today' ? 'accent' : 'tertiary'} weight={d.state === 'today' ? 'semibold' : undefined}>{LETTERS[i]}</T>
          </View>
        );
      })}
    </View>
  );
}
