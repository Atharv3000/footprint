import React, { useEffect, useState } from 'react';
import { DeviceEventEmitter, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/constants/AuthContext';
import { getOrCreateMyUsername, setMyUsername, syncMyProfileToSupabase } from '@/constants/socialEngine';
import { recordWeightLog } from '@/constants/workoutStorage';
import { WEIGHT_CHANGED } from '@/components/coach/metrics';
import { DetailPage } from '@/components/coach/DetailPage';
import { Button, Segmented, T, useCoachColors } from '@/components/coach/ui';

export default function EditProfile() {
  const { user, profile, updateProfile } = useAuth(); const c = useCoachColors();
  const us = profile.unitSystem === 'us_customary';
  const [name, setName] = useState(profile.name); const [username, setUsername] = useState(''); const [originalUsername, setOriginalUsername] = useState('');
  const [age, setAge] = useState(String(profile.age || ''));
  const [height, setHeight] = useState(String(profile.heightCm ? Math.round(profile.heightCm / (us ? 2.54 : 1) * 10) / 10 : ''));
  const [weight, setWeight] = useState(String(profile.weightKg ? Math.round(profile.weightKg * (us ? 2.20462 : 1) * 10) / 10 : ''));
  const [gender, setGender] = useState(profile.gender); const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  useEffect(() => { if (user) getOrCreateMyUsername(user.id, profile.name).then(u => { setUsername(u); setOriginalUsername(u); }).catch(() => setError('Could not load your username.')); }, [user]);
  const field = (label: string, value: string, set: (v: string) => void, numeric = false) => <View style={{ gap: 6 }}>
    <T variant="callout" tone="secondary">{label}</T>
    <TextInput accessibilityLabel={label} value={value} onChangeText={set} keyboardType={numeric ? 'decimal-pad' : 'default'} autoCapitalize="none" style={{ height: 50, borderRadius: 14, paddingHorizontal: 14, backgroundColor: c.card, color: c.text, fontSize: 16 }} />
  </View>;
  return <DetailPage title="Edit profile">
    {field('Name', name, setName)}{field('Username', username, setUsername)}{field('Age', age, setAge, true)}
    {field(us ? 'Height (inches)' : 'Height (cm)', height, setHeight, true)}{field(us ? 'Weight (lb)' : 'Weight (kg)', weight, setWeight, true)}
    <T variant="callout" tone="secondary">Sex used for estimates</T>
    <Segmented options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }, { value: 'na', label: 'Prefer not to say' }]} value={gender} onChange={setGender} />
    {!!error && <T variant="callout" tone="danger">{error}</T>}
    <Button label={saving ? 'Saving…' : 'Save changes'} disabled={saving || !user || !originalUsername} onPress={async () => {
      if (!user) return;
      const a = Number(age), cm = Number(height) * (us ? 2.54 : 1), kg = Number(weight) / (us ? 2.20462 : 1);
      const handle = username.trim().replace(/^@/, '').toLowerCase();
      if (!name.trim() || name.trim().length > 60 || !/^[a-z0-9_]{3,20}$/.test(handle) || !Number.isInteger(a) || a < 13 || a > 120 || !Number.isFinite(cm) || cm < 80 || cm > 260 || !Number.isFinite(kg) || kg < 20 || kg > 500) {
        setError('Check your name, username, age, height and weight.'); return;
      }
      setSaving(true); setError('');
      try {
        if (handle !== originalUsername) { await setMyUsername(user.id, handle); setOriginalUsername(handle); }
        const inches = Math.round(cm / 2.54);
        await updateProfile({ name: name.trim(), age: a, heightCm: cm, heightFeet: Math.floor(inches / 12), heightInches: inches % 12, weightKg: kg, gender });
        if (Math.abs(kg - profile.weightKg) > 0.05) { await recordWeightLog(user.id, kg); DeviceEventEmitter.emit(WEIGHT_CHANGED); }
        await syncMyProfileToSupabase(user.id, { displayName: name.trim() });
        router.back();
      } catch (e: any) { setError(e?.message ?? 'Could not save your profile.'); } finally { setSaving(false); }
    }} />
  </DetailPage>;
}
