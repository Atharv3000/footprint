import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { FootstepsTrail } from '@/components/FootstepsTrail';

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { supabase } from '@/constants/supabaseClient';
import { useAuth } from '@/constants/AuthContext';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { Button, haptic, IconButton, Press, Segmented, T, useCoachColors } from '@/components/coach/ui';


type Mode = 'landing' | 'signin' | 'signup';

/**
 * Sign in. Soft blurred glows drift behind a trail of footsteps walking across (like the website's
 * hero), with the name and tagline centered over it; underneath, one button per way in. Email opens a short form in place: the photo shrinks to a band and the fields slide up.
 */
export default function SignInScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { height: screenH } = useWindowDimensions();
  // colours for what sits on the light backdrop
  const light = true;
  // white buttons lift off the page with a soft shadow instead of an outline
  const SOFT_SHADOW = { shadowColor: '#1c2a10', shadowOpacity: 0.07, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1 };
  const ink = light
    ? { title: '#111111', sub: 'rgba(0,0,0,0.55)', tile: '#65a30d', tileBorder: 'transparent', logo: '#ffffff', primaryBg: '#111111', primaryInk: '#ffffff',
      glass: '#ffffff', glassBorder: 'rgba(0,0,0,0.1)', glassInk: '#111111', muted: 'rgba(0,0,0,0.55)', link: '#4d7c0f' }
    : { title: '#ffffff', sub: 'rgba(255,255,255,0.78)', tile: 'rgba(255,255,255,0.14)', tileBorder: 'rgba(255,255,255,0.25)', logo: '#d9f99d', primaryBg: '#ffffff', primaryInk: '#0b0f07',
      glass: 'rgba(255,255,255,0.12)', glassBorder: 'rgba(255,255,255,0.22)', glassInk: '#ffffff', muted: 'rgba(255,255,255,0.7)', link: '#d9f99d' };
  const { signInWithApple, signInWithGoogle, signInWithEmail, signUpWithEmail, isGoogleConfigured } = useAuth();

  const [mode, setMode] = useState<Mode>('landing');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [focus, setFocus] = useState<string | null>(null);

  const form = mode !== 'landing';
  const t = useRef(new Animated.Value(0)).current; // 0 landing, 1 form
  useEffect(() => {
    Animated.timing(t, { toValue: form ? 1 : 0, duration: 380, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: false }).start();
  }, [form, t]);

  const open = (m: 'signin' | 'signup') => { haptic.select(); setError(''); setMode(m); };
  const back = () => { haptic.select(); setError(''); setMode('landing'); };

  const handleApple = async () => {
    setLoading(true); setError('');
    try {
      await signInWithApple();
      const { data } = await supabase.auth.getSession();
      if (data.session) router.replace('/(tabs)');
    } catch (e: any) {
      setError(e?.message || 'Apple sign-in didn’t work. Try again.');
    } finally { setLoading(false); }
  };

  const handleGoogle = async () => {
    setLoading(true); setError('');
    try {
      await signInWithGoogle();
      const { data } = await supabase.auth.getSession();
      if (data.session) router.replace('/(tabs)');
    } catch (e: any) {
      setError(e?.message || 'Google sign-in didn’t work. Try again.');
    } finally { setLoading(false); }
  };

  const handleEmail = async () => {
    setError('');
    if (!email.trim() || !password.trim()) { setError('Enter your email and password.'); return; }
    setLoading(true);
    try {
      if (mode === 'signup') await signUpWithEmail(name, email.trim(), password);
      else await signInWithEmail(email.trim(), password);
      router.replace('/(tabs)');
    } catch (e: any) {
      const msg = e?.message || 'That didn’t work. Try again.';
      if (mode === 'signup' && /confirm your email/i.test(msg)) {
        setMode('signin');
        setError('Account made. Tap the link we emailed you, then sign in here.');
      } else setError(msg);
    } finally { setLoading(false); }
  };

  // the photo is most of the screen on the landing page and a short band on the form
  // the green backdrop fills the whole screen on the landing page and shrinks to a band on the form
  const heroH = t.interpolate({ inputRange: [0, 1], outputRange: ['100%', '24%'] });
  const brandTop = t.interpolate({ inputRange: [0, 1], outputRange: [screenH * 0.2, screenH * 0.24 - 150] });
  const brandScale = t.interpolate({ inputRange: [0, 1], outputRange: [1, 0.72] });
  const landingOpacity = t.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0], extrapolate: 'clamp' });
  const formOpacity = t.interpolate({ inputRange: [0.5, 1], outputRange: [0, 1], extrapolate: 'clamp' });
  const formY = t.interpolate({ inputRange: [0, 1], outputRange: [40, 0] });

  const field = (key: string) => ({
    height: 52, borderRadius: 16, backgroundColor: c.card, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, paddingHorizontal: 14,
    borderWidth: 1.5, borderColor: focus === key ? c.accent : c.separator,
  });
  const input = { flex: 1, height: '100%', color: c.text, fontSize: 16, fontFamily: 'PlusJakartaSans_500Medium', outlineStyle: 'none' } as any;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {/* photo, fading into the page */}
      <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: heroH, overflow: 'hidden' }}>
        <TrailArt />
        <Animated.View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 90, opacity: formOpacity }}>
          <LinearGradient colors={[`${c.bg}00`, c.bg]} style={{ flex: 1 }} />
        </Animated.View>
        <Animated.View style={{ position: 'absolute', left: 24, right: 24, top: brandTop, alignItems: 'center', gap: 14, transform: [{ scale: brandScale }] } as any}>
          <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: ink.tile, borderWidth: 1, borderColor: ink.tileBorder, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="footsteps" size={32} color={ink.logo} />
          </View>
          <T variant="large" color={ink.title} style={{ fontSize: 46, lineHeight: 52, letterSpacing: -1.6, textAlign: 'center' }}>Footprint</T>
          <Animated.View style={{ opacity: landingOpacity, marginTop: -8 }}>
            <T variant="title" color={ink.sub} style={{ fontSize: 19, textAlign: 'center' }}>Track every step.</T>
          </Animated.View>
        </Animated.View>
      </Animated.View>

      {form && (
        <View style={{ position: 'absolute', top: insets.top + 8, left: 16, zIndex: 5 }}>
          <IconButton icon="chevron-back" label="Back" onPress={back} size={38} tone="card" />
        </View>
      )}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        {/* landing: one button per way in */}
        <Animated.View pointerEvents={form ? 'none' : 'auto'}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingBottom: insets.bottom + 20, gap: 12, opacity: landingOpacity }}>
          <Press onPress={() => { haptic.tap(); handleApple(); }} disabled={loading} accessibilityRole="button" accessibilityLabel="Continue with Apple" scaleTo={0.97}
            style={{ height: 56, borderRadius: 18, backgroundColor: ink.primaryBg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }}>
            <Ionicons name="logo-apple" size={21} color={ink.primaryInk} />
            <T variant="headline" weight="semibold" color={ink.primaryInk}>Continue with Apple</T>
          </Press>

          <Press onPress={() => { haptic.tap(); handleGoogle(); }} disabled={loading || !isGoogleConfigured} accessibilityRole="button" accessibilityLabel="Continue with Google" scaleTo={0.97}
            style={{ height: 56, borderRadius: 18, backgroundColor: ink.glass, ...SOFT_SHADOW, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, opacity: isGoogleConfigured ? 1 : 0.5 }}>
            <Ionicons name="logo-google" size={19} color={ink.glassInk} />
            <T variant="headline" weight="semibold" color={ink.glassInk}>{isGoogleConfigured ? 'Continue with Google' : 'Google isn’t set up'}</T>
          </Press>

          <Press onPress={() => open('signin')} accessibilityRole="button" accessibilityLabel="Continue with email" scaleTo={0.97}
            style={{ height: 56, borderRadius: 18, backgroundColor: ink.glass, ...SOFT_SHADOW, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }}>
            <Ionicons name="mail" size={19} color={ink.glassInk} />
            <T variant="headline" weight="semibold" color={ink.glassInk}>Continue with email</T>
          </Press>

          {!!error && !form && <ErrorLine text={error} light={!light} />}

          <Pressable onPress={() => open('signup')} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 8 }}>
            <T variant="callout" color={ink.muted}>New here? <T variant="callout" weight="semibold" color={ink.link}>Create an account</T></T>
          </Pressable>
        </Animated.View>

        {/* email form */}
        {form && (
          <Animated.View style={{ flex: 1, opacity: formOpacity, transform: [{ translateY: formY }] }}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
              contentContainerStyle={{ flexGrow: 1, paddingTop: '62%' as any, paddingHorizontal: 20, paddingBottom: insets.bottom + 24, gap: 12 }}>
              <T variant="large" style={{ paddingHorizontal: 4 }}>{mode === 'signup' ? 'Create your account' : 'Welcome back'}</T>
              <Segmented value={mode as 'signin' | 'signup'} onChange={v => { setError(''); setMode(v); }}
                options={[{ value: 'signin', label: 'Sign in' }, { value: 'signup', label: 'Create account' }]} />

              {mode === 'signup' && (
                <View style={field('name')}>
                  <Ionicons name="person-outline" size={18} color={c.text3} />
                  <TextInput value={name} onChangeText={setName} placeholder="Name" placeholderTextColor={c.text3} autoCapitalize="words" autoComplete="name"
                    onFocus={() => setFocus('name')} onBlur={() => setFocus(null)} style={input} accessibilityLabel="Name" />
                </View>
              )}
              <View style={field('email')}>
                <Ionicons name="mail-outline" size={18} color={c.text3} />
                <TextInput value={email} onChangeText={setEmail} placeholder="Email" placeholderTextColor={c.text3} keyboardType="email-address" autoCapitalize="none" autoComplete="email"
                  onFocus={() => setFocus('email')} onBlur={() => setFocus(null)} style={input} accessibilityLabel="Email" />
              </View>
              <View style={field('password')}>
                <Ionicons name="lock-closed-outline" size={18} color={c.text3} />
                <TextInput value={password} onChangeText={setPassword} placeholder={mode === 'signup' ? 'Password, 8 or more characters' : 'Password'} placeholderTextColor={c.text3}
                  secureTextEntry={!showPassword} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} onSubmitEditing={handleEmail}
                  onFocus={() => setFocus('password')} onBlur={() => setFocus(null)} style={input} accessibilityLabel="Password" />
                <Pressable onPress={() => setShowPassword(p => !p)} hitSlop={10} accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={19} color={c.text3} />
                </Pressable>
              </View>

              {!!error && <ErrorLine text={error} />}

              <View style={{ marginTop: 6 }}>
                {loading
                  ? <View style={{ height: 54, borderRadius: 16, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={c.onAccent} /></View>
                  : <Button label={mode === 'signup' ? 'Create account' : 'Sign in'} onPress={handleEmail} />}
              </View>
            </ScrollView>
          </Animated.View>
        )}
      </KeyboardAvoidingView>

      {loading && !form && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color="#fff" />
        </View>
      )}
    </View>
  );
}

