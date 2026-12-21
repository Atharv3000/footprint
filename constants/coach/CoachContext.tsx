import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState, DeviceEventEmitter } from 'react-native';
import { useAuth } from '@/constants/AuthContext';
import { loadWaterHistory, saveDailyWater } from '@/constants/nutritionStorage';
import { loadWalks, WALKS_CHANGED, type WalkRecord } from '@/constants/walkStorage';
import { loadWorkoutLogs, WORKOUT_LOGS_CHANGED, type WorkoutLogEntry } from '@/constants/workoutStorage';
import { planDay, streak, type DayPlan, type History, type TaskKind } from './plan';
import {
  COACH_CHANGED, loadDayRecords, loadPlanSettings, localDate, savePlanSettings, updateDay,
  type Checkin, type DayRecord, type Feel, type PlanSettings,
} from './store';

interface CoachValue {
  ready: boolean;
  userId: string | null;
  settings: PlanSettings | null;
  history: History;
  today: string;
  plan: DayPlan | null;
  streak: number;
  record: DayRecord;
  savePlan: (settings: PlanSettings) => Promise<void>;
  toggleTask: (id: TaskKind) => Promise<void>;
  setFeel: (id: TaskKind, feel: Feel) => Promise<void>;
  completeSession: (id: TaskKind, minutes: number) => Promise<void>;
  saveCheckin: (checkin: Omit<Checkin, 'at'>) => Promise<void>;
  addWater: (glasses: number) => Promise<void>;
  setFullDay: (full: boolean) => Promise<void>;
  refresh: () => void;
}

const EMPTY: History = { records: {}, walks: [], logs: [] };
const Ctx = createContext<CoachValue | null>(null);

export function CoachProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<PlanSettings | null>(null);
  const [records, setRecords] = useState<Record<string, DayRecord>>({});
  const [walks, setWalks] = useState<WalkRecord[]>([]);
  const [logs, setLogs] = useState<WorkoutLogEntry[]>([]);
  const [today, setToday] = useState(localDate());
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick(t => t + 1), []);

  useEffect(() => {
    if (!uid) { setReady(false); setSettings(null); return; }
    let alive = true;
    Promise.all([loadPlanSettings(uid), loadDayRecords(uid), loadWalks(uid), loadWorkoutLogs(uid), loadWaterHistory()])
      .then(([s, r, w, l, water]) => {
        if (!alive) return;
        const merged = { ...r };
        for (const [date, ml] of Object.entries(water)) if (merged[date]?.water === undefined) merged[date] = { ...(merged[date] ?? { date, done: {} }), water: ml / 250 };
        setSettings(s); setRecords(merged); setWalks(w || []); setLogs(l || []); setReady(true);
      })
      .catch(() => alive && setReady(true));
    return () => { alive = false; };
  }, [uid, tick]);

  useEffect(() => {
    const subs = [COACH_CHANGED, WALKS_CHANGED, WORKOUT_LOGS_CHANGED].map(e => DeviceEventEmitter.addListener(e, refresh));
    // roll over to the new day while the app stays open
    const timer = setInterval(() => setToday(d => (d === localDate() ? d : localDate())), 30_000);
    const app = AppState.addEventListener('change', s => { if (s === 'active') { setToday(localDate()); refresh(); } });
    return () => { subs.forEach(s => s.remove()); clearInterval(timer); app.remove(); };
  }, [refresh]);

  const history = useMemo<History>(() => ({ records, walks, logs }), [records, walks, logs]);
  const plan = useMemo(() => (settings ? planDay(settings, history, today) : null), [settings, history, today]);
  const streakDays = useMemo(() => (settings ? streak(settings, history, today) : 0), [settings, history, today]);
  const record = records[today] || { date: today, done: {} };

  const value = useMemo<CoachValue>(() => {
    const day = (change: (d: DayRecord) => DayRecord) => (uid ? updateDay(uid, today, change) : Promise.resolve());
    return {
      ready, userId: uid, settings, history, today, plan, streak: streakDays, record,
      savePlan: async s => { if (uid) { setSettings(s); await savePlanSettings(uid, s); } },
      toggleTask: id => day(d => {
        const done = { ...d.done };
        if (done[id]) delete done[id]; else done[id] = new Date().toISOString();
        return { ...d, done };
      }),
      setFeel: (id, feel) => day(d => ({ ...d, feel: { ...(d.feel || {}), [id]: feel } })),
      completeSession: (id, minutes) => day(d => ({
        ...d, done: { ...d.done, [id]: new Date().toISOString() }, minutes: { ...(d.minutes || {}), [id]: minutes },
      })),
      saveCheckin: c => day(d => ({ ...d, checkin: { ...c, at: new Date().toISOString() } })),
      addWater: n => day(d => {
        const water = Math.max(0, (d.water ?? record.water ?? 0) + n);
        // keep the nutrition log's water total in step (a glass is 250 ml)
        saveDailyWater(today, water * 250).catch(() => {});
        return { ...d, water };
      }),
      setFullDay: full => day(d => ({ ...d, fullDay: full })),
      refresh,
    };
  }, [ready, uid, settings, history, today, plan, streakDays, record, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCoach(): CoachValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCoach must be used inside CoachProvider');
  return v;
}
