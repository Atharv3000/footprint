import React from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { IconButton, T, useCoachColors } from './ui';

export function DetailPage({ title, children, scroll = true }: { title: string; children: React.ReactNode; scroll?: boolean }) {
  const c = useCoachColors();
  const insets = useScreenInsets();
  return <View style={{ flex: 1, backgroundColor: c.bg }}>
    <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <IconButton icon="chevron-back" label="Back" tone="card" onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')} />
      <T variant="title" style={{ flex: 1 }} numberOfLines={1}>{title}</T>
    </View>
    {scroll ? <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: insets.bottom + 32, gap: 12 }}>{children}</ScrollView>
      : <View style={{ flex: 1 }}>{children}</View>}
  </View>;
}
