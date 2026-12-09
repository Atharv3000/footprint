import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Medal, shortNum, useBadges } from './badges';
import { haptic, Press, SectionTitle, T, useCoachColors } from './ui';

const amount = (n: number) => (n >= 1000 ? shortNum(Math.floor(n / 100) * 100) : Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The You tab's badge strip: one medal per set, the one you hold or the one you're working towards. */
export function BadgesPreview() {
  const c = useCoachColors();
  const { sets, earned, total } = useBadges();
  const open = () => { haptic.tap(); router.push('/badges'); };

  return (
    <>
      <SectionTitle title="Badges" action={`${earned} of ${total}`} onAction={open} />
      <Press onPress={open} accessibilityRole="button" accessibilityLabel={`Badges, ${earned} of ${total} earned. See all`} scaleTo={0.99}
        style={{ backgroundColor: c.card, borderRadius: 22, paddingVertical: 14, paddingHorizontal: 8, flexDirection: 'row' }}>
        {sets.map(s => {
          const held = s.badges.filter(b => b.earned).at(-1);
          const show = held ?? s.next!;
          return (
            <View key={s.key} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
              <Medal set={s} badge={show} size={44} isNext={!held} />
              <View style={{ alignItems: 'center' }}>
                <T variant="footnote" weight="semibold" numberOfLines={1} style={{ fontSize: 12 }}>{s.short}</T>
                <T variant="footnote" tone="secondary" num numberOfLines={1} style={{ fontSize: 11, lineHeight: 14 }}>
                  {s.next ? `${amount(Math.floor(s.value * 10) / 10)}/${s.next.label}` : 'All done'}
                </T>
              </View>
            </View>
          );
        })}
      </Press>
    </>
  );
}
