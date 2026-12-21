import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, ScrollView, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { analyzeFoodImageAsync, readReceiptAsync, scanLabelAsync, type FoodVisionAnalysisResult } from '@/constants/foodVisionAI';
import { getTodayDateKey, saveMealLog, type FoodItem, type MealLog, type MealType } from '@/constants/nutritionStorage';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { Button, haptic, IconButton, Press, T, useCoachColors } from './ui';

export type ScanKind = 'photo' | 'receipt' | 'label';

const COPY: Record<ScanKind, { title: string; icon: keyof typeof Ionicons.glyphMap; hint: string; busy: string }> = {
  photo: { title: 'Scan', icon: 'camera', hint: 'A meal, a receipt or a nutrition label', busy: 'Working out what this is' },
  receipt: { title: 'Receipt', icon: 'receipt', hint: 'Lay the receipt flat, all of it in view', busy: 'Reading the receipt' },
  label: { title: 'Nutrition label', icon: 'barcode', hint: 'Get the whole label in, no glare', busy: 'Reading the label' },
};

/** In a browser, shrink the photo before sending it: phone photos are far bigger than the models need. */
export function shrinkOnWeb(uri: string, max = 1280): Promise<string | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new (window as any).Image();
    img.onload = () => {
      try {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * k);
        canvas.height = Math.round(img.height * k);
        canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82).split(',')[1] || null);
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = uri;
  });
}

/**
 * One screen for the three things a camera can log: a meal, a receipt, or a nutrition label.
 * Take or choose a photo, see what was found, untick anything wrong, and log it.
 */
