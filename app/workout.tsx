import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ExerciseDemo, useExerciseLook } from '@/components/ExerciseDemo';
import { MuscleSorenessStickman } from '@/components/MuscleSorenessStickman';
import { swapsFor } from '@/constants/coach/ladders';
import { applySwaps, loadSwaps, pickedDir, recordSwap, type SwapDir, type SwapPick } from '@/constants/coach/swaps';
import { getExerciseMuscles, type MuscleGroupKey } from '@/constants/muscleRecoveryEngine';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { CUSTOM_WORKOUTS_CHANGED } from '@/constants/coach/customWorkouts';
import { DeviceEventEmitter } from 'react-native';
import { loadWorkoutSplitState, saveWorkoutSplitState } from '@/constants/workoutStorage';
import { customSession, loadCustomWorkouts } from '@/constants/coach/customWorkouts';
import { buildSession, type Move, type Session, type SessionId } from '@/constants/coach/sessions';
import type { Feel } from '@/constants/coach/store';
import { completedSet, type CompletedSet } from '@/constants/coach/workoutResults';
import { DEFAULT_REST_SECONDS, loadRestInterval, saveRestInterval, formatRestInterval, REST_PRESETS } from '@/constants/workoutRest';
import { saveWorkoutLogBatch } from '@/constants/workoutStorage';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { Button, Choice, haptic, IconButton, Press, Ring, Segmented, T, useCoachColors } from '@/components/coach/ui';


const MUSCLE_LABELS: Record<MuscleGroupKey, string> = {
  chest: 'Chest', lats: 'Lats', upper_back: 'Upper back', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps',
  forearms: 'Forearms', abs: 'Core', quads: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', calves: 'Calves',
};

interface Step { move: Move; round: number; index: number }

