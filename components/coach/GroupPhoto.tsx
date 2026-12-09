import React from 'react';
import { Image, View } from 'react-native';
import type { SocialGroup } from '@/constants/socialEngine';
import { groupColor } from './social';
import { T, useCoachColors } from './ui';

/** The group's picture, or its initial on a steady colour when it has none. */
export function GroupPhoto({ group, uri, size = 44 }: { group: Pick<SocialGroup, 'id' | 'name' | 'photoUri'>; uri?: string | null; size?: number }) {
  const c = useCoachColors();
  const src = uri === undefined ? group.photoUri : uri;
  const radius = Math.round(size * 0.3);
  if (src) {
    return <Image source={{ uri: src }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: radius, backgroundColor: c.fill }} />;
  }
  const initial = (group.name.trim()[0] || '?').toUpperCase();
  return (
    <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: groupColor(group), alignItems: 'center', justifyContent: 'center' }}>
      <T weight="bold" color="#fff" style={{ fontSize: size * 0.42, lineHeight: size * 0.52 }}>{initial}</T>
    </View>
  );
}
