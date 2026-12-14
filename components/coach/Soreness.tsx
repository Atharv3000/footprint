import React, { useEffect, useMemo, useState } from 'react';
import { DeviceEventEmitter, Modal, View } from 'react-native';
import { MuscleSorenessStickman } from '@/components/MuscleSorenessStickman';
import { computeMuscleRecoveryMap, type MuscleGroupKey } from '@/constants/muscleRecoveryEngine';
import { loadManualMuscleSoreness, loadWorkoutLogs, saveManualMuscleSoreness, WORKOUT_LOGS_CHANGED, type WorkoutLogEntry } from '@/constants/workoutStorage';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { Choice, IconButton, Segmented, T, haptic, useCoachColors } from './ui';

const NAMES: Record<MuscleGroupKey, string> = {
  chest: 'Chest', lats: 'Lats', upper_back: 'Upper back', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps',
  forearms: 'Forearms', abs: 'Core', quads: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', calves: 'Calves',
};
const FEEL: { label: string; pct: number }[] = [{ label: 'Sore', pct: 20 }, { label: 'Okay', pct: 60 }, { label: 'Fresh', pct: 100 }];

/** Which muscles are still recovering, worked out from logged workouts. Tap one to say how it really feels. */
export function SorenessView({ visible, onClose, userId }: { visible: boolean; onClose: () => void; userId: string }) {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const [logs, setLogs] = useState<WorkoutLogEntry[]>([]);
  const [manual, setManual] = useState<Record<string, number>>({});
  const [picked, setPicked] = useState<MuscleGroupKey | null>(null);

  useEffect(() => {
    if (!visible) return;
    const load = () => {
      loadWorkoutLogs(userId).then(setLogs).catch(() => setLogs([]));
      loadManualMuscleSoreness(userId).then(setManual).catch(() => {});
    };
    load();
    const sub = DeviceEventEmitter.addListener(WORKOUT_LOGS_CHANGED, load);
    return () => sub.remove();
  }, [visible, userId]);

  const [side, setSide] = useState<'front' | 'back'>('front');
  useEffect(() => { if (!visible) { setPicked(null); setSide('front'); } }, [visible]);

  const map = useMemo(() => computeMuscleRecoveryMap(logs, manual), [logs, manual]);
  const sore = useMemo(() => Object.values(map).filter(r => r.recoveryPercent < 100).length, [map]);
  const sel = picked ? map[picked] : null;

  const setFeel = (pct: number) => {
    if (!sel) return;
    const next = { ...manual, [sel.muscle]: pct };
    setManual(next);
    saveManualMuscleSoreness(userId, next);
  };
  const state = (pct: number, hours: number) => {
    if (pct >= 100) return 'Ready to train';
    const left = hours >= 24 ? `${Math.round(hours / 24)} ${Math.round(hours / 24) === 1 ? 'day' : 'days'}` : `${Math.max(1, Math.round(hours))} h`;
    return `${pct}% recovered · ready in ${left}`;
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconButton icon="close" label="Close" onPress={onClose} size={36} tone="card" />
          <T variant="title" style={{ flex: 1 }}>Soreness</T>
        </View>
        <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: insets.bottom + 16, gap: 12 }}>
          <Segmented options={[{ value: 'front', label: 'Front' }, { value: 'back', label: 'Back' }]} value={side} onChange={v => { setSide(v); setPicked(null); }} />
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <MuscleSorenessStickman bare angle={side} recoveryMap={map} selectedMuscle={picked} onSelectMuscle={m => { haptic.select(); setPicked(m); }} isDark={c.isDark} />
          </View>
          <View style={{ backgroundColor: c.card, borderRadius: 22, padding: 16, gap: 12, minHeight: 118, justifyContent: 'center' }}>
            {sel ? (
              <>
                <View>
                  <T variant="headline">{NAMES[sel.muscle]}</T>
                  <T variant="footnote" tone="secondary" num>{state(sel.recoveryPercent, sel.hoursUntilRecovered)}</T>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {FEEL.map(f => <Choice key={f.label} label={f.label} selected={manual[sel.muscle] === f.pct} onPress={() => setFeel(f.pct)} style={{ flex: 1 }} />)}
                </View>
              </>
            ) : (
              <View style={{ alignItems: 'center', gap: 2 }}>
                <T variant="headline">{sore ? `${sore} ${sore === 1 ? 'muscle is' : 'muscles are'} recovering` : 'Everything is ready'}</T>
                <T variant="footnote" tone="secondary">Tap a muscle to see it</T>
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}
