import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AIDescribeFoodModal } from '@/components/AIDescribeFoodModal';
import { isEnabled } from '@/constants/coach/flags';
import { getTodayDateKey, loadMealLogs, saveMealLog, type MealLog, type MealType } from '@/constants/nutritionStorage';
import { ScanSheet, type ScanKind } from './ScanSheet';
import { Button, haptic, Press, Segmented, Sheet, T, useCoachColors } from './ui';

/**
 * The meal to log next: the first of breakfast, lunch and dinner not logged today, skipping any
 * whose time has clearly passed (breakfast after 3 pm, lunch after 9 pm). Otherwise a snack.
 */
export function nextMealType(todays: Pick<MealLog, 'mealType'>[], hour = new Date().getHours()): MealType {
  if (hour < 4) return 'snack';
  const had = new Set(todays.map(m => m.mealType));
  if (!had.has('breakfast') && hour < 15) return 'breakfast';
  if (!had.has('lunch') && hour < 21) return 'lunch';
  if (!had.has('dinner')) return 'dinner';
  return 'snack';
}

export const MEAL_NAMES: Record<MealType, string> = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', snack: 'a snack' };

/**
 * Log a meal in as few taps as possible: repeat a recent meal with one tap, describe it, take a
 * photo, or read a receipt or a nutrition label. No calorie targets on screen; the numbers are kept for anyone who wants them later.
 */
export function MealSheet({ visible, onClose, onLogged, start }: { visible: boolean; onClose: () => void; onLogged?: (meal: MealLog) => void; /** Open straight into a scanner. */ start?: ScanKind }) {
  const c = useCoachColors();
  const [mealType, setMealType] = useState<MealType>(nextMealType([]));
  const [all, setAll] = useState<MealLog[]>([]);
  const [mode, setMode] = useState<'none' | 'describe' | ScanKind>('none');
  const [justLogged, setJustLogged] = useState<string | null>(null);
  // a phone can't open one full-screen layer while another is still closing, so the next screen waits for the sheet to go
  const [shown, setShown] = useState<typeof mode>('none');
  useEffect(() => {
    if (mode === 'none' || !visible) { setShown('none'); return; }
    const t = setTimeout(() => setShown(mode), Platform.OS === 'web' ? 0 : 320);
    return () => clearTimeout(t);
  }, [mode, visible]);

  useEffect(() => {
    if (!visible) return;
    setJustLogged(null);
    setMode(start ?? 'none');
    loadMealLogs().then(ms => {
      setAll(ms);
      setMealType(nextMealType(ms.filter(m => m.dateKey === getTodayDateKey() && !m.id.startsWith('demo_'))));
    }).catch(() => setAll([]));
  }, [visible, start]);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: MealLog[] = [];
    for (const m of [...all].sort((a, b) => b.timestamp - a.timestamp)) {
      const key = m.title.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(m);
      if (out.length === 4) break;
    }
    return out;
  }, [all]);

  const repeat = async (m: MealLog) => {
    const copy: MealLog = { ...m, id: `meal_${Date.now()}`, timestamp: Date.now(), dateKey: getTodayDateKey(), mealType, imageUri: undefined, aiAnalyzed: false };
    await saveMealLog(copy);
    haptic.success();
    setJustLogged(m.title);
    onLogged?.(copy);
    setTimeout(onClose, 650);
  };

  const done = (m: MealLog) => { setMode('none'); haptic.success(); onLogged?.(m); onClose(); };

  return (
    <>
      <Sheet visible={visible && mode === 'none'} onClose={onClose} title="Log a meal">
        <Segmented
          value={mealType}
          onChange={setMealType}
          options={[{ value: 'breakfast', label: 'Breakfast' }, { value: 'lunch', label: 'Lunch' }, { value: 'dinner', label: 'Dinner' }, { value: 'snack', label: 'Snack' }]}
        />
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          {isEnabled('photoMealLogging') && (
            <Option icon="camera" label="Take a photo" onPress={() => setMode('photo')} primary />
          )}
          <Option icon="chatbox-ellipses" label="Describe it" onPress={() => setMode('describe')} />
        </View>
        {isEnabled('labelReceiptRecipeReaders') && (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <Small icon="receipt" label="Receipt" onPress={() => setMode('receipt')} />
            <Small icon="barcode" label="Label" onPress={() => setMode('label')} />
          </View>
        )}
        <Button label="Food library & more" compact kind="plain" onPress={() => { onClose(); setTimeout(() => router.push({ pathname: '/tools', params: { section: 'nutrition' } } as any), 350); }} />
        {recent.length > 0 && (
          <>
            <T variant="footnote" tone="secondary" weight="semibold" style={{ marginTop: 20, marginBottom: 8 }}>Have it again</T>
            <View style={{ backgroundColor: c.fill, borderRadius: 16, overflow: 'hidden' }}>
              {recent.map((m, i) => {
                const logged = justLogged === m.title;
                return (
                  <Pressable key={m.id} onPress={() => repeat(m)} accessibilityRole="button" accessibilityLabel={`Log ${m.title} again`}
                    style={({ pressed }) => ({ minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 12, backgroundColor: pressed ? c.fillStrong : 'transparent', borderTopWidth: i ? 1 : 0, borderTopColor: c.separator })}>
                    <T variant="body" numberOfLines={1} style={{ flex: 1 }}>{m.title}</T>
                    <Ionicons name={logged ? 'checkmark-circle' : 'add-circle-outline'} size={24} color={logged ? c.accent : c.text3} />
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
      </Sheet>
      <ScanSheet visible={visible && shown !== 'none' && shown !== 'describe'} kind={shown === 'none' || shown === 'describe' ? 'photo' : shown} mealType={mealType}
        onClose={() => (start ? onClose() : setMode('none'))} onSaved={done} />
      <AIDescribeFoodModal visible={visible && shown === 'describe'} initialMealType={mealType} onClose={() => setMode('none')} onMealSaved={done} />
    </>
  );
}

function Option({ icon, label, onPress, primary }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; primary?: boolean }) {
  const c = useCoachColors();
  return (
    <Press onPress={() => { haptic.tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={label}
      style={{ flex: 1, height: 96, borderRadius: 18, padding: 14, justifyContent: 'space-between', backgroundColor: primary ? c.accent : c.fill }}>
      <Ionicons name={icon} size={24} color={primary ? c.onAccent : c.text} />
      <T variant="headline" color={primary ? c.onAccent : c.text}>{label}</T>
    </Press>
  );
}

function Small({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  const c = useCoachColors();
  return (
    <Press onPress={() => { haptic.tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={label}
      style={{ flex: 1, height: 52, borderRadius: 16, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.fill }}>
      <Ionicons name={icon} size={20} color={c.text} />
      <T variant="headline">{label}</T>
    </Press>
  );
}
