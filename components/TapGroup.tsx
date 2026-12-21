import React from 'react';
import { Platform } from 'react-native';
import { G } from 'react-native-svg';

/**
 * A group in a drawing that can be tapped. In a browser the drawing library hands its touch handlers
 * straight to the page, which React rejects with an "Unknown event handler property" error for each
 * one, so there the group is a plain one with a click handler.
 */
export function TapGroup({ onPress, children }: { onPress?: () => void; children?: React.ReactNode }) {
  if (Platform.OS === 'web') return React.createElement('g', { onClick: onPress, style: onPress ? { cursor: 'pointer' } : undefined }, children);
  return <G onPress={onPress}>{children}</G>;
}
