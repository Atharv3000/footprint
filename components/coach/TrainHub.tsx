import React, { useCallback, useEffect, useState } from 'react';
import { DeviceEventEmitter, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BodyFatScannerModal } from '@/components/BodyFatScannerModal';
import { CameraFormTrackerModal } from '@/components/CameraFormTrackerModal';
import { PhotoViewer, useProgressPhotos } from './ProgressPhotos';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { CUSTOM_WORKOUTS_CHANGED, customMinutes, loadCustomWorkouts, type CustomWorkout } from '@/constants/coach/customWorkouts';
import { isEnabled } from '@/constants/coach/flags';
import { buildSession, rotationFor, type SessionId, type Split } from '@/constants/coach/sessions';
import { loadWorkoutSplitState, resolveSplitRoutines, saveWorkoutLogBatch } from '@/constants/workoutStorage';
import { useLauncher } from './launch';
import { nextMealType } from './MealSheet';
import { ScanSheet, type ScanKind } from './ScanSheet';
import { MachineScanSheet } from './MachineScanSheet';
import { SorenessView } from './Soreness';
import { PetView } from './PetView';
import { Button, haptic, Press, Sheet, T, useCoachColors } from './ui';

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
type Tool = 'machine' | 'reps' | 'bodyfat' | 'soreness' | 'pet' | 'badges' | 'plan' | 'photos' | ScanKind;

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
  const [picking, setPicking] = useState(false);
  const unit = profile.unitSystem === 'us_customary' ? 'lb' : 'kg';

  const load = useCallback(() => {
    if (user) Promise.all([loadCustomWorkouts(user.id), loadWorkoutSplitState(user.id)]).then(([ws, state]) => { const { ordered, safeIndex } = resolveSplitRoutines(ws.filter(w => w.exercises.length), state); setMine(ordered as CustomWorkout[]); setNextId(ordered[safeIndex]?.id ?? ''); }).catch(() => setMine([]));
  }, [user]);
  useEffect(() => {
    load();
    const sub = DeviceEventEmitter.addListener(CUSTOM_WORKOUTS_CHANGED, load);
    return () => sub.remove();
  }, [load]);

  const progress = useProgressPhotos();
  const tools = ([
    ['reps', 'Reps', 'trophy', c.violet, c.violet, isEnabled('cameraRepCounter')],
    ['bodyfat', 'Body fat', 'body', c.sky, c.sky, isEnabled('bodyFatScanner')],
    ['soreness', 'Soreness', 'pulse', c.danger, c.danger, isEnabled('sorenessMap')],
    ['photo', 'Scan food', 'camera', c.accentInk, c.accentInk, isEnabled('photoMealLogging')],
    ['photos', 'Photos', 'images', c.sky, c.sky, isEnabled('progressPhotos')],
    ['pet', 'Pip', 'paw', c.isDark ? '#f9a8d4' : '#be185d', c.fill, true],
    ['badges', 'Badges', 'medal', c.amber, c.amber, true],
    ['plan', 'Plan', 'options', c.text2, c.text2, true],
  ] as [Tool, string, keyof typeof Ionicons.glyphMap, string, string, boolean][]).filter(t => t[5]);

  const split: Split = settings?.strengthFocus ?? 'rotate';
  // a split built in setup shows as a choice of its own
  const choices = settings?.customSplit?.length ? [...SPLIT_CHOICES.slice(0, -1), { value: 'custom' as const, label: 'My split' }, ...SPLIT_CHOICES.slice(-1)] : SPLIT_CHOICES;
  const active = own ? 'mine' : choices.some(x => x.value === split) ? split : 'rotate';
  const sessions: SessionId[] = [...new Set(rotationFor(split, settings?.customSplit)), 'stretch'];
  const choose = (v: Split | 'mine') => {
    haptic.select();
    if (v === 'mine') { setOwn(true); return; }
    setOwn(false);
    if (settings && settings.strengthFocus !== v) savePlan({ ...settings, strengthFocus: v });
  };

  const scan = tool === 'photo' || tool === 'receipt' || tool === 'label' ? tool : undefined;
  const tile = { flexBasis: '47%' as const, flexGrow: 1, height: 68, borderRadius: 18, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, paddingHorizontal: 12 };
  const open = (id: Tool) => { haptic.tap(); if (id === 'badges') router.push('/badges'); else if (id === 'plan') router.push('/plan-setup'); else setTool(id); };

  return (
    <>
      {/* one line: the title, and which set of workouts is showing (tap to change) */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8 }}>
        <T variant="title" style={{ fontSize: 18 }}>Workouts</T>
        <Press onPress={() => { haptic.tap(); setPicking(true); }} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Workouts shown: ${choices.find(x => x.value === active)?.label}. Change`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <T variant="callout" tone="accent" weight="semibold">{choices.find(x => x.value === active)?.label}</T>
          <Ionicons name="chevron-down" size={15} color={c.accent} />
        </Press>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {own ? (
          <>
            {mine.map(w => (
              <View key={w.id} style={{ flexBasis: '47%', flexGrow: 1 }}>
                <Press onPress={() => { haptic.tap(); router.push({ pathname: '/workout', params: { custom: w.id } }); }} accessibilityRole="button" accessibilityLabel={`Start ${w.title}`}
                  style={[tile, { flexBasis: undefined, backgroundColor: c.accent, paddingRight: 40 }]}>
                  <Ionicons name="play-circle" size={30} color={c.onAccent} />
                  <View style={{ flex: 1 }}>
                    <T variant="headline" color={c.onAccent} numberOfLines={1}>{w.title}</T>
                    <T variant="footnote" color={c.onAccent} num style={{ opacity: 0.8 }}>{customMinutes(w)} min{w.id === nextId ? ' · Up next' : ''}</T>
                  </View>
                </Press>
                {/* beside the tile, not inside it: a button inside a button swallows the tap */}
                <Press onPress={() => { haptic.tap(); router.push({ pathname: '/workout-edit', params: { id: w.id } }); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Edit ${w.title}`}
                  style={{ position: 'absolute', top: 16, right: 4, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="ellipsis-horizontal" size={20} color={c.onAccent} />
                </Press>
              </View>
            ))}
            <Press onPress={() => { haptic.tap(); router.push('/workout-edit'); }} accessibilityRole="button" accessibilityLabel="Create a workout" style={[tile, { backgroundColor: c.fill }]}>
              <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="add" size={22} color={c.text} />
              </View>
              <T variant="headline" tone="secondary">Create</T>
            </Press>
          </>
        ) : sessions.map(id => {
          const [label, icon] = SESSION[id];
          return (
            <Press key={id} onPress={() => { haptic.tap(); startSession(id); }} accessibilityRole="button" accessibilityLabel={`Start ${label}`} style={[tile, { backgroundColor: c.card }]}>
              <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={icon} size={19} color={c.text} />
              </View>
              <View style={{ flex: 1 }}>
                <T variant="headline" numberOfLines={1}>{label}</T>
                <T variant="footnote" tone="tertiary" num>{buildSession(id, settings ?? 'some').minutes} min</T>
              </View>
            </Press>
          );
        })}
      </View>

      {/* the tools: a title with the rest of them one tap away, then the scanner and the everyday ones */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8 }}>
        <T variant="title" style={{ fontSize: 18 }}>Tools</T>
        <Press onPress={() => { haptic.tap(); router.push('/tools' as any); }} hitSlop={10} accessibilityRole="button" accessibilityLabel="More tools"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <T variant="callout" tone="accent" weight="semibold">More</T>
          <Ionicons name="chevron-forward" size={15} color={c.accent} />
        </Press>
      </View>
      {/* at the gym and not sure what something is: one tap to the machine scanner */}
      {isEnabled('machineScanner') && (
        <Press onPress={() => open('machine')} accessibilityRole="button" accessibilityLabel="Scan a gym machine" scaleTo={0.98}
          style={{ height: 68, borderRadius: 18, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 }}>
          <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="scan" size={20} color={c.accentInk} />
          </View>
          <View style={{ flex: 1 }}>
            <T variant="headline" numberOfLines={1}>What's this machine?</T>
            <T variant="footnote" tone="tertiary" numberOfLines={1}>Scan it to see how to use it</T>
          </View>
          <Ionicons name="chevron-forward" size={18} color={c.text3} />
        </Press>
      )}

      {/* the tools, four to a row: an icon and one word */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: c.card, borderRadius: 20, paddingVertical: 6, paddingHorizontal: 4 }}>
        {tools.map(([id, label, icon, fg]) => (
          <View key={id} style={{ width: '25%' }}>
            <Press onPress={() => open(id)} accessibilityRole="button" accessibilityLabel={label} scaleTo={0.94}
              style={{ height: 66, alignItems: 'center', justifyContent: 'center', gap: 5 }}>
              <View>
                <Ionicons name={icon} size={22} color={fg} />
                {/* a quiet dot when it has been a week since the last progress photo */}
                {id === 'photos' && progress.due && <View style={{ position: 'absolute', top: -2, right: -5, width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />}
              </View>
              <T variant="footnote" tone="secondary" numberOfLines={1} style={{ fontSize: 12 }}>{label}</T>
            </Press>
          </View>
        ))}
      </View>

      <Sheet visible={picking} onClose={() => setPicking(false)} title="Workouts">
        <View style={{ marginHorizontal: -20 }}>
          {choices.map((sp, i) => {
            const on = active === sp.value;
            return (
              <Press key={sp.value} onPress={() => { choose(sp.value); setPicking(false); }} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={sp.label} scaleTo={0.99}
                style={{ flexDirection: 'row', alignItems: 'center', height: 54, paddingHorizontal: 20, borderTopWidth: i ? 1 : 0, borderTopColor: c.separator }}>
                <T variant="callout" weight={on ? 'semibold' : 'regular'} style={{ flex: 1 }}>{sp.label}</T>
                {on && <Ionicons name="checkmark" size={20} color={c.accent} />}
              </Press>
            );
          })}
        </View>
        <Button label="Create a workout" icon="add" kind="secondary" onPress={() => { setPicking(false); router.push('/workout-edit'); }} style={{ marginTop: 10 }} />
        <Button label="Set log and split" icon="barbell-outline" kind="plain" onPress={() => { setPicking(false); router.push({ pathname: '/feature', params: { id: 'sets' } } as any); }} />
      </Sheet>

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
          <PhotoViewer visible={tool === 'photos'} onClose={() => setTool(null)} photos={progress.photos} />
          <PetView visible={tool === 'pet'} onClose={() => setTool(null)} userId={user.id} />
        </>
      )}
      <MachineScanSheet visible={tool === 'machine'} userId={user?.id} onClose={() => setTool(null)} />
      <ScanSheet visible={!!scan} kind={scan ?? 'photo'} mealType={nextMealType([])} onClose={() => setTool(null)} />
    </>
  );
}
