import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { baseWalkMinutes, DEFAULT_STEP_GOAL, planDay, stepsFor, strengthDays as autoStrengthDays, walkSteps, weekNumber } from '@/constants/coach/plan';
import { buildSession, EQUIPMENT, EXPERIENCE, rotationFor, SPLITS, type Equipment, type Experience } from '@/constants/coach/sessions';
import { addDays, localDate, parseLocalDate, type Goal, type Level, type PlanSettings } from '@/constants/coach/store';
import { DAY_NAMES, describeDays, GOALS, LEVELS, SETUP_ALL_STEPS, SETUP_PROFILE_STEPS } from '@/constants/coach/labels';
import { loadWeightLogs } from '@/constants/workoutStorage';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { Button, haptic, IconButton, List, Press, Row, Segmented, Stepper, T, Toggle, useCoachColors } from '@/components/coach/ui';

const LEVEL_WALK: Record<Level, number> = { sitting: 15, some: 20, active: 30, trained: 40, athlete: 50 };
const MAX_WALK = 180;
type DayPlan = { walk: boolean; strength: boolean };
type Focus = NonNullable<PlanSettings['strengthFocus']>;
const LB = 2.20462;
export type PlanSection = 'goal' | 'level' | 'training' | 'week' | 'walks' | 'strength' | 'targets';
const SECTIONS: PlanSection[] = ['goal', 'level', 'training', 'week', 'walks', 'strength', 'targets'];
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const FOCUS_LABEL: Record<Focus, string> = { rotate: 'rotating', full: 'full body', upperLower: 'upper / lower', ppl: 'push, pull, legs', upper: 'upper body', lower: 'legs', core: 'core' };

