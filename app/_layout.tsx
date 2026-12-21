import { EngagementNotifications } from '@/components/EngagementNotifications';
import { useFonts } from 'expo-font';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { createElement, useEffect, useState } from 'react';
import { Platform, View, StyleSheet } from 'react-native';
import 'react-native-reanimated';
import { AppSafeAreaProvider, PHONE_FRAME, isInPhoneFrame } from '@/components/AppSafeArea';

import { AuthProvider, useAuth } from '@/constants/AuthContext';
import { ThemeProvider } from '@/constants/ThemeContext';
import { CoachProvider } from '@/constants/coach/CoachContext';
import { WalkSessionProvider } from '@/constants/coach/WalkSession';

export {
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  initialRouteName: '(tabs)',
};

SplashScreen.preventAutoHideAsync();

// Phone screen shown inside the desktop browser frame (iPhone 14/15 logical size).
const PHONE_W = PHONE_FRAME.width;
const PHONE_H = PHONE_FRAME.height;
const BEZEL = 16; // padding + border around the screen
const FRAME_W = PHONE_W + BEZEL * 2;
const FRAME_H = PHONE_H + BEZEL * 2;

/** True for a desktop browser tab showing the app directly (not the app running inside the phone frame). */
function isDesktopShell(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  let framed = false;
  try { framed = window.self !== window.top; } catch { framed = true; }
  return !framed && window.innerWidth > 600;
}

function frameScale(): number {
  if (typeof window === 'undefined') return 1;
  return Math.min(1, (window.innerHeight - 24) / FRAME_H, (window.innerWidth - 24) / FRAME_W);
}

/**
 * Desktop web: the app runs in a phone-sized iframe inside a phone bezel. Because the iframe is a real
 * 390 x 844 viewport, every screen, modal and Dimensions/useWindowDimensions call sizes itself like on a
 * phone (before, pages measured the whole browser window and modals covered the whole tab). The app
 * fills the whole screen, right into the rounded corners; the camera island and home bar are drawn on
 * top, and the app keeps clear of them through its safe-area insets (components/AppSafeArea.tsx), as on
 * a real phone. The frame is scaled down as one piece when the browser window is smaller than the phone.
 */
function WebPhoneFrame() {
  const [scale, setScale] = useState(frameScale);
  const [src] = useState(() => window.location.href);
  useEffect(() => {
    // Coming back from a sign-in provider, the address carries the session (#access_token=... or ?code=...).
    // The frame has already been given it through `src`; remove it from the visible address bar.
    // The router can write the address back while it starts, so clean again once things have settled.
    const clean = () => {
      if (/[#&?](access_token|refresh_token|code|error_description)=/.test(window.location.href)) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    };
    clean();
    const timers = [300, 1000, 2500].map((ms) => setTimeout(clean, ms));
    return () => timers.forEach(clearTimeout);
  }, []);
  useEffect(() => {
    const onResize = () => setScale(frameScale());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return (
    <View style={webStyles.outerCanvas}>
      {/* The box keeps the scaled frame's real footprint so it stays centred without overflow. */}
      <View style={{ width: FRAME_W * scale, height: FRAME_H * scale }}>
        <View style={[webStyles.phoneBezel, { transform: [{ scale }], transformOrigin: 'top left' } as any]}>
          <View style={webStyles.screenViewport}>
            {createElement('iframe', {
              src,
              title: 'Footprint',
              allow: 'camera; microphone; geolocation; clipboard-write; accelerometer; gyroscope',
              style: { border: 0, width: PHONE_W, height: PHONE_H, display: 'block', backgroundColor: '#09090b' },
            })}
            {/* drawn over the app, like the real hardware; clicks pass through */}
            <View style={webStyles.islandNotch}>
              <View style={webStyles.cameraDot} />
            </View>
            <View style={webStyles.homeIndicatorBar} />
          </View>
        </View>
      </View>
    </View>
  );
}

export default function RootLayout() {
  const [shell, setShell] = useState(isDesktopShell);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onResize = () => setShell(isDesktopShell());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    if (shell) SplashScreen.hideAsync().catch(() => {});
  }, [shell]);
  return shell ? <WebPhoneFrame /> : <AppRoot />;
}

function AppRoot() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  // Running inside the desktop phone frame: behave like a phone screen, with no desktop scrollbars
  // (they also steal ~15 px of width from every scrolling page).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (!isInPhoneFrame() || document.getElementById('phone-frame-css')) return;
    const css = document.createElement('style');
    css.id = 'phone-frame-css';
    css.textContent = '* { scrollbar-width: none; } *::-webkit-scrollbar { display: none; width: 0; height: 0; }';
    document.head.appendChild(css);
  }, []);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return (
    <AppSafeAreaProvider>
      <AuthProvider>
        <ThemeProvider>
          <CoachProvider>
            <WalkSessionProvider>
              <RootLayoutNav />
            </WalkSessionProvider>
          </CoachProvider>
        </ThemeProvider>
      </AuthProvider>
    </AppSafeAreaProvider>
  );
}

const webStyles = StyleSheet.create({
  outerCanvas: {
    flex: 1,
    minHeight: '100vh' as any,
    backgroundColor: '#0c0d12',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  phoneBezel: {
    width: FRAME_W,
    height: FRAME_H,
    backgroundColor: '#000000',
    borderRadius: 54,
    padding: BEZEL - 4,
    borderWidth: 4,
    borderColor: '#27272a',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.6,
    shadowRadius: 36,
  },
  screenViewport: {
    width: PHONE_W,
    height: PHONE_H,
    borderRadius: 42,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  islandNotch: {
    position: 'absolute',
    top: 11,
    left: (PHONE_W - 122) / 2,
    width: 122,
    height: 34,
    backgroundColor: '#000000',
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingRight: 14,
    pointerEvents: 'none' as any,
  },
  cameraDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#111827',
  },
  homeIndicatorBar: {
    position: 'absolute',
    bottom: 8,
    left: (PHONE_W - 135) / 2,
    width: 135,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(128,128,128,0.75)',
    pointerEvents: 'none' as any,
  },
});

function RootLayoutNav() {
  return (
    <><EngagementNotifications /><Stack>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="sign-in"
        options={{
          headerShown: false,
          presentation: 'fullScreenModal',
          animation: 'fade',
        }}
      />
      <Stack.Screen
        name="onboarding"
        options={{
          headerShown: false,
          presentation: 'fullScreenModal',
          animation: 'slide_from_bottom',
        }}
      />
      <Stack.Screen name="plan-setup" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="walk" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom', gestureEnabled: false }} />
      <Stack.Screen name="workout" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom', gestureEnabled: false }} />
      <Stack.Screen name="workout-edit" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="stats" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="metric" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="group" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="group-edit" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="week" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="inbox" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="notification-settings" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="widgets" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="explore" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="machine" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="tools" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="friend" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="feature" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="edit-profile" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="badges" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
    </Stack></>
  );
}
