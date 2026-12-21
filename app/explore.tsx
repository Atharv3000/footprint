import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ActivityType } from '@/constants/userProfile';
import { ActivityIndicator, Keyboard, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import MapView, { Marker, Polyline } from 'react-native-maps';
import Svg, { Polyline as SvgLine } from 'react-native-svg';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import { loadCheers, saveCheer } from '@/constants/coach/store';
import { formatClock, useWalkSession } from '@/constants/coach/WalkSession';
import { getLocationPrivacy, loadFriends, type FriendUser, type PrivacyStatus } from '@/constants/socialEngine';
import { useScreenInsets } from '@/constants/useScreenInsets';
import type { WalkRecord } from '@/constants/walkStorage';
import {
  fetchRealRoadRoute, fetchMultiStopRoute, generateRealCircuitSuggestions, searchPlaces, DEFAULT_ROUTE_OPTIONS,
  type GeocodedPlace, type RealRouteResult, type RouteOptions, type RouteStep,
} from '@/constants/realNavigationEngine';
import { useLauncher } from '@/components/coach/launch';
import { PlaceImage } from '@/components/coach/PlaceImage';
import { firstName, friendLine } from '@/components/coach/social';
import { Avatar, Button, haptic, IconButton, Press, Segmented, Sheet, Row, List, T, Toggle, useCoachColors } from '@/components/coach/ui';

type Coord = { latitude: number; longitude: number };
type Selected =
  | { kind: 'friend'; f: FriendUser }
  | { kind: 'trail'; w: WalkRecord }
  | { kind: 'place'; place: GeocodedPlace; route: RealRouteResult | null; loading: boolean }
  | { kind: 'loops'; routes: RealRouteResult[]; index: number; loading: boolean }
  | null;
/** Easy walking pace, for turning minutes into a loop length. */
const KM_PER_MIN = 5 / 60;
type Range = 'week' | 'month' | 'all';

const DAY = 86400000;
const RANGE_DAYS: Record<Range, number> = { week: 7, month: 30, all: 100000 };
const RANGE_LABEL: Record<Range, string> = { week: 'This week', month: '30 days', all: 'All time' };
const PLACE_ICON: Record<NonNullable<GeocodedPlace['category']>, keyof typeof Ionicons.glyphMap> = {
  park: 'leaf-outline', nature: 'leaf-outline', water: 'water-outline', viewpoint: 'eye-outline', monument: 'business-outline', trail: 'trail-sign-outline', place: 'location-outline',
};

/**
 * The middle button. One map with you, friends who share their location, and the trails of your
 * past walks. Starting a walk is the main action at the bottom.
 */
export default function ExploreScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user, profile } = useAuth();
  const { history, plan, today } = useCoach();
  const walk = useWalkSession();
  const { startWalk, walkActive } = useLauncher();
  const mapRef = useRef<any>(null);
  const [me, setMe] = useState<Coord | null>(null);
  const [friends, setFriends] = useState<FriendUser[]>([]);
  const [privacy, setPrivacy] = useState<PrivacyStatus | null>(null);
  const [cheers, setCheers] = useState<Record<string, string>>({});
  const [showFriends, setShowFriends] = useState(true);
  const [showTrails, setShowTrails] = useState(true);
  const [range, setRange] = useState<Range>('month');
  const [sel, setSel] = useState<Selected>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodedPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [focused, setFocused] = useState(false);
  const [loopMin, setLoopMin] = useState<number | null>(null);
  const [activity, setActivity] = useState<ActivityType>(walk.activity);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [routeOptions, setRouteOptions] = useState<RouteOptions>({ ...DEFAULT_ROUTE_OPTIONS });
  const [stops, setStops] = useState<GeocodedPlace[]>([]);
  const [addingStop, setAddingStop] = useState(false);
  const requestSeq = useRef(0);
  const searchInput = useRef<any>(null);
  const [loopType, setLoopType] = useState<'loop' | 'oneway'>('loop');
  const [parks, setParks] = useState(true);
  const [satellite, setSatellite] = useState(false);
  const [steps, setSteps] = useState(false);
  const [stepAt, setStepAt] = useState<number | null>(null);
  const searchSeq = useRef(0);
  const imperial = profile.unitSystem === 'us_customary';

  useFocusEffect(useCallback(() => {
    if (!user) return;
    loadFriends(user.id).then(setFriends).catch(() => {});
    getLocationPrivacy(user.id).then(setPrivacy).catch(() => {});
    loadCheers(user.id).then(setCheers).catch(() => {});
  }, [user]));

  useEffect(() => {
    let live = true;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync().catch(() => ({ status: 'denied' as const }));
      if (status !== 'granted') return;
      const last = await Location.getLastKnownPositionAsync().catch(() => null);
      if (live && last) setMe({ latitude: last.coords.latitude, longitude: last.coords.longitude });
      const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
      if (live && now) setMe({ latitude: now.coords.latitude, longitude: now.coords.longitude });
    })();
    return () => { live = false; };
  }, []);

  const here = walk.position ?? me;
  // every walk in the range counts towards the totals; the ones recorded with location also have a path
  const inRange = useMemo(() => {
    const now = Date.now();
    const by = { week: [] as WalkRecord[], month: [] as WalkRecord[], all: [] as WalkRecord[] };
    for (const w of [...history.walks].sort((a, b) => b.date.localeCompare(a.date))) {
      const age = now - new Date(w.date).getTime();
      (['week', 'month', 'all'] as Range[]).forEach(r => { if (age <= RANGE_DAYS[r] * DAY) by[r].push(w); });
    }
    return by;
  }, [history.walks]);
  const walksInRange = inRange[range];
  const trails = useMemo(() => walksInRange.filter(w => (w.routeCoordinates?.length ?? 0) > 1), [walksInRange]);
  const onMap = friends.filter(f => f.currentLocation);
  const out = onMap.filter(f => f.isWalkingNow);
  const metres = (ws: WalkRecord[]) => ws.reduce((s, w) => s + (w.distanceMeters || 0), 0);
  const totalM = metres(walksInRange);

  const dist = (m: number) => {
    const v = imperial ? m / 1609.34 : m / 1000;
    return `${v.toFixed(v < 10 ? 1 : 0)} ${imperial ? 'mi' : 'km'}`;
  };

  const center: Coord = here ?? onMap[0]?.currentLocation ?? trails[0]?.routeCoordinates[0] ?? { latitude: 37.7749, longitude: -122.4194 };
  const focus = (coords: Coord[]) => {
    if (!coords.length) return;
    if (coords.length === 1) mapRef.current?.animateToRegion?.({ ...coords[0], latitudeDelta: 0.01, longitudeDelta: 0.01 }, 400);
    else mapRef.current?.fitToCoordinates?.(coords, { edgePadding: { top: 140, right: 50, bottom: 320, left: 50 }, animated: true });
  };
  const pickFriend = (f: FriendUser) => {
    haptic.select();
    setSel({ kind: 'friend', f });
    focus(f.recentTrail?.length ? [...f.recentTrail, f.currentLocation!] : [f.currentLocation!]);
  };
  const pickTrail = (w: WalkRecord) => { haptic.select(); setSel({ kind: 'trail', w }); if ((w.routeCoordinates?.length ?? 0) > 1) focus(w.routeCoordinates); };

  // open framed on what's there: you, friends sharing their location, and the latest trail
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current) return;
    const pts: Coord[] = [...(here ? [here] : []), ...onMap.map(f => f.currentLocation!), ...(trails[0]?.routeCoordinates ?? [])];
    if (!pts.length || (!here && !onMap.length)) return;
    fitted.current = true;
    setTimeout(() => focus(pts), 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here, onMap.length, trails.length]);

  const origin = here ?? center;

  const onSearch = (text: string) => {
    setQuery(text);
    const seq = ++searchSeq.current;
    if (text.trim().length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    setTimeout(async () => {
      if (seq !== searchSeq.current) return;
      const r = await searchPlaces(text, origin.latitude, origin.longitude).catch(() => []);
      if (seq !== searchSeq.current) return;
      setResults(r.slice(0, 6));
      setSearching(false);
    }, 350);
  };

  const buildStops = async (waypoints: GeocodedPlace[], mode = activity, preferences = routeOptions) => {
    if (!waypoints.length) { setSel(null); return; }
    const place = waypoints[waypoints.length - 1];
    const seq = ++requestSeq.current;
    setSel({ kind: 'place', place, route: null, loading: true });
    const opts = { ...preferences, preferParks: parks };
    const route = await (waypoints.length > 1
      ? fetchMultiStopRoute([origin, ...waypoints], mode, opts)
      : fetchRealRoadRoute(origin.latitude, origin.longitude, place.latitude, place.longitude, mode, opts)).catch(() => null);
    if (seq !== requestSeq.current) return;
    setSel({ kind: 'place', place, route, loading: false });
    if (route?.coordinates.length) focus(route.coordinates);
  };
  const pickPlace = async (place: GeocodedPlace) => {
    Keyboard.dismiss(); haptic.select(); setResults([]); setFocused(false); setQuery(place.shortName);
    const next = addingStop ? [...stops, place] : [place];
    setStops(next); setAddingStop(false); await buildStops(next);
  };

  const findLoops = async (minutes: number, type = loopType, viaParks = parks) => {
    haptic.select();
    const seq = ++requestSeq.current;
    setLoopMin(minutes);
    setSel({ kind: 'loops', routes: [], index: 0, loading: true });
    const km = Math.max(0.8, minutes * (activity === 'cycle' ? 0.25 : activity === 'run' ? 0.13 : KM_PER_MIN));
    const routes = await generateRealCircuitSuggestions(origin.latitude, origin.longitude, km, null, activity, { ...routeOptions, preferParks: viaParks, preferFastest: !viaParks }, type).catch(() => []);
    if (seq !== requestSeq.current) return;
    setSel(cur => (cur?.kind === 'loops' ? { ...cur, routes: routes.slice(0, 4), index: 0, loading: false } : cur));
    if (routes[0]?.coordinates.length) focus(routes[0].coordinates);
  };

  const walkRoute = (r: RealRouteResult, name: string) => {
    haptic.success();
    startWalk(Math.max(5, Math.round(r.durationMins)), activity);
    walk.setGuide({ name, coords: r.coordinates, route: r, options: { ...routeOptions, preferParks: parks } });
  };

  // the route on show, for the map tools: directions, satellite view, and the whole route in frame
  const shownRoute = sel?.kind === 'loops' ? sel.routes[sel.index] ?? null : sel?.kind === 'place' ? sel.route : null;
  const shownId = shownRoute?.id;
  useEffect(() => { setStepAt(null); if (!shownId) setSteps(false); }, [shownId]);
  const pickStep = (i: number) => {
    const at = shownRoute?.steps?.[i]?.location;
    if (!at) return;
    haptic.select();
    setStepAt(i);
    // a little below the turn, so it sits above the sheet rather than behind it
    mapRef.current?.animateToRegion?.({ latitude: at.latitude - 0.0009, longitude: at.longitude, latitudeDelta: 0.004, longitudeDelta: 0.004 }, 400);
  };
  const stepSpot = stepAt != null ? shownRoute?.steps?.[stepAt]?.location : undefined;
  const lineOn = satellite ? '#ffffff' : c.text;
  const lineOff = satellite ? 'rgba(255,255,255,0.5)' : c.isDark ? 'rgba(255,255,255,0.35)' : 'rgba(24,24,27,0.25)';
  const tools = shownRoute && (
    <MapTools stepsOn={steps} satellite={satellite} onSteps={() => setSteps(v => !v)} onSatellite={() => setSatellite(v => !v)}
      onFit={() => { setStepAt(null); focus(shownRoute.coordinates); }} />
  );

  const clearSearch = () => { requestSeq.current++; setQuery(''); setStops([]); setAddingStop(false); setResults([]); setSel(s => (s?.kind === 'place' ? null : s)); Keyboard.dismiss(); };

  const walkTask = plan?.tasks.find(t => t.kind === 'walk');
  const leftMin = walkTask && !walkTask.done ? Math.max(5, (walkTask.minutes ?? 0) - (walkTask.progressMinutes ?? 0)) : undefined;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <MapView ref={mapRef} style={StyleSheet.absoluteFill} initialRegion={{ ...center, latitudeDelta: 0.03, longitudeDelta: 0.03 }}
        mapType={satellite ? 'hybrid' : 'standard'} userInterfaceStyle={c.isDark ? 'dark' : 'light'} showsUserLocation={false} toolbarEnabled={false} onPress={() => setSel(null)}>
        {showTrails && trails.map(w => {
          const on = sel?.kind === 'trail' && sel.w.id === w.id;
          return (
            <Polyline key={w.id} coordinates={w.routeCoordinates} strokeWidth={on ? 6 : 4} tappable onPress={() => pickTrail(w)}
              strokeColor={on ? c.accent : c.isDark ? 'rgba(190,242,100,0.55)' : 'rgba(77,124,15,0.55)'} zIndex={on ? 3 : 1} />
          );
        })}
        {walkActive && walk.route.length > 1 && <Polyline coordinates={walk.route} strokeColor={c.accent} strokeWidth={6} zIndex={4} />}
        {showFriends && onMap.map(f => f.isWalkingNow && f.recentTrail && f.recentTrail.length > 1 && (
          <Polyline key={`t-${f.id}`} coordinates={[...f.recentTrail, f.currentLocation!]} strokeColor={f.avatarColor} strokeWidth={4} lineDashPattern={[6, 6]} zIndex={2} />
        ))}
        {showFriends && onMap.map(f => (
          <Marker key={f.id} coordinate={f.currentLocation!} anchor={{ x: 0.5, y: 0.5 }} onPress={() => pickFriend(f)} zIndex={5}>
            <View style={{ padding: 2, borderRadius: 22, backgroundColor: f.isWalkingNow ? f.avatarColor : '#fff' }}>
              <Avatar name={f.displayName} color={f.avatarColor} uri={f.avatarUrl} size={34} ring="#fff" />
            </View>
          </Marker>
        ))}
        {sel?.kind === 'place' && sel.route && (
          <Polyline coordinates={sel.route.coordinates} strokeColor={lineOn} strokeWidth={5} zIndex={7} />
        )}
        {sel?.kind === 'place' && (
          <Marker coordinate={{ latitude: sel.place.latitude, longitude: sel.place.longitude }} anchor={{ x: 0.5, y: 1 }} zIndex={8}>
            <View style={{ alignItems: 'center' }}>
              <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.text, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#fff' }}>
                <Ionicons name="flag" size={14} color={c.bg} />
              </View>
              <View style={{ width: 3, height: 8, backgroundColor: c.text }} />
            </View>
          </Marker>
        )}
        {sel?.kind === 'loops' && sel.routes.map((r, i) => (
          <Polyline key={r.id} coordinates={r.coordinates} tappable onPress={() => { haptic.select(); setSel(cur => (cur?.kind === 'loops' ? { ...cur, index: i } : cur)); focus(r.coordinates); }}
            strokeColor={i === sel.index ? lineOn : lineOff} strokeWidth={i === sel.index ? 6 : 4} zIndex={i === sel.index ? 7 : 6} />
        ))}
        {sel?.kind === 'loops' && loopType === 'oneway' && shownRoute && shownRoute.coordinates.length > 1 && (
          <Marker coordinate={shownRoute.coordinates[shownRoute.coordinates.length - 1]} anchor={{ x: 0.5, y: 0.5 }} zIndex={8}>
            <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.text, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#fff' }}>
              <Ionicons name="flag" size={11} color={c.bg} />
            </View>
          </Marker>
        )}
        {stepSpot && (
          <Marker coordinate={stepSpot} anchor={{ x: 0.5, y: 0.5 }} zIndex={9}>
            <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c.accent }} />
            </View>
          </Marker>
        )}
        {here && (
          <Marker coordinate={here} anchor={{ x: 0.5, y: 0.5 }} zIndex={6}>
            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 4 }}>
              <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: '#2563eb' }} />
            </View>
          </Marker>
        )}
      </MapView>

      {/* top */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <IconButton icon="close" label="Close map" onPress={close} size={40} tone="card" />
          <View style={{ flex: 1, height: 40, borderRadius: 20, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 }}>
            <Ionicons name="search" size={17} color={c.text3} />
            <TextInput ref={searchInput} value={query} onChangeText={onSearch} placeholder={addingStop ? 'Search your next stop' : 'Search places'} placeholderTextColor={c.text3} returnKeyType="search"
              onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 150)} accessibilityLabel="Search places"
              style={{ flex: 1, height: 40, color: c.text, fontSize: 15, fontFamily: 'PlusJakartaSans_500Medium', outlineStyle: 'none' } as any} />
            {searching ? <ActivityIndicator size="small" color={c.text3} />
              : !!query && (
                <Press onPress={clearSearch} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
                  <Ionicons name="close-circle" size={18} color={c.text3} />
                </Press>
              )}
          </View>
          <IconButton icon="options-outline" label="Activity and route options" onPress={() => setOptionsOpen(true)} size={40} tone="card" />
          {here && <IconButton icon="locate" label="Center on me" onPress={() => focus([here])} size={40} tone="card" />}
        </View>
        {results.length > 0 && (focused || !sel) && (
          <View style={{ backgroundColor: c.card, borderRadius: 20, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12 }}>
            {results.map((r, i) => (
              <Press key={r.placeId} onPress={() => pickPlace(r)} accessibilityRole="button" accessibilityLabel={r.shortName} scaleTo={0.99}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: i ? 1 : 0, borderTopColor: c.separator }}>
                <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={PLACE_ICON[r.category ?? 'place']} size={16} color={c.text2} />
                </View>
                <View style={{ flex: 1 }}>
                  <T variant="callout" weight="semibold" numberOfLines={1}>{r.shortName}</T>
                  <T variant="footnote" tone="tertiary" numberOfLines={1}>{r.displayName}</T>
                </View>
                {r.distanceMeters != null && <T variant="footnote" tone="secondary" num>{dist(r.distanceMeters)}</T>}
              </Press>
            ))}
          </View>
        )}
        {!(results.length > 0 && focused) && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -12 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 12 }}>
          <Chip label={`Friends${onMap.length ? ` · ${onMap.length}` : ''}`} icon="people" on={showFriends} onPress={() => setShowFriends(v => !v)} />
          <Chip label="Your trails" icon="footsteps" on={showTrails} onPress={() => setShowTrails(v => !v)} />
          {showTrails && (['week', 'month', 'all'] as Range[]).map(r => (
            <Chip key={r} label={inRange[r].length ? `${RANGE_LABEL[r]} · ${dist(metres(inRange[r]))}` : RANGE_LABEL[r]} on={range === r} quiet onPress={() => setRange(r)} />
          ))}
        </ScrollView>}
        {privacy?.isPrivate && (
          <Press onPress={() => router.push('/(tabs)/you')} accessibilityRole="button" accessibilityLabel="Private mode is on. Change in You" scaleTo={0.98}
            style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: c.card }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.danger }} />
            <T variant="footnote" weight="semibold">Private mode is on. Friends can’t see you</T>
          </Press>
        )}
      </View>

      {/* bottom */}
      <View style={{ position: 'absolute', left: 12, right: 12, bottom: insets.bottom + 12, backgroundColor: c.card, borderRadius: 24, padding: 16, gap: 12, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 16, shadowOffset: { width: 0, height: 4 } }}>
        {sel?.kind === 'friend' ? (
          <FriendCard f={sel.f} cheered={cheers[sel.f.username] === today} onClose={() => setSel(null)}
            onCheer={async () => { if (!user) return; haptic.success(); setCheers(x => ({ ...x, [sel.f.username]: today })); await saveCheer(user.id, sel.f.username); }} />
        ) : sel?.kind === 'trail' ? (
          <TrailCard w={sel.w} dist={dist} onClose={() => setSel(null)} />
        ) : sel?.kind === 'place' ? (
          <>
            {!steps && <PlaceImage place={sel.place} />}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={PLACE_ICON[sel.place.category ?? 'place']} size={19} color={c.text} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="headline" numberOfLines={1}>{sel.place.shortName}</T>
                <T variant="footnote" tone="secondary" numberOfLines={1}>{sel.place.displayName}</T>
              </View>
              <IconButton icon="close" label="Close" onPress={clearSearch} size={32} />
            </View>
            {sel.loading ? (
              <View style={{ height: 64, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={c.text3} /></View>
            ) : sel.route ? (
              <>
                {steps ? <RouteSteps route={sel.route} imperial={imperial} at={stepAt} onPick={pickStep} /> : (
                  <>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Stat label={activity === 'cycle' ? 'Ride' : activity === 'run' ? 'Run' : 'Walk'} value={`${Math.round(sel.route.durationMins)} min`} />
                      <Stat label="Distance" value={dist(sel.route.distanceKm * 1000)} />
                      {activity !== 'cycle' && <Stat label="Steps" value={`~${Math.round(sel.route.distanceKm * 1310).toLocaleString()}`} />}
                    </View>
                    {activity === 'walk' && leftMin != null && (
                      <T variant="footnote" tone="secondary" num>
                        {sel.route.durationMins >= leftMin ? 'Covers the rest of today’s walk.' : `Counts for ${Math.round(sel.route.durationMins)} of your ${leftMin} min left today.`}
                      </T>
                    )}
                  </>
                )}
                {tools}
                <Button label={activity === 'cycle' ? 'Ride there' : activity === 'run' ? 'Run there' : 'Walk there'} icon="navigate" onPress={() => walkRoute(sel.route!, sel.place.shortName)} />
              </>
            ) : (
              <T variant="callout" tone="secondary">Couldn’t find a walking route there.</T>
            )}
          </>
        ) : sel?.kind === 'loops' && steps && shownRoute ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="headline" numberOfLines={1}>{shownRoute.name}</T>
                <T variant="footnote" tone="secondary" num>{Math.round(shownRoute.durationMins)} min · {dist(shownRoute.distanceKm * 1000)}</T>
              </View>
              <IconButton icon="close" label="Close directions" onPress={() => setSteps(false)} size={32} />
            </View>
            <RouteSteps route={shownRoute} imperial={imperial} at={stepAt} onPick={pickStep} />
            {tools}
            <Button label={`Walk this route · ${Math.round(shownRoute.durationMins)} min`} icon="walk" onPress={() => walkRoute(shownRoute, shownRoute.name)} />
          </>
        ) : sel?.kind === 'loops' ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <T variant="headline" style={{ flex: 1 }}>Routes from here</T>
              <IconButton icon="close" label="Close" onPress={() => setSel(null)} size={32} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={BLEED} contentContainerStyle={{ gap: 6, paddingHorizontal: 16 }}>
              {[15, 25, 40, 60].concat(leftMin && ![15, 25, 40, 60].includes(leftMin) ? [leftMin] : []).sort((a, b) => a - b).map(m => (
                <Chip key={m} label={`${m} min${m === leftMin ? ' · today' : ''}`} on={loopMin === m} quiet onPress={() => findLoops(m)} />
              ))}
            </ScrollView>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Segmented value={loopType} onChange={v => { setLoopType(v); if (loopMin) findLoops(loopMin, v); }}
                  options={[{ value: 'loop', label: 'Back to start' }, { value: 'oneway', label: 'One way' }]} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <T variant="footnote" tone="secondary">Parks</T>
                <Toggle value={parks} onChange={v => { setParks(v); if (loopMin) findLoops(loopMin, loopType, v); }} label="Through parks" />
              </View>
            </View>
            {sel.loading ? (
              <View style={{ height: 76, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <ActivityIndicator color={c.text3} />
                <T variant="footnote" tone="tertiary">Finding routes</T>
              </View>
            ) : sel.routes.length ? (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={BLEED} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
                  {sel.routes.map((r, i) => {
                    const on = i === sel.index;
                    return (
                      <Press key={r.id} onPress={() => { haptic.select(); setSel(cur => (cur?.kind === 'loops' ? { ...cur, index: i } : cur)); focus(r.coordinates); }}
                        accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={r.name} scaleTo={0.97}
                        style={{ width: 150, padding: 12, borderRadius: 16, backgroundColor: on ? c.text : c.fill, gap: 4 }}>
                        <T variant="callout" weight="semibold" color={on ? c.bg : c.text} numberOfLines={1}>{r.name}</T>
                        <T variant="footnote" color={on ? c.bg : c.text2} num>{Math.round(r.durationMins)} min · {dist(r.distanceKm * 1000)}</T>
                        {!!r.elevationGainMeters && <T variant="footnote" color={on ? c.bg : c.text3} num>↑ {Math.round(r.elevationGainMeters)} m climb</T>}
                      </Press>
                    );
                  })}
                </ScrollView>
                {tools}
                <Button label={`${activity === 'cycle' ? 'Ride' : activity === 'run' ? 'Run' : 'Walk'} this route · ${Math.round(sel.routes[sel.index].durationMins)} min`} icon="walk" onPress={() => walkRoute(sel.routes[sel.index], sel.routes[sel.index].name)} />
              </>
            ) : loopMin ? (
              <T variant="callout" tone="secondary">No routes found from here. Try another length.</T>
            ) : (
              <T variant="callout" tone="secondary">Pick how long. Routes start where you are.</T>
            )}
          </>
        ) : (
          <>
            {walkActive ? (
              <Press onPress={() => router.push('/walk')} accessibilityRole="button" accessibilityLabel="Open walk" scaleTo={0.98}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, borderRadius: 16, backgroundColor: c.text, paddingHorizontal: 16 }}>
                <Ionicons name="walk" size={22} color={c.bg} />
                <T variant="headline" color={c.bg} style={{ flex: 1 }}>{walk.status === 'paused' ? 'Paused' : walk.activity === 'cycle' ? 'Cycling' : walk.activity === 'run' ? 'Running' : 'Walking'} · {dist(walk.distanceMeters)}</T>
                <T variant="headline" num color={c.bg}>{formatClock(walk.elapsedSeconds)}</T>
              </Press>
            ) : (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                  <T variant="headline" style={{ flex: 1 }}>{RANGE_LABEL[range]}</T>
                  <T variant="callout" tone="secondary" num>{walksInRange.length} {walksInRange.length === 1 ? 'walk' : 'walks'} · {dist(totalM)}</T>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button label={activity === 'cycle' ? 'Start a ride' : activity === 'run' ? 'Start a run' : leftMin ? `Start ${leftMin} min walk` : 'Start a walk'} icon="walk" onPress={() => startWalk(leftMin, activity)} style={{ flex: 1 }} />
                  <Button label="Routes" icon="git-branch-outline" kind="secondary" onPress={() => { setSel({ kind: 'loops', routes: [], index: 0, loading: false }); findLoops(leftMin ?? 25); }} />
                </View>
              </>
            )}
            {showFriends && out.length > 0 && (
              <View style={{ gap: 8 }}>
                <T variant="footnote" tone="secondary" weight="semibold">Out now</T>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={BLEED} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
                  {out.map(f => (
                    <Press key={f.id} onPress={() => pickFriend(f)} accessibilityRole="button" accessibilityLabel={`Show ${f.displayName}`} scaleTo={0.96}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingLeft: 4, paddingRight: 12, borderRadius: 20, backgroundColor: c.fill }}>
                      <Avatar name={f.displayName} color={f.avatarColor} uri={f.avatarUrl} size={32} />
                      <T variant="callout" weight="semibold">{firstName(f.displayName)}</T>
                      <T variant="footnote" tone="secondary" num>{(f.dailySteps ?? 0).toLocaleString()}</T>
                    </Press>
                  ))}
                </ScrollView>
              </View>
            )}
          </>
        )}
      </View>
      <Sheet visible={optionsOpen} onClose={() => setOptionsOpen(false)} title="Activity & route">
        <Segmented value={activity} options={[{ value: 'walk', label: 'Walk' }, { value: 'run', label: 'Run' }, { value: 'cycle', label: 'Cycle' }]} onChange={v => { if (!walkActive) { setActivity(v); requestSeq.current++; setSel(null); } }} />
        {walkActive && <T variant="footnote" tone="secondary">Finish the current activity before changing modes.</T>}
        <List>
          <Row label="Prefer parks" right={<Toggle label="Prefer parks" value={parks} onChange={setParks} />} />
          <Row label="Avoid busy roads" right={<Toggle label="Avoid busy roads" value={routeOptions.avoidBusyRoads} onChange={v => setRouteOptions(o => ({ ...o, avoidBusyRoads: v }))} />} />
          <Row label="Avoid traffic lights" right={<Toggle label="Avoid traffic lights" value={routeOptions.avoidTrafficLights} onChange={v => setRouteOptions(o => ({ ...o, avoidTrafficLights: v }))} />} />
          {activity === 'cycle' && <Row label="Prefer cycling lanes" right={<Toggle label="Prefer cycling lanes" value={routeOptions.preferCyclingLanes} onChange={v => setRouteOptions(o => ({ ...o, preferCyclingLanes: v }))} />} />}
        </List>
        {stops.map((place, i) => <Row key={`${place.placeId}-${i}`} label={`${i + 1}. ${place.shortName}`} right={<View style={{ flexDirection: 'row', gap: 4 }}>
          <IconButton icon="arrow-up" label={`Move ${place.shortName} earlier`} size={30} onPress={() => { if (i) setStops(s => { const next = [...s]; [next[i-1], next[i]] = [next[i], next[i-1]]; return next; }); }} />
          <IconButton icon="close" label={`Remove ${place.shortName}`} size={30} onPress={() => setStops(s => s.filter((_, j) => j !== i))} />
        </View>} />)}
        <Button label="Add a stop" kind="secondary" icon="add" disabled={stops.length >= 8 || walkActive} onPress={() => { setOptionsOpen(false); setAddingStop(true); setQuery(''); setResults([]); setTimeout(() => searchInput.current?.focus(), 350); }} />
        <Button label={stops.length ? 'Update route' : 'Done'} onPress={() => { setOptionsOpen(false); if (stops.length) buildStops(stops); else if (loopMin) findLoops(loopMin); else setSel(null); }} />
      </Sheet>
    </View>
  );
}

