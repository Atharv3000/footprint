import React, { useEffect, useRef, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import MapView, { Circle, Polyline } from 'react-native-maps';
import { useAuth } from '@/constants/AuthContext';
import { useCoach } from '@/constants/coach/CoachContext';
import type { Feel } from '@/constants/coach/store';
import { formatClock, useWalkSession } from '@/constants/coach/WalkSession';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { WalkGoalSummary } from '@/components/WalkGoalSummary';
import { Button, Choice, haptic, IconButton, T, useCoachColors } from '@/components/coach/ui';

/** Warm-up and cool-down are a slice at each end of the walk, at most 3 minutes each. */
function phases(target: number, activity = 'Walk') {
  const edge = Math.min(3, Math.max(1, Math.round(target * 0.15)));
  return [
    { label: 'Warm up', minutes: edge },
    { label: activity, minutes: Math.max(1, target - edge * 2) },
    { label: 'Cool down', minutes: edge },
  ];
}

export default function WalkScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { user, profile } = useAuth();
  const { setFeel, record, plan, streak } = useCoach();
  const walk = useWalkSession();
  const [feel, setLocalFeel] = useState<Feel | null>(null);
  const [finishError, setFinishError] = useState('');
  const mapRef = useRef<any>(null);
  const imperial = profile.unitSystem === 'us_customary';

  useEffect(() => {
    if (walk.position && walk.status !== 'finished') {
      mapRef.current?.animateToRegion?.({ ...walk.position, latitudeDelta: 0.006, longitudeDelta: 0.006 }, 400);
    }
  }, [walk.position?.latitude, walk.position?.longitude]);

  const distance = imperial ? walk.distanceMeters / 1609.34 : walk.distanceMeters / 1000;
  const distanceLabel = `${distance.toFixed(distance < 10 ? 2 : 1)} ${imperial ? 'mi' : 'km'}`;
  const steps = walk.activity === 'cycle' ? 0 : walk.distanceMeters > 50 ? Math.round(walk.distanceMeters * 1.31) : Math.round((walk.elapsedSeconds / 60) * 100);
  const speedLabel = `${(walk.elapsedSeconds > 0 ? distance / (walk.elapsedSeconds / 3600) : 0).toFixed(1)} ${imperial ? 'mph' : 'km/h'}`;
  const activityName = walk.activity === 'cycle' ? 'Ride' : walk.activity === 'run' ? 'Run' : 'Walk';
  const progress = Math.min(1, walk.elapsedSeconds / (walk.targetMinutes * 60));

  const close = () => {
    if (walk.status === 'finished') walk.reset();
    if (router.canGoBack()) router.back(); else router.replace('/(tabs)');
  };

  const finish = async () => {
    if (walk.saving) return;
    setFinishError('');
    haptic.success();
    const saved = await walk.finish();
    if (!saved) setFinishError(walk.elapsedSeconds < 30 ? 'Record at least 30 seconds before saving. You can resume below.' : 'Could not save this activity. Your recording is still here; tap Finish to retry.');
  };

  // ---------- after the walk ----------
  if (walk.status === 'finished') {
    const minutes = Math.round(walk.elapsedSeconds / 60);
    const summary = [
      plan && plan.total ? `${plan.doneCount} of ${plan.total} done today` : '',
      streak > 0 ? `${streak}-day streak` : '',
    ].filter(Boolean).join(' · ');
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 20, paddingHorizontal: 20, paddingBottom: insets.bottom + 20, gap: 16 }}>
        <View style={{ alignItems: 'center', gap: 8 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="checkmark" size={40} color={c.onAccent} />
          </View>
          <T variant="display">{activityName} done</T>
          <T variant="callout" tone="secondary" num style={{ textAlign: 'center' }}>{minutes} of {walk.targetMinutes} minutes</T>
          {!!summary && <T variant="footnote" tone="secondary" weight="semibold" num>{summary}</T>}
        </View>

        {walk.route.length > 1 && (
          <View style={{ height: 150, borderRadius: 20, overflow: 'hidden', backgroundColor: c.fill }} pointerEvents="none">
            <MapView style={StyleSheet.absoluteFill} initialRegion={{ ...walk.route[Math.floor(walk.route.length / 2)], latitudeDelta: 0.01, longitudeDelta: 0.01 }}
              userInterfaceStyle={c.isDark ? 'dark' : 'light'} scrollEnabled={false} zoomEnabled={false} toolbarEnabled={false}>
              <Polyline coordinates={walk.route} strokeColor={c.accent} strokeWidth={5} />
            </MapView>
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <StatCard label="Time" value={formatClock(walk.elapsedSeconds)} />
          <StatCard label={walk.activity === 'cycle' ? 'Avg speed' : 'Steps'} value={walk.activity === 'cycle' ? speedLabel : steps.toLocaleString()} />
          <StatCard label="Distance" value={walk.distanceMeters > 20 ? distanceLabel : '–'} />
        </View>

        <T variant="title" style={{ marginTop: 8 }}>How did that feel?</T>
        {walk.result && user && <WalkGoalSummary walk={walk.result} userId={user.id} />}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['easy', 'Too easy'], ['right', 'Just right'], ['hard', 'Hard']] as [Feel, string][]).map(([f, label]) => (
            <Choice key={f} label={label} selected={feel === f} onPress={() => { setLocalFeel(f); setFeel('walk', f); }} style={{ flex: 1 }} />
          ))}
        </View>
        <View style={{ flex: 1 }} />
        <Button label="Back to today" onPress={close} />
        <Button label="Share with friends" icon="share-outline" kind="plain"
          onPress={() => Share.share({ message: `${walk.activity === 'cycle' ? 'Just cycled' : walk.activity === 'run' ? 'Just ran' : 'Just walked'} ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}${walk.distanceMeters > 20 ? `, ${distanceLabel}` : ''} with Footprint.` }).catch(() => {})} />
      </View>
    );
  }

  // ---------- during the walk ----------
  const idle = walk.status === 'idle';
  const paused = walk.status === 'paused';

  return (
    <View style={{ flex: 1, backgroundColor: c.fill }}>
      {walk.position ? (
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          initialRegion={{ ...walk.position, latitudeDelta: 0.006, longitudeDelta: 0.006 }}
          userInterfaceStyle={c.isDark ? 'dark' : 'light'}
          showsUserLocation={false}
          toolbarEnabled={false}
        >
          {walk.guide && <Polyline coordinates={walk.guide.coords} strokeColor={c.isDark ? 'rgba(255,255,255,0.45)' : 'rgba(24,24,27,0.35)'} strokeWidth={6} lineDashPattern={[8, 8]} />}
          {walk.route.length > 1 && <Polyline coordinates={walk.route} strokeColor={c.accent} strokeWidth={6} />}
          <Circle center={walk.position} radius={7} fillColor={c.accent} strokeColor="#ffffff" strokeWidth={3} />
        </MapView>
      ) : (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingBottom: 300 }]}>
          <Ionicons name="navigate-circle-outline" size={40} color={c.text3} />
          <T variant="callout" tone="tertiary" style={{ marginTop: 8, textAlign: 'center', paddingHorizontal: 40 }}>
            {walk.gps === 'pending' ? 'Finding your location' : 'Location is off, so the walk is timed without a map.'}
          </T>
        </View>
      )}

      <View style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <IconButton icon="chevron-down" label="Minimise walk" tone="card" size={44} onPress={close} />
        <View style={{ backgroundColor: c.card, borderRadius: 22, height: 44, paddingHorizontal: 16, justifyContent: 'center' }}>
          <T variant="callout" weight="semibold">{`${walk.targetMinutes} min ${activityName.toLowerCase()}`}</T>
        </View>
        <IconButton icon={walk.guidance.muted ? 'volume-mute-outline' : 'volume-high-outline'} label={walk.guidance.muted ? 'Unmute directions' : 'Mute directions'} tone="card" size={44} onPress={() => walk.guidance.setMuted(!walk.guidance.muted)} />
      </View>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: c.isDark ? '#111114' : c.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 22, paddingHorizontal: 20, paddingBottom: insets.bottom + 18, gap: 18 }}>
        {walk.guide?.route && <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Ionicons name="navigate-outline" size={22} color={c.accentInk} /><View style={{ flex: 1 }}>
            <T variant="headline" numberOfLines={2}>{walk.guidance.rerouting ? 'Recalculating route…' : walk.guidance.instruction}</T>
            <T variant="footnote" tone="secondary">{Math.round(walk.guidance.remainingMeters)} m remaining</T>
          </View>
        </View>}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <View>
            <T variant="display" num style={{ fontSize: 54, lineHeight: 58, letterSpacing: -1.5 }}>{formatClock(walk.elapsedSeconds)}</T>
            <T variant="callout" tone="secondary" num>of {walk.targetMinutes} minutes</T>
          </View>
          {(paused || progress >= 1) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 11, borderRadius: 15, backgroundColor: c.fill, marginBottom: 8 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: paused ? c.text3 : c.accent }} />
              <T variant="footnote" weight="semibold" tone={paused ? 'secondary' : 'accent'}>{paused ? 'Paused' : 'Past your goal'}</T>
            </View>
          )}
        </View>

        <View style={{ flexDirection: 'row', gap: 6 }}>
          {(() => {
            let start = 0;
            const elapsedMin = walk.elapsedSeconds / 60;
            return phases(walk.targetMinutes, activityName).map(ph => {
              const fill = Math.max(0, Math.min(1, (elapsedMin - start) / ph.minutes));
              const current = elapsedMin >= start && elapsedMin < start + ph.minutes;
              start += ph.minutes;
              return (
                <View key={ph.label} style={{ flex: Math.max(ph.minutes, walk.targetMinutes * 0.3), gap: 6 }}>
                  <View style={{ height: 8, borderRadius: 4, backgroundColor: c.fill, overflow: 'hidden' }}>
                    <View style={{ width: `${fill * 100}%`, height: '100%', borderRadius: 4, backgroundColor: c.accent }} />
                  </View>
                  <T variant="footnote" tone={current ? 'primary' : 'tertiary'} weight={current ? 'semibold' : undefined} numberOfLines={1}>{ph.label}</T>
                </View>
              );
            });
          })()}
        </View>

        <View style={{ flexDirection: 'row' }}>
          <Stat label={walk.activity === 'cycle' ? 'Avg speed' : 'Steps'} value={walk.activity === 'cycle' ? speedLabel : steps.toLocaleString()} align="left" />
          <Stat label="Distance" value={walk.gps === 'ok' ? distanceLabel : '–'} align="left" />
          <Stat label={progress >= 1 ? 'Extra' : 'Time left'} value={formatClock(Math.abs(walk.targetMinutes * 60 - walk.elapsedSeconds))} align="left" />
        </View>

        {!!finishError && <T variant="callout" tone="danger">{finishError}</T>}
        {idle ? (
          <Button label={`Start ${activityName.toLowerCase()}`} icon="play" onPress={() => walk.start(walk.targetMinutes, walk.activity)} />
        ) : (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label={paused ? 'Resume' : 'Pause'} icon={paused ? 'play' : 'pause'} kind="secondary" onPress={paused ? walk.resume : walk.pause} style={{ flex: 1 }} />
            <Button label={walk.saving ? 'Saving…' : 'Finish'} disabled={walk.saving} onPress={finish} style={{ flex: 1 }} />
          </View>
        )}
      </View>
    </View>
  );
}

function Stat({ label, value, align = 'center' }: { label: string; value: string; align?: 'center' | 'left' }) {
  return (
    <View style={{ flex: 1, alignItems: align === 'center' ? 'center' : 'flex-start', gap: 2 }}>
      <T variant="footnote" tone="secondary">{label}</T>
      <T variant="title" num>{value}</T>
    </View>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  const c = useCoachColors();
  return (
    <View style={{ flex: 1, backgroundColor: c.card, borderRadius: 18, padding: 14, gap: 2 }}>
      <T variant="footnote" tone="secondary">{label}</T>
      <T variant="title" num>{value}</T>
    </View>
  );
}
