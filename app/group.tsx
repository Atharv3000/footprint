import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, Share, TextInput, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { loadCheers, saveCheer } from '@/constants/coach/store';
import {
  addMemberToGroup, cancelGroupInvite, DEFAULT_COMMUNITY_USERS, getOrCreateMyUsername, loadFriendRequests, makeGroupAdmin, sendFriendRequest, leaveOrDeleteGroup, loadFriends, loadGroups, recordGroupWeek, removeMemberFromGroup,
  type FriendUser, type SocialGroup,
} from '@/constants/socialEngine';
import { useScreenInsets } from '@/constants/useScreenInsets';
import {
  adjustGroupSteps, allTimeSteps, firstName, friendStatus, groupMembers, groupOutlook, groupProgress, groupStepsPerDay, isAdmin, myWeeklySteps, orderMembers, rollGroupWeek, type Member,
} from '@/components/coach/social';
import { Avatar, Button, GoalBar, haptic, IconButton, List, overGreen, Press, Ring, Row, SectionTitle, Segmented, Sheet, T, useCoachColors } from '@/components/coach/ui';
import { GroupPhoto } from '@/components/coach/GroupPhoto';

/** 110,767 → "110.8k", 1,240,000 → "1.24M". */
function compactSteps(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  return n.toLocaleString();
}

