import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DeviceEventEmitter, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useAuth } from '@/constants/AuthContext';
import { photoUri, pushPhoto, removeRemotePhoto, smallCopy, syncPhotos } from '@/constants/coach/photoSync';
import { localDate, parseLocalDate } from '@/constants/coach/store';
import { deleteProgressPhoto, loadProgressPhotos, saveProgressPhoto, type ProgressPhoto } from '@/constants/workoutStorage';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { Button, haptic, IconButton, Press, T, useCoachColors } from './ui';

export const PHOTOS_CHANGED = 'footprint:photos-changed';
/** A new photo is suggested once the last one is this old. */
export const PHOTO_EVERY_DAYS = 7;

const longDate = (iso: string) => parseLocalDate(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** Your progress photos, oldest first, kept in step with adds and deletes anywhere in the app. */
export function useProgressPhotos() {
  const { user } = useAuth();
  const [photos, setPhotos] = useState<ProgressPhoto[]>([]);
  const load = useCallback(() => {
    if (!user) { setPhotos([]); return; }
    loadProgressPhotos(user.id).then(p => setPhotos(p.map(x => ({ ...x, uri: photoUri(x.uri) })).sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? -1 : 1) : a.date < b.date ? -1 : 1)))).catch(() => {});
  }, [user]);
  useEffect(() => {
    load();
    // catch up with the copy saved to the account, both ways
    if (user) syncPhotos(user.id).then(changed => { if (changed) DeviceEventEmitter.emit(PHOTOS_CHANGED); });
    const sub = DeviceEventEmitter.addListener(PHOTOS_CHANGED, load);
    return () => sub.remove();
  }, [load]);
  const last = photos[photos.length - 1];
  const due = !last || (parseLocalDate(localDate()).getTime() - parseLocalDate(last.date).getTime()) / 86400000 >= PHOTO_EVERY_DAYS;
  return { photos, last, due };
}

