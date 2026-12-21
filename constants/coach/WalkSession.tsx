import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import { useAuth } from '@/constants/AuthContext';
import { useRouteGuidance, type Guide } from './useRouteGuidance';
import type { ActivityType } from '@/constants/userProfile';
import { calculateScientificCaloriesBurned, metersToKm, metersToMiles } from '@/constants/userProfile';
import { saveWalk, type WalkRecord } from '@/constants/walkStorage';
import { addStepsToUserHistory } from '@/constants/stepsStorage';
import { syncMyProfileToSupabase } from '@/constants/socialEngine';

/**
 * One walk at a time, owned above the tabs so it keeps running while the person looks at other
 * screens. The mini bar over the tab bar and the full walk screen both read from here.
 */

export type WalkStatus = 'idle' | 'running' | 'paused' | 'finished';
export type GpsState = 'pending' | 'ok' | 'denied' | 'unavailable';
type Coord = { latitude: number; longitude: number; accuracy?: number; timestamp?: number };

interface WalkSessionValue {
  saving: boolean;
  activity: ActivityType;
  guidance: ReturnType<typeof useRouteGuidance>;
  status: WalkStatus;
  targetMinutes: number;
  elapsedSeconds: number;
  distanceMeters: number;
  route: Coord[];
  position: Coord | null;
  gps: GpsState;
  result: WalkRecord | null;
  /** A route picked on the map to follow, drawn under the walk. Cleared when the walk resets. */
  guide: Guide | null;
  setGuide: (g: Guide | null) => void;
  start: (targetMinutes: number, activity?: ActivityType) => void;
  pause: () => void;
  resume: () => void;
  finish: () => Promise<WalkRecord | null>;
  discard: () => void;
  reset: () => void;
}

const Ctx = createContext<WalkSessionValue | null>(null);

