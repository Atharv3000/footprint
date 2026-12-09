import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { DEFAULT_REMINDERS, type ReminderSettings } from '@/constants/engagementPlan';
import { loadReminderSettings, refreshReminderPlan, requestReminderPermission, saveReminderSettings } from '@/constants/engagementNotifications';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { IconButton, List, Row, Segmented, T, Toggle, useCoachColors } from '@/components/coach/ui';

export default function NotificationSettings() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user } = useAuth();
  const { settings } = useCoach();
  const [r, setR] = useState<ReminderSettings>({ ...DEFAULT_REMINDERS });
  const [error, setError] = useState('');

  useEffect(() => { if (user) loadReminderSettings(user.id).then(setR).catch(() => {}); }, [user]);

  const change = async (patch: Partial<ReminderSettings>) => {
    if (!user) return;
    setError('');
    if (patch.enabled) {
      const granted = await requestReminderPermission().catch(() => false);
      if (!granted) {
        setError(Platform.OS === 'web'
          ? 'Notifications only work in the phone app, not in a browser.'
          : 'Notifications are turned off for Footprint in your phone’s Settings. Turn them on there first.');
        return;
      }
    }
    // a nudge after a few days away is always on; nights stay quiet and there are at most 2 a day
    const next = { ...r, ...patch, comeback: true };
    setR(next);
    await saveReminderSettings(user.id, next).catch(() => {});
    refreshReminderPlan().catch(() => {});
  };

  const paused = r.pausedUntil > Date.now();
  const mealsOn = settings ? settings.mealLog ?? settings.foodTips : true;
  const on = r.enabled;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16 }}>
        <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} size={38} tone="card" />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40, gap: 12 }} showsVerticalScrollIndicator={false}>
        <T variant="large" style={{ paddingHorizontal: 4 }}>Notifications</T>

        <List>
          <Row label="Allow notifications" right={<Toggle value={on} onChange={v => change({ enabled: v })} label="Allow notifications" />} />
        </List>
        {!!error && <T variant="footnote" tone="danger" style={{ paddingHorizontal: 4, marginTop: -4 }}>{error}</T>}

        <View style={{ opacity: on ? 1 : 0.45, gap: 12 }} pointerEvents={on ? 'auto' : 'none'}>
          <Label text="What to send" />
          <List>
            <Line title="Today’s plan" sub="Around 6 pm on days nothing’s been done yet." value={r.workout} onChange={v => change({ workout: v })} />
            {mealsOn && <Line title="Meals" sub="When no meal has been logged for about 4 hours." value={r.meal} onChange={v => change({ meal: v })} />}
            <Line title="Keeping your streak" sub="At 8 pm, if nothing is done yet today." value={r.streak} onChange={v => change({ streak: v })} />
          </List>

          <View style={{ backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 8 }}>
            <T variant="headline">Style</T>
            <Segmented value={r.tone} onChange={v => change({ tone: v })}
              options={[{ value: 'gentle', label: 'Plain' }, { value: 'playful', label: 'Playful' }]} />
          </View>

          <List>
            <Line title="Pause for 24 hours" sub={paused ? `Paused until ${new Date(r.pausedUntil).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.` : 'Nothing is sent until this time tomorrow.'}
              value={paused} onChange={v => change({ pausedUntil: v ? Date.now() + 86400000 : 0 })} />
          </List>
        </View>
      </ScrollView>
    </View>
  );
}

function Label({ text }: { text: string }) {
  return <T variant="footnote" tone="secondary" weight="semibold" style={{ paddingHorizontal: 4, marginTop: 6 }}>{text}</T>;
}

function Line({ title, sub, value, onChange }: { title: string; sub: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T variant="body">{title}</T>
        <T variant="footnote" tone="secondary">{sub}</T>
      </View>
      <Toggle value={value} onChange={onChange} label={title} />
    </View>
  );
}