export default function PlanSetup() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user, profile } = useAuth();
  const { settings: existing, savePlan, history } = useCoach();
  const params = useLocalSearchParams<{ section?: string; flow?: string }>();
  // arriving from the profile pages always walks through the plan steps, even if a plan exists already
  const editing = !!existing && params.flow !== 'setup';
  const only = editing && SECTIONS.includes(params.section as PlanSection) ? (params.section as PlanSection) : null;
  const us = profile.unitSystem === 'us_customary';

  const [step, setStep] = useState(0);
  // no goal question: a new plan's goal follows the weight target picked a step earlier
  const losing = profile.targetWeightKg != null && profile.weightKg != null && profile.targetWeightKg < profile.weightKg - 0.5;
  const [goal, setGoal] = useState<Goal>(existing?.goal ?? (losing ? 'weight' : 'energy'));
  const [level, setLevel] = useState<Level>(existing?.level ?? 'some');
  const week = existing ? weekNumber(existing, localDate()) : 1;
  // what walks are now, weekly changes included
  const [walk, setWalk] = useState(existing ? baseWalkMinutes(existing, history, week) : LEVEL_WALK.some);
  const [maxMinutes, setMaxMinutes] = useState(existing?.minutes ?? 40);
  const [adapt, setAdapt] = useState(existing?.adapt ?? true);
  const [modes, setModes] = useState<DayPlan[]>(() => {
    const days = existing?.days ?? [0, 1, 2, 3, 4];
    const walks = existing?.walkDays ?? days;
    const strength = existing ? existing.strengthDays ?? autoStrengthDays(existing, week) : [1, 3];
    return Array.from({ length: 7 }, (_, i) => ({ walk: days.includes(i) && walks.includes(i), strength: days.includes(i) && strength.includes(i) }));
  });
  const [focus, setFocus] = useState<Focus>(existing?.strengthFocus ?? 'rotate');
  const [equipment, setEquipment] = useState<Equipment>(existing?.equipment ?? 'none');
  const [experience, setExperience] = useState<Experience>(existing?.experience ?? 'new');
  const [stepGoal, setStepGoal] = useState(existing?.stepGoal ?? DEFAULT_STEP_GOAL);
  const [weightOn, setWeightOn] = useState(existing?.weightGoalKg != null);
  const [weightGoalKg, setWeightGoalKg] = useState(existing?.weightGoalKg ?? 70);
  const [latestKg, setLatestKg] = useState<number | null>(null);
  const [foodTips, setFoodTips] = useState(existing?.foodTips ?? true);
  const [mealLog, setMealLog] = useState(existing?.mealLog ?? existing?.foodTips ?? true);
  const [water, setWater] = useState(existing?.water ?? existing?.foodTips ?? true);

  useEffect(() => {
    if (!user) return;
    loadWeightLogs(user.id).then(ws => {
      const last = ws[ws.length - 1];
      if (!last) return;
      setLatestKg(last.weightKg);
      if (existing?.weightGoalKg == null) setWeightGoalKg(Math.round(last.weightKg - (goal === 'weight' ? 5 : 0)));
    }).catch(() => {});
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = modes.map((m, i) => (m.walk || m.strength ? i : -1)).filter(i => i >= 0);
  const walkDays = modes.map((m, i) => (m.walk ? i : -1)).filter(i => i >= 0);
  const strengthDays = modes.map((m, i) => (m.strength ? i : -1)).filter(i => i >= 0);
  const bothDays = modes.filter(m => m.walk && m.strength).length;
  const who = { level, equipment, experience };
  const session = buildSession(rotationFor(focus)[0], who);
  const longestSession = Math.max(...rotationFor(focus).map(id => buildSession(id, who).minutes));
  const strengthWalk = Math.max(10, Math.min(walk, maxMinutes - session.minutes));

  const draft: PlanSettings = useMemo(() => ({
    // first-time setup: the daily cap grows to fit a full walk plus a workout, so strength days don't squeeze the walk
    goal, level, minutes: editing ? maxMinutes : Math.max(maxMinutes, walk + (strengthDays.length ? longestSession : 0)), days, foodTips, mealLog, water,
    walkMinutes: walk, adapt, walkDays, strengthDays, strengthFocus: focus, equipment, experience, stepGoal,
    weightGoalKg: weightOn ? weightGoalKg : undefined,
    startDate: existing?.startDate ?? localDate(),
    reminderTime: existing?.reminderTime ?? '08:00',
    checkinTime: existing?.checkinTime ?? '21:00',
  }), [goal, level, maxMinutes, modes, foodTips, mealLog, water, walk, adapt, focus, equipment, experience, stepGoal, weightOn, weightGoalKg, existing, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = useMemo(() => {
    const h = editing ? history : { records: {}, walks: [], logs: [] };
    return Array.from({ length: 7 }, (_, i) => planDay(draft, h, addDays(localDate(), i)));
  }, [draft, editing, history]);

  const finish = async () => {
    haptic.success();
    // store the starting length so that, after the weekly changes already earned, walks are what was picked
    const earned = existing ? walkSteps(draft, history, week) : 0;
    // a new plan with lots of strength work counts as a strength plan
    const autoGoal: Goal = losing ? 'weight' : strengthDays.length >= 3 ? 'strength' : 'energy';
    await savePlan({ ...draft, goal: editing ? goal : autoGoal, walkMinutes: Math.max(5, walk - 5 * earned) });
    if (editing && router.canGoBack()) router.back();
    else if (editing) router.replace('/(tabs)/you');
    else router.replace('/(tabs)');
  };

  const pickLevel = (l: Level) => {
    setLevel(l);
    // the starting walk follows the level until it's been set by hand
    if (walk === LEVEL_WALK[level]) setWalk(LEVEL_WALK[l]);
  };

  const habitExample = planDay({ ...draft, foodTips: true }, { records: {}, walks: [], logs: [] }, localDate()).tasks.find(t => t.kind === 'habit')?.title;
  const weightUnit = us ? 'lb' : 'kg';
  const showWeight = (kg: number) => (us ? Math.round(kg * LB) : Math.round(kg * 2) / 2);

  // ---------- sections ----------

  const goalSection = (
    <Section title={editing ? 'Your goal' : 'What’s your goal?'} big>
      {GOALS.map(g => <Option key={g.v} title={g.title} icon={g.icon} selected={goal === g.v} onPress={() => setGoal(g.v)} />)}
    </Section>
  );

  const levelSection = (
    <Section title="How active are you now?" big>
      {LEVELS.map(l => (
        <Option key={l.v} title={l.title} selected={level === l.v} onPress={() => pickLevel(l.v)} />
      ))}
    </Section>
  );

  const trainingSection = (
    <Section title="Your training" big>
      <T variant="headline" style={{ paddingHorizontal: 2 }}>How long have you lifted?</T>
      {EXPERIENCE.map(e => <Option key={e.value} title={e.title} selected={experience === e.value} onPress={() => setExperience(e.value)} />)}
      <T variant="headline" style={{ paddingHorizontal: 2, marginTop: 14 }}>Equipment</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {EQUIPMENT.map(e => {
          const on = equipment === e.value;
          return (
            <Press key={e.value} onPress={() => { haptic.select(); setEquipment(e.value); }} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={e.title} scaleTo={0.96}
              style={{ flex: 1, borderRadius: 18, padding: 12, gap: 10, alignItems: 'center', backgroundColor: c.card, borderWidth: 2, borderColor: on ? c.accent : 'transparent' }}>
              <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : c.fill }}>
                <Ionicons name={e.icon as keyof typeof Ionicons.glyphMap} size={18} color={on ? c.onAccent : c.text2} />
              </View>
              <T variant="callout" weight="semibold" style={{ textAlign: 'center' }}>{e.title}</T>
            </Press>
          );
        })}
      </View>
    </Section>
  );

  /** The workout split: which sessions strength days take turns through. */
  const splitPicker = (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {SPLITS.map(sp => {
          const on = focus === sp.value;
          return (
            <Press key={sp.value} onPress={() => { haptic.select(); setFocus(sp.value); }} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={sp.title} scaleTo={0.95}
              style={{ height: 36, paddingHorizontal: 13, borderRadius: 18, justifyContent: 'center', backgroundColor: on ? c.text : c.card }}>
              <T variant="footnote" weight="semibold" color={on ? c.bg : c.text2}>{sp.title}</T>
            </Press>
          );
        })}
      </View>
      <T variant="footnote" tone="tertiary" style={{ paddingHorizontal: 2 }}>
        {rotationFor(focus).map(id => buildSession(id, who).title).join(' → ')} · {session.minutes} min · {session.rounds} {equipment === 'none' ? 'rounds' : 'sets'}
      </T>
    </>
  );

  const offCount = 7 - days.length;
  const setDay = (i: number, key: keyof DayPlan) => { haptic.select(); setModes(ms => ms.map((m, j) => (j === i ? { ...m, [key]: !m[key] } : m))); };
  const weekSection = (
    <Section title="Your week" big={!editing || !!only}
      sub={days.length === 0 ? 'Pick at least one day.' : `${walkDays.length} walks · ${strengthDays.length} strength · ${offCount} off`}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 2 }}>
        {[
          { label: 'Walk on weekdays', set: (i: number) => ({ walk: i < 5, strength: i === 1 || i === 3 }) },
          { label: 'Every other day', set: (i: number) => ({ walk: i % 2 === 0, strength: i === 2 || i === 5 }) },
          { label: 'Every day', set: (i: number) => ({ walk: true, strength: i === 1 || i === 4 }) },
          { label: 'Clear', set: () => ({ walk: false, strength: false }) },
        ].map(p => (
          <Press key={p.label} onPress={() => { haptic.select(); setModes(Array.from({ length: 7 }, (_, i) => p.set(i))); }} accessibilityRole="button"
            style={{ height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: c.card, justifyContent: 'center' }}>
            <T variant="footnote" weight="semibold">{p.label}</T>
          </Press>
        ))}
      </View>
      <View style={{ backgroundColor: c.card, borderRadius: 18, overflow: 'hidden' }}>
        {modes.map((m, i) => {
          const off = !m.walk && !m.strength;
          const mins = (m.walk ? (m.strength ? strengthWalk : walk) : 0) + (m.strength ? session.minutes : 0);
          return (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderTopColor: c.separator }}>
              <View style={{ flex: 1 }}>
                <T variant="callout" weight="semibold" tone={off ? 'tertiary' : 'primary'}>{DAY_NAMES[i]}</T>
                <T variant="footnote" tone="tertiary" num>{off ? 'Off' : `${mins} min`}</T>
              </View>
              <ActivityChip label="Walk" icon="walk" on={m.walk} onPress={() => setDay(i, 'walk')} />
              <ActivityChip label="Strength" icon="barbell" on={m.strength} onPress={() => setDay(i, 'strength')} />
            </View>
          );
        })}
      </View>
    </Section>
  );

  const walkSection = (
    <Section title="Walks" big={!!only}>
      <Card>
        <Stepper label="Walk length" value={walk} unit="min" min={10} max={MAX_WALK} step={5} onChange={v => { setWalk(v); if (v > maxMinutes) setMaxMinutes(v); }}
          sub={`≈ ${stepsFor(walk).toLocaleString()} steps`} />
        <Divider />
        <Stepper label="Most time per day" value={maxMinutes} unit="min" min={15} max={240} step={5} onChange={v => { setMaxMinutes(v); if (walk > v) setWalk(v); }}
          />
        <Divider />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="headline">Adjust each week</T>
            <T variant="footnote" tone="secondary">±5 min each Sunday</T>
          </View>
          <Toggle value={adapt} onChange={setAdapt} label="Adjust each week" />
        </View>
      </Card>
    </Section>
  );

  const strengthSection = (strengthDays.length > 0 || only === 'strength') && (
    <Section title="Strength" big={!!only} sub={only && !strengthDays.length ? 'No strength days yet.' : only ? strengthDays.map(d => SHORT_DAYS[d]).join(', ') : undefined}>
      {splitPicker}
    </Section>
  );

  const targetSection = (
    <Section title="Targets" big={!editing || !!only}>
      <Card>
        <Stepper label="Daily steps" value={stepGoal} min={2000} max={25000} step={500} onChange={setStepGoal}
          format={v => v.toLocaleString()} />
        <Divider />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="headline">Weight goal</T>
            {latestKg != null && <T variant="footnote" tone="secondary">Now {showWeight(latestKg)} {weightUnit}</T>}
          </View>
          <Toggle value={weightOn} onChange={setWeightOn} label="Weight goal" />
        </View>
        {weightOn && (
          <Stepper label="Target" value={showWeight(weightGoalKg)} unit={weightUnit} min={us ? 80 : 35} max={us ? 450 : 200} step={us ? 1 : 0.5}
            onChange={v => setWeightGoalKg(us ? v / LB : v)}
            sub={latestKg != null ? `${Math.abs(showWeight(latestKg) - showWeight(weightGoalKg)).toFixed(us ? 0 : 1)} ${weightUnit} ${weightGoalKg < latestKg ? 'to lose' : weightGoalKg > latestKg ? 'to gain' : 'from now'}` : undefined} />
        )}
      </Card>
      <Card>
        <SwitchRow title="Food habits" value={foodTips} onChange={setFoodTips} />
        <Divider />
        <SwitchRow title="Meal logging" value={mealLog} onChange={setMealLog} />
        <Divider />
        <SwitchRow title="Water" value={water} onChange={setWater} />
      </Card>
    </Section>
  );

  const previewSection = (
    <Section title={editing ? 'Next 7 days' : 'Your first week'} big={!editing || !!only}
      >
      <View style={{ backgroundColor: c.card, borderRadius: 18, overflow: 'hidden' }}>
        {preview.map((p, i) => {
          const main = p.tasks.filter(t => t.kind !== 'habit' && !t.optional);
          const d = parseLocalDate(p.date);
          return (
            <View key={p.date} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: i ? 1 : 0, borderTopColor: c.separator }}>
              <T variant="callout" weight="semibold" tone={i === 0 ? 'accent' : 'secondary'} style={{ width: 92 }}>{i === 0 ? 'Today' : DAY_NAMES[(d.getDay() + 6) % 7]}</T>
              <T variant="callout" tone={p.kind === 'rest' ? 'tertiary' : 'primary'} style={{ flex: 1 }}>
                {p.kind === 'rest' ? 'Off' : main.map(t => t.title).join(' + ')}
              </T>
              {p.kind !== 'rest' && <T variant="footnote" tone="tertiary" num>{main.reduce((s, t) => s + (t.minutes ?? 0), 0)} min</T>}
            </View>
          );
        })}
      </View>
    </Section>
  );

  // ---------- first-time setup: one question a screen ----------

  /** Spread k strength days across the picked days. */
  const spread = (ds: number[], k: number) => {
    // strength goes on the picked days first; if there are more strength days than that, it spills onto the rest
    const pool = k > ds.length ? [...ds, ...[0, 1, 2, 3, 4, 5, 6].filter(d => !ds.includes(d))] : [...ds].sort((a, b) => a - b);
    if (k > ds.length) return pool.slice(0, k);
    const out = new Set<number>();
    for (let i = 0; i < k; i++) out.add(pool[Math.floor(((i + 0.5) * pool.length) / k)]);
    return [...out];
  };
  const [strengthPerWeek, setStrengthPerWeek] = useState(() => String(existing ? strengthDays.length : 2));
  const applyDays = (ds: number[], k: number) => {
    const st = spread(ds, k);
    setModes(Array.from({ length: 7 }, (_, i) => ({ walk: ds.includes(i), strength: st.includes(i) })));
  };
  const toggleDay = (i: number) => {
    haptic.select();
    const next = walkDays.includes(i) ? walkDays.filter(d => d !== i) : [...walkDays, i];
    applyDays(next, Number(strengthPerWeek));
  };

  const daysStep = (
    <Section title="Walk days" big>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        {SHORT_DAYS.map((d, i) => {
          const on = walkDays.includes(i);
          return (
            <Press key={d} onPress={() => toggleDay(i)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={DAY_NAMES[i]} scaleTo={0.9}
              style={{ width: 44, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: on ? c.accent : c.card }}>
              <T variant="footnote" weight="semibold" color={on ? c.onAccent : c.text2}>{d}</T>
              <Ionicons name={on ? 'checkmark' : 'add'} size={16} color={on ? c.onAccent : c.text3} />
            </Press>
          );
        })}
      </View>
      <View style={{ gap: 10, marginTop: 22 }}>
        <T variant="headline" style={{ paddingHorizontal: 2 }}>Strength days a week</T>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {['0', '1', '2', '3', '4', '5', '6', '7'].map(v => {
            const on = strengthPerWeek === v;
            return (
              <Press key={v} onPress={() => { haptic.select(); setStrengthPerWeek(v); applyDays(walkDays, Number(v)); }} accessibilityRole="radio"
                accessibilityState={{ selected: on }} accessibilityLabel={`${v} strength days`} scaleTo={0.9}
                style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.text : c.card }}>
                <T variant="callout" weight="semibold" num color={on ? c.bg : c.text2}>{v}</T>
              </Press>
            );
          })}
        </View>
        {strengthPerWeek !== '0' && (
          <>
            <T variant="headline" style={{ paddingHorizontal: 2, marginTop: 12 }}>Workout</T>
            {splitPicker}
          </>
        )}
      </View>
    </Section>
  );

  const walkStep = (
    <Section title="How long a walk?" big>
      <View style={{ backgroundColor: c.card, borderRadius: 24, paddingVertical: 28, alignItems: 'center', gap: 6, marginTop: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 28 }}>
          <IconButton icon="remove" label="Shorter" onPress={() => { haptic.select(); setWalk(w => Math.max(10, w - 5)); }} size={52} />
          <View style={{ alignItems: 'center', minWidth: 96 }}>
            <T variant="display" num style={{ fontSize: 56, lineHeight: 62 }}>{walk}</T>
            <T variant="callout" tone="secondary">minutes</T>
          </View>
          <IconButton icon="add" label="Longer" onPress={() => { haptic.select(); setWalk(w => { const n = Math.min(MAX_WALK, w + 5); if (n > maxMinutes) setMaxMinutes(n); return n; }); }} size={52} />
        </View>
        <T variant="footnote" tone="tertiary" num style={{ marginTop: 8 }}>≈ {stepsFor(walk).toLocaleString()} steps</T>
      </View>
    </Section>
  );

  // ---------- layout ----------

  const STEPS = [levelSection, trainingSection, daysStep, walkStep, previewSection];
  const canGoOn = days.length > 0;
  // first-time setup carries on from the profile pages, so the counter runs across both
  const offset = editing ? 0 : SETUP_PROFILE_STEPS;
  const total = editing ? STEPS.length : SETUP_ALL_STEPS;
  const back = () => {
    if (editing) { if (router.canGoBack()) router.back(); else router.replace('/(tabs)/you'); return; }
    if (step > 0) setStep(step - 1);
    else router.replace({ pathname: '/onboarding', params: { step: String(SETUP_PROFILE_STEPS - 1) } });
  };

  if (editing && !only) return <PlanHub />;
  const BY_SECTION: Record<PlanSection, React.ReactNode> = {
    goal: goalSection, level: levelSection, training: trainingSection, week: weekSection, walks: walkSection, strength: strengthSection, targets: targetSection,
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconButton icon="chevron-back" label="Back" onPress={back} size={36} tone="card" />
        {editing
          ? <View style={{ flex: 1 }} />
          : (
            <View style={{ flex: 1, gap: 6 }}>
              <T variant="footnote" tone="tertiary" num>Step {offset + step + 1} of {total}</T>
              <View style={{ flexDirection: 'row', gap: 5 }}>
                {Array.from({ length: total }, (_, i) => <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= offset + step ? c.accent : c.fill }} />)}
              </View>
            </View>
          )}
        {!editing && <View style={{ width: 36 }} />}
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: editing ? 8 : 20, paddingBottom: 130, gap: 18 }} showsVerticalScrollIndicator={false}>
        {only ? BY_SECTION[only] : STEPS[step]}
      </ScrollView>

      <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16 }}>
        <Button label={editing ? 'Save' : step < STEPS.length - 1 ? 'Continue' : 'Start my plan'} disabled={!canGoOn}
          onPress={() => (editing || step === STEPS.length - 1 ? finish() : setStep(step + 1))} />
      </View>
    </View>
  );
}

