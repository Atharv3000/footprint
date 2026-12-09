import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, ScrollView, Share, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useTheme } from '@/constants/ThemeContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { bestStreak } from '@/constants/coach/milestones';
import { describeDays, LEVELS } from '@/constants/coach/labels';
import { EQUIPMENT, EXPERIENCE } from '@/constants/coach/sessions';
import { baseWalkMinutes, DEFAULT_STEP_GOAL, strengthDays, weekNumber } from '@/constants/coach/plan';
import type { PlanSettings } from '@/constants/coach/store';
import { DEFAULT_REMINDERS, type ReminderSettings } from '@/constants/engagementPlan';
import { loadReminderSettings } from '@/constants/engagementNotifications';
import { getLocationPrivacy, getOrCreateMyUsername, setLocationPrivacy, syncMyProfileToSupabase, type PrivacyStatus } from '@/constants/socialEngine';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { BadgesPreview } from '@/components/coach/BadgesPreview';
import { Avatar, Button, haptic, List, Press, Row, SectionTitle, Segmented, Sheet, T, Toggle, useCoachColors } from '@/components/coach/ui';

type SheetName = 'photo' | 'private' | 'signout' | null;
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const FOCUS_LABEL = { rotate: 'rotating', full: 'full body', upperLower: 'upper / lower', ppl: 'push, pull, legs', upper: 'upper body', lower: 'legs', core: 'core' } as const;

