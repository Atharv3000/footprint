import { useEffect, useRef, useState } from 'react';
import * as Speech from 'expo-speech';
import { createNavState, updateNavProgress, navConfigFor, markRerouteStarted, markRerouteFinished, recalculateReturnToPathRoute, DEFAULT_ROUTE_OPTIONS, type RealRouteResult, type RouteOptions } from '@/constants/realNavigationEngine';
import type { ActivityType } from '@/constants/userProfile';

export type Guide = { name: string; coords: { latitude: number; longitude: number }[]; route?: RealRouteResult; options?: RouteOptions };
export function useRouteGuidance(guide: Guide | null, position: { latitude: number; longitude: number; accuracy?: number; timestamp?: number } | null, status: string, activity: ActivityType, setGuide: (g: Guide | null) => void) {
  const [muted, setMuted] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [remainingMeters, setRemaining] = useState(0);
  const [rerouting, setRerouting] = useState(false);
  const nav = useRef(createNavState()); const busy = useRef(false); const latest = useRef({ guide, status }); latest.current = { guide, status };
  const lastSpoken = useRef('');
  useEffect(() => { nav.current = createNavState(); lastSpoken.current = ''; setInstruction(guide?.route?.steps?.[0]?.instruction ?? 'Follow the route'); }, [guide?.coords]);
  useEffect(() => {
    if (!guide?.route || !position || status !== 'running') return;
    const cfg = navConfigFor(activity);
    const update = updateNavProgress(nav.current, guide.route, position, cfg);
    nav.current = update.state; setRemaining(update.remainingM);
    const text = update.arrived ? 'You have arrived' : guide.route.steps?.[update.stepIdx]?.instruction ?? 'Follow the route';
    setInstruction(text);
    if (!muted && text !== lastSpoken.current) { lastSpoken.current = text; Speech.stop(); Speech.speak(text); }
    if (update.shouldReroute && !busy.current) {
      busy.current = true; setRerouting(true); nav.current = markRerouteStarted(nav.current, Date.now(), cfg);
      const routeBeingUsed = guide.route;
      recalculateReturnToPathRoute(position.latitude, position.longitude, routeBeingUsed, update.stepIdx, activity, guide.options ?? DEFAULT_ROUTE_OPTIONS, { progressAlongM: update.alongM })
        .then(route => {
          if (route && latest.current.guide?.route === routeBeingUsed && latest.current.status === 'running') setGuide({ ...guide, coords: route.coordinates, route });
          nav.current = markRerouteFinished(nav.current, !!route, Date.now(), cfg);
        }).catch(() => { nav.current = markRerouteFinished(nav.current, false, Date.now(), cfg); })
        .finally(() => { busy.current = false; setRerouting(false); });
    }
  }, [position, guide, status, activity, muted]);
  useEffect(() => { if (muted || status !== 'running') Speech.stop(); }, [muted, status]);
  useEffect(() => () => { Speech.stop(); }, []);
  return { instruction, remainingMeters, rerouting, muted, setMuted };
}
