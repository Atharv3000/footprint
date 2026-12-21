import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { isSupabaseConfigured, supabase } from '@/constants/supabaseClient';
import type { ProgressPhoto } from '@/constants/workoutStorage';

/**
 * Progress photos are kept on the device and copied to a private folder in the account
 * (Supabase Storage bucket `progress-photos`, one folder per person, readable only by them),
 * so they come back after a reinstall or on a new phone. Needs supabase/2026-12-14-progress-photos.sql.
 * Everything here fails quietly: with no bucket or no signal the photos simply stay on the device.
 *
 * Deleting leaves a small marker in the account (`<uid>/deleted/<file>`), so a photo deleted on one
 * device is removed from the others instead of being sent back up by them. A photo only ever
 * disappears from a device because of such a marker, never just because the account lacks it.
 */
const BUCKET = 'progress-photos';
const KEY = (uid: string) => `@stridetrack_progress_photos_${uid}`;
const fileOf = (p: ProgressPhoto) => `${p.date}_${p.id}.jpg`;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function bytesOf(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) | ((B64.indexOf(clean[i + 2]) & 63) << 6) | (B64.indexOf(clean[i + 3]) & 63);
    out[o++] = (n >> 16) & 255;
    if (i + 2 < clean.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < clean.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

async function read(uri: string): Promise<Uint8Array | null> {
  try {
    if (uri.startsWith('data:')) return bytesOf(uri.slice(uri.indexOf(',') + 1));
    if (Platform.OS === 'web' || /^https?:/.test(uri)) return new Uint8Array(await (await fetch(uri)).arrayBuffer());
    return bytesOf(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }));
  } catch { return null; }
}

const dataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

const GONE_KEY = (uid: string) => `@footprint_photos_deleted_${uid}`;
const gone = async (uid: string): Promise<string[]> => { try { return JSON.parse((await AsyncStorage.getItem(GONE_KEY(uid))) ?? '[]'); } catch { return []; } };

/**
 * Phone photos live in the app's own folder, and iOS moves that folder on every app update, so the
 * full path saved last month can point nowhere. Rebuild it from the file name.
 */
export function photoUri(uri: string): string {
  if (Platform.OS === 'web' || !uri.startsWith('file:') || !FileSystem.documentDirectory) return uri;
  const m = uri.match(/\/progress\/([^/]+)$/);
  return m ? `${FileSystem.documentDirectory}progress/${m[1]}` : uri;
}

/** A browser has only a few MB for everything the app keeps, so photos are held there as small copies. */
export function smallCopy(uri: string): Promise<string> {
  if (Platform.OS !== 'web') return Promise.resolve(uri);
  return new Promise(resolve => {
    const img = new (globalThis as any).Image();
    img.onload = () => {
      try {
        const k = Math.min(1, 900 / Math.max(img.width, img.height));
        const cv = (globalThis as any).document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL('image/jpeg', 0.72));
      } catch { resolve(uri); }
    };
    img.onerror = () => resolve(uri);
    img.src = uri;
  });
}

/** Copy one photo up to the account. */
export async function pushPhoto(uid: string, p: ProgressPhoto): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  try {
    const body = await read(photoUri(p.uri));
    if (!body) return false;
    const { error } = await supabase.storage.from(BUCKET).upload(`${uid}/${fileOf(p)}`, body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer, { contentType: 'image/jpeg', upsert: true });
    return !error;
  } catch { return false; }
}

/** Take a photo out of the account and leave the marker that tells this person's other devices. */
async function removeRemote(uid: string, name: string): Promise<boolean> {
  try {
    const mark = await supabase.storage.from(BUCKET).upload(`${uid}/deleted/${name}`, new Uint8Array([1]).buffer as ArrayBuffer, { contentType: 'application/octet-stream', upsert: true });
    const del = await supabase.storage.from(BUCKET).remove([`${uid}/${name}`]);
    return !mark.error && !del.error;
  } catch { return false; }
}

/** Call when a photo is deleted here. Remembered on the device first, so it still happens if there is no signal now. */
export async function removeRemotePhoto(uid: string, p: ProgressPhoto): Promise<void> {
  if (/^demo_/.test(p.id)) return;
  const name = fileOf(p);
  try {
    const list = await gone(uid);
    if (!list.includes(name)) await AsyncStorage.setItem(GONE_KEY(uid), JSON.stringify([...list, name]));
  } catch { /* the sync will not know; the photo may come back once */ }
  if (isSupabaseConfigured) await removeRemote(uid, name);
}

