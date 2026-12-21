import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { baseWalkMinutes, DEFAULT_STEP_GOAL, planDay, stepsFor, strengthDays as autoStrengthDays, walkSteps, weekNumber } from '@/constants/coach/plan';
import { buildSession, EQUIPMENT, EXPERIENCE, MAX_SPLIT_DAYS, rotationFor, SPLIT_PARTS, SPLITS, type Equipment, type Experience, type SessionId } from '@/constants/coach/sessions';
import { seedStarterHistory, STARTER_DAYS } from '@/constants/coach/starter';
import { addDays, localDate, parseLocalDate, type Goal, type Level, type PlanSettings } from '@/constants/coach/store';
import { DAY_NAMES, GOALS, LEVELS, SETUP_ALL_STEPS, SETUP_PROFILE_STEPS } from '@/constants/coach/labels';
import { loadWeightLogs } from '@/constants/workoutStorage';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { useTheme } from '@/constants/ThemeContext';
import { Button, haptic, IconButton, List, Press, Row, Segmented, Stepper, T, Toggle, useCoachColors } from '@/components/coach/ui';

const LEVEL_WALK: Record<Level, number> = { sitting: 15, some: 20, active: 30, trained: 40, athlete: 50 };
const LEVEL_EXPERIENCE: Record<Level, Experience> = { sitting: 'new', some: 'new', active: 'under1', trained: 'oneToThree', athlete: 'threePlus' };
const MAX_WALK = 180;
type DayPlan = { walk: boolean; strength: boolean };
type Focus = NonNullable<PlanSettings['strengthFocus']>;
const LB = 2.20462;
export type PlanSection = 'goal' | 'level' | 'training' | 'week' | 'walks' | 'strength' | 'targets';
const SECTIONS: PlanSection[] = ['goal', 'level', 'training', 'week', 'walks', 'strength', 'targets'];
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const FOCUS_LABEL: Record<Focus, string> = { rotate: 'rotating', full: 'full body', upperLower: 'upper / lower', ppl: 'push, pull, legs', upper: 'upper body', lower: 'legs', core: 'core', custom: 'your own' };
const partTitle = (id: SessionId) => SPLIT_PARTS.find(p => p.id === id)?.title ?? id;