const BLEED = { marginHorizontal: -16 };

function Chip({ label, icon, on, onPress, quiet }: { label: string; icon?: keyof typeof Ionicons.glyphMap; on: boolean; onPress: () => void; quiet?: boolean }) {
  const c = useCoachColors();
  const bg = on ? (quiet ? c.card : c.text) : c.card;
  const fg = on ? (quiet ? c.text : c.bg) : c.text2;
  return (
    <Press onPress={() => { haptic.select(); onPress(); }} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label} scaleTo={0.96}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: bg, borderWidth: quiet && on ? 1.5 : 0, borderColor: c.text }}>
      {icon && <Ionicons name={icon} size={15} color={fg} />}
      <T variant="footnote" weight="semibold" color={fg}>{label}</T>
    </Press>
  );
}

/** The basic map tools for a route: its turns as a list, the satellite picture, and the whole route in frame. */
function MapTools({ stepsOn, satellite, onSteps, onSatellite, onFit }: { stepsOn: boolean; satellite: boolean; onSteps: () => void; onSatellite: () => void; onFit: () => void }) {
  const c = useCoachColors();
  const items: { label: string; icon: keyof typeof Ionicons.glyphMap; on: boolean; onPress: () => void }[] = [
    { label: 'Directions', icon: 'list', on: stepsOn, onPress: onSteps },
    { label: 'Satellite', icon: 'earth', on: satellite, onPress: onSatellite },
    { label: 'Whole route', icon: 'scan', on: false, onPress: onFit },
  ];
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {items.map(i => (
        <Press key={i.label} onPress={() => { haptic.select(); i.onPress(); }} accessibilityRole="button" accessibilityState={{ selected: i.on }} accessibilityLabel={i.label} scaleTo={0.96}
          style={{ flex: 1, height: 40, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: i.on ? c.text : c.fill }}>
          <Ionicons name={i.icon} size={15} color={i.on ? c.bg : c.text} />
          <T variant="footnote" weight="semibold" color={i.on ? c.bg : c.text} numberOfLines={1}>{i.label}</T>
        </Press>
      ))}
    </View>
  );
}

