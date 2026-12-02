import React from 'react';
import { Platform, StyleProp, View, ViewStyle } from 'react-native';
import { SafeAreaFrameContext, SafeAreaInsetsContext, SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';

/** Phone screen drawn by the desktop web frame (app/_layout.tsx): iPhone 14/15 logical size and safe areas. */
export const PHONE_FRAME = {
  width: 390,
  height: 844,
  insets: { top: 50, bottom: 30, left: 0, right: 0 },
};

/** True when the app is running inside the desktop phone frame's iframe. */
export function isInPhoneFrame(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * Safe-area provider for the whole app and for each modal.
 *
 * On phones (and mobile browsers) this is the normal SafeAreaProvider. Inside the desktop phone frame a
 * browser reports no safe areas at all, so the app would draw under the frame's camera island and home
 * bar. There this provides the phone's insets directly, and every screen and modal keeps clear of them
 * exactly as on a real device.
 */
export function AppSafeAreaProvider({ children, style }: { children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  if (isInPhoneFrame()) {
    const frame = { x: 0, y: 0, width: PHONE_FRAME.width, height: PHONE_FRAME.height };
    return (
      <SafeAreaFrameContext.Provider value={frame}>
        <SafeAreaInsetsContext.Provider value={PHONE_FRAME.insets}>
          <View style={[{ flex: 1 }, style]}>{children}</View>
        </SafeAreaInsetsContext.Provider>
      </SafeAreaFrameContext.Provider>
    );
  }
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics} style={style}>
      {children}
    </SafeAreaProvider>
  );
}
