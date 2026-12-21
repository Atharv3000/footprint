import React from 'react';
import { Pressable, View } from 'react-native';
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
export function Sparkline({ values, height = 90, area, color, dot = 5 }: { values: number[]; height?: number; area?: boolean; color?: string; dot?: number }) {
  const c = useCoachColors();
  const [w, setW] = React.useState(0);
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.5, max - min);
  const ink = color ?? c.accent;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (w - 12) + 6, 8 + (1 - (v - min) / span) * (height - 16)]);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return (
    <View style={{ height }} onLayout={e => setW(e.nativeEvent.layout.width)}>
      {w > 0 && (
        <Svg width={w} height={height}>
          {area && <Path d={`${d} L${last[0].toFixed(1)} ${height} L${pts[0][0].toFixed(1)} ${height}Z`} fill={color ? c.fill : c.accentSoft} />}
          <Path d={d} stroke={ink} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          <Circle cx={last[0]} cy={last[1]} r={dot} fill={ink} stroke={c.card} strokeWidth={2} />
        </Svg>
      )}
    </View>
  );
}

/** This period drawn over the one before it, on the same scale: the earlier one is the quiet grey line. */
/** `fromZero` off is for things like weight, where the change is small next to the number: the lines then fill the height between the lowest and highest value. */
export function CompareLines({ now, before, color, height = 110, fromZero = true }: { now: number[]; before: number[]; color: string; height?: number; fromZero?: boolean }) {
  const c = useCoachColors();
  const [w, setW] = React.useState(0);
  const all = [...now, ...before].filter(v => v > 0);
  const top = Math.max(1e-6, ...all);
  const low = fromZero || !all.length ? 0 : Math.min(...all);
  const pad = fromZero ? 0 : Math.max((top - low) * 0.25, top * 0.004);
  const min = Math.max(0, low - pad), span = Math.max(1e-6, top + pad - min);
  const n = Math.max(now.length, before.length, 2);
  const y = (v: number) => 8 + (1 - Math.max(0, Math.min(1, (v - min) / span))) * (height - 16);
  const path = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${((i / (n - 1)) * (w - 12) + 6).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const end = now.length ? [((now.length - 1) / (n - 1)) * (w - 12) + 6, y(now[now.length - 1])] : null;
  return (
    <View style={{ height }} onLayout={e => setW(e.nativeEvent.layout.width)}>
      {w > 0 && (
        <Svg width={w} height={height}>
          <Line x1={6} y1={height - 8} x2={w - 6} y2={height - 8} stroke={c.separator} strokeWidth={1} />
          {before.length > 1 && <Path d={path(before)} stroke={c.text3} strokeWidth={2} strokeDasharray="1 6" fill="none" strokeLinejoin="round" strokeLinecap="round" />}
          {now.length > 1 && <Path d={path(now)} stroke={color} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />}
          {end && <Circle cx={end[0]} cy={end[1]} r={5} fill={color} stroke={c.card} strokeWidth={2} />}
        </Svg>
      )}
    </View>
  );
}

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** The week as seven circles. Each holds a small icon for every planned thing: coloured when done, grey when not. */
const TASK_ICON: Record<string, keyof typeof Ionicons.glyphMap> = { walk: 'walk', strength: 'barbell', stretch: 'body', habit: 'leaf' };
const RING = 2 * Math.PI * 19.75;
type DotTask = { kind: string; done: boolean; optional?: boolean };
export function WeekDots({ days }: { days: { state: WeekDayState; date: string; plan?: { doneCount: number; total: number; tasks?: DotTask[] } }[] }) {
  const c = useCoachColors();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {days.map((d, i) => {
        const base = { width: 36, height: 36, borderRadius: 18, alignItems: 'center' as const, justifyContent: 'center' as const };
        const tasks = (d.plan?.tasks ?? []).filter(x => !x.optional).slice(0, 4);
        const done = d.state === 'done';
        let style: object = { backgroundColor: c.fill };
        let icon: React.ReactNode = null;
        if (d.state === 'rest') icon = <Ionicons name="moon" size={14} color={c.text3} />;
        else if (d.state === 'before') { style = { backgroundColor: 'transparent' }; icon = <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.fillStrong }} />; }
        else {
          const hue: Record<string, string> = { walk: c.accentInk, strength: c.violet, stretch: c.sky, habit: c.amber };
          const size = tasks.length <= 1 ? 18 : tasks.length === 2 ? 13 : 11;
          icon = tasks.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 0, maxWidth: 28 }}>
              {tasks.map((x, n) => (
                <Ionicons key={n} name={TASK_ICON[x.kind] ?? 'ellipse'} size={size}
                  color={x.done ? hue[x.kind] ?? c.accentInk : c.text3} style={{ opacity: x.done ? 1 : 0.45 }} />
              ))}
            </View>
          ) : done ? <Ionicons name="checkmark" size={20} color={c.accentInk} /> : null;
        }
        const frac = tasks.length ? tasks.filter(x => x.done).length / tasks.length : 0;
        const label = tasks.length ? tasks.map(x => `${x.kind} ${x.done ? 'done' : 'not done'}`).join(', ') : d.state;
        return (
          <View key={d.date} style={{ alignItems: 'center', gap: 6 }} accessible accessibilityLabel={`${LETTERS[i]}: ${label}`}>
            <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              {tasks.length > 0 && d.state !== 'rest' && d.state !== 'before' && (
                <Svg width={44} height={44} style={{ position: 'absolute' }}>
                  <Circle cx={22} cy={22} r={19.75} stroke={c.fillStrong} strokeWidth={4.5} fill="none" />
                  {frac > 0 && <Circle cx={22} cy={22} r={19.75} stroke={c.accent} strokeWidth={4.5} fill="none" strokeLinecap="round"
                    strokeDasharray={`${frac * RING} ${RING}`} transform="rotate(-90 22 22)" />}
                </Svg>
              )}
              <View style={[base, style]}>{icon}</View>
            </View>
            <T variant="footnote" tone={d.state === 'today' ? 'accent' : 'tertiary'} weight={d.state === 'today' ? 'semibold' : undefined}>{LETTERS[i]}</T>
          </View>
        );
      })}
    </View>
  );
}

