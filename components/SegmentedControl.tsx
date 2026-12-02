import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme, BRAND_ROUNDED_FONT_SEMI } from '@/constants/ThemeContext';

export interface SegmentOption<T extends string> {
  key: T;
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
}

/**
 * Pick one of a few options. A borderless soft track with a highlight that slides from the old choice to
 * the new one (instead of the highlight jumping), so it is clear what changed.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (key: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, isDark } = useTheme();
  const [trackWidth, setTrackWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.key === value));
  const slide = useRef(new Animated.Value(index)).current;

  useEffect(() => {
    Animated.spring(slide, { toValue: index, speed: 22, bounciness: 5, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [index, slide]);

  const segment = trackWidth > 0 ? (trackWidth - PAD * 2) / options.length : 0;
  const onColor = isDark ? '#09090b' : '#ffffff';

  return (
    <View
      style={[styles.track, { backgroundColor: colors.surfaceSecondary }, style]}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      accessibilityRole="radiogroup"
    >
      {segment > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              width: segment,
              backgroundColor: colors.primary,
              transform: [{ translateX: slide.interpolate({ inputRange: [0, Math.max(1, options.length - 1)], outputRange: [0, segment * Math.max(1, options.length - 1)] }) }],
            },
          ]}
        />
      )}
      {options.map((o) => {
        const selected = o.key === value;
        const color = selected ? onColor : colors.textMuted;
        return (
          <TouchableOpacity
            key={o.key}
            style={styles.option}
            activeOpacity={0.75}
            onPress={() => {
              if (selected) return;
              Haptics.selectionAsync().catch(() => {});
              onChange(o.key);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={o.label}
          >
            {o.icon && <Ionicons name={o.icon} size={16} color={color} />}
            <Text style={[styles.label, { color }]} numberOfLines={1}>
              {o.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const PAD = 4;

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    height: 46,
    borderRadius: 23,
    padding: PAD,
  },
  thumb: {
    position: 'absolute',
    top: PAD,
    bottom: PAD,
    left: PAD,
    borderRadius: 19,
  },
  option: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  label: {
    fontFamily: BRAND_ROUNDED_FONT_SEMI,
    fontSize: 14,
    fontWeight: 'normal',
  },
});
