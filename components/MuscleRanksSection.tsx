import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, DeviceEventEmitter, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { BODY_PARTS, BodyPart, computeMuscleRanks, MUSCLE_TIERS } from '@/constants/muscleRanks';
import { DEFAULT_EXERCISES, loadRankableWorkoutLogs, WORKOUT_LOGS_CHANGED, WorkoutLogEntry } from '@/constants/workoutStorage';
import { Button, haptic, Press, Segmented, T, useCoachColors } from '@/components/coach/ui';
import { MuscleRankBody, RankEmblem } from './MuscleRankArtwork';

// The body drawing is a fixed 210 x 386; it is shown scaled down inside the card.
const BODY_SCALE = 0.62;
const STAGE = { width: 132, height: 244 };
const SIDES: { value: 'front' | 'back'; label: string }[] = [{ value: 'front', label: 'Front' }, { value: 'back', label: 'Back' }];

const lbs = (v: number) => (v >= 10000 ? `${(v / 1000).toFixed(1)}k` : v.toLocaleString());
const short = (v: number) => (v >= 1000000 ? `${(v / 1000000).toFixed(1).replace('.0', '')}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v));

export function MuscleRanksSection({ userId, active }: { userId: string; active: boolean }) {
  const c = useCoachColors();
  const [selected, setSelected] = useState<BodyPart>('arms');
  const [back, setBack] = useState(false);
  const [history, setHistory] = useState<{ userId: string; logs: WorkoutLogEntry[]; loading: boolean; error: boolean }>({ userId, logs: [], loading: true, error: false });
  const generation = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; }; }, []);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setHistory(previous => ({ userId, logs: previous.userId === userId ? previous.logs : [], loading: true, error: false }));
    try {
      const logs = await loadRankableWorkoutLogs(userId);
      if (alive.current && request === generation.current) setHistory({ userId, logs, loading: false, error: false });
    } catch {
      if (alive.current && request === generation.current) setHistory({ userId, logs: [], loading: false, error: true });
    }
  }, [userId]);

  useFocusEffect(useCallback(() => { if (active) refresh(); }, [active, refresh]));
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(WORKOUT_LOGS_CHANGED, (event: { userId: string }) => {
      if (event.userId === userId) refresh();
    });
    return () => listener.remove();
  }, [userId, refresh]);

  const ownHistory = history.userId === userId;
  const ranks = useMemo(() => computeMuscleRanks(ownHistory ? history.logs : [], DEFAULT_EXERCISES, userId), [ownHistory, history.logs, userId]);
  const rank = ranks.find(item => item.part === selected)!;
  const part = BODY_PARTS.find(item => item.id === selected)!;
  const choosePart = (value: BodyPart) => {
    setSelected(value);
    if (value === 'back') setBack(true);
    if (value === 'chest' || value === 'core') setBack(false);
    haptic.select();
  };

  return (
    <View style={{ backgroundColor: c.card, borderRadius: 22, padding: 14, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 2 }}>
        <T variant="headline" style={{ flex: 1 }}>Muscle ranks</T>
        {(!ownHistory || history.loading) && <ActivityIndicator size="small" color={c.accent} />}
      </View>
      <T variant="footnote" tone="secondary" numberOfLines={1} style={{ paddingHorizontal: 2, marginTop: -8 }}>Lift more to rank up each muscle.</T>

      {ownHistory && history.error ? (
        <View style={{ gap: 10, alignItems: 'flex-start', paddingHorizontal: 2 }}>
          <T variant="callout" tone="secondary">Could not load your ranks</T>
          <Button compact kind="secondary" label="Retry" onPress={refresh} />
        </View>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ width: STAGE.width, gap: 8 }}>
              <View style={{ ...STAGE, borderRadius: 16, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                <View style={{ transform: [{ scale: BODY_SCALE }] }}>
                  <MuscleRankBody ranks={ranks} selected={selected} onSelect={choosePart} back={back} />
                </View>
              </View>
              <Segmented options={SIDES} value={back ? 'back' : 'front'} onChange={value => setBack(value === 'back')} />
            </View>

            <View style={{ flex: 1, justifyContent: 'space-between' }}>
              {ranks.map(item => {
                const metadata = BODY_PARTS.find(body => body.id === item.part)!;
                const chosen = selected === item.part;
                return (
                  <Press key={item.part} accessibilityRole="button" accessibilityState={{ selected: chosen }}
                    accessibilityLabel={`${metadata.label}: ${item.tier.name}, ${item.volumeLbs} lbs lifted`}
                    onPress={() => choosePart(item.part)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 14, backgroundColor: chosen ? c.fill : 'transparent' }}>
                    <RankEmblem active={active} tier={item.tier} size={30} />
                    <View style={{ flex: 1 }}>
                      <T variant="callout" weight="semibold" numberOfLines={1}>{metadata.label}</T>
                      <T variant="footnote" tone="secondary" numberOfLines={1}>{item.tier.name}</T>
                    </View>
                  </Press>
                );
              })}
            </View>
          </View>

          <View style={{ gap: 6, paddingHorizontal: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
              <T variant="headline" style={{ flex: 1 }}>{part.label}</T>
              <T variant="footnote" tone="secondary" num>{lbs(rank.volumeLbs)} lbs</T>
            </View>
            <View accessibilityRole="progressbar" accessibilityLabel={`${part.label} progress toward ${rank.next?.name || 'maximum rank'}`}
              accessibilityValue={{ min: 0, max: 100, now: Math.round(rank.progress * 100) }}
              style={{ height: 6, borderRadius: 3, backgroundColor: c.fill, overflow: 'hidden' }}>
              <View style={{ width: `${rank.progress * 100}%`, height: '100%', borderRadius: 3, backgroundColor: rank.tier.color }} />
            </View>
            <T variant="footnote" tone="secondary" num>{rank.next ? `${lbs(rank.remaining)} lbs to ${rank.next.name}` : 'Top rank'}</T>
          </View>

          <View style={{ flexDirection: 'row' }}>
            {MUSCLE_TIERS.map(tier => {
              const current = tier.id === rank.tier.id;
              return (
                <View key={tier.id} accessible accessibilityLabel={`${tier.name}, ${tier.volumeLbs.toLocaleString()} lbs`} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                  <RankEmblem active={active} tier={tier} size={34} />
                  <T variant="footnote" weight={current ? 'semibold' : 'medium'} tone={current ? 'primary' : 'tertiary'} num style={{ fontSize: 11.5, lineHeight: 15 }}>{short(tier.volumeLbs)}</T>
                </View>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}
