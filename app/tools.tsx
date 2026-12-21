import React, { useState } from 'react';
import { TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { TOOL_GROUPS } from '@/constants/coach/tools';
import { DetailPage } from '@/components/coach/DetailPage';
import { List, Row, SectionTitle, useCoachColors } from '@/components/coach/ui';

export default function ToolsScreen() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const [query, setQuery] = useState('');
  const c = useCoachColors();
  const groups = TOOL_GROUPS.filter(g => !section || g.id === section);
  const seen = new Set<string>();
  return <DetailPage title={section ? groups[0]?.title ?? 'Tools' : 'More tools'}>
    <TextInput value={query} onChangeText={setQuery} placeholder="Find a tool" placeholderTextColor={c.text3} accessibilityLabel="Find a tool"
      style={{ height: 48, paddingHorizontal: 16, backgroundColor: c.card, borderRadius: 16, color: c.text, fontSize: 16 }} />
    {groups.map(g => {
      const items = g.items.filter(t => {
        if (seen.has(t.id) || !`${t.title} ${t.subtitle}`.toLowerCase().includes(query.toLowerCase().trim())) return false;
        seen.add(t.id); return true;
      });
      return items.length ? <View key={g.id} style={{ gap: 8 }}>
        {!section && <SectionTitle title={g.title} />}
        <List>{items.map(t => <Row key={t.id} label={t.title} sub={t.subtitle} icon={t.icon}
          onPress={() => router.push({ pathname: '/feature', params: { id: t.id } } as any)} />)}</List>
      </View> : null;
    })}
  </DetailPage>;
}
