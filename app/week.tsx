import React, { useMemo } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useCoach } from '@/constants/coach/CoachContext';
import { baseWalkMinutes, weekStates, type DayPlan } from '@/constants/coach/plan';
import { parseLocalDate } from '@/constants/coach/store';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { taskTint } from '@/components/coach/TaskRow';
import { IconButton, T, useCoachColors } from '@/components/coach/ui';

const SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function dayLine(p: DayPlan) {
  if (p.kind === 'rest') {
    const stretch = p.tasks.find(t => t.kind === 'stretch');
    return stretch?.done ? 'Stretched' : 'Gentle stretch, if you like';
  }
  return p.tasks.filter(t => t.kind !== 'habit').map(t => t.title).join(' · ');
}

export default function WeekScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { settings, history, today } = useCoach();

  const data = useMemo(() => {
    if (!settings) return null;
    const days = weekStates(settings, history, today, today);
    const plans = days.map(d => d.plan);
    const active = plans.filter(p => p.kind === 'active');
    const strength = active.filter(p => p.tasks.some(t => t.kind === 'strength')).length;
    const week = plans.find(p => p.kind !== 'before')?.week ?? 1;
    const walk = baseWalkMinutes(settings, history, week);
    const prev = week > 1 ? baseWalkMinutes(settings, history, week - 1) : walk;
    const strengthText = strength === 0 ? 'no strength yet' : strength === 1 ? 'one short strength day' : `${strength} short strength days`;
    const headline = `${walk} minute walks, ${strengthText}`;
    const change = week === 1
      ? 'Your first week. It adjusts from Sunday based on how it goes.'
      : walk > prev ? `Walks are ${walk - prev} minutes longer than last week.` : walk < prev ? 'Walks are a little shorter this week to help you get going again.' : 'Same walk length as last week.';
    return { days, week, headline, change, kept: active.filter(p => p.kept && p.date <= today).length, total: active.length };
  }, [settings, history, today]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 40, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <IconButton icon="chevron-back" label="Back" onPress={back} />
          <IconButton icon="options" label="Change plan" onPress={() => router.push('/plan-setup')} />
        </View>
        <T variant="large" style={{ paddingHorizontal: 4, marginBottom: 4 }}>This week</T>
        {data && (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.card, borderRadius: 22, padding: 16, marginBottom: 6 }}>
              <View style={{ flex: 1, gap: 3 }}>
                <T variant="footnote" tone="secondary" weight="semibold">Week {data.week} of your plan</T>
                <T variant="headline">{data.headline}</T>
                <T variant="callout" tone="secondary">{data.change}</T>
              </View>
              <View style={{ paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: c.fill, justifyContent: 'center' }}>
                <T variant="callout" weight="bold" tone="accent" num>{data.kept}/{data.total}</T>
              </View>
            </View>

            {data.days.map(({ date, state, plan }) => {
              const d = parseLocalDate(date);
              const isToday = date === today;
              const done = state === 'done';
              const rest = plan.kind === 'rest';
              const label = isToday ? 'Today' : done ? 'Done' : rest ? 'Rest day' : state === 'missed' ? 'Missed' : state === 'partial' ? 'Partly done' : plan.kind === 'before' ? 'Before your plan' : 'Planned';
              const kinds = [...new Set(plan.tasks.filter(t => t.kind !== 'habit' && !t.optional).map(t => t.kind))];
              return (
                <View key={date} style={{
                  flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 20,
                  backgroundColor: rest || plan.kind === 'before' ? 'transparent' : c.card,
                  borderWidth: rest || plan.kind === 'before' ? 1.5 : 2,
                  borderStyle: rest || plan.kind === 'before' ? 'dashed' : 'solid',
                  borderColor: isToday ? c.accent : rest || plan.kind === 'before' ? c.fillStrong : 'transparent',
                  opacity: done && !isToday ? 0.7 : 1,
                }}>
                  <View style={{ width: 44, alignItems: 'center' }}>
                    <T variant="footnote" tone={isToday ? 'accent' : 'secondary'} weight="semibold">{SHORT[(d.getDay() + 6) % 7]}</T>
                    <T variant="title" num tone={isToday ? 'accent' : 'primary'}>{d.getDate()}</T>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <T variant="headline">{label}</T>
                    <T variant="footnote" tone="secondary" numberOfLines={2}>{plan.kind === 'before' ? 'Your plan started later' : dayLine(plan)}</T>
                  </View>
                  {done ? <Ionicons name="checkmark-circle" size={24} color={c.accentInk} />
                    : rest ? <Ionicons name="moon" size={20} color={c.sky} />
                      : (
                        <View style={{ flexDirection: 'row', gap: 4 }}>
                          {kinds.map(k => { const tint = taskTint(k, c); return <View key={k} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tint.fg }} />; })}
                        </View>
                      )}
                </View>
              );
            })}
            <T variant="footnote" tone="secondary" style={{ textAlign: 'center', marginTop: 8, paddingHorizontal: 20 }}>
              Next week’s plan is set on Sunday night, based on how this one went.
            </T>
          </>
        )}
      </ScrollView>
    </View>
  );
}
