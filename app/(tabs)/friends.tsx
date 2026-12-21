import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, Share, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { loadCheers, localDate, saveCheer } from '@/constants/coach/store';
import {
  DEFAULT_COMMUNITY_USERS, getOrCreateMyUsername, loadFriendAllTime, loadFriendRequests, loadFriends, loadGroups, loadMutualFriends, removeFriend, sendFriendRequest, syncMyAllTime,
  type FriendRequest, type FriendUser, type SocialGroup,
} from '@/constants/socialEngine';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { badgeSets, Medal } from '@/components/coach/badges';
import { isStarter } from '@/constants/coach/starter';
import { friendLine, groupMembers, groupProgress, myWeeklySteps } from '@/components/coach/social';
import { Avatar, Button, GoalBar, haptic, overGreen, Press, SectionTitle, Sheet, T, useCoachColors } from '@/components/coach/ui';
import { GroupPhoto } from '@/components/coach/GroupPhoto';

export default function FriendsScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user, profile } = useAuth();
  const { history } = useCoach();
  const [friends, setFriends] = useState<FriendUser[]>([]);
  const [groups, setGroups] = useState<SocialGroup[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [cheers, setCheers] = useState<Record<string, string>>({});
  const [me, setMe] = useState('');
  const [invite, setInvite] = useState(false);
  const [preview, setPreview] = useState<FriendUser | null>(null);
  const [mutual, setMutual] = useState<string[]>([]);
  const [allTime, setAllTime] = useState<{ totalSteps: number; totalDistanceM: number; totalWalks: number } | null>(null);
  const [removing, setRemoving] = useState(false);
  const imperial = profile.unitSystem === 'us_customary';

  // what the preview adds: who you both know, and their all-time totals
  useEffect(() => {
    setMutual([]); setAllTime(null); setRemoving(false);
    if (!user || !preview) return;
    let live = true;
    const sample = DEFAULT_COMMUNITY_USERS.find(u => u.username === preview.username);
    const f = { ...preview, totalSteps: preview.totalSteps ?? sample?.totalSteps, totalDistanceM: preview.totalDistanceM ?? sample?.totalDistanceM, totalWalks: preview.totalWalks ?? sample?.totalWalks };
    setAllTime(f.totalSteps || f.totalWalks ? { totalSteps: f.totalSteps || 0, totalDistanceM: f.totalDistanceM || 0, totalWalks: f.totalWalks || 0 } : null);
    // friends you share a group with count until the server answers
    setMutual(friends.filter(o => o.username !== f.username && groups.some(g => g.memberUsernames.includes(f.username) && g.memberUsernames.includes(o.username))).map(o => o.username));
    loadMutualFriends(user.id, f.username).then(list => { if (live && list.length) setMutual(list.filter(u => friends.some(o => o.username === u))); }).catch(() => {});
    loadFriendAllTime(user.id, f.username).then(t => { if (live && t) setAllTime(t); }).catch(() => {});
    return () => { live = false; };
  }, [preview?.username, user]); // eslint-disable-line react-hooks/exhaustive-deps

  // share my own all-time totals (sample walks left out), so friends see them in their preview of me
  useEffect(() => {
    if (!user) return;
    const real = history.walks.filter(w => !isStarter(w.id));
    if (real.length) syncMyAllTime(user.id, { steps: real.reduce((t, w) => t + (w.steps || 0), 0), distanceM: real.reduce((t, w) => t + (w.distanceMeters || 0), 0), walks: real.length });
  }, [user, history.walks]);

  const load = useCallback(() => {
    if (!user) return;
    loadFriends(user.id).then(setFriends).catch(() => {});
    loadGroups(user.id).then(setGroups).catch(() => {});
    loadFriendRequests(user.id).then(r => setRequests(r.filter(x => x.status === 'pending'))).catch(() => {});
    loadCheers(user.id).then(setCheers).catch(() => {});
    getOrCreateMyUsername(user.id, profile.name).then(setMe).catch(() => {});
  }, [user, profile.name]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const mySteps = useMemo(() => myWeeklySteps(history.walks), [history.walks]);
  const myTodaySteps = useMemo(() => history.walks.filter(w => localDate(new Date(w.date)) === localDate()).reduce((s, w) => s + (w.steps || 0), 0), [history.walks]);
  const today = localDate();
  const incoming = requests.filter(r => r.toUsername === me);

  const cheer = async (f: FriendUser) => {
    if (!user || cheers[f.username] === today) return;
    haptic.success();
    setCheers(x => ({ ...x, [f.username]: today }));
    await saveCheer(user.id, f.username);
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 32, gap: 12 }} showsVerticalScrollIndicator={false}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4, marginBottom: 6 }}>
        {incoming.length > 0 ? (
          <Press onPress={() => { haptic.select(); router.push('/inbox'); }} accessibilityRole="button"
            accessibilityLabel={`Friends, ${incoming.length} friend ${incoming.length === 1 ? 'request' : 'requests'}. Open notifications`}
            style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <T variant="large">Friends</T>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.danger, marginLeft: 3, marginTop: 4 }} />
          </Press>
        ) : (
          <T variant="large">Friends</T>
        )}
        <Button label="Invite" icon="person-add" compact onPress={() => setInvite(true)} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 4 }}>
        <T variant="title" style={{ fontSize: 18 }}>Groups</T>
        {groups.length > 0 && (
          <Pressable onPress={() => router.push('/group-edit')} hitSlop={8} accessibilityRole="button" accessibilityLabel="New group"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Ionicons name="add" size={17} color={c.text} />
            <T variant="callout" weight="semibold">New group</T>
          </Pressable>
        )}
      </View>
      {groups.length === 0 ? (
        <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 12 }}>
          <T variant="headline">No groups yet</T>
          <T variant="callout" tone="secondary">A group has a weekly step goal, shared or per person, and an optional leaderboard. You pick who’s in it.</T>
          <Button label="Create a group" onPress={() => router.push('/group-edit')} />
        </View>
      ) : (
        <GroupPager count={groups.length}>
          {groups.map(g => (
            <GroupCard key={g.id} group={g} friends={friends} me={me} myName={profile.name} myAvatar={profile.avatarUrl} mySteps={mySteps} myTodaySteps={myTodaySteps} />
          ))}
        </GroupPager>
      )}

      <Press onPress={() => router.push({ pathname: '/tools', params: { section: 'challenges' } } as any)} accessibilityRole="button" accessibilityLabel="Challenges and friend passes" style={{ backgroundColor: c.card, padding: 16, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Ionicons name="flag-outline" size={22} color={c.accentInk} /><T variant="headline" style={{ flex: 1 }}>Challenges</T><Ionicons name="chevron-forward" size={18} color={c.text3} />
      </Press>
      <SectionTitle title="Today" />
      {friends.length === 0 ? (
        <View style={{ backgroundColor: c.card, borderRadius: 20, padding: 18, gap: 12 }}>
          <T variant="body" tone="secondary">No friends added yet. Invite someone you’d like to walk with.</T>
          <Button label="Invite a friend" kind="secondary" onPress={() => setInvite(true)} />
        </View>
      ) : friends.map(f => {
        const cheered = cheers[f.username] === today;
        const big = (f.dailySteps ?? 0) >= 7000;
        return (
          <View key={f.username} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.card, borderRadius: 20, padding: 14 }}>
            <Press onPress={() => { haptic.select(); setPreview(f); }} accessibilityRole="button" accessibilityLabel={`See ${f.displayName}`} scaleTo={0.98}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View>
                <Avatar name={f.displayName} color={f.avatarColor} uri={f.avatarUrl} size={46} />
                {f.isWalkingNow && <View style={{ position: 'absolute', right: -1, bottom: -1, width: 15, height: 15, borderRadius: 8, backgroundColor: c.accent, borderWidth: 3, borderColor: c.card }} />}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="headline" numberOfLines={1}>{f.displayName}</T>
                <T variant="footnote" tone="secondary" num numberOfLines={1}>{friendLine(f)}</T>
              </View>
            </Press>
            <Press onPress={() => cheer(f)} disabled={cheered} accessibilityRole="button" accessibilityLabel={cheered ? `Cheered ${f.displayName}` : `Cheer ${f.displayName}`}
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: big && !cheered ? c.text : c.fill }}>
              <Ionicons name={cheered ? 'checkmark' : big ? 'sparkles' : 'hand-left'} size={19} color={big && !cheered ? c.bg : cheered ? c.text3 : c.text} />
            </Press>
          </View>
        );
      })}

      <Press onPress={() => setInvite(true)} accessibilityRole="button" scaleTo={0.99}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.fill, borderRadius: 20, padding: 16, marginTop: 4 }}>
        <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="link" size={22} color={c.accentInk} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="headline">Walking is easier together</T>
          <T variant="footnote" tone="secondary">{me ? `Share @${me} so friends can add you` : 'Share your username so friends can add you'}</T>
        </View>
        <Ionicons name="chevron-forward" size={18} color={c.text3} />
      </Press>

      <Sheet visible={!!preview} onClose={() => setPreview(null)}>
        {preview && (() => {
          const f = preview;
          const cheered = cheers[f.username] === today;
          const ahead = f.weeklySteps - mySteps;
          return (
            <View style={{ alignItems: 'center', gap: 4, paddingTop: 4 }}>
              <Avatar name={f.displayName} color={f.avatarColor} uri={f.avatarUrl} size={88} />
              <T variant="title" numberOfLines={1} style={{ marginTop: 8 }}>{f.displayName}</T>
              <T variant="callout" tone="secondary" numberOfLines={1}>@{f.username}</T>
              <T variant="footnote" tone={f.isWalkingNow ? 'accent' : 'tertiary'} weight={f.isWalkingNow ? 'semibold' : undefined} numberOfLines={1}>{friendLine(f)}</T>
              <View style={{ flexDirection: 'row', gap: 8, alignSelf: 'stretch', marginTop: 14 }}>
                {[
                  ['Today', (f.dailySteps ?? 0).toLocaleString(), 'steps'],
                  ['This week', f.weeklySteps.toLocaleString(), 'steps'],
                ].map(([label, value, unit]) => (
                  <View key={label} style={{ flex: 1, backgroundColor: c.fill, borderRadius: 16, padding: 12, gap: 2 }}>
                    <T variant="footnote" tone="secondary" numberOfLines={1}>{label}</T>
                    <T variant="headline" num numberOfLines={1}>{value}</T>
                    <T variant="footnote" tone="tertiary" numberOfLines={1}>{unit}</T>
                  </View>
                ))}
              </View>
              <T variant="footnote" tone="secondary" num style={{ marginTop: 10 }}>
                {ahead === 0 ? 'Level with you this week' : `${Math.abs(ahead).toLocaleString()} steps ${ahead > 0 ? 'ahead of' : 'behind'} you this week`}
              </T>
              <View style={{ alignSelf: 'stretch', marginTop: 16, gap: 8 }}>
                <T variant="footnote" tone="secondary" weight="semibold">All time</T>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {([
                    allTime ? ['Steps', allTime.totalSteps >= 10000 ? `${Math.round(allTime.totalSteps / 1000).toLocaleString()}k` : allTime.totalSteps.toLocaleString()] : null,
                    allTime && allTime.totalDistanceM ? ['Distance', `${Math.round(allTime.totalDistanceM / (imperial ? 1609.34 : 1000)).toLocaleString()} ${imperial ? 'mi' : 'km'}`] : null,
                    allTime && allTime.totalWalks ? ['Walks', allTime.totalWalks.toLocaleString()] : null,
                    ['Workouts', String(f.totalWorkouts ?? 0)],
                  ].filter(Boolean) as [string, string][]).map(([label, value]) => (
                    <View key={label} style={{ flex: 1, backgroundColor: c.fill, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 10, gap: 2 }}>
                      <T variant="footnote" tone="secondary" numberOfLines={1}>{label}</T>
                      <T variant="headline" num numberOfLines={1}>{value}</T>
                    </View>
                  ))}
                </View>
              </View>
              {(() => {
                // their badges, from the totals their app shares (a friend's streak isn't shared, so that ladder is left out)
                const sets = badgeSets({ walks: allTime?.totalWalks, steps: allTime?.totalSteps, distanceM: allTime?.totalDistanceM, strength: f.totalWorkouts ?? 0 }, imperial);
                const top = sets.map(set => ({ set, badge: [...set.badges].reverse().find(b => b.earned) })).filter(x => x.badge);
                if (!top.length) return null;
                const count = sets.reduce((n, set) => n + set.level, 0);
                return (
                  <View style={{ alignSelf: 'stretch', marginTop: 16, gap: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <T variant="footnote" tone="secondary" weight="semibold">Badges</T>
                      <T variant="footnote" tone="secondary" num>{count} earned</T>
                    </View>
                    <View style={{ flexDirection: 'row', backgroundColor: c.fill, borderRadius: 16, paddingVertical: 12 }}>
                      {top.map(({ set, badge }) => (
                        <View key={set.key} style={{ flex: 1, alignItems: 'center', gap: 4 }} accessible accessibilityLabel={`${badge!.title} badge`}>
                          <Medal set={set} badge={badge!} size={44} />
                          <T variant="footnote" weight="semibold" numberOfLines={1} style={{ fontSize: 11.5 }}>{badge!.title}</T>
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })()}
              {mutual.length > 0 && (
                <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 }}>
                  <View style={{ flexDirection: 'row' }}>
                    {mutual.slice(0, 4).map((u, i) => {
                      const o = friends.find(x => x.username === u);
                      return <View key={u} style={{ marginLeft: i ? -8 : 0, borderRadius: 16, borderWidth: 2, borderColor: c.card }}><Avatar name={o?.displayName || u} color={o?.avatarColor} uri={o?.avatarUrl} size={28} /></View>;
                    })}
                  </View>
                  <T variant="footnote" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>
                    {mutual.length === 1 ? `Friends with ${friends.find(x => x.username === mutual[0])?.displayName || `@${mutual[0]}`} too` : `${mutual.length} mutual friends`}
                  </T>
                </View>
              )}
              <View style={{ flexDirection: 'row', gap: 8, alignSelf: 'stretch', marginTop: 14 }}>
                <Button label={cheered ? 'Cheered' : 'Send a cheer'} icon={cheered ? 'checkmark' : 'heart'} disabled={cheered} onPress={() => cheer(f)} style={{ flex: 1 }} />
                {f.isWalkingNow && <Button label="See on map" icon="map" kind="secondary" onPress={() => { setPreview(null); router.push('/explore'); }} style={{ flex: 1 }} />}
              </View>
              <Press accessibilityRole="button" accessibilityLabel={removing ? `Confirm unfriending ${f.displayName}` : `Unfriend ${f.displayName}`} hitSlop={6}
                onPress={async () => {
                  if (!removing) { haptic.select(); setRemoving(true); return; }
                  if (!user) return;
                  await removeFriend(user.id, f.username);
                  setPreview(null);
                  load();
                }}
                style={{ height: 44, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', marginTop: 4 }}>
                <T variant="callout" weight="semibold" tone="danger">{removing ? 'Tap again to unfriend' : 'Unfriend'}</T>
              </Press>
            </View>
          );
        })()}
      </Sheet>

      <InviteSheet visible={invite} onClose={() => { setInvite(false); load(); }} username={me} userId={user?.id} myName={profile.name} />
    </ScrollView>
  );
}

function InviteSheet({ visible, onClose, username, userId, myName }: { visible: boolean; onClose: () => void; username: string; userId?: string; myName: string }) {
  const c = useCoachColors();
  const [handle, setHandle] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (visible) { setHandle(''); setMsg(null); } }, [visible]);

  const send = async () => {
    if (!userId || !handle.trim()) return;
    try {
      const r = await sendFriendRequest(userId, handle, myName);
      haptic.success();
      setMsg({ ok: true, text: `Request sent to @${r.toUsername}.` });
      setHandle('');
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message?.replace(/!$/, '.') || 'Couldn’t send that request.' });
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Invite a friend">
      <View style={{ backgroundColor: c.fill, borderRadius: 16, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <T variant="footnote" tone="secondary">Your username</T>
          <T variant="title">@{username}</T>
        </View>
        <Button label="Share" icon="share-outline" compact onPress={() => Share.share({ message: `Walk with me on Footprint. Add me: @${username}` }).catch(() => {})} />
      </View>
      <T variant="callout" tone="secondary" weight="semibold" style={{ marginTop: 20, marginBottom: 8 }}>Or add someone by username</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput value={handle} onChangeText={setHandle} placeholder="@username" placeholderTextColor={c.text3} autoCapitalize="none" autoCorrect={false}
          onSubmitEditing={send} returnKeyType="send" accessibilityLabel="Friend's username"
          style={{ flex: 1, height: 48, borderRadius: 14, backgroundColor: c.fill, paddingHorizontal: 14, color: c.text, fontSize: 15.5, fontFamily: 'PlusJakartaSans_400Regular', outlineStyle: 'none' } as any} />
        <Button label="Add" onPress={send} disabled={!handle.trim()} style={{ height: 48 }} />
      </View>
      {msg && <T variant="callout" tone={msg.ok ? 'accent' : 'danger'} style={{ marginTop: 10 }}>{msg.text}</T>}
    </Sheet>
  );
}

function GroupCard({ group, friends, me, myName, myAvatar, mySteps, myTodaySteps }: {
  group: SocialGroup; friends: FriendUser[]; me: string; myName: string; myAvatar?: string; mySteps: number; myTodaySteps: number;
}) {
  const c = useCoachColors();
  const members = groupMembers(group, friends, { username: me, name: myName }, mySteps);
  const p = groupProgress(group, members);
  const active = members.filter(m => (m.isMe ? myTodaySteps > 0 : friends.find(f => f.username === m.username)?.dailySteps)).length;
  return (
    <Press onPress={() => router.push({ pathname: '/group', params: { id: group.id } })} accessibilityRole="button" accessibilityLabel={`${group.name}, open group`} scaleTo={0.99}
      style={{ backgroundColor: c.card, borderRadius: 24, padding: 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <GroupPhoto group={group} size={42} />
        <View style={{ flex: 1 }}>
          <T variant="headline" numberOfLines={1}>{group.name}</T>
          <T variant="footnote" tone="secondary" num>{members.length} {members.length === 1 ? 'member' : 'members'} · {active} active today</T>
        </View>
        <View style={{ flexDirection: 'row' }}>
          {members.slice(0, 3).map((m, i) => (
            <View key={m.username} style={{ marginLeft: i ? -10 : 0 }}>
              <Avatar name={m.isMe ? myName || 'You' : m.name} uri={m.isMe ? myAvatar : undefined} color={m.isMe ? undefined : m.color} size={30} ring={c.card} />
            </View>
          ))}
        </View>
      </View>
      <View style={{ gap: 6 }}>
        <GoalBar pct={p.pct} split />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T variant="footnote" tone="secondary" num numberOfLines={1} style={{ flex: 1 }}>{p.line}</T>
          <T variant="footnote" weight="semibold" num color={p.pct > 1 ? overGreen(c) : undefined}>{Math.round(p.pct * 100)}%</T>
        </View>
      </View>
    </Press>
  );
}

const PAGE_GAP = 10;

/**
 * Groups side by side: swipe left and right. The card in view is full size; its neighbours sit
 * slightly smaller and dimmer and grow in as you swipe. The dots stretch to follow.
 */
function GroupPager({ count, children }: { count: number; children: React.ReactNode }) {
  const c = useCoachColors();
  const ref = useRef<any>(null);
  const x = useRef(new Animated.Value(0)).current;
  const [w, setW] = useState(0);
  const page = w + PAGE_GAP;
  const pages = React.Children.toArray(children);
  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)} style={{ gap: 10 }}>
      {w > 0 && (
        <Animated.ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={page} snapToAlignment="start" disableIntervalMomentum
          scrollEnabled={count > 1} scrollEventThrottle={16}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: false } /* dot widths can't run on the native driver */)}
          style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16 }}>
          {pages.map((p, i) => {
            const range = [(i - 1) * page, i * page, (i + 1) * page];
            const scale = x.interpolate({ inputRange: range, outputRange: [0.93, 1, 0.93], extrapolate: 'clamp' });
            const opacity = x.interpolate({ inputRange: range, outputRange: [0.55, 1, 0.55], extrapolate: 'clamp' });
            return (
              <Animated.View key={i} style={{ width: w, marginRight: i < pages.length - 1 ? PAGE_GAP : 0, opacity, transform: [{ scale }] }}>{p}</Animated.View>
            );
          })}
        </Animated.ScrollView>
      )}
      {count > 1 && w > 0 && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, height: 7 }}>
          {pages.map((_, i) => {
            const range = [(i - 1) * page, i * page, (i + 1) * page];
            const width = x.interpolate({ inputRange: range, outputRange: [7, 18, 7], extrapolate: 'clamp' });
            const opacity = x.interpolate({ inputRange: range, outputRange: [0.25, 1, 0.25], extrapolate: 'clamp' });
            return (
              <Pressable key={i} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Group ${i + 1} of ${count}`}
                onPress={() => { haptic.select(); (ref.current?.scrollTo ? ref.current : ref.current?.getNode?.())?.scrollTo({ x: i * page, animated: true }); }}>
                <Animated.View style={{ width, height: 7, borderRadius: 4, backgroundColor: c.text, opacity }} />
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