export default function YouScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user, profile, updateProfile, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const { settings, history, streak, today, savePlan } = useCoach();
  const [sheet, setSheet] = useState<SheetName>(null);
  const [username, setUsername] = useState('');
  const [reminders, setReminders] = useState<ReminderSettings>({ ...DEFAULT_REMINDERS });

  useEffect(() => {
    if (!user) return;
    getOrCreateMyUsername(user.id, profile.name).then(setUsername).catch(() => {});
  }, [user, profile.name]);

  // comes back from the notification settings screen with fresh values
  useFocusEffect(React.useCallback(() => {
    if (user) loadReminderSettings(user.id).then(setReminders).catch(() => {});
  }, [user]));

  const [privacy, setPrivacy] = useState<PrivacyStatus>({ isPrivate: false, expiresAt: null, remainingSeconds: 0 });
  useFocusEffect(React.useCallback(() => {
    if (user) getLocationPrivacy(user.id).then(setPrivacy).catch(() => {});
  }, [user]));
  const changePrivacy = async (on: boolean, hours?: number | null) => {
    if (!user) return;
    haptic.select();
    const next = await setLocationPrivacy(user.id, on, hours);
    setPrivacy(next);
    setSheet(null);
    syncMyProfileToSupabase(user.id, { location_private: on }).catch(() => {});
  };

  const best = useMemo(() => (settings ? bestStreak(settings, history, today) : 0), [settings, history, today]);
  const totalWalks = history.walks.length;
  const levelTitle = LEVELS.find(l => l.v === settings?.level)?.title;
  const trainingTitle = settings
    ? `${EXPERIENCE.find(e => e.value === (settings.experience ?? 'new'))?.title} · ${EQUIPMENT.find(e => e.value === (settings.equipment ?? 'none'))?.title}`
    : '';
  const update = (patch: Partial<PlanSettings>) => { if (settings) savePlan({ ...settings, ...patch }); };
  const us = profile.unitSystem === 'us_customary';
  const editPlan = () => router.push('/plan-setup');
  const editPart = (section: string) => () => router.push({ pathname: '/plan-setup', params: { section } });
  const sDays = settings ? strengthDays(settings, weekNumber(settings, today)) : [];

  const [photoError, setPhotoError] = useState('');
  const pickPhoto = async (camera: boolean) => {
    setPhotoError('');
    try {
      if (Platform.OS !== 'web') {
        const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) { setPhotoError(camera ? 'Camera access is off for Footprint.' : 'Photo access is off for Footprint.'); return; }
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.5, base64: Platform.OS === 'web' };
      const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const asset = res.canceled ? null : res.assets?.[0];
      if (!asset) return;
      // a browser blob: URL dies with the tab, so keep the image itself on web
      const uri = Platform.OS === 'web' && asset.base64 ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}` : asset.uri;
      await updateProfile({ avatarUrl: uri });
      haptic.success();
      setSheet(null);
    } catch {
      setPhotoError('Couldn’t open your photos.');
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 16, paddingHorizontal: 16, paddingBottom: 140, gap: 12 }} showsVerticalScrollIndicator={false}>
        <View style={{ backgroundColor: c.card, borderRadius: 24, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 }}>
            <View>
              <Press onPress={() => setSheet('photo')} accessibilityRole="button" accessibilityLabel="Change profile photo" scaleTo={0.96}>
                <Avatar name={profile.name || 'You'} uri={profile.avatarUrl} size={64} />
              </Press>
              <Press onPress={() => setSheet('photo')} accessibilityRole="button" accessibilityLabel="Edit photo"
                style={{ position: 'absolute', right: -3, bottom: -3, width: 26, height: 26, borderRadius: 13, backgroundColor: c.accent, borderWidth: 3, borderColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="camera" size={12} color={c.onAccent} />
              </Press>
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <T variant="title" numberOfLines={1}>{profile.name || 'You'}</T>
              {!!username && <T variant="callout" tone="secondary" numberOfLines={1}>@{username}</T>}
            </View>
          </View>
          <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: c.separator, paddingVertical: 12 }}>
            {[
              { label: 'Days in a row', value: streak, icon: 'flame' as const, fg: c.amber },
              { label: 'Best streak', value: best, icon: 'trophy' as const, fg: c.violet },
              { label: totalWalks === 1 ? 'Walk' : 'Walks', value: totalWalks, icon: 'walk' as const, fg: c.accentInk },
            ].map((s, i) => (
              <View key={s.label} accessibilityLabel={`${s.label}: ${s.value}`}
                style={{ flex: 1, alignItems: 'center', gap: 2, borderLeftWidth: i ? 1 : 0, borderLeftColor: c.separator }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name={s.icon} size={17} color={s.fg} />
                  <T variant="title" num>{s.value}</T>
                </View>
                <T variant="footnote" tone="secondary" numberOfLines={1}>{s.label}</T>
              </View>
            ))}
          </View>
        </View>

        <BadgesPreview />

        {settings && (
          <>
            <SectionTitle title="Your plan" action="Edit" onAction={editPlan} />
            <List>
              <Row label="Level" value={levelTitle} onPress={editPart('level')} />
              <Row label="Training" value={trainingTitle} onPress={editPart('training')} />
              <Row label="Days" value={`${describeDays(settings.days)}`} onPress={editPart('week')} />
              <Row label="Walks" value={`${baseWalkMinutes(settings, history, weekNumber(settings, today))} min${settings.adapt === false ? ', fixed' : ', adjusts weekly'}`} onPress={editPart('walks')} />
              <Row label="Strength" value={sDays.length ? `${sDays.map(d => SHORT_DAYS[d]).join(', ')}, ${FOCUS_LABEL[settings.strengthFocus ?? 'rotate']}` : 'None'} onPress={editPart('strength')} />
              <Row label="Daily steps" value={(settings.stepGoal ?? DEFAULT_STEP_GOAL).toLocaleString()} onPress={editPart('targets')} />
              {settings.weightGoalKg != null && (
                <Row label="Weight goal" value={us ? `${Math.round(settings.weightGoalKg * 2.20462)} lb` : `${Math.round(settings.weightGoalKg * 2) / 2} kg`} onPress={editPart('targets')} />
              )}
              <Row label="Food habits" right={<Toggle value={settings.foodTips} onChange={v => update({ foodTips: v, mealLog: settings.mealLog ?? settings.foodTips, water: settings.water ?? settings.foodTips })} label="Food habits" />} />
              <Row label="Meal and calorie logging" right={<Toggle value={settings.mealLog ?? settings.foodTips} onChange={v => update({ mealLog: v })} label="Meal and calorie logging" />} />
              <Row label="Water" right={<Toggle value={settings.water ?? settings.foodTips} onChange={v => update({ water: v })} label="Water" />} />
            </List>
          </>
        )}

        <SectionTitle title="Settings" />
        <List>
          <Row label="Notifications" icon="notifications" value={reminders.enabled ? 'On' : 'Off'} onPress={() => router.push('/notification-settings')}
            right={reminders.enabled ? undefined : <View accessibilityLabel="Notifications are off" style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.danger }} />} />
          <Row label="Private mode" icon="eye-off" value={privacy.isPrivate ? privateLeft(privacy) : undefined}
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {privacy.isPrivate && <View accessibilityLabel="Private mode is on" style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.danger }} />}
                <Toggle value={privacy.isPrivate} onChange={v => (v ? setSheet('private') : changePrivacy(false))} label="Private mode" />
              </View>
            } />
          <Row label="Dark mode" icon="moon" right={<Toggle value={theme === 'dark'} onChange={v => setTheme(v ? 'dark' : 'light')} label="Dark mode" />} />
          <Row label="Units" icon="swap-horizontal" right={
            <View style={{ width: 150 }}>
              <Segmented value={profile.unitSystem} onChange={v => updateProfile({ unitSystem: v })}
                options={[{ value: 'metric', label: 'Metric' }, { value: 'us_customary', label: 'US' }]} />
            </View>
          } />
          <Row label="Apple Health" icon="heart" value={Platform.OS === 'ios' ? 'Not connected' : 'iPhone only'} />
        </List>

        <List>
          <Row label="Invite a friend" icon="person-add" onPress={() => {
            Share.share({ message: username ? `Join me on Footprint. My username is @${username}.` : 'Join me on Footprint.' }).catch(() => {});
          }} />
          <Row label="Send feedback" icon="chatbubble" onPress={() => { Linking.openURL('mailto:?subject=Footprint%20feedback').catch(() => {}); }} />
        </List>

        <List>
          <Row label="Sign out" icon="log-out" tone="danger" chevron={false} onPress={() => setSheet('signout')} />
        </List>
      </ScrollView>

      <Sheet visible={sheet === 'photo'} onClose={() => setSheet(null)} title="Profile photo">
        <View style={{ gap: 8 }}>
          {Platform.OS !== 'web' && <PickRow title="Take a photo" icon="camera" selected={false} onPress={() => pickPhoto(true)} />}
          <PickRow title="Choose from library" icon="images" selected={false} onPress={() => pickPhoto(false)} />
          {!!profile.avatarUrl && (
            <PickRow title="Remove photo" icon="trash" selected={false} onPress={() => { updateProfile({ avatarUrl: undefined }); setSheet(null); }} />
          )}
          {!!photoError && <T variant="footnote" tone="danger">{photoError}</T>}
        </View>
      </Sheet>

      <Sheet visible={sheet === 'private'} onClose={() => setSheet(null)} title="Private mode">
        <T variant="callout" tone="secondary" style={{ marginBottom: 12 }}>
          Friends stop seeing where you are and the route of a walk in progress. Your steps, streak and plan progress still show.
        </T>
        <View style={{ gap: 8 }}>
          {[{ label: 'For 1 hour', h: 1 }, { label: 'For 4 hours', h: 4 }, { label: 'For 24 hours', h: 24 }, { label: 'Until I turn it off', h: null }].map(o => (
            <PickRow key={o.label} title={o.label} icon={o.h ? 'time-outline' : 'infinite'} selected={false} onPress={() => changePrivacy(true, o.h)} />
          ))}
        </View>
      </Sheet>

      <Sheet visible={sheet === 'signout'} onClose={() => setSheet(null)} title="Sign out?">
        <T variant="body" tone="secondary">Your plan and history stay on this phone and come back when you sign in again.</T>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
          <Button label="Cancel" kind="secondary" onPress={() => setSheet(null)} style={{ flex: 1 }} />
          <Button label="Sign out" onPress={async () => { setSheet(null); await signOut(); router.replace('/'); }} style={{ flex: 1, backgroundColor: c.danger }} />
        </View>
      </Sheet>
    </View>
  );
}

function PickRow({ title, sub, icon, selected, onPress }: { title: string; sub?: string; icon?: keyof typeof Ionicons.glyphMap; selected: boolean; onPress: () => void }) {
  const c = useCoachColors();
  return (
    <Press onPress={() => { haptic.select(); onPress(); }} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={title}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 56, borderRadius: 16, backgroundColor: c.fill, borderWidth: 1.5, borderColor: selected ? c.text : 'transparent' }}>
      {icon && <Ionicons name={icon} size={20} color={selected ? c.text : c.text2} />}
      <View style={{ flex: 1 }}>
        <T variant="headline">{title}</T>
        {sub && <T variant="footnote" tone="secondary">{sub}</T>}
      </View>
      {selected && <Ionicons name="checkmark" size={22} color={c.accentInk} />}
    </Press>
  );
}

function privateLeft(p: PrivacyStatus): string {
  if (!p.expiresAt) return 'On';
  const min = Math.max(1, Math.ceil((p.expiresAt - Date.now()) / 60000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60 ? `${min % 60} min ` : ''}left` : `${min} min left`;
}
