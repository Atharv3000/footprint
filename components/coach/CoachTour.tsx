import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { BackHandler, DeviceEventEmitter, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { loadTutorialForAccount } from '@/constants/onboardingStorage';
import type { TutorialRect, TutorialState } from '@/constants/onboardingMachine';
import { ForcedOnboardingOverlay } from '@/components/ForcedOnboardingOverlay';

export const REPLAY_COACH_TOUR = 'footprint:replay-coach-tour';
const STEPS = [
  { id: 'index', label: 'Today', dialogue: ['Hi, I’m Pip! Your daily plan lives here. Workouts and everyday tools sit below it.', 'More tools holds the extras, so your home stays simple. Tap Today.'] },
  { id: 'progress', label: 'Progress', dialogue: ['Progress shows your real logs and charts. Open its menu for photo comparisons, individual lifts and race insights.'] },
  { id: 'friends', label: 'Friends', dialogue: ['Friends and groups are here. Challenges opens country quests, calorie challenges and shared goals.'] },
  { id: 'you', label: 'You', dialogue: ['Your profile, targets and settings live here. You can edit your details or replay this guide whenever you like.'] },
  { id: 'map', label: 'Map', dialogue: ['Start a walk here. Route options also offer running, cycling and navigation. Hold the map button later for quick actions.'] },
] as const;
type Entry = { ref: React.RefObject<any>; activate: () => void };
const Context = createContext<{ register: (id: string, entry: Entry) => () => void } | null>(null);

export function CoachTourTarget({ id, activate, children }: { id: string; activate: () => void; children: React.ReactNode }) {
  const ctx = useContext(Context); const ref = useRef<any>(null); const action = useRef(activate); action.current = activate;
  useEffect(() => ctx?.register(id, { ref, activate: () => action.current() }), [ctx, id]);
  // A flex-only column collapses its flex child to zero height under native Yoga.
  return <View ref={ref} collapsable={false} style={{ flex: 1, height: 50, flexDirection: 'row' }}>{children}</View>;
}

export function CoachTour({ children }: { children: React.ReactNode }) {
  const { user, profile } = useAuth(); const dimensions = useWindowDimensions();
  const { settings } = useCoach();
  const root = useRef<any>(null); const registry = useRef(new Map<string, Entry>());
  const [state, setState] = useState<TutorialState>({ step: 0, line: 0, phase: 'done' });
  const [target, setTarget] = useState<TutorialRect | null>(null); const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [preview, setPreview] = useState(false);
  const key = user ? `@footprint_coach_tour_v1:${user.id}` : null;
  const register = useCallback((id: string, entry: Entry) => { registry.current.set(id, entry); return () => { if (registry.current.get(id) === entry) registry.current.delete(id); }; }, []);
  const context = useRef({ register }).current;
  const begin = () => { router.navigate('/(tabs)'); setTarget(null); setState({ step: 0, line: 0, phase: 'read' }); };
  useEffect(() => {
    let live = true; setState({ step: 0, line: 0, phase: 'done' });
    if (key && user && profile.hasCompletedSetup && settings) Promise.all([AsyncStorage.getItem(key), loadTutorialForAccount(user.id)]).then(([done, eligible]) => {
      if (live && !done && eligible) begin();
    }).catch(() => {});
    return () => { live = false; };
  }, [key, profile.hasCompletedSetup, !!settings]);
  useEffect(() => { const sub = DeviceEventEmitter.addListener(REPLAY_COACH_TOUR, () => { setPreview(true); begin(); }); return () => sub.remove(); }, []);
  const finishTour = () => {
    setState(s => ({ ...s, phase: 'done' })); setPreview(false); setTarget(null);
    if (key) AsyncStorage.setItem(key, 'done').catch(() => {});
  };
  const active = state.phase !== 'done';
  useEffect(() => {
    if (!active) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => true);
    let alive = true;
    const measure = () => root.current?.measureInWindow((x: number, y: number, width: number, height: number) => {
      if (!alive) return;
      setFrame(old => old.width === width && old.height === height ? old : { width, height });
      registry.current.get(STEPS[state.step].id)?.ref.current?.measureInWindow((tx: number, ty: number, tw: number, th: number) => {
        if (alive && tw > 0 && th > 0) setTarget({ x: tx - x, y: ty - y, width: tw, height: th });
      });
    });
    setTarget(null); measure(); const timer = setInterval(measure, 250);
    return () => { alive = false; clearInterval(timer); back.remove(); };
  }, [active, state.step, dimensions.width, dimensions.height]);
  return <Context.Provider value={context}><View ref={root} style={{ flex: 1 }}>{children}
    {active && <ForcedOnboardingOverlay state={state} content={STEPS[state.step]} target={target} width={frame.width || dimensions.width} height={frame.height || dimensions.height}
      totalSteps={STEPS.length} stepNumber={state.step + 1} onSkip={finishTour} onClose={preview ? () => { setPreview(false); setState(s => ({ ...s, phase: 'done' })); } : undefined}
      onRead={() => setState(s => s.line + 1 < STEPS[s.step].dialogue.length ? { ...s, line: s.line + 1 } : { ...s, phase: 'act' })}
      onTarget={() => {
        if (state.phase !== 'act' || !target) return;
        const entry = registry.current.get(STEPS[state.step].id); if (!entry) return;
        entry.activate();
        if (state.step + 1 === STEPS.length) { setState(s => ({ ...s, phase: 'done' })); if (key && !preview) AsyncStorage.setItem(key, 'done').catch(() => {}); setPreview(false); }
        else { setTarget(null); setState({ step: state.step + 1, line: 0, phase: 'read' }); }
      }} />}
  </View></Context.Provider>;
}
