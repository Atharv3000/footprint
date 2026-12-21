import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { DeviceEventEmitter, Modal, ScrollView, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Pip, type PipFace } from './Pip';
import { loadNutritionPetProfile, saveNutritionPetProfile, type NutritionPetProfile } from '@/constants/nutritionPetProfile';
import { DEFAULT_PET_APPEARANCE, PET_FACE, PET_HATS, PET_NECK, PET_PALETTES, PET_SPECIES, type PetAppearance } from '@/constants/petAppearance';
import type { NutritionPetState } from '@/constants/nutritionPet';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { useCoach } from '@/constants/coach/CoachContext';
import { GoalBar, IconButton, Press, T, haptic, useCoachColors } from './ui';

export const PET_CHANGED = 'footprint:pet-changed';

type DayPlan = { doneCount: number; total: number; complete: boolean; kind: string; tasks?: { kind: string; done: boolean; optional?: boolean; minutes?: number }[] } | null | undefined;
export type PetNeed = { key: string; label: string; icon: keyof typeof Ionicons.glyphMap };
type Extra = { water?: number; waterGoal?: number; waterOn?: boolean; hour?: number };

/**
 * The pet follows today's plan, and feels whatever is still left: it wants its walk, is thirsty when the
 * water is behind, stiff before a stretch, sleepy late at night and proud once the day is done.
 * It grows a level for every three days in a row.
 */
export function petFromDay(profile: NutritionPetProfile | null, plan: DayPlan, streak: number, extra: Extra = {}) {
  const done = plan?.doneCount ?? 0;
  const total = plan?.total ?? 0;
  const rest = plan?.kind === 'rest';
  const pct = plan?.complete || rest ? 1 : total ? done / total : 0;
  const hour = extra.hour ?? new Date().getHours();

  const needs: PetNeed[] = [];
  const faces: PipFace[] = [];
  const lines: string[] = [];
  if (!rest) for (const t of plan?.tasks ?? []) {
    if (t.done || t.optional) continue;
    if (t.kind === 'walk') { needs.push({ key: 'walk', label: t.minutes ? `${t.minutes} min walk` : 'Walk', icon: 'walk' }); faces.push('eager'); lines.push('Wants to go for a walk'); }
    else if (t.kind === 'strength') { needs.push({ key: 'strength', label: 'Workout', icon: 'barbell' }); faces.push('eager'); lines.push('Restless, ready to lift'); }
    else if (t.kind === 'stretch') { needs.push({ key: 'stretch', label: 'Stretch', icon: 'body' }); faces.push('stiff'); lines.push('Feeling a bit stiff'); }
    else { needs.push({ key: t.kind, label: 'Habit', icon: 'checkmark-circle-outline' }); faces.push('calm'); lines.push('Waiting on today’s habit'); }
  }
  const goal = extra.waterGoal ?? 8;
  const behind = extra.waterOn && hour >= 11 && (extra.water ?? 0) < Math.min(goal, Math.round((goal * (hour - 7)) / 14) - 1);
  if (behind) { needs.push({ key: 'water', label: 'Water', icon: 'water' }); faces.push('thirsty'); lines.push('Thirsty'); }

  let face: PipFace = 'calm';
  let mood = 'Content';
  if (hour >= 22 || hour < 5) { face = 'sleepy'; mood = needs.length ? 'Sleepy, but still waiting' : 'Sleepy'; }
  else if (rest) { face = 'calm'; mood = behind ? 'Resting, a little thirsty' : 'Resting today'; }
  else if (!needs.length) { face = 'happy'; mood = plan?.complete ? 'Proud of you' : 'Happy'; }
  else if (behind && needs.length === 1) { face = 'thirsty'; mood = 'Thirsty'; }
  else { face = faces[0]; mood = lines[0]; }

  const state: NutritionPetState = {
    mood: pct >= 1 ? 'satisfied' : done ? 'energized' : 'ready', label: mood, dialogue: '',
    calories: 0, target: done || pct >= 1 ? 100 : 0, percent: pct * 100, goal: 'maintain', todayMealIds: [],
    loggedDays: streak, streak, level: 1 + Math.floor(streak / 3), careProgress: (streak % 3) / 3, daysToNextLevel: 3 - (streak % 3), bellyScale: 1,
  };
  return { name: profile?.name ?? 'Pip', appearance: profile?.appearance, state, pct, mood, face, needs, level: state.level };
}

