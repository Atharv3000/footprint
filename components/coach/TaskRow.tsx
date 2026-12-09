import React, { useEffect, useRef } from 'react';
import { Animated, Platform, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Task } from '@/constants/coach/plan';
import { haptic, T, useCoachColors, type CoachColors } from './ui';

const ICONS: Record<Task['kind'], keyof typeof Ionicons.glyphMap> = {
  walk: 'walk',
  strength: 'barbell',
  stretch: 'body',
  habit: 'nutrition',
};

export function taskTint(kind: Task['kind'], c: CoachColors): { fg: string; bg: string } {
  if (kind === 'strength') return { fg: c.violet, bg: c.violetSoft };
  if (kind === 'habit') return { fg: c.amber, bg: c.amberSoft };
  if (kind === 'stretch') return { fg: c.sky, bg: c.skySoft };
  return { fg: c.accentInk, bg: c.accentSoft };
}

function timeOf(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** The line under a task: what's left, when it was done, or something that makes it easier. */
export function taskDetail(task: Task): string | undefined {
  if (task.done) {
    const at = timeOf(task.doneAt);
    if (task.auto) return `Counted from your walk${at ? ` at ${at}` : ''}`;
    return at ? `Done at ${at}` : 'Done';
  }
  if (task.kind === 'walk' && task.progressMinutes) return `${task.progressMinutes} of ${task.minutes} min so far`;
  return task.note;
}

/** Icon tile that doubles as the checkbox: tap to tick off, tap again to undo. */
function Tile({ task, onToggle }: { task: Task; onToggle: () => void }) {
  const c = useCoachColors();
  const tint = taskTint(task.kind, c);
  const pop = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (task.done) {
      pop.setValue(0.7);
      Animated.spring(pop, { toValue: 1, useNativeDriver: Platform.OS !== 'web', speed: 18, bounciness: 12 }).start();
    }
  }, [task.done, pop]);
  return (
    <Pressable
      onPress={task.auto ? undefined : () => { if (task.done) haptic.tap(); else haptic.success(); onToggle(); }}
      disabled={task.auto}
      hitSlop={6}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: task.done, disabled: task.auto }}
      accessibilityLabel={`${task.title}${task.done ? ', done' : ''}`}
    >
      <Animated.View style={{
        width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
        backgroundColor: task.done ? c.accent : c.fill, transform: [{ scale: pop }],
      }}>
        <Ionicons name={task.done ? 'checkmark' : ICONS[task.kind]} size={task.done ? 24 : 22} color={task.done ? c.onAccent : tint.fg} />
      </Animated.View>
    </Pressable>
  );
}

/**
 * One task as a card. The next task gets a Start button; the others open their walk or session on tap.
 * Habits have nothing to open, so tapping the card ticks them off.
 */
export function TaskCard({ task, next, walking, onToggle, onStart }: {
  task: Task; next?: boolean; walking?: boolean; onToggle: () => void; onStart?: () => void;
}) {
  const c = useCoachColors();
  const sub = taskDetail(task);
  const opens = !!onStart && !task.done;
  const onPress = opens ? onStart : task.kind === 'habit' || task.done ? onToggle : undefined;
  const startLabel = task.kind === 'walk' ? (walking ? 'Resume' : 'Start') : 'Start';

  const highlight = next && !task.done;
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, paddingLeft: 14, paddingRight: highlight ? 12 : 0,
      borderRadius: 22, backgroundColor: c.card, borderWidth: 2, borderColor: highlight ? c.accent : 'transparent', overflow: 'hidden',
    }}>
      <Tile task={task} onToggle={onToggle} />
      <Pressable
        onPress={onPress ? () => { haptic.select(); onPress(); } : undefined}
        disabled={!onPress}
        accessibilityRole="button"
        accessibilityLabel={opens ? `Open ${task.title}` : task.title}
        style={({ pressed }) => ({ flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, paddingRight: highlight ? 0 : 16, opacity: pressed && onPress ? 0.6 : 1 })}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="headline" tone={task.done ? 'secondary' : 'primary'}>{task.title}</T>
          {!!sub && <T variant="footnote" tone="secondary" numberOfLines={2}>{sub}</T>}
        </View>
        {opens && !highlight && <Ionicons name="chevron-forward" size={18} color={c.text3} />}
      </Pressable>
      {highlight && onStart && (
        <Pressable onPress={() => { haptic.tap(); onStart(); }} accessibilityRole="button" accessibilityLabel={`${startLabel} ${task.title}`} hitSlop={6}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 15, borderRadius: 20, backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 })}>
          <Ionicons name="play" size={14} color={c.onAccent} />
          <T variant="callout" weight="bold" tone="onAccent">{startLabel}</T>
        </Pressable>
      )}
    </View>
  );
}
