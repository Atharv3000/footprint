import React, { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCoach } from '@/constants/coach/CoachContext';
import type { Checkin, Soreness } from '@/constants/coach/store';
import { Button, Choice, haptic, Press, T, useCoachColors } from './ui';

const ENERGY: { v: Checkin['energy']; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { v: 1, label: 'Drained', icon: 'battery-dead' },
  { v: 2, label: 'Low', icon: 'battery-half' },
  { v: 4, label: 'Good', icon: 'battery-full' },
  { v: 5, label: 'Great', icon: 'flash' },
];
const SLEEP: { v: NonNullable<Checkin['sleep']>; label: string }[] = [
  { v: 1, label: 'Badly' }, { v: 2, label: 'Okay' }, { v: 3, label: 'Well' }, { v: 4, label: 'Great' },
];
const SORE: { v: Soreness; label: string }[] = [
  { v: 'none', label: 'Nothing' }, { v: 'legs', label: 'Legs' }, { v: 'arms', label: 'Arms' }, { v: 'back', label: 'Back' }, { v: 'everywhere', label: 'All over' },
];

/** End of the day: how it went, and three quick answers that shape tomorrow. */
export function CheckinCard() {
  const c = useCoachColors();
  const { saveCheckin, plan } = useCoach();
  const [energy, setEnergy] = useState<Checkin['energy'] | null>(null);
  const [sleep, setSleep] = useState<Checkin['sleep'] | null>(null);
  const [sore, setSore] = useState<Soreness | null>(null);
  const done = plan?.tasks.filter(t => t.done) ?? [];

  return (
    <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 18 }}>
      <View style={{ gap: 4 }}>
        <T variant="title">How was today?</T>
        <T variant="callout" tone="secondary">
          {plan && plan.total
            ? `${plan.doneCount} of ${plan.total} done${done.length ? `: ${done.map(t => t.title.toLowerCase()).join(', ')}` : ''}.`
            : 'Your answers shape tomorrow’s plan.'}
        </T>
      </View>

      <View style={{ gap: 8 }}>
        <T variant="callout" weight="semibold">Energy</T>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {ENERGY.map(e => {
            const on = energy === e.v;
            return (
              <Press key={e.v} onPress={() => { haptic.select(); setEnergy(e.v); }} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`Energy ${e.label}`}
                style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 14, backgroundColor: on ? c.text : c.fill }}>
                <Ionicons name={e.icon} size={20} color={on ? c.bg : c.text2} />
                <T variant="footnote" weight="semibold" color={on ? c.bg : c.text2}>{e.label}</T>
              </Press>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <T variant="callout" weight="semibold">How did you sleep last night?</T>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {SLEEP.map(s => <Choice key={s.v} label={s.label} selected={sleep === s.v} onPress={() => setSleep(s.v)} style={{ flex: 1, paddingHorizontal: 0 }} />)}
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <T variant="callout" weight="semibold">Anything sore?</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SORE.map(s => <Choice key={s.v} label={s.label} selected={sore === s.v} onPress={() => setSore(s.v)} />)}
        </View>
      </View>

      <Button label="Save" disabled={!energy || !sore} onPress={() => { if (energy && sore) saveCheckin({ energy, sore, ...(sleep ? { sleep } : {}) }); }} />
    </View>
  );
}
