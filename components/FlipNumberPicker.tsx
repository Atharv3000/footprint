import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/constants/ThemeContext';

export interface FlipNumberPickerProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
}

const ITEM_HEIGHT = 48;

/**
 * Vertical number wheel. Drag it up or down (finger or mouse), flick it, tap a number, or use the arrows.
 *
 * The wheel handles the drag itself instead of using a nested ScrollView: inside a scrolling page the
 * page took every vertical swipe, so the old wheel never moved (and on web it only reported a value
 * after a touch fling, which a mouse or trackpad never produces). Here the wheel claims vertical drags
 * that start on it and does not hand them back, so the page stays still while a number is being picked.
 */
export function FlipNumberPicker({ value, min, max, step = 1, unit, onChange }: FlipNumberPickerProps) {
  const { colors: pickerColors } = useTheme();

  const numbers = useMemo(() => {
    const list: number[] = [];
    for (let i = min; i <= max; i += step) list.push(i);
    return list;
  }, [min, max, step]);

  const clampedValue = Math.min(Math.max(value, min), max);
  const selectedIndex = Math.max(0, numbers.indexOf(clampedValue));
  const maxOffset = Math.max(0, (numbers.length - 1) * ITEM_HEIGHT);

  // offset = how far the wheel is turned, in px (index * ITEM_HEIGHT)
  const offset = useRef(new Animated.Value(selectedIndex * ITEM_HEIGHT)).current;
  const current = useRef(selectedIndex * ITEM_HEIGHT);
  const dragging = useRef(false);
  const dragStart = useRef(0);
  const [liveIndex, setLiveIndex] = useState(selectedIndex);
  const liveRef = useRef(selectedIndex);

  // latest props for the gesture handlers, which are created once
  const latest = useRef({ numbers, maxOffset, onChange });
  latest.current = { numbers, maxOffset, onChange };

  // Follow the wheel: highlight and report the number under the centre as it passes.
  useEffect(() => {
    const id = offset.addListener(({ value: v }) => {
      current.current = v;
      const { numbers: nums, onChange: change } = latest.current;
      const idx = Math.max(0, Math.min(nums.length - 1, Math.round(v / ITEM_HEIGHT)));
      if (idx !== liveRef.current) {
        liveRef.current = idx;
        setLiveIndex(idx);
        Haptics.selectionAsync().catch(() => {});
        change(nums[idx]);
      }
    });
    return () => offset.removeListener(id);
  }, [offset]);

  const spinTo = (index: number, fast = false) => {
    const { numbers: nums } = latest.current;
    const target = Math.max(0, Math.min(nums.length - 1, index)) * ITEM_HEIGHT;
    Animated.timing(offset, {
      toValue: target,
      duration: fast ? 140 : Math.min(420, 160 + Math.abs(target - current.current) * 0.9),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  };

  // Value changed from outside (arrows, unit switch): turn the wheel to it.
  useEffect(() => {
    if (dragging.current) return;
    if (selectedIndex !== liveRef.current) spinTo(selectedIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIndex, numbers]);

  const pan = useRef(
    PanResponder.create({
      // Claim clear vertical drags; leave taps (and sideways swipes) to the children and the page.
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4 && Math.abs(g.dy) > Math.abs(g.dx),
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dy) > 4 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderTerminationRequest: () => false, // do not give the drag back to the scrolling page
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => {
        dragging.current = true;
        offset.stopAnimation((v) => { dragStart.current = v; current.current = v; });
      },
      onPanResponderMove: (_, g) => {
        const { maxOffset: maxO } = latest.current;
        let next = dragStart.current - g.dy;
        // soft resistance past either end
        if (next < 0) next = next / 3;
        else if (next > maxO) next = maxO + (next - maxO) / 3;
        offset.setValue(next);
      },
      onPanResponderRelease: (_, g) => {
        dragging.current = false;
        // carry the flick a little, then land on a number
        const carry = Math.max(-8 * ITEM_HEIGHT, Math.min(8 * ITEM_HEIGHT, g.vy * 200)); // at most 8 numbers per flick
        spinTo(Math.round((current.current - carry) / ITEM_HEIGHT));
      },
      onPanResponderTerminate: () => {
        dragging.current = false;
        spinTo(Math.round(current.current / ITEM_HEIGHT), true);
      },
    }),
  ).current;

  const stepBy = (delta: number) => {
    Haptics.selectionAsync().catch(() => {});
    spinTo(liveRef.current + delta, true);
  };

  const translateY = offset.interpolate({
    inputRange: [-ITEM_HEIGHT, maxOffset + ITEM_HEIGHT],
    outputRange: [ITEM_HEIGHT * 2, -maxOffset],
  });

  return (
    <View style={[styles.pickerColumnContainer, { backgroundColor: pickerColors.surfaceElevated, borderColor: pickerColors.border }]}>
      {/* Up arrow: one step up */}
      <TouchableOpacity
        style={styles.pickerArrowBtn}
        onPress={() => stepBy(1)}
        activeOpacity={0.7}
        hitSlop={{ top: 8, bottom: 4, left: 10, right: 10 }}
        accessibilityLabel="Increase"
      >
        <Ionicons name="chevron-up" size={18} color={pickerColors.primary} />
      </TouchableOpacity>

      {/* Wheel window: three rows, the middle one is the selection */}
      <View
        style={[styles.pickerViewport, Platform.OS === 'web' ? ({ cursor: 'grab', userSelect: 'none', touchAction: 'none' } as any) : null]}
        {...pan.panHandlers}
        accessibilityRole="adjustable"
        accessibilityValue={{ min, max, now: numbers[liveIndex] }}
      >
        <View style={[styles.pickerCenterHighlighter, { backgroundColor: pickerColors.primaryBg, borderColor: pickerColors.primary }]} pointerEvents="none" />
        <Animated.View style={{ transform: [{ translateY }] }}>
          {numbers.map((num, idx) => {
            const isSelected = idx === liveIndex;
            return (
              <TouchableOpacity key={num} style={styles.pickerItemRow} onPress={() => spinTo(idx)} activeOpacity={0.8}>
                <Text
                  style={[
                    styles.pickerItemText,
                    { color: pickerColors.textMuted },
                    isSelected && [styles.pickerItemTextSelected, { color: pickerColors.primary, fontWeight: '900' }],
                  ]}
                >
                  {num}
                </Text>
                {unit && isSelected && <Text style={[styles.pickerItemUnit, { color: pickerColors.primary }]}>{unit}</Text>}
              </TouchableOpacity>
            );
          })}
        </Animated.View>
      </View>

      {/* Down arrow: one step down */}
      <TouchableOpacity
        style={styles.pickerArrowBtn}
        onPress={() => stepBy(-1)}
        activeOpacity={0.7}
        hitSlop={{ top: 4, bottom: 8, left: 10, right: 10 }}
        accessibilityLabel="Decrease"
      >
        <Ionicons name="chevron-down" size={18} color={pickerColors.primary} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  pickerColumnContainer: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    paddingVertical: 4,
    width: '100%',
    minWidth: 80,
  },
  pickerArrowBtn: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  pickerViewport: {
    height: ITEM_HEIGHT * 3, // 3 rows visible
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  pickerCenterHighlighter: {
    position: 'absolute',
    top: ITEM_HEIGHT,
    left: 4,
    right: 4,
    height: ITEM_HEIGHT,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  pickerItemRow: {
    height: ITEM_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  pickerItemText: {
    fontSize: 17,
    fontWeight: '700',
  },
  pickerItemTextSelected: {
    fontSize: 22,
    fontWeight: '900',
  },
  pickerItemUnit: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 3,
  },
});