export default function WorkoutScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user, profile } = useAuth();
  const { settings, completeSession, setFeel } = useCoach();
  const params = useLocalSearchParams<{ session?: string; task?: string; custom?: string }>();
  const sessionId = (['upper', 'lower', 'core', 'stretch', 'push', 'pull', 'full'].includes(params.session || '') ? params.session : 'upper') as SessionId;
  const task = params.task === 'strength' || params.task === 'stretch' ? params.task : undefined;
  const preset = useMemo(() => buildSession(sessionId, settings ?? 'some'), [sessionId, settings]);
  // a workout the person built: loaded by id, then run like any other session
  const [custom, setCustom] = useState<Session | null>(null);
  const session = custom ?? preset;

  const [moves, setMoves] = useState<Move[]>(params.custom ? [] : session.moves);
  // the plan's own moves, and the easier or harder versions this person picked before
  const origin = useRef<Move[]>(params.custom ? [] : session.moves);
  const picks = useRef<Record<string, SwapPick>>({});
  const equipment = settings?.equipment ?? 'none';
  const lay = (list: Move[]) => { origin.current = list; setMoves(applySwaps(list, picks.current, equipment)); };
  useEffect(() => {
    if (!user) return;
    loadSwaps(user.id).then(d => { picks.current = d.picks; if (stage === 'intro') setMoves(applySwaps(origin.current, d.picks, equipment)); }).catch(() => {});
  }, [user?.id]);
  useEffect(() => {
    if (!params.custom || !user) return;
    loadCustomWorkouts(user.id).then(all => {
      const w = all.find(x => x.id === params.custom);
      if (!w || !w.exercises.length) { if (router.canGoBack()) router.back(); else router.replace('/(tabs)'); return; }
      const s = customSession(w);
      setCustom(s);
      lay(s.moves);
    }).catch(() => {});
  }, [params.custom, user]);
  // settings can arrive after the first render (opening this page directly): pick up the real session
  useEffect(() => { if (!params.custom && stage === 'intro') lay(preset.moves); }, [preset]);
  const steps = useMemo<Step[]>(() => {
    const warm = sessionId === 'stretch' ? [] : moves.filter(m => m.warmup);
    const main = sessionId === 'stretch' ? moves : moves.filter(m => !m.warmup);
    const out: Step[] = warm.map(m => ({ move: m, round: 0, index: moves.indexOf(m) }));
    for (let r = 1; r <= session.rounds; r++) main.forEach(m => out.push({ move: m, round: r, index: moves.indexOf(m) }));
    return out;
  }, [moves, session.rounds, sessionId]);

  const [stage, setStage] = useState<'intro' | 'move' | 'rest' | 'done'>('intro');
  const [at, setAt] = useState(0);
  const [count, setCount] = useState(0);
  const [timer, setTimer] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [feel, setLocalFeel] = useState<Feel | null>(null);
  const [look, setLook] = useExerciseLook();
  const [showMoves, setShowMoves] = useState(false);
  const startedAt = useRef(0);
  const saved = useRef(false);
  const setsPersisted = useRef(false);
  const step = steps[at];
  const results = useRef<Record<number, CompletedSet>>({});
  const [weight, setWeight] = useState('0');
  const [restSeconds, setRestSeconds] = useState(DEFAULT_REST_SECONDS);
  const [restSettings, setRestSettings] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveAttempt, setSaveAttempt] = useState(0);
  useEffect(() => { if (user) loadRestInterval(user.id).then(setRestSeconds).catch(() => {}); }, [user?.id]);

  // set up each move
  useEffect(() => {
    if (stage !== 'move' || !step) return;
    setCount(step.move.amount);
    const previous = Object.values(results.current).reverse().find(r => r.exerciseId === step.move.exerciseId);
    setWeight(String(previous?.weight ?? 0));
    setSaveError('');
    setTimer(step.move.timed ? step.move.amount * (step.move.perSide ? 2 : 1) : null);
    setRunning(false);
  }, [stage, at, step?.move.name]);

  // countdown for timed moves and rests
  useEffect(() => {
    if (!running || timer == null) return;
    if (timer <= 0) {
      setRunning(false);
      haptic.success();
      if (stage === 'move') next();
      else if (stage === 'rest') setStage('move');
      return;
    }
    const t = setTimeout(() => setTimer(x => (x == null ? x : x - 1)), 1000);
    return () => clearTimeout(t);
  }, [running, timer, stage]);

  const minutes = () => Math.max(1, Math.round((Date.now() - startedAt.current) / 60000));

  function next() {
    if (!step) return;
    if (!step.move.warmup) {
      try { results.current[at] = completedSet(step.move, count, Number(weight), profile.unitSystem === 'us_customary' ? 'lb' : 'kg'); }
      catch (e: any) { setSaveError(e.message); return; }
    }
    if (at >= steps.length - 1) { setStage('done'); return; }
    setAt(at + 1);
    if (!restSeconds || sessionId === 'stretch' || steps[at].round === 0) { setStage('move'); return; }
    setStage('rest');
    setTimer(restSeconds);
    setRunning(true);
  }

  // Save only confirmed completed sets, including their actual reps and weight per round.
  useEffect(() => {
    if (stage !== 'done' || saved.current || !user) return;
    saved.current = true; setSaving(true); setSaveError('');
    (async () => {
      try {
        const entries = Object.values(results.current);
        if (!setsPersisted.current && entries.length) { await saveWorkoutLogBatch(user.id, entries); setsPersisted.current = true; }
        if (task) await completeSession(task, minutes());
        if (params.custom) { const split = await loadWorkoutSplitState(user.id); const i = split.splitOrder.indexOf(params.custom); if (i >= 0) { await saveWorkoutSplitState(user.id, { ...split, currentIndex: (i + 1) % split.splitOrder.length }); DeviceEventEmitter.emit(CUSTOM_WORKOUTS_CHANGED); } }
      } catch {
        saved.current = false;
        setSaveError('Your session could not be saved. Keep this screen open and retry.');
      } finally { setSaving(false); }
    })();
  }, [stage, saveAttempt]);

  const close = () => { if (router.canGoBack()) router.back(); else router.replace('/(tabs)'); };
  const amountLabel = (m: Move) => `${m.timed ? `${m.amount} sec` : `${m.amount} reps`}${m.perSide ? ' each side' : ''}`;

  // a quiet note on the list when a move is the version they chose last time
  const picked = (i: number) => { const d = origin.current[i] && moves[i] ? pickedDir(origin.current[i], moves[i], equipment) : null; return d ? ` · ${d} version` : ''; };

  if (params.custom && !custom) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  // ---------- intro ----------
  if (stage === 'intro') {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 140, gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <IconButton icon="close" label="Close" onPress={close} />
          </View>
          <T variant="display">{session.title}</T>
          <T variant="body" tone="secondary">
            {session.minutes} minutes{sessionId === 'stretch' ? '' : custom ? ` · ${session.rounds} ${session.rounds === 1 ? 'round' : 'rounds'}` : ` · ${session.rounds} ${(settings?.equipment ?? 'none') === 'none' ? 'rounds' : 'sets'} · ${{ none: 'Bodyweight', dumbbells: 'Dumbbells', gym: 'Gym' }[settings?.equipment ?? 'none']}`}
          </T>
          <View style={{ marginTop: 18, gap: 10 }}>
            <Button label={`Rest · ${formatRestInterval(restSeconds)}`} compact kind="plain" onPress={() => setRestSettings(v => !v)} />
            {restSettings && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{REST_PRESETS.map(value => <Choice key={value} label={formatRestInterval(value)} selected={restSeconds === value} onPress={async () => {
              setRestSeconds(value); if (user) try { await saveRestInterval(user.id, value); } catch { setSaveError('Rest preference could not be saved.'); }
            }} />)}</View>}
            <Segmented options={[{ value: 'figure', label: 'Drawing' }, { value: 'photo', label: 'Photos' }]} value={look} onChange={setLook} />
          </View>
          <View style={{ backgroundColor: c.card, borderRadius: 20, marginTop: 10, overflow: 'hidden' }}>
            {moves.map((m, i) => (
              <View key={`${m.exerciseId}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: c.separator }}>
                <ExerciseDemo imageUrl={m.imageUrl} name={m.name} size={56} radius={14} active={false} />
                <View style={{ flex: 1 }}>
                  <T variant="headline">{m.name}</T>
                  <T variant="footnote" tone="tertiary" num>{m.warmup && sessionId !== 'stretch' ? `Warm-up, ${amountLabel(m).toLowerCase()}` : amountLabel(m)}{picked(i)}</T>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
        <View style={{ position: 'absolute', left: 20, right: 20, bottom: insets.bottom + 16 }}>
          <Button label="Start" icon="play" onPress={() => { startedAt.current = Date.now(); setAt(0); setStage('move'); }} />
        </View>
      </View>
    );
  }

  // ---------- done ----------
  if (stage === 'done') {
    // what the session worked, from the moves as they were actually done (swaps included)
    const done = moves.filter(x => !x.warmup).map(x => ({ name: x.name, muscles: getExerciseMuscles(x.exerciseId) }));
    const worked = [...new Set(done.flatMap(d => d.muscles))] as MuscleGroupKey[];
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingBottom: insets.bottom + 20 }}>
       <ScrollView contentContainerStyle={{ paddingTop: insets.top + 40, paddingHorizontal: 20, paddingBottom: 20 }} showsVerticalScrollIndicator={false}>
        <View style={{ alignItems: 'center', gap: 10 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="checkmark" size={40} color={c.onAccent} />
          </View>
          <T variant="display">Session done</T>
          <T variant="callout" tone="secondary" num>{`${session.title}, ${minutes() === 1 ? "1 minute" : `${minutes()} minutes`}`}</T>
        </View>
        {sessionId !== 'stretch' && (
          <>
            <T variant="title" style={{ marginTop: 36 }}>How did that feel?</T>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              {([['easy', 'Too easy'], ['right', 'Just right'], ['hard', 'Hard']] as [Feel, string][]).map(([f, label]) => (
                <Choice key={f} label={label} selected={feel === f} onPress={() => { setLocalFeel(f); if (task) setFeel(task, f); }} style={{ flex: 1 }} />
              ))}
            </View>
          </>
        )}
        {worked.length > 0 && (
          <>
            <T variant="title" style={{ marginTop: 32 }}>Muscles worked</T>
            <View style={{ backgroundColor: c.card, borderRadius: 22, marginTop: 12, paddingVertical: 14, paddingHorizontal: 14 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 18 }}>
                {(['front', 'back'] as const).map(a => (
                  <View key={a} pointerEvents="none">
                    <MuscleSorenessStickman bare angle={a} height={210} worked={worked} workedColor={c.accent} recoveryMap={{} as any} selectedMuscle={null} onSelectMuscle={() => {}} isDark={c.isDark} />
                  </View>
                ))}
              </View>
              <T variant="callout" weight="semibold" style={{ textAlign: 'center', marginTop: 6 }}>{worked.map(k => MUSCLE_LABELS[k]).join(' · ')}</T>
              <Button label={showMoves ? 'Hide exercises' : 'By exercise'} kind="plain" compact onPress={() => setShowMoves(v => !v)} />
              {showMoves && done.map((d, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12, paddingVertical: 9, borderTopWidth: 1, borderTopColor: c.separator }}>
                  <T variant="callout" style={{ flex: 1 }}>{d.name}</T>
                  <T variant="footnote" tone="secondary" style={{ flex: 1, textAlign: 'right' }}>{d.muscles.map(k => MUSCLE_LABELS[k]).join(', ') || '—'}</T>
                </View>
              ))}
            </View>
          </>
        )}
       </ScrollView>
        <View style={{ paddingHorizontal: 20 }}>
          {!!saveError && <T variant="callout" tone="danger">{saveError}</T>}
          {saveError ? <Button label="Retry saving" disabled={saving} onPress={() => setSaveAttempt(x => x + 1)} />
            : <Button label={saving ? 'Saving session…' : 'Back to today'} disabled={saving} onPress={close} />}
        </View>
      </View>
    );
  }

  if (!step) return null;
  const upcoming = steps[at + 1];

  // ---------- rest ----------
  if (stage === 'rest') {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: insets.bottom + 20 }}>
        <Progress steps={steps.length} at={at} onClose={close} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }}>
          <T variant="title" tone="secondary">Rest</T>
          <Ring size={200} stroke={12} progress={(timer ?? 0) / Math.max(1, restSeconds)} duration={950}>
            <T variant="display" num style={{ fontSize: 50, lineHeight: 56 }}>{timer ?? 0}</T>
          </Ring>
          <View style={{ alignItems: 'center', gap: 2 }}>
            <T variant="footnote" tone="secondary">Up next</T>
            <T variant="headline">{step.move.name}</T>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button label="+15 sec" kind="secondary" onPress={() => setTimer(t => (t ?? 0) + 15)} style={{ flex: 1 }} />
          <Button label="Skip rest" onPress={() => { setRunning(false); setStage('move'); }} style={{ flex: 1 }} />
        </View>
      </View>
    );
  }

  // ---------- a move ----------
  const m = step.move;
  const swap = swapsFor(m, equipment);
  const swapTo = (to: Move, dir: SwapDir) => {
    haptic.select(); setRunning(false);
    setMoves(list => list.map((x, i) => (i === step.index ? { ...to } : x)));
    const first = origin.current[step.index];
    if (user && first) recordSwap(user.id, session.id, first, m, to, dir, equipment).then(d => { picks.current = d.picks; }).catch(() => {});
  };
  const minutesLeft = Math.max(1, Math.round(steps.slice(at + 1).reduce((t, s) => t + stepSeconds(s, sessionId === 'stretch'), 0) / 60));
  const restNext = restSeconds > 0 && upcoming && sessionId !== 'stretch' && step.round !== 0;
  const roundLabel = step.round === 0 ? 'Warm-up' : sessionId === 'stretch' ? `Stretch ${at + 1} of ${steps.length}` : `Round ${step.round} of ${session.rounds}`;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 20 }}>
      <View style={{ paddingHorizontal: 20 }}>
        <Progress steps={steps.length} at={at} onClose={close} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, gap: 6 }} showsVerticalScrollIndicator={false}>
        <View style={{ alignItems: 'center', backgroundColor: c.card, borderRadius: 28, paddingVertical: 12 }}>
          <ExerciseDemo imageUrl={m.imageUrl} name={m.name} size={200} radius={24} />
          <View style={{ position: 'absolute', top: 10, right: 10 }}>
            <IconButton icon={look === 'photo' ? 'body-outline' : 'image-outline'} label={look === 'photo' ? 'Show drawing' : 'Show photos'} size={36} onPress={() => setLook(look === 'photo' ? 'figure' : 'photo')} />
          </View>
        </View>
        <T variant="footnote" tone="accent" weight="semibold" style={{ marginTop: 14 }}>{step.round === 0 || sessionId === 'stretch' ? roundLabel : `${session.title}, ${roundLabel.toLowerCase()}`}</T>
        <T variant="display">{m.name}</T>
        {!!m.cue && <T variant="body" tone="secondary">{m.cue}</T>}

        {m.timed ? (
          <View style={{ alignItems: 'center', marginTop: 14 }}>
            <T variant="display" num style={{ fontSize: 50, lineHeight: 56 }}>{timer ?? m.amount}<T variant="title" tone="secondary"> sec</T></T>
            {m.perSide && <T variant="callout" tone="secondary">Switch sides halfway</T>}
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 28, marginTop: 14 }}>
            <IconButton icon="remove" label="One fewer" size={48} onPress={() => setCount(x => Math.max(1, x - 1))} />
            <View style={{ alignItems: 'center', minWidth: 90 }}>
              <T variant="display" num style={{ fontSize: 50, lineHeight: 56 }}>{count}</T>
              <T variant="callout" tone="secondary">{m.perSide ? 'reps each side' : 'reps'}</T>
            </View>
            <IconButton icon="add" label="One more" size={48} onPress={() => setCount(x => x + 1)} />
          </View>
        )}

        {!m.warmup && !m.timed && <View style={{ marginTop: 12, padding: 12, borderRadius: 16, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <T variant="callout" tone="secondary" style={{ flex: 1 }}>Weight ({profile.unitSystem === 'us_customary' ? 'lb' : 'kg'})</T>
          <TextInput accessibilityLabel="Weight for this set" keyboardType="decimal-pad" selectTextOnFocus value={weight} onChangeText={setWeight} style={{ minWidth: 90, height: 44, paddingHorizontal: 12, backgroundColor: c.fill, borderRadius: 12, color: c.text, textAlign: 'center', fontSize: 20 }} />
        </View>}
        {!!saveError && <T variant="callout" tone="danger">{saveError}</T>}
        {(upcoming || steps[at + 2]) && (
          <>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 22 }}>
              <T variant="footnote" tone="secondary" weight="semibold">Up next</T>
              <T variant="footnote" tone="secondary" num>About {minutesLeft} min left</T>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              {[steps[at + 1], steps[at + 2]].filter(Boolean).map((s, i) => (
                <View key={i} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.card, borderRadius: 16, padding: 10 }}>
                  <ExerciseDemo imageUrl={s.move.imageUrl} name={s.move.name} size={38} radius={11} active={false} />
                  <View style={{ flex: 1 }}>
                    <T variant="footnote" weight="semibold" numberOfLines={1}>{s.move.name}</T>
                    <T variant="footnote" tone="secondary" num numberOfLines={1}>{amountLabel(s.move)}</T>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      <View style={{ paddingHorizontal: 20, gap: 10, paddingTop: 8 }}>
        {(swap.easier || swap.harder) && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {swap.easier && <SwapButton dir="Easier" to={swap.easier.name} onPress={() => swapTo(swap.easier!, 'easier')} />}
            {swap.harder && <SwapButton dir="Harder" to={swap.harder.name} onPress={() => swapTo(swap.harder!, 'harder')} />}
          </View>
        )}
        {m.timed && !running ? (
          <Button label={timer !== m.amount * (m.perSide ? 2 : 1) ? 'Resume' : 'Start timer'} icon="play" onPress={() => setRunning(true)} />
        ) : (
          <Button label={!upcoming ? 'Finish session' : restNext ? `Done, rest ${restSeconds} sec` : 'Done'} onPress={() => { haptic.success(); setRunning(false); next(); }} />
        )}
      </View>
    </View>
  );
}

function SwapButton({ dir, to, onPress }: { dir: 'Easier' | 'Harder'; to: string; onPress: () => void }) {
  const c = useCoachColors();
  return (
    <Press onPress={onPress} accessibilityLabel={`${dir}: swap for ${to}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.card, borderRadius: 14, paddingHorizontal: 12, height: 46 }}>
      <Ionicons name={dir === 'Harder' ? 'arrow-up' : 'arrow-down'} size={16} color={c.accent} />
      <View style={{ flex: 1 }}>
        <T variant="footnote" tone="secondary">{dir}</T>
        <T variant="footnote" weight="semibold" numberOfLines={1}>{to}</T>
      </View>
    </Press>
  );
}

function Progress({ steps, at, onClose }: { steps: number; at: number; onClose: () => void }) {
  const c = useCoachColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <IconButton icon="close" label="End session" onPress={onClose} size={36} />
      <View style={{ flex: 1, flexDirection: 'row', gap: 4 }}>
        {Array.from({ length: steps }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= at ? c.accent : c.fill }} />
        ))}
      </View>
      <T variant="footnote" tone="secondary" num>{at + 1} of {steps}</T>
    </View>
  );
}

/** Rough seconds a step takes: holds as written, about 3 seconds a rep, plus rest after work sets. */
function stepSeconds(s: Step, stretch: boolean) {
  const sides = s.move.perSide ? 2 : 1;
  const work = s.move.timed ? s.move.amount * sides : s.move.amount * 3 * sides;
  return work + (stretch || s.round === 0 ? 5 : DEFAULT_REST_SECONDS);
}