export default function PlanSetup() {
  const { toggleTheme } = useTheme();
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user, profile } = useAuth();
  const { settings: existing, savePlan, history, refresh } = useCoach();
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
  // a split of your own: the sessions in the order strength days take turns through them
  const [custom, setCustom] = useState<SessionId[]>(existing?.customSplit ?? []);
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
  const turns = rotationFor(focus, custom);
  const session = buildSession(turns[0], who);
  const longestSession = Math.max(...turns.map(id => buildSession(id, who).minutes));
  const strengthWalk = Math.max(10, Math.min(walk, maxMinutes - session.minutes));

  const draft: PlanSettings = useMemo(() => ({
    // first-time setup: the daily cap grows to fit a full walk plus a workout, so strength days don't squeeze the walk
    goal, level, minutes: editing ? maxMinutes : Math.max(maxMinutes, walk + (strengthDays.length ? longestSession : 0)), days, foodTips, mealLog, water,
    walkMinutes: walk, adapt, walkDays, strengthDays, equipment, experience, stepGoal,
    // a split of your own with nothing in it yet falls back to the usual one
    strengthFocus: focus === 'custom' && !custom.length ? 'rotate' : focus, customSplit: custom.length ? custom : undefined,
    weightGoalKg: weightOn ? weightGoalKg : undefined,
    startDate: existing?.startDate ?? localDate(),
    reminderTime: existing?.reminderTime ?? '08:00',
    checkinTime: existing?.checkinTime ?? '21:00',
  }), [goal, level, maxMinutes, modes, foodTips, mealLog, water, walk, adapt, focus, custom, equipment, experience, stepGoal, weightOn, weightGoalKg, existing, editing]); // eslint-disable-line react-hooks/exhaustive-deps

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
    if (!editing && user) {
      // a new account starts with two weeks of sample history, so the plan starts two weeks back to match
      const started: PlanSettings = { ...draft, goal: autoGoal, startDate: addDays(localDate(), -STARTER_DAYS) };
      const seeded = await seedStarterHistory(user.id, started, profile.weightKg ?? undefined);
      if (seeded) {
        const steps = walkSteps(started, seeded, weekNumber(started, localDate()));
        await savePlan({ ...started, walkMinutes: Math.max(5, walk - 5 * steps) });
        refresh();
        router.replace('/(tabs)');
        return;
      }
    }
    await savePlan({ ...draft, goal: editing ? goal : autoGoal, walkMinutes: Math.max(5, walk - 5 * earned) });
    if (editing && router.canGoBack()) router.back();
    else if (editing) router.replace('/(tabs)/you');
    else router.replace('/(tabs)');
  };

  const pickLevel = (l: Level) => {
    setLevel(l);
    // the starting walk follows the level until it's been set by hand
    if (walk === LEVEL_WALK[level]) setWalk(LEVEL_WALK[l]);
    // setup doesn't ask how long you've lifted: it follows the level, and can be changed in Your plan
    if (!editing) setExperience(LEVEL_EXPERIENCE[l]);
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

  const equipmentPicker = (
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
  );

  const trainingSection = (
    <Section title="Your training" big>
      <T variant="headline" style={{ paddingHorizontal: 2 }}>How long have you lifted?</T>
      {EXPERIENCE.map(e => <Option key={e.value} title={e.title} selected={experience === e.value} onPress={() => setExperience(e.value)} />)}
      <T variant="headline" style={{ paddingHorizontal: 2, marginTop: 14 }}>Equipment</T>
      {equipmentPicker}
    </Section>
  );

  /** A split of your own: tap sessions to add them in order, tap one in the line to take it out. */
  const splitBuilder = focus === 'custom' && (
    <Card>
      {custom.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {custom.map((id, i) => (
            <Press key={i} onPress={() => { haptic.select(); setCustom(cs => cs.filter((_, j) => j !== i)); }} accessibilityRole="button" accessibilityLabel={`Day ${i + 1}: ${partTitle(id)}. Remove`} scaleTo={0.95}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingLeft: 12, paddingRight: 9, borderRadius: 18, backgroundColor: c.text }}>
              <T variant="footnote" weight="semibold" num color={c.bg}>{i + 1} · {partTitle(id)}</T>
              <Ionicons name="close" size={14} color={c.bg} />
            </Press>
          ))}
        </View>
      ) : (
        <T variant="callout" tone="secondary">Add sessions in the order you want them.</T>
      )}
      <Divider />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, opacity: custom.length >= MAX_SPLIT_DAYS ? 0.4 : 1 }}>
        {SPLIT_PARTS.map(part => (
          <Press key={part.id} onPress={() => { if (custom.length >= MAX_SPLIT_DAYS) return; haptic.select(); setCustom(cs => [...cs, part.id]); }} accessibilityRole="button" accessibilityLabel={`Add ${part.title}`} scaleTo={0.95}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingLeft: 9, paddingRight: 13, borderRadius: 18, backgroundColor: c.fill }}>
            <Ionicons name="add" size={15} color={c.text2} />
            <T variant="footnote" weight="semibold" color={c.text2}>{part.title}</T>
          </Press>
        ))}
      </View>
    </Card>
  );
  const splitLine = (
    <T variant="footnote" tone="tertiary" style={{ paddingHorizontal: 2 }}>
      {turns.map(id => buildSession(id, who).title).join(' → ')} · {session.minutes} min · {session.rounds} {equipment === 'none' ? 'rounds' : 'sets'}
    </T>
  );

  /** The workout split: which sessions strength days take turns through. */
  const splitPicker = (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {[...SPLITS.map(sp => ({ value: sp.value as Focus, title: sp.title })), { value: 'custom' as Focus, title: 'Your own' }].map(sp => {
          const on = focus === sp.value;
          return (
            <Press key={sp.value} onPress={() => { haptic.select(); setFocus(sp.value); }} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={sp.title} scaleTo={0.95}
              style={{ height: 36, paddingHorizontal: 13, borderRadius: 18, justifyContent: 'center', backgroundColor: on ? c.text : c.card }}>
              <T variant="footnote" weight="semibold" color={on ? c.bg : c.text2}>{sp.title}</T>
            </Press>
          );
        })}
      </View>
      {splitBuilder}
      {(focus !== 'custom' || custom.length > 0) && splitLine}
    </>
  );

  const offCount = 7 - days.length;
  const setDay = (i: number, key: keyof DayPlan) => { haptic.select(); setModes(ms => ms.map((m, j) => (j === i ? { ...m, [key]: !m[key] } : m))); };
  const weekSection = (
    <Section title="Your week" big={!editing || !!only}
      sub={days.length === 0 ? 'Pick at least one day.' : `${walkDays.length} walks · ${strengthDays.length} strength · ${offCount} off`}>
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
    <Section title={editing ? 'Next 7 days' : 'Your first week'} big={!editing || !!only}>
      <WeekStrip days={preview} />
      {!editing && (
        <Card>
          <Stepper label="Walk length" value={walk} unit="min" min={10} max={MAX_WALK} step={5} onChange={v => { setWalk(v); if (v > maxMinutes) setMaxMinutes(v); }} />
        </Card>
      )}
    </Section>
  );

  // ---------- first-time setup: one question a screen ----------

  const dayChips = (key: keyof DayPlan, label: string) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {SHORT_DAYS.map((d, i) => {
        const on = modes[i][key];
        return (
          <Press key={d} onPress={() => setDay(i, key)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${label} on ${DAY_NAMES[i]}`} scaleTo={0.9}
            style={{ width: 44, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? (key === 'walk' ? c.accent : c.text) : c.card }}>
            <T variant="footnote" weight="semibold" color={on ? (key === 'walk' ? c.onAccent : c.bg) : c.text2}>{d}</T>
          </Press>
        );
      })}
    </View>
  );
  const daysStep = (
    <Section title="Your week" big>
      <T variant="headline" style={{ paddingHorizontal: 2 }}>Walk days</T>
      {dayChips('walk', 'Walk')}
      <T variant="headline" style={{ paddingHorizontal: 2, marginTop: 18 }}>Workout days</T>
      {dayChips('strength', 'Workout')}
      <T variant="footnote" tone="tertiary" style={{ paddingHorizontal: 2 }}>
        {strengthDays.length ? 'The days you’re free to train.' : 'None picked: walks only.'}
      </T>
    </Section>
  );

  const splitStep = (
    <Section title="Your split" big sub={`${strengthDays.length} workout ${strengthDays.length === 1 ? 'day' : 'days'} a week`}>
      {SPLITS.slice(0, 4).map(sp => <Option key={sp.value} title={sp.title} sub={sp.sub} selected={focus === sp.value} onPress={() => setFocus(sp.value)} />)}
      <Option title="Make your own" sub="Pick the sessions and their order" selected={focus === 'custom'} onPress={() => setFocus('custom')} />
      {splitBuilder}
      {(focus !== 'custom' || custom.length > 0) && splitLine}
    </Section>
  );

  const extrasStep = (
    <Section title="Extras" big sub="All on. Turn off what you don’t want.">
      <Card>
        <SwitchRow title="Calories" sub="Log what you eat" value={mealLog} onChange={setMealLog} />
        <Divider />
        <SwitchRow title="Food insights" sub="One small food habit a day" value={foodTips} onChange={setFoodTips} />
        <Divider />
        <SwitchRow title="Water" sub="Count your glasses" value={water} onChange={setWater} />
        <Divider />
        <SwitchRow title="Weekly walk changes" sub="±5 min each Sunday" value={adapt} onChange={setAdapt} />
      </Card>
    </Section>
  );

  // ---------- layout ----------

  // the two strength pages are skipped when no workout days are picked; the counter keeps their places
  const FLOW: { key: string; node: React.ReactNode }[] = [
    { key: 'level', node: levelSection }, { key: 'days', node: daysStep }, { key: 'training', node: trainingSection },
    { key: 'split', node: splitStep }, { key: 'extras', node: extrasStep }, { key: 'preview', node: previewSection },
  ];
  const STEPS = FLOW.filter(f => strengthDays.length > 0 || (f.key !== 'training' && f.key !== 'split'));
  const current = STEPS[Math.min(step, STEPS.length - 1)];
  const place = FLOW.findIndex(f => f.key === current.key);
  const canGoOn = days.length > 0 && !(current.key === 'split' && focus === 'custom' && custom.length === 0);
  // first-time setup carries on from the profile pages, so the counter runs across both
  const offset = editing ? 0 : SETUP_PROFILE_STEPS;
  const total = editing ? STEPS.length : SETUP_ALL_STEPS;
  const back = () => {
    if (editing) { if (router.canGoBack()) router.back(); else router.replace('/(tabs)/you'); return; }
    if (step > 0) setStep(step - 1);
    else router.replace({ pathname: '/onboarding', params: { step: String(SETUP_PROFILE_STEPS - 1) } });
  };

  const dark = c.isDark;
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
              <T variant="footnote" tone="tertiary" num>Step {offset + place + 1} of {total}</T>
              <View style={{ flexDirection: 'row', gap: 5 }}>
                {Array.from({ length: total }, (_, i) => <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= offset + place ? c.accent : c.fill }} />)}
              </View>
            </View>
          )}
        <IconButton icon={dark ? 'sunny' : 'moon'} label={dark ? 'Switch to day mode' : 'Switch to night mode'} onPress={() => { haptic.select(); toggleTheme(); }} size={36} tone="card" />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: editing ? 8 : 20, paddingBottom: 130, gap: 18 }} showsVerticalScrollIndicator={false}>
        {only ? BY_SECTION[only] : current.node}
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
  const { toggleTheme } = useTheme();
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

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 6, flexDirection: 'row' }}>
        <IconButton icon="close" label="Close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/you'))} size={36} tone="card" />
        <View style={{ flex: 1 }} />
        <IconButton icon={c.isDark ? 'sunny' : 'moon'} label={c.isDark ? 'Switch to day mode' : 'Switch to night mode'} onPress={() => { haptic.select(); toggleTheme(); }} size={36} tone="card" />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40, gap: 14 }} showsVerticalScrollIndicator={false}>
        <T variant="large" style={{ paddingHorizontal: 2 }}>Your plan</T>
        <List>
          <Row label="Week" value={`${wDays.length} walks · ${sDays.length} strength`} onPress={() => open('week')} />
          <Row label="Walks" value={`${walkMin} min`} onPress={() => open('walks')} />
          <Row label="Strength" value={sDays.length ? FOCUS_LABEL[s.strengthFocus ?? 'rotate'] : 'None'} onPress={() => open('strength')} />
          <Row label="Training" value={EQUIPMENT.find(e => e.value === (s.equipment ?? 'none'))?.title} onPress={() => open('training')} />
          <Row label="Level" value={LEVELS.find(l => l.v === s.level)?.title} onPress={() => open('level')} />
          <Row label="Targets" value={`${(s.stepGoal ?? DEFAULT_STEP_GOAL).toLocaleString()} steps${s.weightGoalKg != null ? ` · ${us ? `${Math.round(s.weightGoalKg * LB)} lb` : `${Math.round(s.weightGoalKg * 2) / 2} kg`}` : ''}`} onPress={() => open('targets')} />
        </List>
        <T variant="title" style={{ fontSize: 18, paddingHorizontal: 2, marginTop: 8 }}>Next 7 days</T>
        <WeekStrip days={preview} />
      </ScrollView>
    </View>
  );
}

/** Seven days at a glance: what's on each day and how long it takes. */
function WeekStrip({ days }: { days: ReturnType<typeof planDay>[] }) {
  const c = useCoachColors();
  return (
    <View style={{ flexDirection: 'row', gap: 5, backgroundColor: c.card, borderRadius: 18, padding: 10 }}>
      {days.map((p, i) => {
        const main = p.tasks.filter(t => t.kind !== 'habit' && !t.optional);
        const walk = main.some(t => t.kind === 'walk');
        const lift = main.some(t => t.kind === 'strength');
        const mins = main.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
        const off = p.kind !== 'active' || !main.length;
        const day = (parseLocalDate(p.date).getDay() + 6) % 7;
        return (
          <View key={p.date} accessible accessibilityLabel={`${DAY_NAMES[day]}: ${off ? 'off' : `${main.map(t => t.title).join(' and ')}, ${mins} minutes`}`}
            style={{ flex: 1, alignItems: 'center', gap: 6 }}>
            <T variant="footnote" weight="semibold" tone={i === 0 ? 'accent' : 'tertiary'}>{SHORT_DAYS[day]}</T>
            <View style={{ alignSelf: 'stretch', height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: off ? 'transparent' : c.fill }}>
              {off && <View style={{ width: 10, height: 2, borderRadius: 1, backgroundColor: c.fillStrong }} />}
              {walk && <Ionicons name="walk" size={16} color={c.accentInk} />}
              {lift && <Ionicons name="barbell" size={16} color={c.sky} />}
            </View>
            <T variant="footnote" tone="tertiary" num style={{ fontSize: 11, lineHeight: 14 }}>{off ? ' ' : `${mins}m`}</T>
          </View>
        );
      })}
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