function ErrorLine({ text, light }: { text: string; light?: boolean }) {
  const c = useCoachColors();
  const col = light ? '#fecaca' : c.danger;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 4 }}>
      <Ionicons name="alert-circle" size={17} color={col} style={{ marginTop: 1 }} />
      <T variant="footnote" color={col} style={{ flex: 1 }}>{text}</T>
    </View>
  );
}

/**
 * The sign-in backdrop: warm off-white with a faint lime glow, and someone's footsteps wandering
 * across it, a different route each time.
 */
function TrailArt() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', backgroundColor: '#f6f7f1' }}>
      <Glow id="l0" color="#bef264" size={460} x={0.25} y={-0.28} dx={30} dy={20} ms={12000} o={0.5} />
      <FootstepsTrail color="#2f3b24" size={13} opacity={0.13} wander life={11000} />
      {/* a soft clear patch behind the name, so steps passing under it never clutter the words */}
      <View style={{ position: 'absolute', left: '-15%', right: '-15%', top: '16%', height: '28%' }}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id="calm" cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0" stopColor="#f6f7f1" stopOpacity={1} />
              <Stop offset="0.55" stopColor="#f6f7f1" stopOpacity={0.85} />
              <Stop offset="1" stopColor="#f6f7f1" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx="50%" cy="50%" rx="50%" ry="50%" fill="url(#calm)" />
        </Svg>
      </View>
    </View>
  );
}

/** One soft glow: a radial gradient that fades to nothing at its edge, drifting back and forth. */
function Glow({ id, color, size, x, y, dx, dy, ms, o }: { id: string; color: string; size: number; x: number; y: number; dx: number; dy: number; ms: number; o: number }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(t, { toValue: 1, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(t, { toValue: 0, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: Platform.OS !== 'web' }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [t, ms]);
  return (
    <Animated.View style={{
      position: 'absolute', left: `${x * 100}%`, top: `${y * 100}%`, width: size, height: size,
      transform: [
        { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, dx] }) },
        { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, dy] }) },
        { scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) },
      ],
    } as any}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity={o} />
            <Stop offset="0.45" stopColor={color} stopOpacity={o * 0.55} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}
