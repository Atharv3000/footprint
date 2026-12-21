import React, { useCallback, useEffect, useState } from 'react';
import { DeviceEventEmitter, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BodyFatScannerModal } from '@/components/BodyFatScannerModal';
import { CameraFormTrackerModal } from '@/components/CameraFormTrackerModal';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { CUSTOM_WORKOUTS_CHANGED, customMinutes, loadCustomWorkouts, type CustomWorkout } from '@/constants/coach/customWorkouts';
import { isEnabled } from '@/constants/coach/flags';
import { buildSession, rotationFor, type SessionId, type Split } from '@/constants/coach/sessions';
import { loadWorkoutSplitState, resolveSplitRoutines, saveWorkoutLogBatch } from '@/constants/workoutStorage';
import { useLauncher } from './launch';
import { nextMealType } from './MealSheet';
import { ScanSheet, type ScanKind } from './ScanSheet';
import { SorenessView } from './Soreness';
import { PetView } from './PetView';
import { haptic, Press, T, useCoachColors } from './ui';

const SESSION: Record<string, [string, keyof typeof Ionicons.glyphMap]> = {
  full: ['Full body', 'body'], upper: ['Upper body', 'barbell'], lower: ['Legs', 'walk'], push: ['Push', 'arrow-up-circle'],
  pull: ['Pull', 'arrow-down-circle'], core: ['Core', 'fitness'], stretch: ['Stretch', 'leaf'],
};
/** The splits offered here: pick one and its sessions are the workouts shown. 'mine' is the ones you built. */
const SPLIT_CHOICES: { value: Split | 'mine'; label: string }[] = [
  { value: 'full', label: 'Full body' }, { value: 'upperLower', label: 'Upper / lower' }, { value: 'ppl', label: 'Push, pull, legs' },
  { value: 'rotate', label: 'Upper, legs, core' }, { value: 'mine', label: 'My own' },
];
const REP_NAMES: Record<string, { id: string; name: string }> = {
  boxing: { id: 'boxing', name: 'Shadowboxing' }, pushups: { id: 'pushups', name: 'Pushups' },
  squats: { id: 'squats', name: 'Squats' }, bicep_curls: { id: 'bicep_curls', name: 'Bicep Curls' },
};
type Tool = 'reps' | 'bodyfat' | 'soreness' | 'pet' | 'badges' | 'plan' | ScanKind;