export function ScanSheet({ visible, kind, mealType, onClose, onSaved }: {
  visible: boolean; kind: ScanKind; mealType: MealType; onClose: () => void; onSaved?: (meal: MealLog) => void;
}) {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const copy = COPY[kind];
  const [uri, setUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FoodVisionAnalysisResult | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);

  const reset = () => { setUri(null); setBusy(false); setResult(null); setOff(new Set()); setProblem(null); };
  useEffect(() => { if (visible) reset(); }, [visible, kind]);

  const analyse = async (asset: ImagePicker.ImagePickerAsset) => {
    setUri(asset.uri);
    setBusy(true);
    setResult(null);
    setProblem(null);
    try {
      const small = await shrinkOnWeb(asset.uri);
      const b64 = small || asset.base64 || (asset.uri.startsWith('data:') ? asset.uri.split(',')[1] : '');
      if (!b64) { setProblem('That photo could not be read. Try another one.'); return; }
      const r = kind === 'receipt' ? await readReceiptAsync(b64) : kind === 'label' ? await scanLabelAsync(b64) : await analyzeFoodImageAsync(b64, mealType);
      if (r.isFood === false || !r.items.length) setProblem(r.nonFoodReason || r.tips || 'Nothing was found in that photo.');
      else { setResult(r); haptic.success(); }
    } catch {
      setProblem('Something went wrong reading that photo.');
    } finally {
      setBusy(false);
    }
  };

  const pick = async (from: 'camera' | 'library') => {
    haptic.tap();
    setProblem(null);
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, base64: true };
    try {
      if (from === 'camera') {
        // in a browser the picker has to open straight from the tap, so there is no permission step first
        if (Platform.OS !== 'web') {
          const p = await ImagePicker.requestCameraPermissionsAsync();
          if (!p.granted) { setProblem('Allow camera access in Settings to take a photo, or choose one instead.'); return; }
        }
        const r = await ImagePicker.launchCameraAsync(options);
        if (!r.canceled && r.assets?.[0]) await analyse(r.assets[0]);
      } else {
        const r = await ImagePicker.launchImageLibraryAsync(options);
        if (!r.canceled && r.assets?.[0]) await analyse(r.assets[0]);
      }
    } catch {
      setProblem(from === 'camera' ? 'The camera could not be opened. Choose a photo instead.' : 'Photos could not be opened.');
    }
  };

  // what the photo turned out to be, whichever button opened this
  const found: ScanKind | null = !result ? null : result.isReceipt ? 'receipt' : result.isLabel || result.isProduct ? 'label' : 'photo';
  const kept: FoodItem[] = result ? result.items.filter(i => !off.has(i.id)) : [];
  const sum = (k: 'calories' | 'proteinG' | 'carbsG' | 'fatG') => Math.round(kept.reduce((s, i) => s + (i[k] || 0), 0));

  const save = async () => {
    if (!result || !kept.length) return;
    const whole = kept.length === result.items.length;
    const meal: MealLog = {
      id: `meal_${Date.now()}`, timestamp: Date.now(), dateKey: getTodayDateKey(), mealType,
      title: whole ? result.dishTitle : kept.length === 1 ? kept[0].name : `${kept[0].name} + ${kept.length - 1} more`,
      imageUri: found === 'photo' ? uri || undefined : undefined,
      calories: sum('calories'), proteinG: sum('proteinG'), carbsG: sum('carbsG'), fatG: sum('fatG'),
      items: kept, aiAnalyzed: true,
    };
    await saveMealLog(meal);
    haptic.success();
    onSaved?.(meal);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconButton icon="close" label="Close" onPress={onClose} size={36} tone="card" />
          <T variant="title" style={{ flex: 1 }}>{found ? COPY[found].title : copy.title}</T>
          {(result || problem) && !busy && <Button label="Retake" kind="secondary" compact onPress={reset} />}
        </View>

        {!uri && !busy && !result ? (
          <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: insets.bottom + 16, gap: 12 }}>
            <View style={{ flex: 1, borderRadius: 28, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 }}>
              <View style={{ width: 84, height: 84, borderRadius: 28, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={copy.icon} size={38} color={c.accentInk} />
              </View>
              <T variant="callout" tone="secondary" style={{ textAlign: 'center' }}>{problem || copy.hint}</T>
            </View>
            <Button label="Take photo" icon="camera" onPress={() => pick('camera')} />
            <Button label="Choose photo" icon="images" kind="secondary" onPress={() => pick('library')} />
          </View>
        ) : (
          <>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 130, gap: 12 }} showsVerticalScrollIndicator={false}>
              {!!uri && (
                <View style={{ height: kind === 'photo' ? 220 : 150, borderRadius: 24, overflow: 'hidden', backgroundColor: c.fill }}>
                  <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
                  {busy && (
                    <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                      <ActivityIndicator color="#fff" />
                      <T variant="callout" weight="semibold" color="#fff">{copy.busy}</T>
                    </View>
                  )}
                </View>
              )}

              {!!problem && !busy && (
                <View style={{ backgroundColor: c.card, borderRadius: 20, padding: 16, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <Ionicons name="alert-circle" size={24} color={c.amber} />
                  <T variant="callout" tone="secondary" style={{ flex: 1 }}>{problem}</T>
                </View>
              )}

              {result && (
                <>
                  <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 14 }}>
                    <T variant="title" numberOfLines={2}>{result.dishTitle}</T>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
                      <T variant="display" num>{sum('calories').toLocaleString()}</T>
                      <T variant="callout" tone="secondary" style={{ marginBottom: 6 }}>kcal</T>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {([['Protein', sum('proteinG'), c.sky], ['Carbs', sum('carbsG'), c.amber], ['Fat', sum('fatG'), c.violet]] as [string, number, string][]).map(([l, v, col]) => (
                        <View key={l} style={{ flex: 1, backgroundColor: c.fill, borderRadius: 14, paddingVertical: 10, alignItems: 'center', gap: 2 }}>
                          <T variant="headline" num>{v} g</T>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: col }} />
                            <T variant="footnote" tone="secondary">{l}</T>
                          </View>
                        </View>
                      ))}
                    </View>
                  </View>

                  {result.items.length > 1 && (
                    <View style={{ backgroundColor: c.card, borderRadius: 20, overflow: 'hidden' }}>
                      {result.items.map((it, i) => {
                        const on = !off.has(it.id);
                        return (
                          <Press key={it.id} scaleTo={0.99} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={it.name}
                            onPress={() => { haptic.select(); setOff(s => { const n = new Set(s); if (n.has(it.id)) n.delete(it.id); else n.add(it.id); return n; }); }}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: i ? 1 : 0, borderTopColor: c.separator, opacity: on ? 1 : 0.45 }}>
                            <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? c.accent : c.text3} />
                            <View style={{ flex: 1 }}>
                              <T variant="callout" weight="semibold" numberOfLines={1}>{it.name}</T>
                              <T variant="footnote" tone="tertiary" numberOfLines={1}>{it.portion}</T>
                            </View>
                            <T variant="callout" tone="secondary" num>{Math.round(it.calories)} kcal</T>
                          </Press>
                        );
                      })}
                    </View>
                  )}
                  <T variant="footnote" tone="tertiary" style={{ textAlign: 'center' }}>{found === 'receipt' ? 'Read from the receipt' : found === 'label' ? 'Read from the pack' : 'Estimates from a photo'}</T>
                </>
              )}
            </ScrollView>
            {!busy && (
              <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16 }}>
                {result
                  ? <Button label={kept.length ? 'Log it' : 'Pick at least one'} disabled={!kept.length} onPress={save} />
                  : <Button label="Try another photo" onPress={reset} />}
              </View>
            )}
          </>
        )}
      </View>
    </Modal>
  );
}
