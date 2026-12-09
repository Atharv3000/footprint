import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import {
  addMemberToGroup, createGroup, getOrCreateMyUsername, leaveOrDeleteGroup, loadFriends, loadGroups, updateGroup,
  type FriendUser, type SocialGroup, type SquadType,
} from '@/constants/socialEngine';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { DEFAULT_GROUP_STEPS, isAdmin } from '@/components/coach/social';
import { GroupPhoto } from '@/components/coach/GroupPhoto';
import { Avatar, Button, haptic, IconButton, List, Press, Row, Segmented, Sheet, Stepper, T, useCoachColors } from '@/components/coach/ui';


/** Make a group, or change one you run (`?id=`). */
export default function GroupEdit() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user, profile } = useAuth();
  const [existing, setExisting] = useState<SocialGroup | null>(null);
  const [friends, setFriends] = useState<FriendUser[]>([]);
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [kind, setKind] = useState<'team' | 'each'>('team');
  const [steps, setSteps] = useState(DEFAULT_GROUP_STEPS);
  const [who, setWho] = useState<SquadType>('open_invite');
  const [invite, setInvite] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [me, setMe] = useState('');

  useEffect(() => {
    if (!user) return;
    loadFriends(user.id).then(setFriends).catch(() => {});
    getOrCreateMyUsername(user.id, profile.name).then(setMe).catch(() => {});
    if (!id) return;
    loadGroups(user.id).then(gs => {
      const g = gs.find(x => x.id === id);
      if (!g) return;
      setExisting(g);
      setName(g.name);
      setAbout(g.description === 'Walking and fitness squad' ? '' : g.description);
      setPhoto(g.photoUri ?? null);
      setKind(g.goal?.kind ?? 'team');
      setSteps(g.goal?.stepsPerDay ?? DEFAULT_GROUP_STEPS);
      setWho(g.squadType ?? 'open_invite');
    }).catch(() => {});
  }, [user, id]);

  const editing = !!id;
  const admin = !!existing && (isAdmin(existing, user?.id) || (!!me && !!existing.adminUsernames?.includes(me)));
  const candidates = friends.filter(f => !existing?.memberUsernames.includes(f.username));

  const save = async () => {
    if (!user || busy) return;
    setError('');
    setBusy(true);
    try {
      const patch = { name, description: about, photoUri: photo ?? undefined, goal: { kind, stepsPerDay: steps }, squadType: who };
      let groupId = id;
      if (editing && id) {
        await updateGroup(user.id, id, patch);
      } else {
        await getOrCreateMyUsername(user.id, profile.name);
        const g = await createGroup(user.id, name, about, undefined, who);
        await updateGroup(user.id, g.id, patch);
        for (const u of invite) await addMemberToGroup(user.id, g.id, u).catch(() => {});
        groupId = g.id;
      }
      haptic.success();
      if (editing) router.back();
      else router.replace({ pathname: '/group', params: { id: groupId! } });
    } catch (e: any) {
      setError(e?.message || 'Couldn’t save the group.');
    } finally {
      setBusy(false);
    }
  };

  const pickPhoto = async (camera: boolean) => {
    setPhotoSheet(false);
    try {
      if (Platform.OS !== 'web') {
        const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) { setError(camera ? 'Camera access is off for Footprint.' : 'Photo access is off for Footprint.'); return; }
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.5, base64: Platform.OS === 'web' };
      const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const asset = res.canceled ? null : res.assets?.[0];
      if (!asset) return;
      haptic.success();
      setPhoto(Platform.OS === 'web' && asset.base64 ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}` : asset.uri);
    } catch { setError('Couldn’t open your photos.'); }
  };

  const input = { borderRadius: 14, backgroundColor: c.fill, paddingHorizontal: 14, color: c.text, fontSize: 15.5, fontFamily: 'PlusJakartaSans_400Regular', outlineStyle: 'none' } as any;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16 }}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} size={38} tone="card" />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 130, gap: 12 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <T variant="large" style={{ paddingHorizontal: 4 }}>{editing ? 'Edit group' : 'New group'}</T>

        {/* identity */}
        <View style={{ backgroundColor: c.card, borderRadius: 20, padding: 14, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Press onPress={() => setPhotoSheet(true)} accessibilityRole="button" accessibilityLabel={photo ? 'Change group photo' : 'Add group photo'} scaleTo={0.95}>
              <GroupPhoto group={{ id: existing?.id ?? 'new', name: name || 'G' }} uri={photo} size={60} />
              <View style={{ position: 'absolute', right: -4, bottom: -4, width: 24, height: 24, borderRadius: 12, backgroundColor: c.text, borderWidth: 2, borderColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="camera" size={12} color={c.bg} />
              </View>
            </Press>
            <TextInput value={name} onChangeText={setName} placeholder="Group name" placeholderTextColor={c.text3} maxLength={40} accessibilityLabel="Group name"
              style={[input, { flex: 1, height: 52, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 17 }]} />
          </View>
          <TextInput value={about} onChangeText={setAbout} placeholder="What’s it for? (optional)" placeholderTextColor={c.text3} maxLength={90} accessibilityLabel="Group description"
            style={[input, { height: 46 }]} />
        </View>

        {/* goal */}
        <T variant="footnote" tone="secondary" weight="semibold" style={{ paddingHorizontal: 4, marginTop: 6 }}>Weekly goal</T>
        <View style={{ backgroundColor: c.card, borderRadius: 20, padding: 14, gap: 12 }}>
          <Segmented value={kind} onChange={setKind} options={[{ value: 'team', label: 'Team total' }, { value: 'each', label: 'Each person' }]} />
          <Stepper label="Steps a day, per person" value={steps} min={2000} max={20000} step={500} onChange={setSteps} format={v => v.toLocaleString()} />
        </View>

        {/* rules */}
        <T variant="footnote" tone="secondary" weight="semibold" style={{ paddingHorizontal: 4, marginTop: 6 }}>Settings</T>
        <View style={{ backgroundColor: c.card, borderRadius: 20, padding: 14, gap: 14 }}>
          <View style={{ gap: 8 }}>
            <T variant="headline">Who can invite people</T>
            <Segmented value={who} onChange={setWho} options={[{ value: 'open_invite', label: 'Anyone in it' }, { value: 'admin_only', label: 'Only admins' }]} />
          </View>
        </View>

        {/* people */}
        {!editing && (
          <>
            <T variant="footnote" tone="secondary" weight="semibold" style={{ paddingHorizontal: 4, marginTop: 6 }}>
              Invite friends{invite.length ? ` · ${invite.length} picked` : ''}
            </T>
            {candidates.length === 0 ? (
              <T variant="callout" tone="secondary" style={{ paddingHorizontal: 4 }}>No friends to add yet. You can add people by username after it’s made.</T>
            ) : (
              <View style={{ backgroundColor: c.card, borderRadius: 20, overflow: 'hidden' }}>
                {candidates.map((f, i) => {
                  const on = invite.includes(f.username);
                  return (
                    <Press key={f.username} onPress={() => { haptic.select(); setInvite(v => (on ? v.filter(x => x !== f.username) : [...v, f.username])); }}
                      accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`Invite ${f.displayName}`} scaleTo={0.99}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: c.separator }}>
                      <Avatar name={f.displayName} color={f.avatarColor} size={36} />
                      <View style={{ flex: 1 }}>
                        <T variant="headline">{f.displayName}</T>
                        <T variant="footnote" tone="tertiary">@{f.username}</T>
                      </View>
                      <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? c.text : c.fillStrong} />
                    </Press>
                  );
                })}
              </View>
            )}
          </>
        )}

        {editing && admin && (
          <List style={{ marginTop: 14 }}>
            <Row label="Delete group" icon="trash-outline" tone="danger" chevron={false} onPress={() => setDeleting(true)} />
          </List>
        )}
        {!!error && <T variant="callout" tone="danger" style={{ paddingHorizontal: 4 }}>{error}</T>}
      </ScrollView>

      <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16 }}>
        <Button label={editing ? 'Save' : invite.length ? `Create and invite ${invite.length}` : 'Create group'} disabled={!name.trim() || busy} onPress={save} />
      </View>

      <Sheet visible={photoSheet} onClose={() => setPhotoSheet(false)} title="Group photo">
        <View style={{ gap: 8 }}>
          {Platform.OS !== 'web' && <Button label="Take a photo" icon="camera" kind="secondary" onPress={() => pickPhoto(true)} />}
          <Button label="Choose from library" icon="images" kind="secondary" onPress={() => pickPhoto(false)} />
          {!!photo && <Button label="Remove photo" icon="trash-outline" kind="plain" onPress={() => { setPhoto(null); setPhotoSheet(false); }} />}
        </View>
      </Sheet>

      <Sheet visible={deleting} onClose={() => setDeleting(false)} title="Delete this group?">
        <T variant="body" tone="secondary">It’s removed for you, with its goal and settings. This can’t be undone.</T>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
          <Button label="Cancel" kind="secondary" onPress={() => setDeleting(false)} style={{ flex: 1 }} />
          <Button label="Delete" style={{ flex: 1, backgroundColor: c.danger }}
            onPress={async () => { if (user && id) { await leaveOrDeleteGroup(user.id, id).catch(() => {}); setDeleting(false); router.dismissTo('/(tabs)/friends'); } }} />
        </View>
      </Sheet>
    </View>
  );
}
