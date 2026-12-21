import React, { useEffect, useMemo, useState } from 'react';
import { DeviceEventEmitter, Linking, Platform, ScrollView, Share, View } from 'react-native';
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
import { DEFAULT_NUTRITION_TARGETS, loadNutritionTargets, MEAL_LOGS_CHANGED, saveNutritionTargets, type NutritionTargets } from '@/constants/nutritionStorage';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { REPLAY_COACH_TOUR } from '@/components/coach/CoachTour';
import { BadgesPreview } from '@/components/coach/BadgesPreview';
import { Avatar, Button, haptic, List, Press, Row, SectionTitle, Segmented, Sheet, Stepper, T, Toggle, useCoachColors } from '@/components/coach/ui';

type SheetName = 'photo' | 'private' | 'signout' | 'macros' | 'water' | null;
const MACRO_PRESETS: { label: string; p: number; c: number; f: number }[] = [
  { label: 'Balanced', p: 30, c: 40, f: 30 }, { label: 'High protein', p: 40, c: 35, f: 25 }, { label: 'Low carb', p: 35, c: 20, f: 45 }, { label: 'Endurance', p: 20, c: 55, f: 25 },
];
const five = (n: number) => Math.round(n / 5) * 5;
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const FOCUS_LABEL = { rotate: 'rotating', full: 'full body', upperLower: 'upper / lower', ppl: 'push, pull, legs', upper: 'upper body', lower: 'legs', core: 'core', custom: 'your own' } as const;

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

  // calories and the macro split behind them
  const [targets, setTargets] = useState<NutritionTargets>(DEFAULT_NUTRITION_TARGETS);
  useFocusEffect(React.useCallback(() => { loadNutritionTargets().then(setTargets).catch(() => {}); }, [user]));
  const pctOf = (t: NutritionTargets) => {
    const p = five((t.proteinGrams * 4 / Math.max(1, t.dailyCalories)) * 100);
    const cb = five((t.carbsGrams * 4 / Math.max(1, t.dailyCalories)) * 100);
    return { p, c: cb, f: Math.max(0, 100 - p - cb) };
  };
  const [kcal, setKcal] = useState(targets.dailyCalories);
  const [mix, setMix] = useState(pctOf(targets));
  const [glasses, setGlasses] = useState(8);
  const openMacros = () => { setKcal(targets.dailyCalories); setMix(pctOf(targets)); setSheet('macros'); };
  const saveMacros = async () => {
    const next = { ...targets, dailyCalories: kcal, proteinGrams: Math.round((kcal * mix.p) / 100 / 4), carbsGrams: Math.round((kcal * mix.c) / 100 / 4), fatGrams: Math.round((kcal * mix.f) / 100 / 9) };
    setTargets(next);
    await saveNutritionTargets(next);
    DeviceEventEmitter.emit(MEAL_LOGS_CHANGED);
    haptic.success();
    setSheet(null);
  };

  const best = useMemo(() => (settings ? bestStreak(settings, history, today) : 0), [settings, history, today]);
  const totalWalks = history.walks.length;
  const totalMeters = history.walks.reduce((t, w) => t + (w.distanceMeters || 0), 0);
  const levelTitle = LEVELS.find(l => l.v === settings?.level)?.title;
  const trainingTitle = settings
    ? `${EXPERIENCE.find(e => e.value === (settings.experience ?? 'new'))?.title} · ${EQUIPMENT.find(e => e.value === (settings.equipment ?? 'none'))?.title}`
    : '';
  const update = (patch: Partial<PlanSettings>) => { if (settings) savePlan({ ...settings, ...patch }); };
  const us = profile.unitSystem === 'us_customary';
  const editPlan = () => router.push('/plan-setup');
  const editPart = (section: string) => () => router.push({ pathname: '/plan-setup', params: { section } });
  const sDays = settings ? strengthDays(settings, weekNumber(settings, today)) : [];

  const caloriesOn = settings ? settings.mealLog ?? settings.foodTips : false;
  const waterOn = settings ? settings.water ?? settings.foodTips : false;
  const strengthOn = settings ? (settings.strengthDays ? settings.strengthDays.length > 0 : true) : false;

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
          <View style={{ alignItems: 'center', gap: 4, paddingTop: 22, paddingBottom: 18, paddingHorizontal: 16 }}>
            <View style={{ marginBottom: 8 }}>
              <Press onPress={() => setSheet('photo')} accessibilityRole="button" accessibilityLabel="Change profile photo" scaleTo={0.96}>
                <Avatar name={profile.name || 'You'} uri={profile.avatarUrl} size={92} />
              </Press>
              <Press onPress={() => setSheet('photo')} accessibilityRole="button" accessibilityLabel="Edit photo"
                style={{ position: 'absolute', right: -2, bottom: -2, width: 30, height: 30, borderRadius: 15, backgroundColor: c.accent, borderWidth: 3, borderColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="camera" size={13} color={c.onAccent} />
              </Press>
            </View>
            <T variant="title" numberOfLines={1} style={{ fontSize: 24, lineHeight: 30 }}>{profile.name || 'You'}</T>
            {!!username && <T variant="callout" tone="secondary" numberOfLines={1}>@{username}</T>}
            {settings && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 8 }}>
                {[levelTitle, `Week ${weekNumber(settings, today)}`, `${us ? (totalMeters / 1609.34).toFixed(1) : (totalMeters / 1000).toFixed(1)} ${us ? 'mi' : 'km'} walked`].filter(Boolean).map(x => (
                  <View key={x} style={{ height: 28, paddingHorizontal: 11, borderRadius: 14, backgroundColor: c.fill, justifyContent: 'center' }}>
                    <T variant="footnote" weight="semibold" num>{x}</T>
                  </View>
                ))}
              </View>
            )}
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
              <Row label="Days" value={`${describeDays(settings.days)}`} onPress={editPart('week')} />
              <Row label="Walks" value={`${baseWalkMinutes(settings, history, weekNumber(settings, today))} min${settings.adapt === false ? ', fixed' : ', adjusts weekly'}`} onPress={editPart('walks')} />
              <Row label="Daily steps" value={(settings.stepGoal ?? DEFAULT_STEP_GOAL).toLocaleString()} onPress={editPart('targets')} />
              {settings.weightGoalKg != null && (
                <Row label="Weight goal" value={us ? `${Math.round(settings.weightGoalKg * 2.20462)} lb` : `${Math.round(settings.weightGoalKg * 2) / 2} kg`} onPress={editPart('targets')} />
              )}
            </List>

            <SectionTitle title="Tracking" />
            <List>
              <Row label="Calories" icon="flame" right={<Toggle value={caloriesOn} onChange={v => update({ mealLog: v })} label="Calories" />} />
              {caloriesOn && <Row label="Daily calories" value={`${targets.dailyCalories.toLocaleString()} kcal`} onPress={openMacros} />}
              {caloriesOn && <Row label="Macros" value={`P ${targets.proteinGrams} · C ${targets.carbsGrams} · F ${targets.fatGrams} g`} onPress={openMacros} />}
            </List>
            <List>
              <Row label="Water" icon="water" right={<Toggle value={waterOn} onChange={v => update({ water: v })} label="Water" />} />
              {waterOn && <Row label="Daily goal" value={`${settings.waterGoal ?? 8} glasses`} onPress={() => { setGlasses(settings.waterGoal ?? 8); setSheet('water'); }} />}
            </List>
            <List>
              <Row label="Strength" icon="barbell" right={<Toggle value={strengthOn} onChange={v => update({ strengthDays: v ? undefined : [] })} label="Strength" />} />
              {strengthOn && <Row label="Split" value={FOCUS_LABEL[settings.strengthFocus ?? 'rotate']} onPress={editPart('strength')} />}
              {strengthOn && <Row label="Days" value={sDays.length ? sDays.map(d => SHORT_DAYS[d]).join(', ') : 'Picked for you'} onPress={editPart('strength')} />}
              {strengthOn && <Row label="Training" value={trainingTitle} onPress={editPart('training')} />}
            </List>
            <List>
              <Row label="Food insights" icon="leaf" right={<Toggle value={settings.foodTips} onChange={v => update({ foodTips: v, mealLog: caloriesOn, water: waterOn })} label="Food insights" />} />
            </List>
          </>
        )}

        <SectionTitle title="Settings" />
        <List>
          <Row label="Edit profile" icon="create-outline" onPress={() => router.push('/edit-profile' as any)} />
          <Row label="More tools" icon="grid-outline" onPress={() => router.push('/tools' as any)} />
          <Row label="App guide" icon="help-circle-outline" onPress={() => DeviceEventEmitter.emit(REPLAY_COACH_TOUR)} />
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

      <Sheet visible={sheet === 'macros'} onClose={() => setSheet(null)} title="Calories and macros">
        <View style={{ gap: 10 }}>
          <Stepper label="Daily calories" value={kcal} unit="kcal" min={1200} max={4500} step={50} onChange={setKcal} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {MACRO_PRESETS.map(x => {
              const on = mix.p === x.p && mix.c === x.c && mix.f === x.f;
              return (
                <Press key={x.label} onPress={() => { haptic.select(); setMix({ p: x.p, c: x.c, f: x.f }); }} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={x.label}
                  style={{ height: 36, paddingHorizontal: 13, borderRadius: 18, justifyContent: 'center', backgroundColor: on ? c.text : c.fill }}>
                  <T variant="footnote" weight="semibold" color={on ? c.bg : c.text2}>{x.label}</T>
                </Press>
              );
            })}
          </View>
          <Stepper label="Protein" sub={`${Math.round((kcal * mix.p) / 400)} g`} value={mix.p} unit="%" min={10} max={60} step={5} onChange={v => setMix(x => ({ ...x, p: v }))} />
          <Stepper label="Carbs" sub={`${Math.round((kcal * mix.c) / 400)} g`} value={mix.c} unit="%" min={5} max={70} step={5} onChange={v => setMix(x => ({ ...x, c: v }))} />
          <Stepper label="Fat" sub={`${Math.round((kcal * mix.f) / 900)} g`} value={mix.f} unit="%" min={10} max={60} step={5} onChange={v => setMix(x => ({ ...x, f: v }))} />
          <T variant="footnote" tone={mix.p + mix.c + mix.f === 100 ? 'secondary' : 'danger'} num style={{ textAlign: 'center' }}>
            {mix.p + mix.c + mix.f === 100 ? 'Adds up to 100%' : `Adds up to ${mix.p + mix.c + mix.f}%, it needs to be 100%`}
          </T>
          <Button label="Save" disabled={mix.p + mix.c + mix.f !== 100} onPress={saveMacros} />
        </View>
      </Sheet>

      <Sheet visible={sheet === 'water'} onClose={() => setSheet(null)} title="Water">
        <View style={{ gap: 12 }}>
          <Stepper label="Daily goal" value={glasses} unit="glasses" min={4} max={16} step={1} onChange={setGlasses} />
          <Button label="Save" onPress={() => { update({ waterGoal: glasses }); haptic.success(); setSheet(null); }} />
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
