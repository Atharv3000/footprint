import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { MuscleRanksSection } from '@/components/MuscleRanksSection';
import { useAuth } from '@/constants/AuthContext';
import { isEnabled } from '@/constants/coach/flags';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { Medal, useBadges, type Badge, type BadgeSet } from '@/components/coach/badges';
import { SpinMedal3D } from '@/components/coach/Medal3D';
import { haptic, IconButton, Press, Sheet, T, useCoachColors } from '@/components/coach/ui';

const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : n.toFixed(1));

export default function BadgesScreen() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { sets, earned, total } = useBadges();
  const { user } = useAuth();
  const [open, setOpen] = useState<{ set: BadgeSet; badge: Badge } | null>(null);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 8 }}>
        <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/you'))} size={38} tone="card" />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, gap: 12 }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4 }}>
          <T variant="large">Badges</T>
          <T variant="callout" tone="secondary" num>{earned} of {total}</T>
        </View>

        {sets.map(s => {
          const n = s.badges.length;
          const pct = (x: number) => `${(x / n) * 100}%` as const;
          return (
            <View key={s.key} style={{ backgroundColor: c.card, borderRadius: 22, paddingTop: 14, paddingBottom: 12, paddingHorizontal: 10, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingHorizontal: 6 }}>
                <T variant="headline" style={{ flex: 1 }}>{s.title}</T>
                <T variant="footnote" tone="secondary" num>
                  {s.next ? `${fmt(Math.floor(s.value * 10) / 10)} of ${s.next.target.toLocaleString()}` : 'All earned'}
                </T>
              </View>
              <View>
                {/* the ladder: a line through every medal, filled up to the last one earned */}
                <View style={{ position: 'absolute', top: 19, left: pct(0.5), right: pct(0.5), height: 3, borderRadius: 2, backgroundColor: c.fill }} />
                {s.level > 1 && <View style={{ position: 'absolute', top: 19, left: pct(0.5), width: pct(s.level - 1), height: 3, borderRadius: 2, backgroundColor: s.color }} />}
                <View style={{ flexDirection: 'row' }}>
                  {s.badges.map(b => (
                    <Press key={b.id} onPress={() => { haptic.select(); setOpen({ set: s, badge: b }); }} accessibilityRole="button"
                      accessibilityLabel={`${b.title}${b.earned ? ', earned' : `, ${Math.round(b.progress * 100)}%`}`} scaleTo={0.9}
                      style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                      <View>
                        {/* a solid disc under the medal: locked ones are see-through, and the ladder line would show through them */}
                        <View style={{ position: 'absolute', top: 2, left: 2, right: 2, bottom: 2, borderRadius: 18, backgroundColor: c.card }} />
                        <Medal set={s} badge={b} size={40} isNext={s.next?.id === b.id} />
                      </View>
                      <T variant="footnote" weight={b.earned || s.next?.id === b.id ? 'semibold' : 'medium'} tone={b.earned ? 'primary' : s.next?.id === b.id ? 'secondary' : 'tertiary'} num style={{ fontSize: 11.5, lineHeight: 15 }}>{b.label}</T>
                    </Press>
                  ))}
                </View>
              </View>
            </View>
          );
        })}

        {isEnabled('muscleRanks') && !!user && <MuscleRanksSection userId={user.id} active />}
      </ScrollView>

      <Sheet visible={!!open} onClose={() => setOpen(null)}>
        {open && (
          <View style={{ alignItems: 'center', gap: 10, paddingVertical: 6 }}>
            <SpinMedal3D set={open.set} badge={open.badge} size={150} isNext={open.set.next?.id === open.badge.id} />
            <T variant="title" style={{ marginTop: 8 }}>{open.badge.title}</T>
            <T variant="callout" tone="secondary" num style={{ textAlign: 'center' }}>
              {open.badge.earned
                ? open.badge.earnedAt ? `Earned ${new Date(open.badge.earnedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Earned'
                : `${fmt(Math.max(0, Math.ceil((open.badge.target - open.set.value) * 10) / 10))} to go · ${Math.round(open.badge.progress * 100)}% there`}
            </T>
          </View>
        )}
      </Sheet>
    </View>
  );
}