/** Editing an existing plan: one row per part, each opening just that part. */
function PlanHub() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { profile } = useAuth();
  const { settings, history } = useCoach();
  const today = localDate();
  const s = settings!;
  const week = weekNumber(s, today);
  const walkMin = baseWalkMinutes(s, history, week);
  const sDays = s.strengthDays ?? autoStrengthDays(s, week);
  const wDays = s.walkDays ?? s.days;
  const us = profile.unitSystem === 'us_customary';
  const open = (section: PlanSection) => router.push({ pathname: '/plan-setup', params: { section } });
  const preview = useMemo(() => Array.from({ length: 7 }, (_, i) => planDay(s, history, addDays(today, i))), [s, history, today]);
  const food = [s.foodTips && 'habits', (s.mealLog ?? s.foodTips) && 'meals', (s.water ?? s.foodTips) && 'water'].filter(Boolean) as string[];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 6, flexDirection: 'row' }}>
        <IconButton icon="close" label="Close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/you'))} size={36} tone="card" />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40, gap: 14 }} showsVerticalScrollIndicator={false}>
        <T variant="large" style={{ paddingHorizontal: 2 }}>Your plan</T>
        <List>
          <Row label="Starting level" value={LEVELS.find(l => l.v === s.level)?.title} onPress={() => open('level')} />
          <Row label="Training" value={`${EXPERIENCE.find(e => e.value === (s.experience ?? 'new'))?.title} · ${EQUIPMENT.find(e => e.value === (s.equipment ?? 'none'))?.title}`} onPress={() => open('training')} />
        </List>
        <List>
          <Row label="Week" value={`${wDays.length} walks, ${sDays.length} strength · ${describeDays(s.days)}`} onPress={() => open('week')} />
          <Row label="Walks" value={`${walkMin} min${s.adapt === false ? ', fixed' : ', adjusts weekly'}`} onPress={() => open('walks')} />
          <Row label="Strength" value={sDays.length ? `${sDays.map(d => SHORT_DAYS[d]).join(', ')}, ${FOCUS_LABEL[s.strengthFocus ?? 'rotate']}` : 'None'} onPress={() => open('strength')} />
        </List>
        <List>
          <Row label="Targets" value={`${(s.stepGoal ?? DEFAULT_STEP_GOAL).toLocaleString()} steps${s.weightGoalKg != null ? ` · ${us ? `${Math.round(s.weightGoalKg * LB)} lb` : `${Math.round(s.weightGoalKg * 2) / 2} kg`}` : ''}`} onPress={() => open('targets')} />
          <Row label="Food and water" value={food.length ? food.join(', ') : 'Off'} onPress={() => open('targets')} />
        </List>

        <T variant="title" style={{ fontSize: 18, paddingHorizontal: 2, marginTop: 8 }}>Next 7 days</T>
        <View style={{ backgroundColor: c.card, borderRadius: 18, overflow: 'hidden' }}>
          {preview.map((p, i) => {
            const main = p.tasks.filter(t => t.kind !== 'habit' && !t.optional);
            const d = parseLocalDate(p.date);
            return (
              <View key={p.date} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: i ? 1 : 0, borderTopColor: c.separator }}>
                <T variant="callout" weight="semibold" tone={i === 0 ? 'accent' : 'secondary'} style={{ width: 92 }}>{i === 0 ? 'Today' : DAY_NAMES[(d.getDay() + 6) % 7]}</T>
                <T variant="callout" tone={p.kind === 'rest' ? 'tertiary' : 'primary'} style={{ flex: 1 }}>
                  {p.kind === 'rest' ? 'Off' : main.map(t => t.title).join(' + ')}
                </T>
                {p.kind !== 'rest' && <T variant="footnote" tone="tertiary" num>{main.reduce((sum, t) => sum + (t.minutes ?? 0), 0)} min</T>}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

function SwitchRow({ title, sub, value, onChange }: { title: string; sub?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T variant="headline">{title}</T>
        {!!sub && <T variant="footnote" tone="secondary">{sub}</T>}
      </View>
      <Toggle value={value} onChange={onChange} label={title} />
    </View>
  );
}

function ActivityChip({ label, icon, on, onPress }: {
  label: string; icon: keyof typeof Ionicons.glyphMap; on: boolean; onPress: () => void;
}) {
  const c = useCoachColors();
  return (
    <Press onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label} scaleTo={0.95}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, paddingHorizontal: 11, borderRadius: 12, backgroundColor: on ? c.text : c.fill }}>
      <Ionicons name={on ? icon : (`${icon}-outline` as keyof typeof Ionicons.glyphMap)} size={15} color={on ? c.bg : c.text3} />
      <T variant="footnote" weight="semibold" color={on ? c.bg : c.text2}>{label}</T>
    </Press>
  );
}

