import React, { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCoach } from '@/constants/coach/CoachContext';
import type { Checkin, Soreness } from '@/constants/coach/store';
import { Button, Choice, haptic, Press, Sheet, T, useCoachColors } from './ui';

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

/** End of the day: one row on Today that opens three quick questions. The answers shape tomorrow. */
export function CheckinCard() {
  const c = useCoachColors();
  const { saveCheckin, plan } = useCoach();
  const [energy, setEnergy] = useState<Checkin['energy'] | null>(null);
  const [sleep, setSleep] = useState<Checkin['sleep'] | null>(null);
  const [sore, setSore] = useState<Soreness | null>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
    <Press onPress={() => { haptic.tap(); setOpen(true); }} accessibilityRole="button" accessibilityLabel="Check in for today"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.card, borderRadius: 22, padding: 14 }}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="create-outline" size={20} color={c.text} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <T variant="headline">How was today?</T>
        {!!plan && <T variant="footnote" tone="secondary" num>{plan.doneCount} of {plan.total} done</T>}
      </View>
      <View style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: c.accent, justifyContent: 'center' }}>
        <T variant="callout" weight="semibold" color={c.onAccent}>Check in</T>
      </View>
    </Press>
    <Sheet visible={open} onClose={() => setOpen(false)} title="How was today?">
    <View style={{ gap: 18 }}>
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
        <T variant="callout" weight="semibold">Sleep last night</T>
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

      <Button label="Save" disabled={!energy || !sore} onPress={() => { if (energy && sore) { saveCheckin({ energy, sore, ...(sleep ? { sleep } : {}) }); setOpen(false); } }} />
    </View>
    </Sheet>
    </>
  );
}
