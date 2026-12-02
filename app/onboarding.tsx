import { useScreenInsets } from '@/constants/useScreenInsets';
import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  Keyboard,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Platform,
  Animated,
  Dimensions,
  KeyboardAvoidingView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useAuth } from '@/constants/AuthContext';
import { useTheme, BRAND_ROUNDED_FONT, BRAND_ROUNDED_FONT_EXTRA, BRAND_ROUNDED_FONT_SEMI } from '@/constants/ThemeContext';
import {
  UnitSystem,
  GenderOption,
  kgToLbs,
  lbsToKg,
  cmToInches,
  inchesToCm,
} from '@/constants/userProfile';
import { InteractiveScaleRuler, RollingNumber } from '@/components/InteractiveScaleRuler';
import { SegmentedControl } from '@/components/SegmentedControl';
import { FootstepsTrail } from '@/components/FootstepsTrail';
import { UsernameAvailability, useUsernameCheck } from '@/components/UsernameAvailability';
import { AGE_PICKER_MIN, isAgeBlocked, isAgeConfirmed, isOldEnough, saveAgeBlock, saveAgeConfirmation } from '@/constants/ageConfirmation';
import { getOrCreateMyUsername, setMyUsername } from '@/constants/socialEngine';
import { loadWeightLogs, recordWeightLog } from '@/constants/workoutStorage';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const TOTAL_STEPS = 5;

