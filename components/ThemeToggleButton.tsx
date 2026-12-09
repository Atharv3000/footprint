import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

const useNative = Platform.OS !== 'web';

/**
 * Day / night switch: one flat round button, no border or shadow. When it is tapped the sun turns and
 * sinks out while the moon turns and rises in (and back), so the change reads as one motion.
 */
export function ThemeToggleButton({
  isDark,
  onToggle,
  background,
  sunColor = '#f59e0b',
  moonColor = '#818cf8',
  size = 38,
}: {
  isDark: boolean;
  onToggle: () => void;
  background: string;
  sunColor?: string;
  moonColor?: string;
  size?: number;
}) {
  // 0 = day (sun showing), 1 = night (moon showing)
  const t = useRef(new Animated.Value(isDark ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(t, {
      toValue: isDark ? 1 : 0,
      duration: 420,
      easing: Easing.bezier(0.3, 0.1, 0.2, 1),
      useNativeDriver: useNative,
    }).start();
  }, [isDark, t]);

  const travel = size * 0.55;
  const sun = {
    opacity: t.interpolate({ inputRange: [0, 0.55, 1], outputRange: [1, 0, 0] }),
    transform: [
      { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, travel] }) },
      { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) },
      { scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] }) },
    ],
  };
  const moon = {
    opacity: t.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 0, 1] }),
    transform: [
      { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] }) },
      { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['-70deg', '-20deg'] }) },
      { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
    ],
  };

  return (
    <TouchableOpacity
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onToggle();
      }}
      activeOpacity={0.75}
      accessibilityRole="switch"
      accessibilityState={{ checked: isDark }}
      accessibilityLabel={isDark ? 'Dark mode on. Switch to light mode' : 'Light mode on. Switch to dark mode'}
      style={[styles.button, { width: size, height: size, borderRadius: size / 2, backgroundColor: background }]}
    >
      <Animated.View style={[styles.icon, sun]}>
        <Ionicons name="sunny" size={Math.round(size * 0.47)} color={sunColor} />
      </Animated.View>
      <Animated.View style={[styles.icon, moon]}>
        <Ionicons name="moon" size={Math.round(size * 0.42)} color={moonColor} />
      </Animated.View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  icon: { position: 'absolute' },
});