function stepIcon(s: RouteStep): keyof typeof Ionicons.glyphMap {
  if (s.maneuverType === 'depart') return 'navigate';
  if (s.maneuverType === 'arrive') return 'flag';
  if (s.maneuverType === 'roundabout' || s.maneuverType === 'rotary') return 'refresh';
  const m = s.modifier ?? '';
  if (m === 'uturn') return 'return-down-back';
  if (m.includes('left')) return 'arrow-back';
  if (m.includes('right')) return 'arrow-forward';
  return 'arrow-up';
}

/** A route turn by turn. Tap a turn to see it on the map. */
function RouteSteps({ route, imperial, at, onPick }: { route: RealRouteResult; imperial: boolean; at: number | null; onPick: (i: number) => void }) {
  const c = useCoachColors();
  const list = route.steps ?? [];
  const far = (m: number) => (imperial
    ? m < 160 ? `${Math.max(10, Math.round((m * 3.281) / 10) * 10)} ft` : `${(m / 1609.34).toFixed(1)} mi`
    : m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);
  if (!list.length) return <T variant="callout" tone="secondary">No directions for this route.</T>;
  return (
    <ScrollView style={[{ maxHeight: 216 }, BLEED]} contentContainerStyle={{ paddingHorizontal: 8, gap: 2 }} showsVerticalScrollIndicator={false} nestedScrollEnabled>
      {list.map((s, i) => {
        const on = at === i;
        return (
          <Press key={i} onPress={() => onPick(i)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${s.instruction}. Show on map`} scaleTo={0.99}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 14, backgroundColor: on ? c.fill : 'transparent' }}>
            <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: on ? c.text : c.fill, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={stepIcon(s)} size={15} color={on ? c.bg : c.text} />
            </View>
            <T variant="callout" weight="medium" numberOfLines={2} style={{ flex: 1 }}>{s.instruction}</T>
            {s.distanceMeters > 0 && <T variant="footnote" tone="secondary" num>{far(s.distanceMeters)}</T>}
          </Press>
        );
      })}
    </ScrollView>
  );
}

function FriendCard({ f, cheered, onCheer, onClose }: { f: FriendUser; cheered: boolean; onCheer: () => void; onClose: () => void }) {
  const c = useCoachColors();
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar name={f.displayName} color={f.avatarColor} uri={f.avatarUrl} size={44} />
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="headline">{f.displayName}</T>
          <T variant="footnote" tone="secondary" num numberOfLines={1}>{friendLine(f)}</T>
        </View>
        <IconButton icon="close" label="Close" onPress={onClose} size={32} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label="This week" value={f.weeklySteps.toLocaleString()} />
        <Stat label="Workouts" value={String(f.totalWorkouts)} />
      </View>
      <Button label={cheered ? 'Cheered today' : `Cheer ${firstName(f.displayName)}`} icon={cheered ? 'checkmark' : 'sparkles'} kind={cheered ? 'secondary' : 'primary'} disabled={cheered} onPress={onCheer} />
    </>
  );
}

function TrailCard({ w, dist, onClose }: { w: WalkRecord; dist: (m: number) => string; onClose: () => void }) {
  const d = new Date(w.date);
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="headline">{w.label}</T>
          <T variant="footnote" tone="secondary">{d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })} · {d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</T>
        </View>
        <IconButton icon="close" label="Close" onPress={onClose} size={32} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Stat label="Distance" value={dist(w.distanceMeters)} />
        <Stat label="Time" value={formatClock(w.durationSeconds)} />
        <Stat label="Steps" value={w.steps.toLocaleString()} />
      </View>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const c = useCoachColors();
  return (
    <View style={{ flex: 1, backgroundColor: c.fill, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12, gap: 2 }}>
      <T variant="footnote" tone="secondary">{label}</T>
      <T variant="headline" num>{value}</T>
    </View>
  );
}