function Section({ title, sub, big, children }: { title: string; sub?: string; big?: boolean; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={{ paddingHorizontal: 2, gap: 3, marginBottom: big ? 6 : 0 }}>
        <T variant={big ? 'display' : 'title'} style={big ? undefined : { fontSize: 18 }}>{title}</T>
        {!!sub && <T variant="callout" tone="secondary">{sub}</T>}
      </View>
      {children}
    </View>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  const c = useCoachColors();
  return <View style={{ backgroundColor: c.card, borderRadius: 18, padding: 14, gap: 12 }}>{children}</View>;
}

function Divider() {
  const c = useCoachColors();
  return <View style={{ height: 1, backgroundColor: c.separator }} />;
}

function Option({ title, sub, icon, selected, onPress }: { title: string; sub?: string; icon?: keyof typeof Ionicons.glyphMap; selected: boolean; onPress: () => void }) {
  const c = useCoachColors();
  return (
    <Press onPress={() => { haptic.select(); onPress(); }} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={title}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, minHeight: 64, borderRadius: 20, backgroundColor: c.card, borderWidth: 2, borderColor: selected ? c.accent : 'transparent' }}>
      {icon && (
        <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? c.accent : c.fill }}>
          <Ionicons name={icon} size={19} color={selected ? c.onAccent : c.text2} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <T variant="headline">{title}</T>
        {sub && <T variant="footnote" tone="secondary" style={{ marginTop: 1 }}>{sub}</T>}
      </View>
      <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={selected ? c.accent : c.fillStrong} />
    </Press>
  );
}
