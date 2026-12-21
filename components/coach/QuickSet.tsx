import React, { useMemo, useState } from 'react';
import { TextInput, View } from 'react-native';
import { useAuth } from '@/constants/AuthContext';
import { EXERCISES } from '@/constants/coach/customWorkouts';
import { saveWorkoutLogBatch } from '@/constants/workoutStorage';
import { Button, List, Row, Sheet, Stepper, T, useCoachColors } from './ui';

/** One-off sets do not need a saved routine. Nothing is logged until explicitly confirmed. */
export function QuickSet({ onSaved }: { onSaved: () => void }) {
  const { user, profile } = useAuth(); const c = useCoachColors();
  const [open, setOpen] = useState(false); const [query, setQuery] = useState(''); const [selected, setSelected] = useState<string | null>(null);
  const [reps, setReps] = useState(10); const [sets, setSets] = useState(1); const [weight, setWeight] = useState('0');
  const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const matches = useMemo(() => EXERCISES.filter(e => e.name.toLowerCase().includes(query.toLowerCase().trim())).slice(0, 25), [query]);
  const exercise = EXERCISES.find(e => e.id === selected);
  const unit = profile.unitSystem === 'us_customary' ? 'lb' : 'kg';
  return <>
    <Button label="Log one exercise" compact kind="plain" onPress={() => { setSelected(null); setQuery(''); setWeight('0'); setReps(10); setSets(1); setError(''); setOpen(true); }} />
    <Sheet visible={open} onClose={() => { if (!saving) setOpen(false); }} title="Log completed sets">
      {exercise ? <>
        <Row label={exercise.name} value="Change" onPress={() => setSelected(null)} />
        <Stepper label="Completed sets" value={sets} min={1} max={10} step={1} onChange={setSets} />
        <Stepper label="Reps per set" value={reps} min={1} max={200} step={1} onChange={setReps} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><T variant="body" style={{ flex: 1 }}>Weight ({unit})</T>
          <TextInput value={weight} onChangeText={setWeight} keyboardType="decimal-pad" accessibilityLabel="Completed set weight" style={{ height: 48, minWidth: 96, borderRadius: 12, paddingHorizontal: 12, backgroundColor: c.fill, color: c.text }} />
        </View>
        <T variant="footnote" tone="secondary">Use 0 for bodyweight. Only log sets you completed.</T>
        {!!error && <T variant="callout" tone="danger">{error}</T>}
        <Button label={saving ? 'Saving…' : `Save ${sets} completed ${sets === 1 ? 'set' : 'sets'}`} disabled={saving} onPress={async () => {
          if (!user) return; const w = Number(weight);
          if (!Number.isFinite(w) || w < 0) { setError('Enter a valid, non-negative weight.'); return; }
          setSaving(true); setError('');
          try { await saveWorkoutLogBatch(user.id, Array.from({ length: sets }, () => ({ exerciseId: exercise.id, exerciseName: exercise.name, reps, weight: w, weightUnit: unit }))); setOpen(false); onSaved(); }
          catch { setError('Could not save your sets. Your entries are still here.'); } finally { setSaving(false); }
        }} />
      </> : <>
        <TextInput value={query} onChangeText={setQuery} placeholder="Search exercises" placeholderTextColor={c.text3} accessibilityLabel="Search for a single exercise" style={{ height: 48, paddingHorizontal: 14, borderRadius: 12, color: c.text, backgroundColor: c.fill }} />
        <List>{matches.map(e => <Row key={e.id} label={e.name} onPress={() => setSelected(e.id)} />)}</List>
      </>}
    </Sheet>
  </>;
}