export default function OnboardingScreen() {
  const screenInsets = useScreenInsets();
  const safeStyles = React.useMemo(() => ({ ...styles,
    header: { ...styles.header, paddingTop: screenInsets.top + 12 , paddingLeft: screenInsets.left + 20, paddingRight: screenInsets.right + 20 },
  }), [screenInsets.top, screenInsets.left, screenInsets.right]);

  const { user, profile, updateProfile, signOut } = useAuth();
  const themeContext = useTheme();
  const colors = themeContext?.colors;
  const isDark = themeContext?.isDark ?? colors?.isDark ?? true;

  const scrollRef = useRef<any>(null);
  const [currentStep, setCurrentStep] = useState(0);
  const progressAnim = useRef(new Animated.Value(0)).current;
  const [saving, setSaving] = useState(false);

  // Preference: Units
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(profile?.unitSystem || 'us_customary');
  const isUS = unitSystem === 'us_customary';
  const unitLabel = isUS ? 'lbs' : 'kg';

  // Step 1: Weight Scale (Starting with last saved profile or weight logs)
  const initialWeightLbs = profile?.weightKg ? Math.round(kgToLbs(profile.weightKg)) : 155;
  const initialWeightKg = profile?.weightKg ? Math.round(profile.weightKg) : 70;
  const [weightVal, setWeightVal] = useState<number>(isUS ? initialWeightLbs : initialWeightKg);

  // Step 2: Target Weight Scale
  const [targetWeightVal, setTargetWeightVal] = useState<number>(isUS ? initialWeightLbs : initialWeightKg);

  // Step 3: Pace / Speed of weight change
  const [weightPace, setWeightPace] = useState<'slow' | 'steady' | 'fast'>('steady');
  // The pace dial counts in twentieths of a unit per week: 20 = 1.0 lb/week, 10 = 0.5 kg/week.
  const [paceDial, setPaceDial] = useState(isUS ? 20 : 10);

  // Step 4: Physiology (Height, Age, Sex)
  const [heightFeet, setHeightFeet] = useState(profile?.heightFeet || 5);
  const [heightInches, setHeightInches] = useState(profile?.heightInches || 9);
  const [heightCm, setHeightCm] = useState(profile?.heightCm || 175);
  const [age, setAge] = useState(profile?.age || 26);
  // Neutral age gate: any age can be picked, the user must set it themselves (the pre-filled number does
  // not count), and an under-age answer blocks setup on this device. See constants/ageConfirmation.ts.
  const [ageSet, setAgeSet] = useState(!!profile?.age);
  const [ageBlocked, setAgeBlocked] = useState(false);
  useEffect(() => {
    isAgeConfirmed().then((ok) => { if (ok) setAgeSet(true); });
    isAgeBlocked().then((blocked) => { if (blocked) setAgeBlocked(true); });
  }, []);
  const [gender, setGender] = useState<GenderOption>(profile?.gender || 'na');

  // Step 5: Profile Identity & Daily Step Goal
  const [nameInput, setNameInput] = useState(profile?.name || user?.name || '');
  const [usernameInput, setUsernameInput] = useState('');
  const [stepsGoal, setStepsGoal] = useState(profile?.stepsGoal || 8000);
  // Daily distance goal (km). By default it is pegged to the step goal and takes no room; the user can tap
  // it to set their own instead. Steps become distance through stride length, which depends on height:
  // a walking stride is about 41.3% of height for women and 41.5% for men (a common estimate), so a
  // taller person covers more ground with the same number of steps.
  const strideMeters = () => {
    const cm = isUS ? (heightFeet * 12 + heightInches) * 2.54 : heightCm;
    return (Math.min(250, Math.max(90, cm)) / 100) * (gender === 'female' ? 0.413 : 0.415);
  };
  const distanceForSteps = (steps: number) => {
    const km = (steps * strideMeters()) / 1000;
    // rounded to a half mile or half km, so the goal is a tidy number
    return isUS ? Math.max(0.5, Math.round((km / 1.60934) * 2) / 2) * 1.60934 : Math.max(0.5, Math.round(km * 2) / 2);
  };
  const [customDistanceKm, setCustomDistanceKm] = useState<number | null>(() => {
    if (!profile?.hasCompletedSetup || !profile?.distanceGoalKm) return null;
    // an earlier choice counts as custom only if it differs from what the steps would give
    return Math.abs(profile.distanceGoalKm - distanceForSteps(profile.stepsGoal || 8000)) > 0.45 ? profile.distanceGoalKm : null;
  });
  // Typing a custom step goal: the big number turns into a text field while it is being edited.
  const [stepsDraft, setStepsDraft] = useState<string | null>(null);
  const commitStepsDraft = () => {
    if (stepsDraft === null) return;
    const typed = parseInt(stepsDraft, 10);
    if (Number.isFinite(typed)) setStepsGoal(Math.min(60000, Math.max(1000, typed)));
    setStepsDraft(null);
  };
  const [distanceOpen, setDistanceOpen] = useState(false);
  const distanceGoalKm = customDistanceKm ?? distanceForSteps(stepsGoal);
  const usernameStatus = useUsernameCheck(user?.id, usernameInput);

  // Load last saved weight entry on mount
  useEffect(() => {
    async function loadLastWeight() {
      if (user?.id) {
        try {
          const logs = await loadWeightLogs(user.id);
          if (logs.length > 0) {
            const lastLog = logs[logs.length - 1];
            if (lastLog?.weightKg) {
              const val = isUS ? Math.round(kgToLbs(lastLog.weightKg)) : Math.round(lastLog.weightKg);
              setWeightVal(val);
              setTargetWeightVal(val);
            }
          }
        } catch (e) {}
      }
    }
    loadLastWeight();
  }, [user?.id, isUS]);

  // Handle unit switch
  const handleToggleUnit = (newUnit: UnitSystem) => {
    if (newUnit === unitSystem) return;
    Haptics.selectionAsync().catch(() => {});
    if (newUnit === 'us_customary') {
      const convertedCurrent = Math.round(kgToLbs(weightVal));
      const convertedTarget = Math.round(kgToLbs(targetWeightVal));
      setWeightVal(convertedCurrent);
      setTargetWeightVal(convertedTarget);
    } else {
      const convertedCurrent = Math.round(lbsToKg(weightVal));
      const convertedTarget = Math.round(lbsToKg(targetWeightVal));
      setWeightVal(convertedCurrent);
      setTargetWeightVal(convertedTarget);
    }
    setUnitSystem(newUnit);
    // keep the same pace category in the new unit
    const us = newUnit === 'us_customary';
    setPaceDial(weightPace === 'slow' ? (us ? 10 : 5) : weightPace === 'fast' ? (us ? 35 : 17) : (us ? 20 : 10));
  };

  const animateProgress = (step: number) => {
    Animated.spring(progressAnim, {
      toValue: (step + 1) / TOTAL_STEPS,
      useNativeDriver: false,
      tension: 80,
      friction: 12,
    }).start();
  };

  const goToStep = (step: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    scrollRef.current?.scrollTo({ x: step * SCREEN_WIDTH, animated: true });
    setCurrentStep(step);
    animateProgress(step);
  };

  const handleNext = () => {
    if (currentStep < TOTAL_STEPS - 1) {
      goToStep(currentStep + 1);
    }
  };

  const handleFinish = async (typedSteps?: number) => {
    // a step goal typed a moment ago may not be in state yet, so it is passed in directly
    const finalSteps = typedSteps ?? stepsGoal;
    // a username that is taken or malformed has to be fixed (or cleared) first
    if (usernameStatus === 'taken' || usernameStatus === 'invalid' || usernameStatus === 'checking') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return;
    }
    setSaving(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    try {
      // Save username
      if (user?.id && usernameInput.trim()) {
        await setMyUsername(user.id, usernameInput.trim()).catch(() => {});
      } else if (user?.id) {
        await getOrCreateMyUsername(user.id, nameInput.trim() || 'User').catch(() => {});
      }

      // Compute canonical values
      const canonicalCurrentKg = isUS ? lbsToKg(weightVal) : weightVal;
      const canonicalTargetKg = isUS ? lbsToKg(targetWeightVal) : targetWeightVal;
      const canonicalCm = isUS ? inchesToCm(heightFeet * 12 + heightInches) : heightCm;
      const saveFeet = isUS ? heightFeet : Math.floor(cmToInches(canonicalCm) / 12);
      const saveInches = isUS ? heightInches : Math.round(cmToInches(canonicalCm) % 12);

      await updateProfile({
        name: nameInput.trim() || 'Walker',
        weightKg: canonicalCurrentKg,
        targetWeightKg: canonicalTargetKg,
        weightGoalPace: weightPace,
        heightCm: canonicalCm,
        heightFeet: saveFeet,
        heightInches: saveInches,
        age,
        gender,
        unitSystem,
        stepsGoal: finalSteps,
        distanceGoalKm: Math.round((customDistanceKm ?? distanceForSteps(finalSteps)) * 100) / 100,
        hasCompletedSetup: true,
      });

      // Record weight log entry
      if (user?.id) {
        await recordWeightLog(user.id, canonicalCurrentKg).catch(() => {});
      }

      router.replace('/(tabs)');
    } catch (e) {
      console.error('Onboarding save failed', e);
      router.replace('/(tabs)');
    }
    setSaving(false);
  };

  // The single Continue button at the bottom: what it does depends on the step.
  const primaryDisabled = saving || (currentStep === 3 && !ageSet);
  const handlePrimary = () => {
    Keyboard.dismiss();
    if (currentStep === TOTAL_STEPS - 1) {
      const typed = stepsDraft !== null ? parseInt(stepsDraft, 10) : NaN;
      commitStepsDraft();
      handleFinish(Number.isFinite(typed) ? Math.min(60000, Math.max(1000, typed)) : undefined);
      return;
    }
    if (currentStep === 3) {
      // age gate (see constants/ageConfirmation.ts)
      if (!ageSet) return;
      if (!isOldEnough(age)) {
        saveAgeBlock().catch(() => {});
        setAgeBlocked(true);
        return;
      }
      saveAgeConfirmation().catch(() => {});
    }
    handleNext();
  };

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const stepLabels = ['Current Weight', 'Target Weight', 'Goal Pace', 'Body & Stats', 'Profile & Steps'];

  // Weight difference insight
  const weightDiff = targetWeightVal - weightVal;
  const isLossGoal = weightDiff < -0.5;
  const isGainGoal = weightDiff > 0.5;
  const diffMagnitude = Math.abs(weightDiff);

  // Under-age answer on this device: setup cannot continue (also after going back or restarting the app).
  if (ageBlocked) {
    return (
      <View style={[styles.container, styles.ageBlockedWrap, { backgroundColor: colors?.background || '#09090b' }]}>
        <Ionicons name="lock-closed-outline" size={40} color={colors?.textMuted || '#a1a1aa'} />
        <Text style={[styles.stepTitle, { color: colors?.text, textAlign: 'center', marginTop: 16 }]}>Sorry, you can't use Footprint</Text>
        <Text style={[styles.stepSubtitle, { color: colors?.textSecondary, textAlign: 'center' }]}>
          You don't meet the requirements to use this app.
        </Text>
        <TouchableOpacity
          style={[styles.nextBtn, { backgroundColor: colors?.surfaceElevated || '#1f1f23', alignSelf: 'stretch' }]}
          onPress={() => { signOut().catch(() => {}); }}
          activeOpacity={0.85}
        >
          <Text style={[styles.nextBtnText, { color: colors?.text || '#ffffff' }]}>Sign out</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors?.background || '#09090b' }]}>
      {/* Top Header */}
      <View style={safeStyles.header}>
        <View style={styles.logoMark}>
          <Ionicons name="scale-outline" size={20} color={colors?.primary || '#a3e635'} />
        </View>
        <View style={styles.stepInfo}>
          <Text style={[styles.stepLabel, { color: colors?.textMuted || '#71717a' }]}>
            Step {currentStep + 1} of {TOTAL_STEPS}
          </Text>
          <Text style={[styles.stepName, { color: colors?.text || '#ffffff' }]} numberOfLines={1}>
            {stepLabels[currentStep]}
          </Text>
        </View>
        {/* Dark / light switch, available on every setup step */}
        <TouchableOpacity
          style={[styles.backBtn, { backgroundColor: colors?.surfaceElevated || '#1c1c20' }]}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            themeContext?.toggleTheme?.();
          }}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          <Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={17} color={colors?.text || '#fff'} />
        </TouchableOpacity>
        {currentStep > 0 && (
          <TouchableOpacity
            style={[styles.backBtn, { backgroundColor: colors?.surfaceElevated || '#1c1c20' }]}
            onPress={() => goToStep(currentStep - 1)}
            activeOpacity={0.7}
          >
            <Ionicons name="chevron-back" size={18} color={colors?.text || '#fff'} />
          </TouchableOpacity>
        )}
      </View>

      {/* Progress: one notch per step, filled up to the current step */}
      <View style={styles.notchRow} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: TOTAL_STEPS, now: currentStep + 1 }}>
        {Array.from({ length: TOTAL_STEPS }, (_, i) => (
          <View
            key={i}
            style={[styles.notch, { backgroundColor: i <= currentStep ? colors?.primary || '#a3e635' : colors?.border || '#242429' }]}
          />
        ))}
      </View>

      {/* Scrollable Step Pages */}
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1 }}
      >
        {/* ──────── STEP 1: CURRENT WEIGHT (CENTERED INTERACTIVE SCALE) ──────── */}
        <ScrollView style={{ width: SCREEN_WIDTH }} contentContainerStyle={styles.stepContent}>
          <Text style={[styles.stepTitle, { color: colors?.text }]}>What is your weight?</Text>
          <Text style={[styles.stepSubtitle, { color: colors?.textSecondary }]}>
            Slide the interactive scale to set your current weight. Starts with your last saved entry.
          </Text>

          {/* Unit toggle */}
          <SegmentedControl
            style={{ marginBottom: 16 }}
            value={unitSystem}
            onChange={(u) => handleToggleUnit(u)}
            options={[
              { key: 'us_customary' as UnitSystem, label: 'Pounds (lbs)' },
              { key: 'metric' as UnitSystem, label: 'Kilograms (kg)' },
            ]}
          />

          {/* Interactive Scale Ruler */}
          <InteractiveScaleRuler
            value={weightVal}
            min={isUS ? 60 : 30}
            max={isUS ? 420 : 200}
            step={1}
            unit={unitLabel}
            onValueChange={setWeightVal}
            accentColor={colors?.primary}
          />

        </ScrollView>

        {/* ──────── STEP 2: TARGET WEIGHT ──────── */}
        <ScrollView style={{ width: SCREEN_WIDTH }} contentContainerStyle={styles.stepContent}>
          <Text style={[styles.stepTitle, { color: colors?.text }]}>What is your target weight?</Text>
          <Text style={[styles.stepSubtitle, { color: colors?.textSecondary }]}>
            Set your ideal goal weight. We will tailor your calorie expenditure and nutrition plan to match.
          </Text>

          {/* Interactive Target Scale Ruler */}
          <InteractiveScaleRuler
            value={targetWeightVal}
            min={isUS ? 60 : 30}
            max={isUS ? 420 : 200}
            step={1}
            unit={unitLabel}
            onValueChange={setTargetWeightVal}
            accentColor="#38bdf8"
          />

          {/* Goal summary: just the plain goal, no extra claims */}
          <View style={[styles.scaleHelperCard, { backgroundColor: colors?.surfaceElevated }]}>
            <Ionicons
              name={isLossGoal ? 'trending-down' : isGainGoal ? 'trending-up' : 'checkmark-done'}
              size={20}
              color={colors?.primary}
            />
            {/* Bold goal line; the number slides and blends when it changes, like the dial's readout */}
            <View style={styles.goalLine}>
              <Text style={[styles.goalText, { color: colors?.text }]}>
                {isLossGoal ? 'Goal: Shed ' : isGainGoal ? 'Goal: Gain ' : 'Goal: Maintain '}
              </Text>
              <RollingNumber value={isLossGoal || isGainGoal ? diffMagnitude : weightVal} style={[styles.goalText, { color: colors?.primary }]} />
              <Text style={[styles.goalText, { color: colors?.text }]}> {(isLossGoal || isGainGoal) && diffMagnitude === 1 && unitLabel === 'lbs' ? 'lb' : unitLabel}</Text>
            </View>
          </View>

        </ScrollView>

        {/* ──────── STEP 3: SPEED OF WEIGHT CHANGE ──────── */}
        <ScrollView style={{ width: SCREEN_WIDTH }} contentContainerStyle={styles.stepContent}>
          <Text style={[styles.stepTitle, { color: colors?.text }]}>Choose your pace</Text>
          <Text style={[styles.stepSubtitle, { color: colors?.textSecondary }]}>
            Select how quickly you want to reach your goal. Steady paces are the most sustainable.
          </Text>

          {/* Pace dial: slide to choose how much weight changes per week */}
          {(() => {
            const perWeek = paceDial / 20;
            const limits = isUS ? { min: 10, max: 40, slow: 0.75, fast: 1.5 } : { min: 5, max: 20, slow: 0.375, fast: 0.75 };
            const info = weightPace === 'slow'
              ? { title: 'Gentle & Steady', desc: 'Minimal diet disruption. Easiest to maintain long-term.', icon: 'leaf-outline' }
              : weightPace === 'fast'
              ? { title: 'Accelerated', desc: 'Fastest timeline. Best for dedicated routines and short-term cuts or bulks.', icon: 'flash-outline' }
              : { title: 'Optimal Balance', desc: 'The recommended sweet spot for sustainable results while fueling training.', icon: 'fitness-outline' };
            return (
              <View style={styles.paceDialWrap}>
                <View style={styles.paceReadoutRow}>
                  <RollingNumber value={perWeek.toFixed(2)} style={[styles.paceNumber, { color: colors?.text }]} />
                  <Text style={[styles.paceUnit, { color: colors?.primary }]}>{isUS ? 'lb' : 'kg'} / week</Text>
                </View>
                <InteractiveScaleRuler
                  value={Math.min(limits.max, Math.max(limits.min, paceDial))}
                  min={limits.min}
                  max={limits.max}
                  step={1}
                  unit={isUS ? 'lb' : 'kg'}
                  hideReadout
                  formatTick={(v) => (v / 20).toFixed(1)}
                  accentColor={colors?.primary}
                  onValueChange={(v) => {
                    setPaceDial(v);
                    const p = v / 20;
                    setWeightPace(p < limits.slow ? 'slow' : p >= limits.fast ? 'fast' : 'steady');
                  }}
                />
                {/* what the chosen pace means, as plain text */}
                <View style={styles.paceChosen}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name={info.icon as any} size={18} color={colors?.primary} />
                    <Text style={[styles.paceTitle, { color: colors?.text }]}>{info.title}</Text>
                  </View>
                  <Text style={[styles.paceDesc, { color: colors?.textSecondary, textAlign: 'center' }]}>{info.desc}</Text>
                </View>
              </View>
            );
          })()}

        </ScrollView>

        {/* ──────── STEP 4: BODY PHYSIOLOGY (HEIGHT, AGE, SEX) ──────── */}
        <ScrollView style={{ width: SCREEN_WIDTH }} contentContainerStyle={styles.stepContent}>
          <Text style={[styles.stepTitle, { color: colors?.text }]}>Your physiology</Text>
          <Text style={[styles.stepSubtitle, { color: colors?.textSecondary }]}>
            These physical parameters calibrate your metabolic baseline (BMR).
          </Text>

          {/* Height: the same slider dial as weight and age */}
          <Text style={[styles.fieldLabel, { color: colors?.textMuted }]}>Height</Text>
          {isUS ? (
            <>
              <View style={styles.heightReadoutRow}>
                <RollingNumber value={heightFeet} style={[styles.heightNumber, { color: colors?.text }]} />
                <Text style={[styles.heightUnit, { color: colors?.primary }]}>ft</Text>
                <View style={{ width: 10 }} />
                <RollingNumber value={heightInches} style={[styles.heightNumber, { color: colors?.text }]} />
                <Text style={[styles.heightUnit, { color: colors?.primary }]}>in</Text>
              </View>
              {/* one dial in inches; a labelled tick at every whole foot */}
              <InteractiveScaleRuler
                value={heightFeet * 12 + heightInches}
                min={36}
                max={107}
                step={1}
                unit="in"
                hideReadout
                majorEvery={12}
                midEvery={6}
                formatTick={(v) => `${v / 12} ft`}
                accentColor={colors?.primary}
                onValueChange={(v) => {
                  setHeightFeet(Math.floor(v / 12));
                  setHeightInches(v % 12);
                }}
              />
            </>
          ) : (
            <InteractiveScaleRuler
              value={heightCm}
              min={90}
              max={250}
              step={1}
              unit="cm"
              onValueChange={setHeightCm}
              accentColor={colors?.primary}
            />
          )}

          {/* Age */}
          <View style={styles.measureRow}>
            <View style={[styles.measureCol, { flex: 1 }]}>
              <Text style={[styles.fieldLabel, { color: colors?.textMuted }]}>Age</Text>
              {/* Same slider dial as the weight steps. It only reports a change when the user moves it. */}
              <InteractiveScaleRuler
                value={age}
                min={AGE_PICKER_MIN}
                max={99}
                step={1}
                unit="yrs"
                onValueChange={(v) => { setAge(v); setAgeSet(true); }}
                accentColor={colors?.primary}
              />
            </View>
          </View>
          {!ageSet && (
            <Text style={[styles.ageHint, { color: colors?.textMuted }]}>Set your age to continue.</Text>
          )}

          {/* Sex */}
          <Text style={[styles.fieldLabel, { color: colors?.textMuted, marginTop: 12 }]}>Sex</Text>
          <SegmentedControl
            style={{ marginBottom: 8 }}
            value={gender}
            onChange={(g) => setGender(g)}
            options={[
              { key: 'female' as GenderOption, label: 'Female', icon: 'female' },
              { key: 'male' as GenderOption, label: 'Male', icon: 'male' },
              { key: 'na' as GenderOption, label: 'N/A' },
            ]}
          />

        </ScrollView>

        {/* ──────── STEP 5: PROFILE IDENTITY & STEPS ──────── */}
        <KeyboardAvoidingView
          style={{ width: SCREEN_WIDTH }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView contentContainerStyle={styles.stepContent} keyboardShouldPersistTaps="handled">
            <Text style={[styles.stepTitle, { color: colors?.text }]}>Finalize your profile</Text>
            <Text style={[styles.stepSubtitle, { color: colors?.textSecondary }]}>
              Set your walker identity and your daily steps and distance goals.
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: colors?.textMuted }]}>Display name</Text>
              <View style={[styles.inputBox, { backgroundColor: colors?.surface, borderColor: colors?.border }]}>
                <Ionicons name="person-outline" size={16} color={colors?.textMuted} style={{ marginRight: 10 }} />
                <TextInput
                  style={[styles.input, { color: colors?.text }]}
                  value={nameInput}
                  onChangeText={setNameInput}
                  placeholder="Your Name"
                  placeholderTextColor={colors?.textMuted}
                  autoCapitalize="words"
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: colors?.textMuted }]}>Username</Text>
              <View
                style={[
                  styles.inputBox,
                  {
                    backgroundColor: colors?.surface,
                    borderColor: usernameStatus === 'available' ? colors?.primary : usernameStatus === 'taken' ? '#ef4444' : colors?.border,
                  },
                ]}
              >
                <Text style={[styles.atSign, { color: colors?.primary }]}>@</Text>
                <TextInput
                  style={[styles.input, { color: colors?.text }]}
                  value={usernameInput}
                  onChangeText={(t) => setUsernameInput(t.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  placeholder="username"
                  placeholderTextColor={colors?.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={20}
                />
              </View>
              {/* live availability check, shown right under the field */}
              <UsernameAvailability username={usernameInput} status={usernameStatus} />
            </View>

            {/* Daily steps goal, with footprints walking across the card */}
            <Text style={[styles.fieldLabel, { color: colors?.textMuted, marginTop: 10 }]}>Daily steps goal</Text>
            <View style={[styles.goalDisplay, { backgroundColor: colors?.surface, borderColor: colors?.border }]}>
              {/* a walker crosses the card one step at a time, like the trail at the top of the website */}
              <FootstepsTrail color={colors?.primary || '#a3e635'} size={15} center={0.52} sway={14} opacity={0.26} />
              {stepsDraft !== null ? (
                <TextInput
                  autoFocus
                  selectTextOnFocus
                  keyboardType="number-pad"
                  returnKeyType="done"
                  maxLength={5}
                  value={stepsDraft}
                  onChangeText={(t) => setStepsDraft(t.replace(/[^0-9]/g, ''))}
                  onBlur={commitStepsDraft}
                  onSubmitEditing={commitStepsDraft}
                  style={[styles.goalNumber, styles.goalInput, { color: colors?.primary }]}
                  accessibilityLabel="Daily steps goal"
                />
              ) : (
                <TouchableOpacity
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setStepsDraft(String(stepsGoal));
                  }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Daily steps goal, ${stepsGoal}. Tap to type your own.`}
                >
                  <RollingNumber value={stepsGoal.toLocaleString()} style={[styles.goalNumber, { color: colors?.primary }]} />
                </TouchableOpacity>
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[styles.goalUnit, { color: colors?.textMuted }]}>steps / day</Text>
                <Ionicons name="pencil" size={11} color={colors?.textMuted} style={{ marginTop: 2 }} />
              </View>
            </View>

            <View style={styles.presetsRow}>
              {[6000, 8000, 10000, 12000, 15000].map((preset) => (
                <TouchableOpacity
                  key={preset}
                  style={[
                    styles.presetChip,
                    { backgroundColor: colors?.surfaceSecondary },
                    stepsGoal === preset && { backgroundColor: colors?.primary },
                  ]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setStepsGoal(preset);
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.presetChipText, { color: stepsGoal === preset ? (isDark ? '#09090b' : '#ffffff') : colors?.textSecondary }]}>
                    {(preset / 1000).toFixed(0)}k
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Daily distance goal: one compact row. Pegged to the steps unless the user opens it and picks their own. */}
            <TouchableOpacity
              style={[styles.distanceRow, { backgroundColor: colors?.surface }]}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setDistanceOpen((open) => !open);
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Daily distance goal"
              accessibilityState={{ expanded: distanceOpen }}
            >
              <Ionicons name="navigate-outline" size={18} color={colors?.primary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.distanceTitle, { color: colors?.text }]}>Daily distance goal</Text>
                <Text style={[styles.distanceSub, { color: colors?.textMuted }]}>
                  {customDistanceKm === null ? 'From your steps and height' : 'Your own goal'}
                </Text>
              </View>
              <RollingNumber
                value={isUS ? (distanceGoalKm / 1.60934).toFixed(1) : distanceGoalKm.toFixed(1)}
                style={[styles.distanceValue, { color: colors?.primary }]}
              />
              <Text style={[styles.distanceUnit, { color: colors?.textMuted }]}>{isUS ? 'mi' : 'km'}</Text>
              <Ionicons name={distanceOpen ? 'chevron-up' : 'chevron-down'} size={16} color={colors?.textMuted} />
            </TouchableOpacity>

            {distanceOpen && (
              <View style={styles.presetsRow}>
                <TouchableOpacity
                  style={[styles.presetChip, { backgroundColor: colors?.surfaceSecondary }, customDistanceKm === null && { backgroundColor: colors?.primary }]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setCustomDistanceKm(null);
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.presetChipText, { color: customDistanceKm === null ? (isDark ? '#09090b' : '#ffffff') : colors?.textSecondary }]}>
                    Match steps
                  </Text>
                </TouchableOpacity>
                {(isUS ? [2, 3, 4, 5, 6] : [3, 5, 6, 8, 10]).map((preset) => {
                  const km = isUS ? preset * 1.60934 : preset;
                  const selected = customDistanceKm !== null && Math.abs(customDistanceKm - km) < 0.05;
                  return (
                    <TouchableOpacity
                      key={preset}
                      style={[styles.presetChip, { backgroundColor: colors?.surfaceSecondary }, selected && { backgroundColor: colors?.primary }]}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setCustomDistanceKm(km);
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.presetChipText, { color: selected ? (isDark ? '#09090b' : '#ffffff') : colors?.textSecondary }]}>
                        {preset} {isUS ? 'mi' : 'km'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

          </ScrollView>
        </KeyboardAvoidingView>
      </ScrollView>

      {/* One Continue button for every step, pinned to the bottom of the screen */}
      <View
        style={[
          styles.footer,
          { backgroundColor: colors?.background || '#09090b', borderTopColor: colors?.border || '#242429', paddingBottom: Math.max(screenInsets.bottom, 12) + 6 },
        ]}
      >
        <TouchableOpacity
          style={[styles.nextBtn, { marginTop: 0, backgroundColor: colors?.primary, opacity: primaryDisabled ? 0.45 : 1 }]}
          onPress={handlePrimary}
          disabled={primaryDisabled}
          activeOpacity={0.85}
        >
          <Text style={[styles.nextBtnText, { color: isDark ? '#09090b' : '#ffffff' }]}>
            {currentStep === TOTAL_STEPS - 1 ? (saving ? 'Setting up...' : "Let's Go!") : 'Continue'}
          </Text>
          <Ionicons name={currentStep === TOTAL_STEPS - 1 ? 'checkmark-circle' : 'arrow-forward'} size={18} color={isDark ? '#09090b' : '#ffffff'} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ageHint: { fontSize: 13, fontWeight: '500', marginTop: 4, marginBottom: 8 },
  ageBlockedWrap: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 6 },
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: Platform.OS === 'ios' ? 56 : 32,
    paddingHorizontal: 20,
    paddingBottom: 12,
    gap: 12,
  },
  logoMark: {
    width: 30,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepInfo: { flex: 1 },
  stepLabel: { fontSize: 12, fontWeight: '500', letterSpacing: 0.2 },
  backBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notchRow: { flexDirection: 'row', gap: 6, marginHorizontal: 20 },
  notch: { flex: 1, height: 6, borderRadius: 3 },
  stepName: { fontFamily: BRAND_ROUNDED_FONT_SEMI, fontSize: 15, fontWeight: 'normal', marginTop: 1 },
  stepContent: {
    padding: 24,
    paddingTop: 24,
    paddingBottom: 28,
  },
  stepTitle: {
    fontFamily: BRAND_ROUNDED_FONT, // same modern face as the app's headers
    fontSize: 26,
    lineHeight: 32,
    fontWeight: 'normal',
    letterSpacing: -0.5,
    marginBottom: 8,
  },
  stepSubtitle: {
    fontSize: 14.5,
    lineHeight: 21,
    marginBottom: 20,
  },
  pillTrack: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    marginBottom: 16,
    height: 44,
  },
  pillOption: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  pillOptionActive: {},
  pillText: { fontSize: 13.5, fontWeight: '600' },
  scaleHelperCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 16,
    marginTop: 14,
    marginBottom: 8,
  },
  goalLine: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  goalText: { fontFamily: BRAND_ROUNDED_FONT_SEMI, fontSize: 15, lineHeight: 20, fontWeight: 'normal' },
  scaleHelperText: {
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
    fontWeight: '500',
  },
  paceOptionsList: {
    gap: 12,
    marginVertical: 12,
  },
  heightReadoutRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 4, marginTop: 4 },
  heightNumber: { fontFamily: BRAND_ROUNDED_FONT_EXTRA, fontSize: 54, lineHeight: 62, fontWeight: 'normal', letterSpacing: -1 },
  heightUnit: { fontFamily: BRAND_ROUNDED_FONT, fontSize: 18, fontWeight: 'normal', paddingBottom: 10 },
  distanceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 12 },
  distanceTitle: { fontSize: 14, fontWeight: '500' },
  distanceSub: { fontSize: 12, marginTop: 1 },
  distanceValue: { fontFamily: BRAND_ROUNDED_FONT, fontSize: 20, lineHeight: 24, fontWeight: 'normal' },
  distanceUnit: { fontSize: 13, fontWeight: '500', marginLeft: -4 },
  paceDialWrap: { alignItems: 'stretch', marginTop: 4 },
  paceReadoutRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 8 },
  paceNumber: { fontFamily: BRAND_ROUNDED_FONT_EXTRA, fontSize: 54, lineHeight: 62, fontWeight: 'normal', letterSpacing: -1 },
  paceUnit: { fontFamily: BRAND_ROUNDED_FONT, fontSize: 16, fontWeight: 'normal', paddingBottom: 11 },
  paceChosen: { alignItems: 'center', gap: 6, marginTop: 6, paddingHorizontal: 8 },
  paceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    gap: 12,
  },
  paceIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paceTitle: {
    fontFamily: BRAND_ROUNDED_FONT_SEMI,
    fontSize: 15,
    fontWeight: 'normal',
  },
  paceBadge: {
    fontSize: 12,
    fontWeight: '600',
  },
  paceDesc: {
    fontSize: 12,
    marginTop: 3,
    lineHeight: 16,
  },
  measureRow: { flexDirection: 'row', gap: 14, marginBottom: 12 },
  measureCol: { flex: 1 },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '400',
    marginBottom: 8,
  },
  genderRow: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    height: 46,
    marginBottom: 8,
  },
  genderChip: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  genderChipActive: {},
  genderChipText: { fontSize: 13, fontWeight: '600' },
  fieldGroup: { marginBottom: 16 },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 48,
  },
  atSign: { fontSize: 16, fontWeight: '600', marginRight: 6 },
  input: { flex: 1, fontSize: 15, fontWeight: '500' },
  goalDisplay: {
    alignItems: 'center',
    borderRadius: 18,
    paddingVertical: 20,
    marginBottom: 14,
    overflow: 'hidden',
  },
  goalNumber: {
    fontFamily: BRAND_ROUNDED_FONT_EXTRA,
    fontSize: 44,
    lineHeight: 52,
    fontWeight: 'normal',
    letterSpacing: -1.5,
  },
  goalUnit: { fontSize: 13, fontWeight: '500', marginTop: 2 },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 20,
    justifyContent: 'center',
  },
  presetChip: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 18,
  },
  presetChipText: { fontSize: 13, fontWeight: '600' },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 52,
    borderRadius: 26,
    marginTop: 20,
  },
  nextBtnDisabled: { opacity: 0.5 },
  footer: { paddingHorizontal: 24, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  goalInput: { minWidth: 150, textAlign: 'center', padding: 0, outlineStyle: 'none' } as any,
  nextBtnText: { fontFamily: BRAND_ROUNDED_FONT_SEMI, fontSize: 16, lineHeight: 20, fontWeight: 'normal', letterSpacing: 0.1 },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
    paddingTop: 12,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotActive: { width: 22 },
});