/** Keep the picture somewhere that lasts: the app's own folder on a phone, a small copy in the browser. */
async function keep(uri: string): Promise<string> {
  if (Platform.OS === 'web') return smallCopy(uri);
  try {
    const dir = `${FileSystem.documentDirectory}progress/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
    const to = `${dir}${Date.now()}.jpg`;
    await FileSystem.copyAsync({ from: uri, to });
    return to;
  } catch { return uri; }
}

/**
 * Take a progress photo. If you want to match an earlier pose, pick any of your photos
 * and it sits faintly over the camera (an onion skin). It is off unless you choose one.
 */
export function PhotoCapture({ visible, onClose, photos, onSaved }: { visible: boolean; onClose: () => void; photos: ProgressPhoto[]; onSaved?: (p: ProgressPhoto) => void }) {
  const insets = useScreenInsets();
  const { user } = useAuth();
  const [permission, request] = useCameraPermissions();
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [ghost, setGhost] = useState<ProgressPhoto | null>(null);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => { if (!visible) { setGhost(null); setChoosing(false); setFull(false); } }, [visible]);
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState(false);
  const camera = useRef<CameraView>(null);

  // ask once, the first time; after a "no" the Allow button is the way back (asking again here would loop)
  useEffect(() => { if (visible && permission?.status === 'undetermined') request(); }, [visible, permission?.status, request]);

  const save = async (uri?: string | null) => {
    if (!uri || !user) return;
    setBusy(true);
    try {
      const saved = await saveProgressPhoto(user.id, { uri: await keep(uri), date: localDate() });
      // a browser can run out of room; then nothing was kept, and saying "saved" would be untrue
      const kept = (await loadProgressPhotos(user.id).catch(() => [])).some(p => p.id === saved.id);
      if (!kept) { setFull(true); return; }
      pushPhoto(user.id, saved);
      onSaved?.(saved);
      DeviceEventEmitter.emit(PHOTOS_CHANGED);
      haptic.success();
      onClose();
    } finally { setBusy(false); }
  };
  const taking = useRef(false);
  const shoot = async () => {
    if (busy || taking.current) return; // a double tap must not save two photos
    taking.current = true;
    haptic.tap();
    try { const p = await camera.current?.takePictureAsync({ quality: 0.7, exif: false }); await save(p?.uri); } catch { setBusy(false); } finally { taking.current = false; }
  };
  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    if (!r.canceled) await save(r.assets[0]?.uri);
  };

  const live = !!permission?.granted;
  const round = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, on?: boolean) => (
    <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={on == null ? undefined : { selected: on }}
      style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#ffffff' : 'rgba(255,255,255,0.16)' }}>
      <Ionicons name={icon} size={21} color={on ? '#111113' : '#ffffff'} />
    </Press>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#000000' }}>
        {visible && live && <CameraView ref={camera} key={facing} facing={facing} mirror={facing === 'front'} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />}
        {ghost && <Image source={{ uri: ghost.uri }} resizeMode="cover" pointerEvents="none" accessibilityIgnoresInvertColors
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%', opacity: live ? 0.35 : 0.5 }} />}

        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {round('close', 'Close', onClose)}
          <View style={{ flex: 1, alignItems: 'center' }}>
            {full ? <T variant="footnote" weight="semibold" color="#ffffff">No room left here for another photo</T>
              : ghost && <T variant="footnote" weight="semibold" color="#ffffff">Over {longDate(ghost.date)}</T>}
          </View>
          <View style={{ width: 48 }} />
        </View>

        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 }}>
          {!live && (
            <>
              <T variant="headline" color="#ffffff" style={{ textAlign: 'center' }}>{permission && !permission.canAskAgain ? 'Camera is switched off for Footprint' : 'Allow the camera to take a photo here'}</T>
              {permission?.canAskAgain !== false && <Button label="Allow camera" icon="camera" onPress={() => request()} />}
            </>
          )}
        </View>

        {choosing && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 14 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
            <Press onPress={() => { haptic.select(); setGhost(null); setChoosing(false); }} accessibilityRole="button" accessibilityLabel="No overlay" accessibilityState={{ selected: !ghost }}
              style={{ width: 56, height: 74, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 2, borderColor: !ghost ? '#ffffff' : 'transparent' }}>
              <Ionicons name="ban" size={20} color="#ffffff" />
            </Press>
            {[...photos].reverse().map(p => (
              <Press key={p.id} onPress={() => { haptic.select(); setGhost(p); setChoosing(false); }} accessibilityRole="button" accessibilityLabel={`Overlay ${longDate(p.date)}`} accessibilityState={{ selected: ghost?.id === p.id }}
                style={{ width: 56, height: 74, borderRadius: 12, overflow: 'hidden', borderWidth: 2, borderColor: ghost?.id === p.id ? '#ffffff' : 'transparent' }}>
                <Image source={{ uri: p.uri }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
              </Press>
            ))}
          </ScrollView>
        )}
        <View style={{ paddingBottom: insets.bottom + 22, paddingHorizontal: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          {round('images', 'Choose from library', pick)}
          <Press onPress={shoot} disabled={!live || busy} accessibilityRole="button" accessibilityLabel="Take photo"
            style={{ width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#ffffff', alignItems: 'center', justifyContent: 'center', opacity: live && !busy ? 1 : 0.35 }}>
            <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: '#ffffff' }} />
          </Press>
          <View style={{ gap: 10 }}>
            {photos.length > 0 && round('layers', 'Overlay an earlier photo', () => { haptic.select(); setChoosing(v => !v); }, !!ghost)}
            {round('camera-reverse', 'Flip camera', () => { haptic.select(); setFacing(f => (f === 'front' ? 'back' : 'front')); })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const FRAME_MS = 320;

/** A named set of photos that belong together ("Front", "Side", "Bulk 2026"). A photo can be in several. */
export interface PhotoSet { id: string; name: string; photoIds: string[] }
const SETS_KEY = (uid: string) => `@footprint_photo_sets_v1_${uid}`;

const SETS_CHANGED = 'footprint:photo-sets-changed';

function usePhotoSets() {
  const { user } = useAuth();
  const [sets, setSets] = useState<PhotoSet[]>([]);
  const uid = user?.id;
  useEffect(() => {
    if (!uid) { setSets([]); return; }
    const load = () => { AsyncStorage.getItem(SETS_KEY(uid)).then(raw => setSets(raw ? JSON.parse(raw) : [])).catch(() => {}); };
    load();
    // the viewer can be open in two places (Train and the calendar); each must see the other's changes
    const sub = DeviceEventEmitter.addListener(SETS_CHANGED, load);
    return () => sub.remove();
  }, [uid]);
  /** Change the sets. Works from what is saved, not from what this screen last saw, so nothing made elsewhere is lost. */
  const change = useCallback((fn: (sets: PhotoSet[]) => PhotoSet[]) => {
    setSets(fn);
    if (!uid) return;
    AsyncStorage.getItem(SETS_KEY(uid))
      .then(raw => AsyncStorage.setItem(SETS_KEY(uid), JSON.stringify(fn(raw ? JSON.parse(raw) : []))))
      .then(() => DeviceEventEmitter.emit(SETS_CHANGED))
      .catch(() => {});
  }, [uid]);
  return { sets, change };
}

/**
 * Look through your photos one at a time, or press Replay to flick through them like a stop-motion.
 * Photos can be linked into named sets; with a set chosen, everything here (the strip, Replay, the
 * photos offered as a camera overlay, where a new photo goes) is about that set.
 */
export function PhotoViewer({ visible, onClose, photos: everything, startId }: { visible: boolean; onClose: () => void; photos: ProgressPhoto[]; startId?: string }) {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user } = useAuth();
  const { sets, change } = usePhotoSets();
  const [setId, setSetId] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [adding, setAdding] = useState(false);
  // linking: picking which photos go in a set (a new one, or the one that is open)
  const [linking, setLinking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [naming, setNaming] = useState<'new' | 'edit' | null>(null);
  const [name, setName] = useState('');
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const current = sets.find(s => s.id === setId) ?? null;
  const photos = useMemo(() => (current ? everything.filter(p => current.photoIds.includes(p.id)) : everything), [everything, current]);
  const n = photos.length;

  useEffect(() => {
    if (!visible) { setPlaying(false); setLinking(false); setNaming(null); return; }
    const i = startId ? photos.findIndex(p => p.id === startId) : -1;
    setAt(i >= 0 ? i : Math.max(0, n - 1));
    // only when it opens, or the set changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, startId, setId]);
  const count = useRef(n);
  useEffect(() => { if (n > count.current) setAt(n - 1); else if (at > n - 1) setAt(Math.max(0, n - 1)); count.current = n; }, [n, at]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setAt(i => { if (i >= n - 1) { setPlaying(false); return i; } return i + 1; }), FRAME_MS);
    return () => clearInterval(id);
  }, [playing, n]);
  useEffect(() => { if (!linking) strip.current?.scrollTo({ x: Math.max(0, at * 58 - 120), animated: !playing }); }, [at, playing, linking]);

  const cur = photos[Math.min(at, n - 1)];
  const first = photos[0];
  const daysIn = cur && first ? Math.round((parseLocalDate(cur.date).getTime() - parseLocalDate(first.date).getTime()) / 86400000) : 0;
  const replay = () => { haptic.tap(); if (playing) { setPlaying(false); return; } setAt(0); setPlaying(true); };
  const remove = async () => {
    if (!user || !cur) return;
    haptic.tap();
    await deleteProgressPhoto(user.id, cur.id);
    removeRemotePhoto(user.id, cur);
    const gone = cur.id;
    change(ss => ss.map(s => ({ ...s, photoIds: s.photoIds.filter(id => id !== gone) })));
    DeviceEventEmitter.emit(PHOTOS_CHANGED);
  };

  const startLinking = () => { haptic.select(); setPlaying(false); setPicked(current ? current.photoIds.filter(id => everything.some(p => p.id === id)) : cur ? [cur.id] : []); setLinking(true); };
  const finishLinking = () => {
    haptic.tap();
    if (current) { const id = current.id, ids = picked; change(ss => ss.map(s => (s.id === id ? { ...s, photoIds: ids } : s))); setLinking(false); return; }
    setName(''); setNaming('new');
  };
  const saveName = () => {
    const label = name.trim().slice(0, 30);
    if (!label) return;
    if (naming === 'new') {
      const id = `set_${Date.now().toString(36)}`;
      const ids = picked;
      change(ss => [...ss.filter(s => s.id !== id), { id, name: label, photoIds: ids }]);
      setSetId(id); setLinking(false);
    } else if (current) { const id = current.id; change(ss => ss.map(s => (s.id === id ? { ...s, name: label } : s))); }
    haptic.success(); setNaming(null);
  };
  const deleteSet = () => { if (!current) return; haptic.tap(); const id = current.id; change(ss => ss.filter(s => s.id !== id)); setSetId(null); setNaming(null); };

  const chip = (key: string, label: string, on: boolean, onPress: () => void, icon?: keyof typeof Ionicons.glyphMap) => (
    <Press key={key} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} scaleTo={0.96}
      style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: on ? c.text : c.card }}>
      {icon && <Ionicons name={icon} size={15} color={on ? c.bg : c.text} />}
      <T variant="footnote" weight="semibold" color={on ? c.bg : c.text} numberOfLines={1}>{label}</T>
    </Press>
  );
  const shownInStrip = linking ? everything : photos;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 10 }}>
          <IconButton icon="close" label="Close" onPress={onClose} size={38} tone="card" />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <T variant="headline" num>{linking ? (current ? `Photos in ${current.name}` : 'Choose photos to link') : cur ? longDate(cur.date) : current ? current.name : 'Progress photos'}</T>
            {!linking && cur && n > 1 && <T variant="footnote" tone="secondary" num>{at + 1} of {n}{daysIn > 0 ? ` · day ${daysIn + 1}` : ''}</T>}
            {linking && <T variant="footnote" tone="secondary" num>{picked.length} chosen</T>}
          </View>
          {cur && !playing && !linking ? <IconButton icon="trash-outline" label="Delete this photo" onPress={remove} size={38} tone="card" /> : <View style={{ width: 38 }} />}
        </View>

        {/* sets: All, each named set, and a way to make or edit one */}
        {!linking && everything.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginTop: 12 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}>
            {chip('all', 'All', !current, () => { haptic.select(); setPlaying(false); setSetId(null); })}
            {sets.map(s => chip(s.id, s.name, s.id === setId, () => { haptic.select(); setPlaying(false); setSetId(s.id); }))}
            {current
              ? chip('edit', 'Edit', false, () => { haptic.select(); setName(current.name); setNaming('edit'); }, 'pencil')
              : everything.length > 1 && chip('link', 'Link photos', false, startLinking, 'link')}
          </ScrollView>
        )}

        <Pressable onPress={() => playing && setPlaying(false)} style={{ flex: 1, margin: 16, borderRadius: 24, overflow: 'hidden', backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
          {n === 0 && (
            <View style={{ alignItems: 'center', gap: 8, paddingHorizontal: 32 }}>
              <Ionicons name="images-outline" size={34} color={c.text3} />
              <T variant="callout" tone="secondary" style={{ textAlign: 'center' }}>{current ? 'No photos in this set yet. Add one, or press Edit to choose some.' : 'Take one now and another next week, then replay them to see the change.'}</T>
            </View>
          )}
          {/* the next few frames are loaded ahead, so the replay flicks through without gaps; not all of them, a year of photos would not fit in a phone's memory */}
          {photos.map((p, i) => (playing ? i >= at - 1 && i <= at + 4 : Math.abs(i - at) <= 1) && (
            <Image key={p.id} source={{ uri: p.uri }} resizeMode="cover" accessibilityIgnoresInvertColors accessibilityLabel={`Progress photo, ${longDate(p.date)}`}
              style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%', opacity: i === at ? 1 : 0 }} />
          ))}
        </Pressable>

        {(linking || n > 1) && (
          <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}>
            {shownInStrip.map((p, i) => {
              const on = linking ? picked.includes(p.id) : i === at;
              return (
                <Press key={p.id} scaleTo={0.94} accessibilityRole={linking ? 'checkbox' : 'button'} accessibilityState={linking ? { checked: on } : undefined} accessibilityLabel={longDate(p.date)}
                  onPress={() => { haptic.select(); if (linking) setPicked(v => (v.includes(p.id) ? v.filter(x => x !== p.id) : [...v, p.id])); else { setPlaying(false); setAt(i); } }}
                  style={{ width: 52, height: 68, borderRadius: 12, overflow: 'hidden', backgroundColor: c.fill, opacity: on ? 1 : 0.45 }}>
                  <Image source={{ uri: p.uri }} resizeMode="cover" style={{ width: 52, height: 68 }} />
                  {linking && on && (
                    <View style={{ position: 'absolute', right: 4, bottom: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="checkmark" size={14} color={c.onAccent} />
                    </View>
                  )}
                </Press>
              );
            })}
          </ScrollView>
        )}

        {linking ? (
          <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 14 }}>
            <Button kind="secondary" label="Cancel" onPress={() => setLinking(false)} style={{ flex: 1 }} />
            <Button icon="link" label={current ? 'Save' : `Link ${picked.length}`} disabled={!current && picked.length < 2} onPress={finishLinking} style={{ flex: 1 }} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 14 }}>
            {n > 1 && <Button kind="secondary" icon={playing ? 'pause' : 'play'} label={playing ? 'Stop' : 'Replay'} onPress={replay} style={{ flex: 1 }} />}
            <Button icon="camera" label="Add photo" onPress={() => { setPlaying(false); setAdding(true); }} style={{ flex: 1 }} />
          </View>
        )}
      </View>

      <PhotoCapture visible={adding} onClose={() => setAdding(false)} photos={photos.length ? photos : everything}
        onSaved={p => { if (current) { const id = current.id; change(ss => ss.map(s => (s.id === id && !s.photoIds.includes(p.id) ? { ...s, photoIds: [...s.photoIds, p.id] } : s))); } }} />

      {/* drawn inside this screen rather than as another pop-up on top of it */}
      {!!naming && (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' }}>
          <Pressable onPress={() => setNaming(null)} accessibilityLabel="Close" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.scrim }} />
          <View style={{ backgroundColor: c.isDark ? '#141417' : c.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 20, paddingHorizontal: 20, paddingBottom: insets.bottom + 24, gap: 14 }}>
            <T variant="title">{naming === 'new' ? 'Name this set' : 'Edit set'}</T>
            <View style={{ gap: 10 }}>
              <View style={{ height: 52, borderRadius: 16, backgroundColor: c.fill, paddingHorizontal: 14, justifyContent: 'center' }}>
                <TextInput value={name} onChangeText={setName} placeholder="Front, Side, Back…" placeholderTextColor={c.text3} maxLength={30} autoFocus returnKeyType="done" onSubmitEditing={saveName}
                  accessibilityLabel="Set name" style={{ color: c.text, fontSize: 16, padding: 0 }} />
              </View>
              <Button label={naming === 'new' ? 'Save set' : 'Save name'} disabled={!name.trim()} onPress={saveName} />
              {naming === 'edit' && (
                <>
                  <Button kind="secondary" icon="images" label="Choose photos" onPress={() => { setNaming(null); startLinking(); }} />
                  <Button kind="plain" label="Delete set (photos stay)" onPress={deleteSet} />
                </>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      )}
    </Modal>
  );
}

/** Photos by day, for dotting a calendar. */
export function usePhotoDays(photos: ProgressPhoto[]) {
  return useMemo(() => {
    const out: Record<string, ProgressPhoto> = {};
    for (const p of photos) out[p.date] = p;
    return out;
  }, [photos]);
}
