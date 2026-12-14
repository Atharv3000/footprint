import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ExerciseDemo } from '@/components/ExerciseDemo';
import { useAuth } from '@/constants/AuthContext';
import { CATEGORIES, customMinutes, exerciseById, EXERCISES, loadCustomWorkouts, removeCustomWorkout, saveCustomWorkout, type CustomWorkout } from '@/constants/coach/customWorkouts';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { Button, haptic, IconButton, Press, Stepper, T, useCoachColors } from '@/components/coach/ui';

type Item = { exerciseId: string; reps: number };
const MAX_MOVES = 12;

/** Build a workout of your own: a name, the moves, reps for each, and how many rounds. */
export default function WorkoutEdit() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user } = useAuth();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [existing, setExisting] = useState<CustomWorkout | null>(null);
  const [title, setTitle] = useState('');
  const [rounds, setRounds] = useState(3);
  const [items, setItems] = useState<Item[]>([]);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('all');

  useEffect(() => {
    if (!user || !id) return;
    loadCustomWorkouts(user.id).then(all => {
      const w = all.find(x => x.id === id);
      if (!w) return;
      setExisting(w);
      setTitle(w.title);
      setRounds(w.rounds ?? 3);
      setItems(w.exercises.map(e => ({ exerciseId: e.exerciseId, reps: e.reps })));
    }).catch(() => {});
  }, [user, id]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return EXERCISES.filter(e => (cat === 'all' || e.category === cat) && (!q || e.name.toLowerCase().includes(q))).slice(0, 60);
  }, [query, cat]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  const canSave = !!user && title.trim().length > 0 && items.length > 0;

  const save = async () => {
    if (!user || !canSave) return;
    const first = exerciseById(items[0].exerciseId);
    await saveCustomWorkout(user.id, {
      id: existing?.id ?? `custom_${Date.now()}`,
      title: title.trim(),
      color: existing?.color ?? c.accent,
      category: (existing?.category ?? first?.category ?? 'core') as CustomWorkout['category'],
      rounds,
      exercises: items.map(i => ({ exerciseId: i.exerciseId, reps: i.reps, weight: existing?.exercises.find(e => e.exerciseId === i.exerciseId)?.weight ?? 0 })),
    });
    haptic.success();
    close();
  };

  const remove = async () => {
    if (!user || !existing) return;
    await removeCustomWorkout(user.id, existing.id);
    close();
  };

  const add = (exerciseId: string) => {
    haptic.select();
    setItems(list => (list.some(i => i.exerciseId === exerciseId) ? list.filter(i => i.exerciseId !== exerciseId) : list.length >= MAX_MOVES ? list : [...list, { exerciseId, reps: exerciseById(exerciseId)?.defaultReps ?? 10 }]));
  };

  // ---------- choosing moves ----------
  if (picking) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, gap: 10, paddingBottom: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <IconButton icon="chevron-back" label="Back" onPress={() => setPicking(false)} size={36} tone="card" />
            <View style={{ flex: 1, height: 40, borderRadius: 14, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 }}>
              <Ionicons name="search" size={17} color={c.text3} />
              <TextInput value={query} onChangeText={setQuery} placeholder="Search moves" placeholderTextColor={c.text3} accessibilityLabel="Search moves" autoCorrect={false}
                style={{ flex: 1, color: c.text, fontSize: 16, fontFamily: 'PlusJakartaSans_500Medium', outlineStyle: 'none' } as any} />
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {CATEGORIES.map(k => {
              const on = cat === k.value;
              return (
                <Press key={k.value} onPress={() => { haptic.select(); setCat(k.value); }} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={k.label}
                  style={{ height: 34, paddingHorizontal: 13, borderRadius: 17, justifyContent: 'center', backgroundColor: on ? c.text : c.card }}>
                  <T variant="footnote" weight="semibold" color={on ? c.bg : c.text2}>{k.label}</T>
                </Press>
              );
            })}
          </ScrollView>
        </View>
        <FlatList
          data={results}
          keyExtractor={e => e.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 120, gap: 6 }}
          renderItem={({ item: e }) => {
            const on = items.some(i => i.exerciseId === e.id);
            return (
              <Press onPress={() => add(e.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={e.name} scaleTo={0.98}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.card, borderRadius: 16, padding: 8, paddingRight: 14 }}>
                <ExerciseDemo imageUrl={e.imageUrl} name={e.name} size={44} radius={12} active={false} />
                <T variant="callout" weight="semibold" style={{ flex: 1 }} numberOfLines={2}>{e.name}</T>
                <Ionicons name={on ? 'checkmark-circle' : 'add-circle-outline'} size={24} color={on ? c.accent : c.text3} />
              </Press>
            );
          }}
          ListEmptyComponent={<T variant="callout" tone="tertiary" style={{ textAlign: 'center', marginTop: 40 }}>No moves found</T>}
        />
        <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16 }}>
          <Button label={items.length ? `Done · ${items.length} ${items.length === 1 ? 'move' : 'moves'}` : 'Done'} onPress={() => setPicking(false)} />
        </View>
      </View>
    );
  }

  // ---------- the workout ----------
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 6, flexDirection: 'row', justifyContent: 'space-between' }}>
        <IconButton icon="close" label="Close" onPress={close} size={36} tone="card" />
        {existing && <IconButton icon="trash-outline" label="Delete workout" onPress={remove} size={36} tone="card" />}
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 130, gap: 12 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <TextInput value={title} onChangeText={setTitle} placeholder="Workout name" placeholderTextColor={c.text3} accessibilityLabel="Workout name" maxLength={28}
          style={{ fontSize: 30, lineHeight: 38, fontFamily: 'PlusJakartaSans_700Bold', color: c.text, paddingHorizontal: 2, outlineStyle: 'none' } as any} />

        <View style={{ backgroundColor: c.card, borderRadius: 18, padding: 14 }}>
          <Stepper label="Rounds" value={rounds} min={1} max={6} step={1} onChange={setRounds} />
        </View>

        {items.map((it, i) => {
          const ex = exerciseById(it.exerciseId);
          return (
            <View key={it.exerciseId} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.card, borderRadius: 18, padding: 8, paddingRight: 10 }}>
              <ExerciseDemo imageUrl={ex?.imageUrl} name={ex?.name ?? it.exerciseId} size={48} radius={13} active={false} />
              <T variant="callout" weight="semibold" style={{ flex: 1 }} numberOfLines={2}>{ex?.name ?? it.exerciseId}</T>
              <Press onPress={() => { haptic.select(); setItems(l => l.map((x, j) => (j === i ? { ...x, reps: Math.max(1, x.reps - 1) } : x))); }} accessibilityRole="button" accessibilityLabel="Fewer reps"
                style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="remove" size={16} color={c.text} />
              </Press>
              <T variant="headline" num style={{ minWidth: 26, textAlign: 'center' }}>{it.reps}</T>
              <Press onPress={() => { haptic.select(); setItems(l => l.map((x, j) => (j === i ? { ...x, reps: Math.min(100, x.reps + 1) } : x))); }} accessibilityRole="button" accessibilityLabel="More reps"
                style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="add" size={16} color={c.text} />
              </Press>
              <Press onPress={() => { haptic.select(); setItems(l => l.filter((_, j) => j !== i)); }} accessibilityRole="button" accessibilityLabel={`Remove ${ex?.name ?? 'move'}`} hitSlop={6}
                style={{ width: 30, height: 30, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="close" size={18} color={c.text3} />
              </Press>
            </View>
          );
        })}

        {items.length < MAX_MOVES && (
          <Press onPress={() => { haptic.tap(); setPicking(true); }} accessibilityRole="button" accessibilityLabel="Add moves"
            style={{ height: 56, borderRadius: 18, backgroundColor: c.fill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Ionicons name="add" size={20} color={c.text} />
            <T variant="headline">Add moves</T>
          </Press>
        )}
        {items.length > 0 && <T variant="footnote" tone="tertiary" num style={{ textAlign: 'center' }}>About {customMinutes({ exercises: items.map(i => ({ ...i, weight: 0 })), rounds })} min</T>}
      </ScrollView>
      <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16 }}>
        <Button label="Save workout" disabled={!canSave} onPress={save} />
      </View>
    </View>
  );
}
