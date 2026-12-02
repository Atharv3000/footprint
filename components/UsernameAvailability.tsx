import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/constants/ThemeContext';
import { checkUsernameAvailable, UsernameStatus } from '@/constants/socialEngine';

export type UsernameCheck = 'empty' | 'checking' | UsernameStatus;

const useNative = Platform.OS !== 'web';

/**
 * Checks a username a moment after the user stops typing.
 * Returns 'empty' (nothing typed), 'checking', or the result.
 */
export function useUsernameCheck(userId: string | undefined, username: string): UsernameCheck {
  const [state, setState] = useState<UsernameCheck>('empty');
  useEffect(() => {
    const name = username.trim();
    if (!name) {
      setState('empty');
      return;
    }
    if (name.length < 3 || name.length > 20) {
      setState('invalid');
      return;
    }
    setState('checking');
    let alive = true;
    const timer = setTimeout(() => {
      checkUsernameAvailable(userId || 'guest_user', name)
        .then((result) => { if (alive) setState(result); })
        .catch(() => { if (alive) setState('unknown'); });
    }, 450);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [userId, username]);
  return state;
}

/** Three dots that pulse one after another while the check is running. */
function CheckingDots({ color }: { color: string }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: useNative }));
    loop.start();
    return () => loop.stop();
  }, [t]);
  return (
    <View style={styles.dots}>
      {[0, 1, 2].map((i) => {
        const a = 0.05 + i * 0.22; // each dot starts a little after the one before
        return (
          <Animated.View
            key={i}
            style={[
              styles.dot,
              {
                backgroundColor: color,
                opacity: t.interpolate({ inputRange: [0, a, Math.min(1, a + 0.2), Math.min(1, a + 0.45), 1], outputRange: [0.3, 0.3, 1, 0.3, 0.3] }),
                transform: [{ scale: t.interpolate({ inputRange: [0, a, Math.min(1, a + 0.2), Math.min(1, a + 0.45), 1], outputRange: [0.8, 0.8, 1.25, 0.8, 0.8] }) }],
              },
            ]}
          />
        );
      })}
    </View>
  );
}

/** The line under the username field: checking dots, then the result popping in. */
export function UsernameAvailability({ username, status }: { username: string; status: UsernameCheck }) {
  const { colors } = useTheme();
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (status === 'empty' || status === 'checking') return;
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, speed: 18, bounciness: 10, useNativeDriver: useNative }).start();
  }, [status, username, pop]);

  if (status === 'empty') {
    return <Text style={[styles.text, styles.row, { color: colors.textMuted }]}>Optional. Leave it empty and we will pick one for you.</Text>;
  }
  if (status === 'checking') {
    return (
      <View style={styles.row}>
        <CheckingDots color={colors.primary} />
        <Text style={[styles.text, { color: colors.textMuted }]}>Checking @{username}</Text>
      </View>
    );
  }
  const look =
    status === 'available' ? { icon: 'checkmark-circle' as const, color: colors.primary, text: `@${username} is available` }
      : status === 'taken' ? { icon: 'close-circle' as const, color: '#ef4444', text: `@${username} is taken. Try another.` }
        : status === 'invalid' ? { icon: 'alert-circle' as const, color: '#f59e0b', text: 'Use 3 to 20 letters, numbers or underscores.' }
          : { icon: 'cloud-offline-outline' as const, color: colors.textMuted, text: 'Could not check right now. We will try when you finish.' };
  return (
    <Animated.View
      style={[styles.row, { opacity: pop, transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [-4, 0] }) }] }]}
      accessibilityLiveRegion="polite"
    >
      <Animated.View style={{ transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }}>
        <Ionicons name={look.icon} size={16} color={look.color} />
      </Animated.View>
      <Text style={[styles.text, { color: look.color }]}>{look.text}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, minHeight: 18 },
  text: { fontSize: 12.5, fontWeight: '500' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 2 },
  dot: { width: 5, height: 5, borderRadius: 3 },
});
