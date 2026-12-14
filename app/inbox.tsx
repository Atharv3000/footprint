import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { loadCheers, saveCheer } from '@/constants/coach/store';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { timeAgo, useInbox, type InboxItem } from '@/components/coach/inbox';
import { Avatar, haptic, IconButton, Press, T, useCoachColors } from '@/components/coach/ui';

export default function InboxScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user } = useAuth();
  const { items, isUnread, markSeen, answer, seenAt } = useInbox();
  const [cheered, setCheered] = useState<Record<string, string>>({});
  // keep this visit's "new" highlights even after marking everything seen
  const firstSeenAt = useRef<string | undefined>(undefined);
  if (!firstSeenAt.current && seenAt) firstSeenAt.current = seenAt;

  useEffect(() => { if (user) loadCheers(user.id).then(setCheered).catch(() => {}); }, [user]);
  useEffect(() => { if (seenAt) markSeen(); }, [!!seenAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const isNew = (i: InboxItem) => !!i.action || (!!firstSeenAt.current && Date.parse(i.at) > Date.parse(firstSeenAt.current)) || isUnread(i);
  const fresh = items.filter(isNew);
  const earlier = items.filter(i => !isNew(i));

  const tint = (t: InboxItem['tint']) => ({
    accent: [c.fill, c.accentInk], amber: [c.fill, c.amber], violet: [c.fill, c.violet], sky: [c.fill, c.sky],
  }[t]);

  const round = (bg: string) => ({ width: 36, height: 36, borderRadius: 10, backgroundColor: bg, alignItems: 'center' as const, justifyContent: 'center' as const });
  const renderItem = (i: InboxItem, index: number) => {
    const first = index === 0;
    const [bg, fg] = tint(i.tint);
    const cheeredToday = i.friend && cheered[i.friend.username] === new Date().toISOString().slice(0, 10);
    return (
      <View key={i.id} style={{ paddingHorizontal: 14, height: 66, flexDirection: 'row', gap: 12, alignItems: 'center', borderTopWidth: first ? 0 : 1, borderTopColor: c.separator }}>
        {i.request
          ? <Avatar name={i.request.fromDisplayName || i.request.fromUsername} color={i.request.fromAvatarColor} size={40} />
          : i.friend
            ? <Avatar name={i.friend.displayName} color={i.friend.avatarColor} size={40} />
            : (
              <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={i.icon} size={19} color={fg} />
              </View>
            )}
        <View style={{ flex: 1, gap: 1 }}>
          <T variant="headline" numberOfLines={1}>{i.title}</T>
          <T variant="footnote" tone="secondary" numberOfLines={1}>{[i.body, timeAgo(i.at)].filter(Boolean).join(" · ")}</T>
        </View>
        {i.request ? (
          <>
            <Press accessibilityRole="button" accessibilityLabel="Accept" hitSlop={6} onPress={() => { haptic.success(); answer(i.request!, true); }} style={round(c.accent)}>
              <Ionicons name="checkmark" size={19} color={c.onAccent} />
            </Press>
            <Press accessibilityRole="button" accessibilityLabel="Decline" hitSlop={6} onPress={() => answer(i.request!, false)} style={round(c.fill)}>
              <Ionicons name="close" size={19} color={c.text} />
            </Press>
          </>
        ) : i.friend ? (
          <Press accessibilityRole="button" accessibilityLabel={cheeredToday ? 'Cheered' : 'Send a cheer'} hitSlop={6} disabled={!!cheeredToday} style={round(c.fill)}
            onPress={async () => {
              if (!user || !i.friend) return;
              haptic.success();
              await saveCheer(user.id, i.friend.username);
              setCheered(cs => ({ ...cs, [i.friend!.username]: new Date().toISOString().slice(0, 10) }));
            }}>
            <Ionicons name={cheeredToday ? 'checkmark' : 'heart'} size={18} color={cheeredToday ? c.text3 : c.accentInk} />
          </Press>
        ) : isNew(i) && !i.action ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} /> : null}
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} size={38} tone="card" />
        <View style={{ flex: 1 }} />
        <IconButton icon="settings-outline" label="Notification settings" onPress={() => router.push('/notification-settings')} size={38} tone="card" />
      </View>
      <T variant="large" style={{ paddingHorizontal: 20, marginTop: 4 }}>Notifications</T>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40, gap: 10 }} showsVerticalScrollIndicator={false}>
        {items.length === 0 && (
          <View style={{ backgroundColor: c.card, borderRadius: 20, padding: 20, alignItems: 'center', gap: 8 }}>
            <Ionicons name="notifications-outline" size={26} color={c.text3} />
            <T variant="headline">Nothing new</T>
            <T variant="callout" tone="secondary" style={{ textAlign: 'center' }}>
              Friend requests, friends out walking, milestones and changes to your plan show up here.
            </T>
          </View>
        )}
        {fresh.length > 0 && <T variant="footnote" tone="secondary" weight="semibold" style={{ paddingHorizontal: 4, marginTop: 4 }}>New</T>}
        {fresh.length > 0 && <View style={{ backgroundColor: c.card, borderRadius: 12, overflow: 'hidden' }}>{fresh.map(renderItem)}</View>}
        {earlier.length > 0 && <T variant="footnote" tone="secondary" weight="semibold" style={{ paddingHorizontal: 4, marginTop: 10 }}>Earlier</T>}
        {earlier.length > 0 && <View style={{ backgroundColor: c.card, borderRadius: 12, overflow: 'hidden' }}>{earlier.map(renderItem)}</View>}

      </ScrollView>
    </View>
  );
}
