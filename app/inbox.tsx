import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { loadCheers, saveCheer } from '@/constants/coach/store';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { timeAgo, useInbox, type InboxItem } from '@/components/coach/inbox';
import { Avatar, Button, haptic, IconButton, T, useCoachColors } from '@/components/coach/ui';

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

  const renderItem = (i: InboxItem) => {
    const [bg, fg] = tint(i.tint);
    const cheeredToday = i.friend && cheered[i.friend.username] === new Date().toISOString().slice(0, 10);
    return (
      <View key={i.id} style={{ backgroundColor: c.card, borderRadius: 20, padding: 14, gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          {i.request
            ? <Avatar name={i.request.fromDisplayName || i.request.fromUsername} color={i.request.fromAvatarColor} size={40} />
            : i.friend
              ? <Avatar name={i.friend.displayName} color={i.friend.avatarColor} size={40} />
              : (
                <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={i.icon} size={19} color={fg} />
                </View>
              )}
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="headline">{i.title}</T>
            {!!i.body && <T variant="callout" tone="secondary">{i.body}</T>}
            <T variant="footnote" tone="tertiary" style={{ marginTop: 2 }}>{timeAgo(i.at)}</T>
          </View>
          {isNew(i) && !i.action && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent, marginTop: 6 }} />}
        </View>
        {i.request && (
          <View style={{ flexDirection: 'row', gap: 8, marginLeft: 52 }}>
            <Button label="Accept" compact onPress={() => { haptic.success(); answer(i.request!, true); }} style={{ flex: 1 }} />
            <Button label="Decline" compact kind="secondary" onPress={() => answer(i.request!, false)} style={{ flex: 1 }} />
          </View>
        )}
        {i.friend && (
          <View style={{ flexDirection: 'row', marginLeft: 52 }}>
            <Button label={cheeredToday ? 'Cheered' : 'Send a cheer'} icon={cheeredToday ? 'checkmark' : 'heart'} compact kind="secondary" disabled={!!cheeredToday}
              onPress={async () => {
                if (!user || !i.friend) return;
                haptic.success();
                await saveCheer(user.id, i.friend.username);
                setCheered(cs => ({ ...cs, [i.friend!.username]: new Date().toISOString().slice(0, 10) }));
              }} />
          </View>
        )}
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
        {fresh.map(renderItem)}
        {earlier.length > 0 && <T variant="footnote" tone="secondary" weight="semibold" style={{ paddingHorizontal: 4, marginTop: 10 }}>Earlier</T>}
        {earlier.map(renderItem)}

      </ScrollView>
    </View>
  );
}