const running: Record<string, Promise<boolean> | undefined> = {};
const lastRun: Record<string, number> = {};

async function fetchPhoto(uid: string, name: string, id: string): Promise<string | null> {
  try {
    const got = await supabase.storage.from(BUCKET).download(`${uid}/${name}`);
    if (got.error || !got.data) return null;
    const uri = await dataUrl(got.data);
    if (Platform.OS === 'web') return await smallCopy(uri);
    const dir = `${FileSystem.documentDirectory}progress/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
    const to = `${dir}${id}.jpg`;
    await FileSystem.writeAsStringAsync(to, uri.slice(uri.indexOf(',') + 1), { encoding: FileSystem.EncodingType.Base64 });
    return to;
  } catch { return null; }
}

/** Two-way catch-up: send what the account lacks, fetch what this device lacks, apply deletes. Resolves true when the photos here changed. */
export function syncPhotos(uid: string): Promise<boolean> {
  if (!isSupabaseConfigured) return Promise.resolve(false);
  const going = running[uid];
  if (going) return going;
  if (Date.now() - (lastRun[uid] ?? 0) < 60000) return Promise.resolve(false);
  const run = (async () => {
    let changed = false;
    try {
      const { data, error } = await supabase.storage.from(BUCKET).list(uid, { limit: 1000 });
      if (error || !data) return false;
      const remote = new Set(data.map(f => f.name));
      const marks = await supabase.storage.from(BUCKET).list(`${uid}/deleted`, { limit: 1000 });
      const marked = new Set((marks.data ?? []).map(f => f.name));
      const mine = await gone(uid);
      // deletes made here that have not reached the account yet
      for (const name of mine) if (!marked.has(name) || remote.has(name)) { if (await removeRemote(uid, name)) { marked.add(name); remote.delete(name); } }
      const deleted = new Set([...marked, ...mine]);

      const readLocal = async (): Promise<ProgressPhoto[]> => { const raw = await AsyncStorage.getItem(KEY(uid)); return raw ? JSON.parse(raw) : []; };
      let local = await readLocal();
      // deleted on another device: take it out here too
      if (local.some(p => deleted.has(fileOf(p)))) {
        local = (await readLocal()).filter(p => !deleted.has(fileOf(p)));
        await AsyncStorage.setItem(KEY(uid), JSON.stringify(local));
        changed = true;
      }
      for (const p of local) if (!remote.has(fileOf(p)) && !/^demo_/.test(p.id)) await pushPhoto(uid, p);

      const have = new Map(local.map(p => [fileOf(p), p]));
      for (const name of remote) {
        const m = name.match(/^(\d{4}-\d{2}-\d{2})_(.+)\.jpg$/);
        if (!m || deleted.has(name)) continue;
        const held = have.get(name);
        if (held) {
          // the record is here but its file is not (a restored backup, a cleared folder): fetch the picture again
          if (Platform.OS === 'web' || !held.uri.startsWith('file:')) continue;
          const info = await FileSystem.getInfoAsync(photoUri(held.uri)).catch(() => null);
          if (!info || info.exists) continue;
          const uri = await fetchPhoto(uid, name, m[2]);
          if (!uri) continue;
          await AsyncStorage.setItem(KEY(uid), JSON.stringify((await readLocal()).map(p => (p.id === held.id ? { ...p, uri } : p))));
          changed = true;
          continue;
        }
        const uri = await fetchPhoto(uid, name, m[2]);
        if (!uri) continue;
        // saved one at a time, so one failure (a full browser store, a dropped connection) does not lose the rest
        const now = await readLocal();
        if (now.some(p => p.id === m[2])) continue;
        try { await AsyncStorage.setItem(KEY(uid), JSON.stringify([...now, { id: m[2], userId: uid, uri, date: m[1], createdAt: `${m[1]}T12:00:00.000Z` }])); } catch { break; }
        changed = true;
      }
      return changed;
    } catch { return changed; } finally { lastRun[uid] = Date.now(); running[uid] = undefined; }
  })();
  running[uid] = run;
  return run;
}
