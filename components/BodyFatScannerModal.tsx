import { AppModal as Modal } from '@/components/AppModal';
import React, { useState } from 'react';
import { View, ScrollView, Platform, Image, Alert, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { Button, Choice, FONT, IconButton, Press, Segmented, T, Toggle, haptic, useCoachColors } from '@/components/coach/ui';
import { UserProfile } from '@/constants/userProfile';
import { recordBodyFatLog, BodyFatLogEntry } from '@/constants/workoutStorage';
import { aiRequest } from '@/constants/aiServer';
import { estimateBodyFat } from '@/constants/bodyFatEquations';

interface BodyFatScannerModalProps {
  visible: boolean;
  onClose: () => void;
  userId: string;
  profile: UserProfile;
  onScanSaved?: (entry: BodyFatLogEntry) => void;
}

export function BodyFatScannerModal({
  visible,
  onClose,
  userId,
  profile,
  onScanSaved,
}: BodyFatScannerModalProps) {
  const c = useCoachColors();

  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [scanMode, setScanMode] = useState<'physique' | 'pinch'>('physique');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [analysisResult, setAnalysisResult] = useState<{
    bodyFatPercent: number;
    category: string;
    fatMassKg: number;
    leanMassKg: number;
    confidence: number;
    bmi: number;
    visualFeatures: string[];
    evaluationMethod: string;
    abTier?: string;
    bodyFatRange?: [number, number];
    methodValues?: { dxaModel?: number; rfm?: number; usNavy?: number };
    photoBmi?: { bmi: number; mae: number } | null;
    weightFromPhoto?: boolean;
    abs?: { absVisibility: string; absVisibleProbability: number; method?: string };
  } | null>(null);

  const isUS = profile.unitSystem !== 'metric';

  const [includeCircumferences, setIncludeCircumferences] = useState<boolean>(false);
  const [waistInput, setWaistInput] = useState<string>('');
  const [neckInput, setNeckInput] = useState<string>('');
  const [hipInput, setHipInput] = useState<string>('');
  const [athleticLevel, setAthleticLevel] = useState<'beginner' | 'intermediate' | 'athletic' | 'bodybuilder'>('intermediate');

  // Take photo or select from library
  const handlePickImage = async (useCamera: boolean) => {
    try {
      let result;
      if (useCamera) {
        // On web the browser blocks the file dialog if anything is awaited first, so go straight to it.
        if (Platform.OS !== 'web') {
          const { status } = await ImagePicker.requestCameraPermissionsAsync();
          if (status !== 'granted') {
            Alert.alert('Camera is off', 'Allow camera access to take a photo.');
            return;
          }
        }
        result = await ImagePicker.launchCameraAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [3, 4],
          quality: 0.75,
          base64: true,
        });
      } else {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Photos are off', 'Allow photo access to choose a photo.');
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [3, 4],
          quality: 0.75,
          base64: true,
        });
      }

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        setPhotoUri(asset.uri);
        setPhotoBase64(asset.base64 || null);
        setAnalysisResult(null);
      }
    } catch (e) {
      console.error('Image picker error', e);
      Alert.alert('Something went wrong', 'Could not open the camera or photos.');
    }
  };

  // Body fat (DXA-trained model) + optional photo checks on the AI server; same model on-device if unreachable.
  const handleAnalyze = async () => {
    setIsAnalyzing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    const toCm = (v: string) => {
      const n = includeCircumferences ? parseFloat(v) || 0 : 0;
      return n > 0 ? +(isUS ? n * 2.54 : n).toFixed(1) : undefined;
    };
    const payload = {
      testType: scanMode,
      image: photoBase64,
      // Missing values stay undefined: the server then assumes a typical age or, with a photo,
      // estimates weight from the silhouette (photo-BMI model) and widens the range.
      age: profile.age || undefined,
      gender: profile.gender || 'male',
      weightKg: profile.weightKg || undefined,
      heightCm: profile.heightCm || 175,
      waistCm: toCm(waistInput),
      neckCm: toCm(neckInput),
      hipCm: toCm(hipInput),
      athleticLevel,
    };

    const resp = await aiRequest<any>('estimate_body_fat', payload, photoBase64 ? 20000 : 8000);
    if (!resp.ok || !resp.data) {
      if (resp.error) console.warn('[BodyFat Scanner] Using on-device model:', resp.error);
      await fallbackLocalAnalysis();
      return;
    }
    setAnalysisResult(resp.data);
    setIsAnalyzing(false);
    const saved = await recordBodyFatLog(userId, resp.data.bodyFatPercent, {
      photoUri: photoUri || undefined,
      weightKg: profile.weightKg,
      method: 'ai_scan',
    });
    if (onScanSaved) onScanSaved(saved);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  };

  // Offline fallback: the same validated equations as the AI server (constants/bodyFatEquations.ts)
  const fallbackLocalAnalysis = async () => {
    const weightKg = profile.weightKg || 70;
    const toCm = (v: string) => { const n = parseFloat(v) || 0; return includeCircumferences && n > 0 ? (isUS ? n * 2.54 : n) : undefined; };
    const estimate = estimateBodyFat({
      gender: profile.gender || 'male',
      age: profile.age || 26,
      weightKg,
      heightCm: profile.heightCm || 175,
      waistCm: toCm(waistInput),
      neckCm: toCm(neckInput),
      hipCm: toCm(hipInput),
      athleticLevel,
    });
    const bf = estimate.bodyFatPercent;
    const data = estimate;

    setAnalysisResult(data);
    setIsAnalyzing(false);

    const saved = await recordBodyFatLog(userId, bf, {
      photoUri: photoUri || undefined,
      weightKg,
      method: 'ai_scan',
    });
    if (onScanSaved) onScanSaved(saved);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  };

  const LEVELS = [
    { key: 'beginner', label: 'Beginner' },
    { key: 'intermediate', label: 'Intermediate' },
    { key: 'athletic', label: 'Athletic' },
    { key: 'bodybuilder', label: 'Bodybuilder' },
  ] as const;
  const unit = isUS ? 'in' : 'cm';

  const tapeField = (label: string, value: string, onChangeText: (v: string) => void, placeholder: string) => (
    <View style={{ flex: 1, gap: 6 }}>
      <T variant="footnote" tone="secondary">{label}</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 48, borderRadius: 14, paddingHorizontal: 14, backgroundColor: c.fill }}>
        <TextInput
          accessibilityLabel={`${label} in ${unit}`}
          style={[{ flex: 1, padding: 0, fontSize: 15.5, fontFamily: FONT.semibold, color: c.text }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null]}
          value={value}
          onChangeText={onChangeText}
          keyboardType="decimal-pad"
          placeholder={placeholder}
          placeholderTextColor={c.text3}
        />
        <T variant="callout" tone="tertiary">{unit}</T>
      </View>
    </View>
  );

  const detailLines: string[] = [];
  if (analysisResult) {
    const r = analysisResult;
    if (r.bodyFatRange) detailLines.push(`Likely range ${r.bodyFatRange[0]}–${r.bodyFatRange[1]}% (80% of people with your numbers)`);
    if (r.abs) detailLines.push(`Abs: ${r.abs.absVisibility} (${Math.round(r.abs.absVisibleProbability * 100)}% chance visible). Based on body fat, not read from the photo.`);
    if (r.photoBmi) detailLines.push(`Photo BMI ${r.photoBmi.bmi.toFixed(1)} (±${r.photoBmi.mae}), ${r.weightFromPhoto ? 'used because no weight was given' : 'cross-check only, your scale weight is used'}`);
    if (r.methodValues && (r.methodValues.usNavy != null || r.methodValues.rfm != null)) {
      detailLines.push(`Other formulas, for comparison: ${[
        r.methodValues.usNavy != null ? `US Navy ${r.methodValues.usNavy}% (reads about 5 points lower than DXA)` : null,
        r.methodValues.rfm != null ? `RFM ${r.methodValues.rfm}%` : null,
      ].filter(Boolean).join(' · ')}`);
    }
    if (r.visualFeatures && r.visualFeatures.length > 0) detailLines.push(...r.visualFeatures);
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: Platform.OS === 'ios' ? 20 : 16, paddingBottom: 8 }}>
          <T variant="display">Body fat</T>
          <IconButton icon="close" label="Close" onPress={onClose} tone="card" size={36} />
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 14 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Segmented
            options={[{ value: 'physique', label: 'Physique' }, { value: 'pinch', label: 'Skinfold' }]}
            value={scanMode}
            onChange={setScanMode}
          />

          {/* Photo */}
          <View style={{ backgroundColor: c.card, borderRadius: 22, padding: 16, gap: 14 }}>
            {photoUri ? (
              <>
                <Image source={{ uri: photoUri }} style={{ width: '100%', height: 270, borderRadius: 14, backgroundColor: c.fill }} resizeMode="cover" accessibilityLabel="Your photo" />
                <Button label="Change photo" kind="secondary" compact onPress={() => setPhotoUri(null)} />
              </>
            ) : (
              <>
                <View style={{ alignItems: 'center', gap: 10, paddingVertical: 14 }}>
                  <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={scanMode === 'pinch' ? 'hand-left-outline' : 'body-outline'} size={26} color={c.text} />
                  </View>
                  <T variant="callout" tone="secondary" style={{ textAlign: 'center' }}>
                    {scanMode === 'pinch' ? 'Pinch the skin beside your navel' : 'Your torso, in good light'}
                  </T>
                </View>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Button label="Take photo" icon="camera" kind="secondary" onPress={() => handlePickImage(true)} style={{ flex: 1, height: 48, paddingHorizontal: 10 }} />
                  <Button label="Choose" icon="images-outline" kind="secondary" onPress={() => handlePickImage(false)} style={{ flex: 1, height: 48, paddingHorizontal: 10 }} />
                </View>
              </>
            )}
          </View>

          <Button label={isAnalyzing ? 'Estimating…' : 'Estimate body fat'} onPress={handleAnalyze} disabled={isAnalyzing} />

          {/* Result */}
          {analysisResult && (
            <View style={{ backgroundColor: c.card, borderRadius: 22, padding: 18, gap: 16 }}>
              <View style={{ gap: 2 }}>
                <T variant="footnote" tone="secondary">Estimate</T>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
                  <T variant="large" num style={{ fontSize: 44, lineHeight: 50 }}>{analysisResult.bodyFatPercent}%</T>
                  <T variant="headline" tone="secondary" style={{ flexShrink: 1, textAlign: 'right' }}>{analysisResult.category}</T>
                </View>
              </View>

              <View style={{ height: 8, borderRadius: 4, backgroundColor: c.fill, overflow: 'hidden' }}>
                <View style={{ height: '100%', borderRadius: 4, backgroundColor: c.accent, width: `${Math.min(100, Math.max(8, (analysisResult.bodyFatPercent / 35) * 100))}%` }} />
              </View>

              <View style={{ flexDirection: 'row' }}>
                {([
                  ['Lean', `${analysisResult.leanMassKg} kg`],
                  ['Fat', `${analysisResult.fatMassKg} kg`],
                  ['BMI', `${analysisResult.bmi}`],
                ] as const).map(([label, value]) => (
                  <View key={label} style={{ flex: 1, gap: 2 }}>
                    <T variant="footnote" tone="secondary">{label}</T>
                    <T variant="headline" num>{value}</T>
                  </View>
                ))}
              </View>

              {detailLines.length > 0 && (
                <View style={{ gap: 8 }}>
                  {detailLines.map((line, i) => (
                    <T key={i} variant="callout" tone="secondary">{line}</T>
                  ))}
                </View>
              )}

              <T variant="footnote" tone="tertiary">{analysisResult.evaluationMethod} · Saved</T>
            </View>
          )}

          {/* Details */}
          <View style={{ backgroundColor: c.card, borderRadius: 22, overflow: 'hidden' }}>
            <Press
              accessibilityRole="button"
              accessibilityLabel="Details"
              accessibilityState={{ expanded: showAdvanced }}
              scaleTo={1}
              onPress={() => { haptic.select(); setShowAdvanced(!showAdvanced); }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 16 }}
            >
              <T variant="headline" style={{ flex: 1 }}>Details</T>
              <T variant="callout" tone="tertiary" num>
                {Math.round(profile.age || 26)} y · {isUS ? `${Math.round((profile.weightKg || 70) * 2.20462)} lb` : `${Math.round(profile.weightKg || 70)} kg`}
              </T>
              <Ionicons name={showAdvanced ? 'chevron-up' : 'chevron-down'} size={18} color={c.text3} />
            </Press>

            {showAdvanced && (
              <View style={{ paddingHorizontal: 16, paddingBottom: 16, gap: 18 }}>
                <View style={{ gap: 8 }}>
                  <T variant="callout" weight="semibold">Training</T>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {LEVELS.map(lvl => (
                      <Choice key={lvl.key} label={lvl.label} selected={athleticLevel === lvl.key} onPress={() => setAthleticLevel(lvl.key)} />
                    ))}
                  </View>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <T variant="callout" weight="semibold" style={{ flex: 1 }}>Tape measurements</T>
                  <Toggle label="Tape measurements" value={includeCircumferences} onChange={setIncludeCircumferences} />
                </View>

                {includeCircumferences && (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {tapeField('Waist', waistInput, setWaistInput, isUS ? '32' : '81')}
                    {tapeField('Neck', neckInput, setNeckInput, isUS ? '15.5' : '39')}
                    {profile.gender === 'female' && tapeField('Hips', hipInput, setHipInput, isUS ? '38' : '96')}
                  </View>
                )}
              </View>
            )}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}