export default function GroupScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, profile } = useAuth();
  const { history, today } = useCoach();
  const [group, setGroup] = useState<SocialGroup | null>(null);
  const [friends, setFriends] = useState<FriendUser[]>([]);
  const [me, setMe] = useState('');
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [picked, setPicked] = useState<Member | null>(null);
  const [requested, setRequested] = useState<string[]>([]);
  const [cheers, setCheers] = useState<Record<string, string>>({});
  const [board, setBoard] = useState<'week' | 'all'>('week');

  const load = useCallback(() => {
    if (!user) return;
    loadGroups(user.id).then(gs => setGroup(gs.find(g => g.id === id) ?? null)).catch(() => {});
    loadFriends(user.id).then(setFriends).catch(() => {});
    loadFriendRequests(user.id).then(rs => setRequested(rs.filter(r => r.fromUserId === user.id && r.status === 'pending').map(r => r.toUsername))).catch(() => {});
    getOrCreateMyUsername(user.id, profile.name).then(setMe).catch(() => {});
    loadCheers(user.id).then(setCheers).catch(() => {});
  }, [user, id, profile.name]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const mySteps = useMemo(() => myWeeklySteps(history.walks), [history.walks]);
  const members = useMemo(() => (group ? groupMembers(group, friends, { username: me, name: profile.name }, mySteps) : []), [group, friends, me, profile.name, mySteps]);
  const progress = group ? groupProgress(group, members) : null;
  const perPerson = groupStepsPerDay(group) * 7;
  const admin = !!group && (isAdmin(group, user?.id) || (!!me && !!group.adminUsernames?.includes(me)));
  const canAdd = !!group && (group.squadType !== 'admin_only' || admin);
  const creator = !!group && group.createdById === user?.id;

  // keep the week's result on file; on the first look in a new week this also sets the new target
  useEffect(() => {
    if (!user || !group || !progress || !me) return;
    const patch = rollGroupWeek(group, progress.pct, members, today);
    if (patch) recordGroupWeek(user.id, group.id, patch).then(g => { if (g && 'goal' in patch) setGroup(g); }).catch(() => {});
  }, [user, group?.id, progress?.pct, members.map(m => m.steps).join(','), today, me]); // eslint-disable-line react-hooks/exhaustive-deps

  const feed = useMemo(() => members.filter(m => !m.isMe).map(m => {
    const f = friends.find(x => x.username === m.username);
    if (!f || (!f.isWalkingNow && !f.dailySteps)) return null;
    return {
      username: m.username, name: m.name, color: m.color,
      what: f.isWalkingNow ? `out ${f.currentActivity === 'run' ? 'running' : 'walking'} now` : `${(f.dailySteps ?? 0).toLocaleString()} steps today`,
      when: f.isWalkingNow ? `${(f.dailySteps ?? 0).toLocaleString()} steps so far today` : friendStatus(f),
    };
  }).filter(Boolean) as { username: string; name: string; color?: string; what: string; when: string }[], [members, friends]);

  const cheer = async (username: string) => {
    if (!user || cheers[username] === today) return;
    haptic.success();
    setCheers(x => ({ ...x, [username]: today }));
    await saveCheer(user.id, username);
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/friends'));

  if (!group || !progress) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 8, paddingHorizontal: 16 }}>
        <IconButton icon="chevron-back" label="Back" onPress={back} size={38} tone="card" />
      </View>
    );
  }

  const ordered = orderMembers(group, members, board);
  const outlook = groupOutlook(group, members);
  const squadTotal = members.reduce((sum, m) => sum + allTimeSteps(group, m), 0);
  const boardMax = Math.max(1, ...members.map(m => allTimeSteps(group, m)));
  const pending = group.pendingUsernames ?? [];
  const knownName = (u: string) => friends.find(f => f.username === u);
  const adminOf = (m: Member) => group.createdById === (m.isMe ? user?.id : friends.find(f => f.username === m.username)?.id) || !!group.adminUsernames?.includes(m.username);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 4, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <IconButton icon="chevron-back" label="Back" onPress={back} size={38} tone="card" />
        <View style={{ flex: 1 }} />
        {canAdd && <IconButton icon="person-add-outline" label="Invite people" size={38} tone="card" onPress={() => setAdding(true)} />}
        <IconButton icon="share-outline" label="Share group" size={38} tone="card"
          onPress={() => Share.share({ message: `Join ${group.name} on Footprint. Add me first: @${me}` }).catch(() => {})} />
        {admin && <IconButton icon="settings-outline" label="Edit group" size={38} tone="card" onPress={() => router.push({ pathname: '/group-edit', params: { id: group.id } })} />}
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 40, gap: 12 }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 }}>
          <GroupPhoto group={group} size={56} />
          <T variant="large" numberOfLines={2} style={{ flex: 1, fontSize: 28, lineHeight: 33 }}>{group.name}</T>
        </View>
        {!!group.description && group.description !== 'Walking and fitness squad' && (
          <T variant="callout" tone="secondary" style={{ paddingHorizontal: 4 }}>{group.description}</T>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 2 }}>
          {[
            `${members.length} ${members.length === 1 ? 'member' : 'members'}`,
            `${compactSteps(squadTotal)} steps`,
            group.squadType === 'admin_only' ? 'Admins invite' : 'Anyone invites',
          ].map(t => (
            <View key={t} style={{ height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: c.card, justifyContent: 'center' }}>
              <T variant="footnote" tone="secondary" weight="semibold">{t}</T>
            </View>
          ))}
        </View>

        {/* goal */}
        <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Ring size={104} stroke={11} progress={progress.pct} overflow>
            <T variant="title" num color={progress.pct > 1 ? overGreen(c) : undefined}>{Math.round(progress.pct * 100)}%</T>
          </Ring>
          <View style={{ flex: 1, gap: 4 }}>
            <T variant="footnote" tone="secondary" weight="semibold">This week · {groupStepsPerDay(group).toLocaleString()} a day each</T>
            <T variant="headline" num>{progress.line}</T>
            <T variant="footnote" weight="semibold" tone={outlook.onTrack ? 'accent' : 'secondary'} num>{outlook.line}</T>
          </View>
        </View>
        <View style={{ backgroundColor: c.card, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, marginTop: -4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="trending-up" size={16} color={c.text2} />
            <T variant="callout" weight="semibold" style={{ flex: 1 }}>Target adjusts each Monday</T>
            {(() => {
              const next = adjustGroupSteps(groupStepsPerDay(group), progress.pct);
              const d = next - groupStepsPerDay(group);
              return <T variant="footnote" weight="semibold" num tone={d > 0 ? 'accent' : 'secondary'}>{d === 0 ? 'No change' : `${d > 0 ? '+' : '−'}${Math.abs(d).toLocaleString()}`}</T>;
            })()}
          </View>
        </View>

        {/* leaderboard */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8, gap: 12 }}>
          <T variant="title" style={{ fontSize: 18 }}>Leaderboard</T>
          <View style={{ width: 180 }}>
            <Segmented value={board} onChange={v => { haptic.select(); setBoard(v); }} options={[{ value: 'week', label: 'This week' }, { value: 'all', label: 'All time' }]} />
          </View>
        </View>
        <View style={{ backgroundColor: c.card, borderRadius: 20, overflow: 'hidden' }}>
          {ordered.map((m, i) => {
            const value = board === 'all' ? allTimeSteps(group, m) : m.steps;
            const done = board === 'week' && m.steps >= perPerson;
            const tint = m.isMe ? c.accent : m.color ?? c.text3;
            const row = (
              <>
                <T variant="callout" weight="bold" tone={i === 0 && value > 0 ? 'primary' : 'tertiary'} num style={{ width: 18 }}>{i + 1}</T>
                <Avatar name={m.isMe ? profile.name || 'You' : m.name} uri={m.isMe ? profile.avatarUrl : undefined} color={m.isMe ? undefined : m.color} size={36} />
                <View style={{ flex: 1, gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <T variant="callout" weight="semibold" numberOfLines={1}>{m.isMe ? 'You' : m.name}</T>
                    {adminOf(m) && <T variant="footnote" tone="tertiary">Admin</T>}
                    <View style={{ flex: 1 }} />
                    <T variant="footnote" tone="secondary" num>{value.toLocaleString()}</T>
                    {done && <Ionicons name="checkmark-circle" size={15} color={c.up} />}
                  </View>
                  <GoalBar key={board} pct={board === 'all' ? value / boardMax : m.steps / perPerson} height={7} color={tint} split />
                </View>
                {!m.isMe && <Ionicons name="ellipsis-horizontal" size={16} color={c.text3} />}
              </>
            );
            const style = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: i ? 1 : 0, borderTopColor: c.separator };
            return !m.isMe
              ? <Press key={m.username} onPress={() => setPicked(m)} accessibilityRole="button" accessibilityLabel={`${m.name}, options`} scaleTo={0.99} style={style}>{row}</Press>
              : <View key={m.username} style={style}>{row}</View>;
          })}
          {pending.map(u => {
            const f = knownName(u);
            return (
              <View key={`p-${u}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: 1, borderTopColor: c.separator, opacity: 0.75 }}>
                <View style={{ width: 18 }} />
                <Avatar name={f?.displayName ?? u} color={f?.avatarColor} size={36} />
                <View style={{ flex: 1 }}>
                  <T variant="callout" weight="semibold" numberOfLines={1}>{f?.displayName ?? `@${u}`}</T>
                  <T variant="footnote" tone="tertiary">Invited · joins when they accept</T>
                </View>
                {canAdd && (
                  <IconButton icon="close" label={`Cancel invite to ${f?.displayName ?? u}`} size={30}
                    onPress={async () => { if (user) { await cancelGroupInvite(user.id, group.id, u); haptic.tap(); load(); } }} />
                )}
              </View>
            );
          })}
        </View>

        {/* activity */}
        <SectionTitle title="Today" />
        {feed.length === 0 && <T variant="callout" tone="secondary" style={{ paddingHorizontal: 4 }}>No one’s been out yet today.</T>}
        {feed.map(item => {
          const cheered = cheers[item.username] === today;
          return (
            <View key={item.username} style={{ backgroundColor: c.card, borderRadius: 20, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Avatar name={item.name} color={item.color} size={40} />
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="headline">{firstName(item.name)}, {item.what}</T>
                <T variant="footnote" tone="secondary">{item.when}</T>
              </View>
              <Press onPress={() => cheer(item.username)} disabled={cheered} accessibilityRole="button" accessibilityLabel={cheered ? `Cheered ${item.name}` : `Cheer ${item.name}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: c.fill }}>
                <Ionicons name={cheered ? 'checkmark' : 'sparkles'} size={15} color={cheered ? c.text3 : c.text} />
                <T variant="footnote" weight="semibold" color={cheered ? c.text3 : c.text}>{cheered ? 'Cheered' : 'Cheer'}</T>
              </Press>
            </View>
          );
        })}

        {!creator && (
          <List style={{ marginTop: 16 }}>
            <Row label="Leave group" icon="exit-outline" tone="danger" onPress={() => setLeaving(true)} chevron={false} />
          </List>
        )}
      </ScrollView>

      <AddSheet visible={adding} onClose={() => { setAdding(false); load(); }} userId={user?.id} group={group} friends={friends} />

      <Sheet visible={!!picked} onClose={() => setPicked(null)}>
        {picked && (() => {
          const f = friends.find(x => x.username === picked.username) ?? DEFAULT_COMMUNITY_USERS.find(x => x.username === picked.username);
          const isFriend = friends.some(x => x.username === picked.username);
          const sent = requested.includes(picked.username);
          const isAdminToo = adminOf(picked);
          const stats = [
            { label: 'This week', value: picked.steps.toLocaleString() },
            { label: 'All time', value: allTimeSteps(group, picked).toLocaleString() },
            { label: 'Today', value: f?.dailySteps != null ? f.dailySteps.toLocaleString() : '–' },
          ];
          return (
            <View style={{ gap: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Avatar name={picked.name} color={picked.color} size={60} />
                <View style={{ flex: 1, gap: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <T variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>{picked.name}</T>
                    {isAdminToo && <View style={{ paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: c.fill, justifyContent: 'center' }}><T variant="footnote" weight="semibold" tone="secondary">Admin</T></View>}
                  </View>
                  <T variant="callout" tone="secondary">@{picked.username}</T>
                  {!!f && <T variant="footnote" tone={f.isWalkingNow ? 'accent' : 'tertiary'} weight={f.isWalkingNow ? 'semibold' : undefined}>{friendStatus(f)}</T>}
                </View>
              </View>
              <View style={{ flexDirection: 'row', backgroundColor: c.fill, borderRadius: 16, paddingVertical: 12 }}>
                {stats.map((x, i) => (
                  <View key={x.label} style={{ flex: 1, alignItems: 'center', borderLeftWidth: i ? 1 : 0, borderLeftColor: c.separator }}>
                    <T variant="headline" num>{x.value}</T>
                    <T variant="footnote" tone="secondary">{x.label}</T>
                  </View>
                ))}
              </View>
              <View style={{ gap: 8 }}>
                {!isFriend && (
                  <Button label={sent ? 'Friend request sent' : 'Add friend'} icon={sent ? 'checkmark' : 'person-add-outline'} kind={sent ? 'secondary' : 'primary'} disabled={sent}
                    onPress={async () => {
                      if (!user) return;
                      try { await sendFriendRequest(user.id, picked.username, profile.name); haptic.success(); setRequested(r => [...r, picked.username]); }
                      catch (e: any) { if (/already pending/i.test(e?.message ?? '')) setRequested(r => [...r, picked.username]); }
                    }} />
                )}
                {admin && !isAdminToo && (
                  <Button label="Make admin" icon="shield-checkmark-outline" kind="secondary"
                    onPress={async () => { if (user) { const g = await makeGroupAdmin(user.id, group.id, picked.username).catch(() => null); if (g) { haptic.success(); setGroup(g); } } }} />
                )}
                {admin && (
                  <Button label="Remove from group" kind="plain" icon="person-remove-outline"
                    onPress={async () => { if (user) { await removeMemberFromGroup(user.id, group.id, picked.username).catch(() => {}); haptic.tap(); setPicked(null); load(); } }} />
                )}
              </View>
            </View>
          );
        })()}
      </Sheet>

      <Sheet visible={leaving} onClose={() => setLeaving(false)} title="Leave this group?">
        <T variant="body" tone="secondary">
          Your steps stop counting towards its goal.
        </T>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
          <Button label="Cancel" kind="secondary" onPress={() => setLeaving(false)} style={{ flex: 1 }} />
          <Button label="Leave" onPress={async () => { if (user && id) { await leaveOrDeleteGroup(user.id, id).catch(() => {}); setLeaving(false); back(); } }} style={{ flex: 1, backgroundColor: c.danger }} />
        </View>
      </Sheet>
    </View>
  );
}

function AddSheet({ visible, onClose, userId, group, friends }: { visible: boolean; onClose: () => void; userId?: string; group: SocialGroup; friends: FriendUser[] }) {
  const c = useCoachColors();
  const [handle, setHandle] = useState('');
  const [error, setError] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  useEffect(() => { if (visible) { setHandle(''); setError(''); setAdded([]); } }, [visible]);
  const notIn = friends.filter(f => !group.memberUsernames.includes(f.username) && !group.pendingUsernames?.includes(f.username));
  const add = async (username: string) => {
    if (!userId || !username.trim()) return;
    setError('');
    try {
      const clean = username.replace(/^@/, '').trim().toLowerCase();
      await addMemberToGroup(userId, group.id, clean);
      haptic.success();
      setAdded(a => [...a, clean]);
      setHandle('');
    } catch (e: any) { setError(e?.message || 'Couldn’t invite them.'); }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={`Invite to ${group.name}`}>
      <T variant="footnote" tone="secondary" style={{ marginBottom: 12 }}>They join, and see the group, once they accept.</T>
      {notIn.length > 0 && (
        <View style={{ gap: 6, marginBottom: 14 }}>
          {notIn.map(f => {
            const done = added.includes(f.username);
            return (
              <View key={f.username} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }}>
                <Avatar name={f.displayName} color={f.avatarColor} size={36} />
                <View style={{ flex: 1 }}>
                  <T variant="headline">{f.displayName}</T>
                  <T variant="footnote" tone="tertiary">@{f.username}</T>
                </View>
                <Button label={done ? 'Invited' : 'Invite'} compact kind={done ? 'secondary' : 'primary'} disabled={done} onPress={() => add(f.username)} />
              </View>
            );
          })}
        </View>
      )}
      <T variant="footnote" tone="secondary" weight="semibold" style={{ marginBottom: 8 }}>By username</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput value={handle} onChangeText={setHandle} placeholder="@username" placeholderTextColor={c.text3} autoCapitalize="none" autoCorrect={false}
          onSubmitEditing={() => add(handle)} accessibilityLabel="Username"
          style={{ flex: 1, height: 48, borderRadius: 14, backgroundColor: c.fill, paddingHorizontal: 14, color: c.text, fontSize: 15.5, fontFamily: 'PlusJakartaSans_400Regular', outlineStyle: 'none' } as any} />
        <Button label="Invite" disabled={!handle.trim()} onPress={() => add(handle)} style={{ height: 48 }} />
      </View>
      {!!error && <T variant="callout" tone="danger" style={{ marginTop: 10 }}>{error}</T>}
    </Sheet>
  );
}
