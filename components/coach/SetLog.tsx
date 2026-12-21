import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/constants/AuthContext';
import { loadCustomWorkouts, CUSTOM_WORKOUTS_CHANGED, type CustomWorkout } from '@/constants/coach/customWorkouts';
import { loadWorkoutLogs, loadWorkoutSplitState, saveWorkoutSplitState, type WorkoutLogEntry, type WorkoutSplitState } from '@/constants/workoutStorage';
import { DeviceEventEmitter } from 'react-native';
import { WorkoutSessionModal } from '@/components/WorkoutSessionModal';
import { QuickSet } from './QuickSet';
import { Button, IconButton, List, Row, T, useCoachColors } from './ui';

export function SetLog() {
  const { user, profile } = useAuth();
  const c = useCoachColors();
  const [routines, setRoutines] = useState<CustomWorkout[]>([]);
  const [split, setSplit] = useState<WorkoutSplitState>({ splitOrder: [], currentIndex: 0 });
  const [logs, setLogs] = useState<WorkoutLogEntry[]>([]);
  const [active, setActive] = useState<CustomWorkout | null>(null);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!user) return;
    let alive = true;
    const load = () => Promise.all([loadCustomWorkouts(user.id), loadWorkoutSplitState(user.id), loadWorkoutLogs(user.id)])
      .then(([r, s, l]) => { if (alive) { setRoutines(r); setSplit(s); setLogs(l); } }).catch(() => { if (alive) setError('Could not load your workouts.'); });
    load();
    const sub = DeviceEventEmitter.addListener(CUSTOM_WORKOUTS_CHANGED, load);
    return () => { alive = false; sub.remove(); };
  }, [user]);
  if (!user) return null;
  const byId = new Map(routines.map(r => [r.id, r]));
  const order = [...split.splitOrder.filter(id => byId.has(id)), ...routines.map(r => r.id).filter(id => !split.splitOrder.includes(id))];
  const saveOrder = async (next: WorkoutSplitState) => { await saveWorkoutSplitState(user.id, next); setSplit(next); DeviceEventEmitter.emit(CUSTOM_WORKOUTS_CHANGED); };
  const move = (i: number, delta: number) => {
    const next = [...order]; const j = i + delta;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    const current = order[split.currentIndex % Math.max(1, order.length)];
    saveOrder({ splitOrder: next, currentIndex: Math.max(0, next.indexOf(current)) }).catch(() => setError('Could not save the order.'));
  };
  return <>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <T variant="body" tone="secondary" style={{ flex: 1 }}>Pick a workout to log individual sets.</T>
      <Button compact kind="plain" label={editing ? 'Done' : 'Order'} onPress={() => setEditing(x => !x)} />
    </View>
    {!!notice && <T variant="callout" tone="accent">{notice}</T>}
    {!!error && <T variant="callout" tone="danger">{error}</T>}
    <List>{order.map((id, i) => {
      const r = byId.get(id)!;
      return <View key={id}>
        <Row label={r.title} value={i === split.currentIndex % order.length ? 'Up next' : undefined} icon="barbell-outline" onPress={editing ? undefined : () => { setNotice(''); setActive(r); }}
          right={editing ? <View style={{ flexDirection: 'row', gap: 6 }}><IconButton icon="arrow-up" label={`Move ${r.title} up`} onPress={() => move(i, -1)} size={32} /><IconButton icon="arrow-down" label={`Move ${r.title} down`} onPress={() => move(i, 1)} size={32} /></View> : undefined} />
      </View>;
    })}</List>
    {!routines.length && <T variant="body" tone="secondary">Create your first workout with the exercises you want to track.</T>}
    <Button label="Create workout" kind="secondary" icon="add" onPress={() => router.push('/workout-edit')} />
    <QuickSet onSaved={() => { setNotice('Completed sets saved.'); loadWorkoutLogs(user.id).then(setLogs).catch(() => setError('Could not refresh the log.')); }} />
    {active && <WorkoutSessionModal visible routine={active} allLogs={logs} userId={user.id} weightUnit={profile.unitSystem === 'us_customary' ? 'lb' : 'kg'} onClose={() => setActive(null)}
      onFinishSession={async (count, ids) => {
        setNotice(`${count} completed ${count === 1 ? 'set' : 'sets'} saved.`);
        const index = order.indexOf(active.id);
        await saveOrder({ splitOrder: order, currentIndex: (index + 1) % Math.max(1, order.length) });
        setActive(null); setLogs(await loadWorkoutLogs(user.id));
      }} />}
  </>;
}