/** The pet with today's feelings, for any screen. */
export function usePet(userId: string | undefined) {
  const { plan, streak, record, settings } = useCoach();
  const [profile, setProfile] = useState<NutritionPetProfile | null>(null);
  useEffect(() => {
    if (!userId) return;
    const load = () => { loadNutritionPetProfile(userId).then(setProfile).catch(() => {}); };
    load();
    const sub = DeviceEventEmitter.addListener(PET_CHANGED, load);
    return () => sub.remove();
  }, [userId]);
  const waterOn = settings ? settings.water ?? settings.foodTips : false;
  return { profile, setProfile, pet: petFromDay(profile, plan, streak, { water: record?.water ?? 0, waterGoal: settings?.waterGoal ?? 8, waterOn: !!waterOn }) };
}

const cap = (s: string) => (s === 'none' ? 'None' : s[0].toUpperCase() + s.slice(1));

/** The pet's own page: see how it's doing today, give it a pat, rename it and change its look. */
export function PetView({ visible, onClose, userId }: { visible: boolean; onClose: () => void; userId: string }) {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { plan, streak } = useCoach();
  const { profile, setProfile, pet: p } = usePet(userId);
  const [name, setName] = useState('');
  const [petted, setPetted] = useState(false);
  const [custom, setCustom] = useState(false);

  useEffect(() => { if (!visible) setCustom(false); }, [visible]);
  useEffect(() => { setName(profile?.name ?? 'Pip'); }, [profile?.name]);
  useEffect(() => { if (!petted) return; const t = setTimeout(() => setPetted(false), 1600); return () => clearTimeout(t); }, [petted]);

  const look = profile?.appearance ?? DEFAULT_PET_APPEARANCE;
  const save = (patch: { name?: string; appearance?: PetAppearance }) => {
    saveNutritionPetProfile(userId, patch).then(next => { setProfile(next); DeviceEventEmitter.emit(PET_CHANGED); }).catch(() => {});
  };
  const wear = (patch: Partial<PetAppearance>) => { haptic.select(); save({ appearance: { ...look, ...patch } }); };

  const row = <K extends 'species' | 'hat' | 'face' | 'neck'>(title: string, key: K, options: readonly PetAppearance[K][]) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 14, gap: 10, borderTopWidth: 1, borderTopColor: c.separator }}>
      <T variant="callout" style={{ width: 62 }}>{title}</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, alignItems: 'center' }} style={{ flex: 1 }}>
        {options.map(o => {
          const on = look[key] === o;
          return (
            <Press key={String(o)} onPress={() => wear({ [key]: o } as Partial<PetAppearance>)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${title} ${cap(String(o))}`}
              style={{ height: 32, paddingHorizontal: 12, borderRadius: 10, justifyContent: 'center', backgroundColor: on ? c.text : c.fill }}>
              <T variant="footnote" weight={on ? 'semibold' : 'regular'} color={on ? c.bg : c.text}>{cap(String(o))}</T>
            </Press>
          );
        })}
      </ScrollView>
    </View>
  );

  const tiles: [string, string][] = [
    ['Level', String(p.level)],
    ['Streak', `${streak} ${streak === 1 ? 'day' : 'days'}`],
    ['Today', plan?.kind === 'rest' ? 'Rest' : `${plan?.doneCount ?? 0}/${plan?.total ?? 0}`],
  ];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <IconButton icon="close" label="Close" onPress={onClose} size={36} tone="card" />
          <IconButton icon="restaurant-outline" label="Pip's food diary" onPress={() => { onClose(); setTimeout(() => router.push({ pathname: '/feature', params: { id: 'nutrition-pet' } } as any), 350); }} size={36} tone="card" />
          <IconButton icon={custom ? 'checkmark' : 'color-palette-outline'} label={custom ? 'Done customising' : 'Customise'} onPress={() => { haptic.tap(); setCustom(v => !v); }} size={36} tone="card" />
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 32, gap: 12 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <Press onPress={() => { haptic.success(); setPetted(true); }} accessibilityRole="button" accessibilityLabel={`Pat ${p.name}`} scaleTo={0.98} style={{ alignItems: 'center', paddingTop: 4 }}>
            <Pip appearance={look} face={p.face} size={220} animate={visible} petted={petted} />
          </Press>
          <View style={{ alignItems: 'center', gap: 2, marginBottom: 4 }}>
            <T variant="large">{p.name}</T>
            <T variant="callout" tone="secondary">{petted ? 'Loves that' : p.mood}</T>
          </View>

          {p.needs.length > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginBottom: 4 }}>
              {p.needs.map(n => (
                <View key={n.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 10, backgroundColor: c.card }}>
                  <Ionicons name={n.icon} size={15} color={c.text2} />
                  <T variant="footnote">{n.label}</T>
                </View>
              ))}
            </View>
          )}

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {tiles.map(([label, value]) => (
              <View key={label} style={{ flex: 1, backgroundColor: c.card, borderRadius: 14, paddingVertical: 12, alignItems: 'center', gap: 2 }}>
                <T variant="headline" num>{value}</T>
                <T variant="footnote" tone="secondary">{label}</T>
              </View>
            ))}
          </View>

          <View style={{ backgroundColor: c.card, borderRadius: 14, padding: 14, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <T variant="callout">Next level</T>
              <T variant="footnote" tone="secondary" num>{p.state.daysToNextLevel} more {p.state.daysToNextLevel === 1 ? 'day' : 'days'} in a row</T>
            </View>
            <GoalBar pct={p.state.careProgress} height={6} color={c.amber} />
          </View>

          {custom && (
          <View style={{ backgroundColor: c.card, borderRadius: 14, overflow: 'hidden' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', height: 52, paddingHorizontal: 14, gap: 10 }}>
              <T variant="callout" style={{ width: 62 }}>Name</T>
              <TextInput value={name} onChangeText={setName} maxLength={18} placeholder="Pip" placeholderTextColor={c.text3} returnKeyType="done"
                onBlur={() => { if (name.trim() && name.trim() !== profile?.name) save({ name }); else setName(profile?.name ?? 'Pip'); }}
                accessibilityLabel="Pet name" style={{ flex: 1, height: 36, borderRadius: 10, paddingHorizontal: 12, backgroundColor: c.fill, color: c.text, fontSize: 15 }} />
            </View>
            {row('Animal', 'species', PET_SPECIES)}
            <View style={{ flexDirection: 'row', alignItems: 'center', height: 52, paddingHorizontal: 14, gap: 10, borderTopWidth: 1, borderTopColor: c.separator }}>
              <T variant="callout" style={{ width: 62 }}>Colour</T>
              <View style={{ flexDirection: 'row', gap: 8, flex: 1 }}>
                {(Object.keys(PET_PALETTES) as PetAppearance['color'][]).map(k => (
                  <Press key={k} onPress={() => wear({ color: k })} accessibilityRole="button" accessibilityState={{ selected: look.color === k }} accessibilityLabel={`Colour ${PET_PALETTES[k].label}`}
                    style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: PET_PALETTES[k].mid, alignItems: 'center', justifyContent: 'center' }}>
                    {look.color === k && <Ionicons name="checkmark" size={16} color="#111113" />}
                  </Press>
                ))}
              </View>
            </View>
            {row('Hat', 'hat', PET_HATS)}
            {row('Face', 'face', PET_FACE)}
            {row('Neck', 'neck', PET_NECK)}
          </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Today's top card with Pip: the pet on one side, how it feels and what it's still waiting for on the other. No stats. */
export function HeroPip({ userId }: { userId: string }) {
  const c = useCoachColors();
  const { pet: p } = usePet(userId);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Press onPress={() => { haptic.tap(); setOpen(true); }} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.mood}`} scaleTo={0.98}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.card, borderRadius: 24, paddingVertical: 14, paddingHorizontal: 16 }}>
        <View pointerEvents="none"><Pip appearance={p.appearance} face={p.face} size={96} /></View>
        <View style={{ flex: 1, gap: 8 }}>
          <View>
            <T variant="headline" numberOfLines={1}>{p.mood}</T>
            <T variant="footnote" tone="secondary" numberOfLines={1}>{p.name} · Level {p.level}</T>
          </View>
          {p.needs.length > 0 && (
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', height: 28, overflow: 'hidden' }}>
              {p.needs.map(n => (
                <View key={n.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 28, paddingHorizontal: 9, borderRadius: 9, backgroundColor: c.fill }}>
                  <Ionicons name={n.icon} size={13} color={c.text2} />
                  <T variant="footnote" numberOfLines={1}>{n.label}</T>
                </View>
              ))}
            </View>
          )}
          <GoalBar pct={p.pct} height={5} color={p.pct >= 1 ? c.up : c.text} />
        </View>
      </Press>
      <PetView visible={open} onClose={() => setOpen(false)} userId={userId} />
    </>
  );
}