/**
 * One bar per bucket (a day, a week or a month). Tap a bar to pick it; `marks` are the few labels shown under the axis.
 */
export function DayBars({ values, color, picked, onPick, marks, goal, height = 150 }: {
  values: number[]; color: string; picked?: number | null; onPick?: (i: number | null) => void; marks: { at: number; label: string }[]; goal?: number; height?: number;
}) {
  const c = useCoachColors();
  const [w, setW] = React.useState(0);
  const n = Math.max(1, values.length);
  const max = Math.max(goal ?? 0, ...values, 1) * 1.1;
  const slot = w / n;
  const barW = Math.max(2, Math.min(26, slot * 0.68));
  return (
    <View>
      <View style={{ height }} onLayout={e => setW(e.nativeEvent.layout.width)}>
        {w > 0 && (
          <>
            <Svg width={w} height={height}>
              <Line x1={0} x2={w} y1={height - 0.5} y2={height - 0.5} stroke={c.separator} strokeWidth={1} />
              {goal != null && goal > 0 && (
                <Line x1={0} x2={w} y1={height - (goal / max) * height} y2={height - (goal / max) * height} stroke={c.text3} strokeWidth={1} strokeDasharray="4 5" />
              )}
              {values.map((v, i) => {
                const h = v > 0 ? Math.max(3, (v / max) * (height - 2)) : 0;
                const dim = picked != null && picked !== i;
                return h ? <Rect key={i} x={slot * i + (slot - barW) / 2} y={height - h} width={barW} height={h} rx={Math.min(6, barW / 2)} fill={color} opacity={dim ? 0.3 : 1} /> : null;
              })}
            </Svg>
            {onPick && (
              <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row' }}>
                {values.map((_, i) => (
                  <Pressable key={i} style={{ flex: 1 }} onPress={() => onPick(picked === i ? null : i)} accessibilityRole="button" accessibilityLabel={`Bar ${i + 1} of ${n}`} />
                ))}
              </View>
            )}
          </>
        )}
      </View>
      <View style={{ height: 18, marginTop: 6 }}>
        {w > 0 && marks.map(m => (
          <T key={m.at} variant="footnote" tone="tertiary" numberOfLines={1}
            style={{ position: 'absolute', left: Math.max(0, Math.min(w - 44, slot * m.at + slot / 2 - 22)), width: 44, textAlign: 'center', fontSize: 11.5 }}>{m.label}</T>
        ))}
      </View>
    </View>
  );
}