function haversine(a: Coord, b: Coord): number {
  const R = 6371e3;
  const p1 = (a.latitude * Math.PI) / 180;
  const p2 = (b.latitude * Math.PI) / 180;
  const dp = p2 - p1;
  const dl = ((b.longitude - a.longitude) * Math.PI) / 180;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function WalkSessionProvider({ children }: { children: React.ReactNode }) {
  const { user, profile } = useAuth();
  const [activity, setActivity] = useState<ActivityType>('walk');
  const [status, setStatus] = useState<WalkStatus>('idle');
  const [targetMinutes, setTarget] = useState(20);
  const [elapsedSeconds, setElapsed] = useState(0);
  const [distanceMeters, setDistance] = useState(0);
  const [route, setRoute] = useState<Coord[]>([]);
  const [position, setPosition] = useState<Coord | null>(null);
  const [gps, setGps] = useState<GpsState>('pending');
  const [result, setResult] = useState<WalkRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const finishBusy = useRef(false);
  const persisted = useRef<WalkRecord | null>(null);
  const lastRoutePoint = useRef<Coord | null>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const sessionOwner = useRef<string | null>(null);

  const guidance = useRouteGuidance(guide, position, status, activity, setGuide);
  const lastShared = useRef({ at: 0, status: 'idle' });
  useEffect(() => {
    if (!user || sessionOwner.current !== user.id || status === 'idle') return;
    if (lastShared.current.status === status && Date.now() - lastShared.current.at < 15000) return;
    lastShared.current = { at: Date.now(), status };
    // The shared helper enforces the user's privacy setting before writing coordinates.
    syncMyProfileToSupabase(user.id, { isWalkingNow: status === 'running', currentActivity: activity,
      ...(position ? { currentLocation: position } : {}), recentTrail: route.slice(-160), lastActive: 'Just now' }).catch(() => {});
  }, [user?.id, status, activity, position]);

  // time is measured from timestamps, not by counting ticks, so it stays right if the app sleeps
  const runningSince = useRef<number | null>(null);
  const banked = useRef(0);
  const sub = useRef<Location.LocationSubscription | null>(null);
  const statusRef = useRef<WalkStatus>('idle');
  statusRef.current = status;

  const seconds = () => Math.floor((banked.current + (runningSince.current ? Date.now() - runningSince.current : 0)) / 1000);

  useEffect(() => {
    if (status !== 'running') return;
    const t = setInterval(() => setElapsed(seconds()), 1000);
    return () => clearInterval(t);
  }, [status]);

  const stopWatching = () => { sub.current?.remove(); sub.current = null; };

  const watch = useCallback(async () => {
    const owner = sessionOwner.current;
    try {
      const { status: perm } = await Location.requestForegroundPermissionsAsync();
      if (!owner || owner !== sessionOwner.current) return;
      if (perm !== 'granted') { setGps('denied'); return; }
      const first = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null);
      if (owner !== sessionOwner.current) return;
      if (first) setPosition({ latitude: first.coords.latitude, longitude: first.coords.longitude });
      const watcher = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 2 },
        loc => {
          if (owner !== sessionOwner.current) return;
          const here = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
          setGps('ok');
          setPosition({ ...here, accuracy: loc.coords.accuracy ?? undefined, timestamp: loc.timestamp });
          if (statusRef.current !== 'running') return;
          // ignore fixes too rough to measure a walk with
          if (typeof loc.coords.accuracy === 'number' && loc.coords.accuracy > 40) return;
          const last = lastRoutePoint.current;
          if (last) {
            const d = haversine(last, here);
            if (d < 3 || d > 120) return;
            setDistance(x => x + d);
          }
          lastRoutePoint.current = here;
          setRoute(prev => [...prev, here]);
        },
      );
      if (owner !== sessionOwner.current) watcher.remove(); else sub.current = watcher;
      if (!first) setGps(Platform.OS === 'web' ? 'unavailable' : 'pending');
    } catch {
      setGps('unavailable');
    }
  }, []);

  const start = useCallback((minutes: number, kind: ActivityType = 'walk') => {
    if (statusRef.current === 'running' || statusRef.current === 'paused') return;
    if (!user) return;
    sessionOwner.current = user.id;
    persisted.current = null; lastRoutePoint.current = null;
    banked.current = 0;
    runningSince.current = Date.now();
    setActivity(kind); setGuide(null);
    setTarget(minutes);
    setElapsed(0); setDistance(0); setRoute([]); setResult(null); setGps('pending');
    statusRef.current = 'running'; setStatus('running');
    watch();
  }, [watch, user?.id]);

  const pause = useCallback(() => {
    if (statusRef.current !== 'running') return;
    banked.current = seconds() * 1000;
    runningSince.current = null;
    setElapsed(seconds());
    statusRef.current = 'paused'; setStatus('paused'); lastRoutePoint.current = null;
  }, []);

  const resume = useCallback(() => {
    if (statusRef.current !== 'paused') return;
    runningSince.current = Date.now();
    statusRef.current = 'running'; setStatus('running');
    if (!sub.current) watch();
  }, [watch]);

  const finish = useCallback(async () => {
    if (persisted.current) return persisted.current;
    if (finishBusy.current) return null;
    const secs = seconds();
    runningSince.current = null;
    banked.current = secs * 1000;
    stopWatching();
    lastRoutePoint.current = null;
    setElapsed(secs);
    statusRef.current = 'paused'; setStatus('paused');
    if (!user || sessionOwner.current !== user.id || secs < 30) { setResult(null); return null; }
    const mins = secs / 60;
    const calories = calculateScientificCaloriesBurned(profile.weightKg, profile.heightCm, profile.age, profile.gender, mins, distanceMeters, activity);
    const units = profile.unitSystem === 'us_customary' ? metersToMiles(distanceMeters) : metersToKm(distanceMeters);
    const pace = units > 0.03 ? `${Math.floor(mins / units)}'${String(Math.round(((mins / units) % 1) * 60)).padStart(2, '0')}"` : '--:--';
    // with a usable route, steps come from distance; without one, from a typical easy walking cadence
    const steps = activity === 'cycle' ? 0 : distanceMeters > 50 ? Math.round(distanceMeters * 1.31) : Math.round(mins * 100);
    finishBusy.current = true; setSaving(true);
    try {
      const rec = await saveWalk(user.id, { durationSeconds: secs, distanceMeters, calories, steps, avgPace: pace, activityType: activity, routeCoordinates: route });
      if (sessionOwner.current !== user.id) return null;
      persisted.current = rec;
      if (steps > 0) await addStepsToUserHistory(user.id, steps, rec.date).catch(() => {});
      setResult(rec); statusRef.current = 'finished'; setStatus('finished');
      return rec;
    } catch {
      setResult(null);
      return null;
    } finally { finishBusy.current = false; setSaving(false); }
  }, [user, profile, distanceMeters, route, activity]);

  const reset = useCallback(() => {
    stopWatching();
    sessionOwner.current = null;
    persisted.current = null; lastRoutePoint.current = null;
    runningSince.current = null; banked.current = 0;
    setStatus('idle'); setElapsed(0); setDistance(0); setRoute([]); setResult(null); setGuide(null); setPosition(null);
  }, []);

  useEffect(() => { if (sessionOwner.current && sessionOwner.current !== user?.id) reset(); }, [user?.id, reset]);

  useEffect(() => () => stopWatching(), []);

  const value = useMemo<WalkSessionValue>(() => ({
    saving, activity, guidance, status, targetMinutes, elapsedSeconds, distanceMeters, route, position, gps, result, guide, setGuide,
    start, pause, resume, finish, discard: reset, reset,
  }), [saving, activity, guidance, status, targetMinutes, elapsedSeconds, distanceMeters, route, position, gps, result, guide, start, pause, resume, finish, reset]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWalkSession(): WalkSessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWalkSession must be used inside WalkSessionProvider');
  return v;
}

export function formatClock(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