/** Today's workouts (your own first, then the ready-made ones) and, under them, the six camera tools. */
export function TrainHub() {
  const c = useCoachColors();
  const { user, profile } = useAuth();
  const { settings, savePlan } = useCoach();
  const [own, setOwn] = useState(false);
  const { startSession } = useLauncher();
  const [nextId, setNextId] = useState('');
  const [mine, setMine] = useState<CustomWorkout[]>([]);
  const [tool, setTool] = useState<Tool | null>(null);
  const unit = profile.unitSystem === 'us_customary' ? 'lb' : 'kg';

  const load = useCallback(() => {
    if (user) Promise.all([loadCustomWorkouts(user.id), loadWorkoutSplitState(user.id)]).then(([ws, state]) => { const { ordered, safeIndex } = resolveSplitRoutines(ws.filter(w => w.exercises.length), state); setMine(ordered as CustomWorkout[]); setNextId(ordered[safeIndex]?.id ?? ''); }).catch(() => setMine([]));
  }, [user]);
  useEffect(() => {
    load();
    const sub = DeviceEventEmitter.addListener(CUSTOM_WORKOUTS_CHANGED, load);
    return () => sub.remove();
  }, [load]);

  const tools = ([
    ['reps', 'Rep counter', 'trophy', c.violet, c.violet, isEnabled('cameraRepCounter')],
    ['bodyfat', 'Body fat', 'body', c.sky, c.sky, isEnabled('bodyFatScanner')],
    ['soreness', 'Soreness', 'pulse', c.danger, c.danger, isEnabled('sorenessMap')],
    ['photo', 'Meal photo', 'camera', c.accentInk, c.accentInk, isEnabled('photoMealLogging')],
    ['pet', 'Pip', 'paw', c.isDark ? '#f9a8d4' : '#be185d', c.fill, true],
    ['badges', 'Badges', 'medal', c.amber, c.amber, true],
    ['plan', 'Your plan', 'options', c.text2, c.text2, true],
  ] as [Tool, string, keyof typeof Ionicons.glyphMap, string, string, boolean][]).filter(t => t[5]);

  const split: Split = settings?.strengthFocus ?? 'rotate';
  const active = own ? 'mine' : SPLIT_CHOICES.some(x => x.value === split) ? split : 'rotate';
  const sessions: SessionId[] = [...rotationFor(split), 'stretch'];
  const choose = (v: Split | 'mine') => {
    haptic.select();
    if (v === 'mine') { setOwn(true); return; }
    setOwn(false);
    if (settings && settings.strengthFocus !== v) savePlan({ ...settings, strengthFocus: v });
  };

  const card = { width: 132, height: 112, borderRadius: 20, padding: 12, justifyContent: 'space-between' as const };
  const scan = tool === 'photo' || tool === 'receipt' || tool === 'label' ? tool : undefined;

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8 }}>
        <T variant="title" style={{ fontSize: 18 }}>Workouts</T>
        <Press onPress={() => { haptic.tap(); router.push('/workout-edit'); }} hitSlop={10} accessibilityRole="button" accessibilityLabel="Create a workout">
          <T variant="callout" tone="accent" weight="semibold">Create</T>
        </Press>
      </View>
      <Press onPress={() => router.push({ pathname: '/feature', params: { id: 'sets' } } as any)} accessibilityRole="button" accessibilityLabel="Set log and workout split">
        <T variant="footnote" tone="secondary">Set log &amp; split  ›</T>
      </Press>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}>
        {SPLIT_CHOICES.map(sp => {
          const on = active === sp.value;
          return (
            <Press key={sp.value} onPress={() => choose(sp.value)} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={sp.label} scaleTo={0.95}
              style={{ height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center', backgroundColor: on ? c.text : c.card }}>
              <T variant="footnote" weight="semibold" color={on ? c.bg : c.text2}>{sp.label}</T>
            </Press>
          );
        })}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
        {own ? (
          <>
        {mine.map(w => (
              <View key={w.id}>
                <Press onPress={() => { haptic.tap(); router.push({ pathname: '/workout', params: { custom: w.id } }); }} accessibilityRole="button" accessibilityLabel={`Start ${w.title}`}
                  style={[card, { backgroundColor: c.accent }]}>
                  <Ionicons name="play-circle" size={26} color={c.onAccent} />
                  <View>
                    <T variant="headline" color={c.onAccent} numberOfLines={1}>{w.title}</T>
                    <T variant="footnote" color={c.onAccent} num style={{ opacity: 0.8 }}>{customMinutes(w)} min{w.id === nextId ? ' ? Up next' : ''}</T>
                  </View>
                </Press>
                {/* beside the card, not inside it: a button inside a button swallows the tap */}
                <Press onPress={() => { haptic.tap(); router.push({ pathname: '/workout-edit', params: { id: w.id } }); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Edit ${w.title}`}
                  style={{ position: 'absolute', top: 6, right: 6, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="ellipsis-horizontal" size={20} color={c.onAccent} />
                </Press>
              </View>
            ))}
            <Press onPress={() => { haptic.tap(); router.push('/workout-edit'); }} accessibilityRole="button" accessibilityLabel="Create a workout"
              style={[card, { backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center', gap: 6 }]}>
              <Ionicons name="add" size={26} color={c.text2} />
              <T variant="footnote" weight="semibold" tone="secondary">Create</T>
        </Press>
          </>
        ) : sessions.map(id => {
          const [label, icon] = SESSION[id];
          return (
            <Press key={id} onPress={() => { haptic.tap(); startSession(id); }} accessibilityRole="button" accessibilityLabel={`Start ${label}`} style={[card, { backgroundColor: c.card }]}>
              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={icon} size={18} color={c.text} />
              </View>
              <View>
                <T variant="headline" numberOfLines={1}>{label}</T>
                <T variant="footnote" tone="tertiary" num>{buildSession(id, settings ?? 'some').minutes} min</T>
              </View>
            </Press>
          );
        })}
      </ScrollView>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8 }}>
        <T variant="title" style={{ fontSize: 18 }}>Tools</T>
        <Press onPress={() => router.push('/tools' as any)} hitSlop={10} accessibilityRole="button" accessibilityLabel="More tools"><T variant="callout" tone="accent" weight="semibold">More</T></Press>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {tools.map(([id, label, icon, fg]) => (
          <Press key={id} onPress={() => { haptic.tap(); if (id === 'badges') router.push('/badges'); else if (id === 'plan') router.push('/plan-setup'); else setTool(id); }} accessibilityRole="button" accessibilityLabel={label}
            style={{ flexBasis: '47%', flexGrow: 1, height: 48, borderRadius: 14, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10 }}>
            <Ionicons name={icon} size={20} color={fg} />
            <T variant="callout" weight="regular" numberOfLines={1} style={{ flex: 1 }}>{label}</T>
          </Press>
        ))}
      </View>

      {!!user && (
        <>
          <CameraFormTrackerModal visible={tool === 'reps'} weightUnit={unit} onClose={() => setTool(null)}
            onSaveTrackedWorkout={async d => {
              const meta = REP_NAMES[d.exerciseType] ?? REP_NAMES.pushups;
              await saveWorkoutLogBatch(user.id, [{
                exerciseId: meta.id, exerciseName: meta.name, reps: d.repCount, weight: d.confirmedWeight ?? 0, weightUnit: d.confirmedWeightUnit || unit,
                notes: d.averageFormScore > 0 ? `Form score ${d.averageFormScore}%` : 'Counted by camera', aiTracked: true, trackingData: d,
              }]);
            }} />
          <BodyFatScannerModal visible={tool === 'bodyfat'} onClose={() => setTool(null)} userId={user.id} profile={profile} />
          <SorenessView visible={tool === 'soreness'} onClose={() => setTool(null)} userId={user.id} />
          <PetView visible={tool === 'pet'} onClose={() => setTool(null)} userId={user.id} />
        </>
      )}
      <ScanSheet visible={!!scan} kind={scan ?? 'photo'} mealType={nextMealType([])} onClose={() => setTool(null)} />
    </>
  );
}
