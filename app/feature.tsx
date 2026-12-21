import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/constants/AuthContext';
import { toolById } from '@/constants/coach/tools';
import { DetailPage } from '@/components/coach/DetailPage';
import { Button, T } from '@/components/coach/ui';

/** Load only the requested feature. Heavy legacy screens never mount on Today or behind a tab. */
export default function FeatureScreen() {
  const { id = '' } = useLocalSearchParams<{ id?: string }>();
  const { user, profile, isLoading } = useAuth();
  const back = () => router.canGoBack() ? router.back() : router.replace('/(tabs)');
  let content: React.ReactNode;
  if (isLoading) return null;
  if (!user) return <DetailPage title="Sign in"><Button label="Sign in" onPress={() => router.replace('/sign-in')} /></DetailPage>;
  switch (id) {
    case 'countries': { const C = require('@/components/CountryQuests').CountryQuests; content = <C hideHeading />; break; }
    case 'calories': { const C = require('@/components/CalorieChallenges').CalorieChallenges; content = <C hideHeading />; break; }
    case 'goals': { const C = require('@/components/CommunityGoals').CommunityGoals; content = <C />; break; }
    case 'photos': { const C = require('@/components/ProfileProgressSection').ProfileProgressSection; content = <C userId={user.id} active hideHeading />; break; }
    case 'races': { const C = require('@/components/InsightsSection').InsightsSection; content = <C userId={user.id} unitSystem={profile.unitSystem} gender={profile.gender} age={profile.age} />; break; }
    case 'exercises': { const C = require('@/components/ProfileActivitySection').ProfileActivitySection; content = <C userId={user.id} stepsGoal={profile.stepsGoal} distanceGoalKm={profile.distanceGoalKm ?? 5} unitSystem={profile.unitSystem} />; break; }
    case 'machine': { const C = require('@/components/coach/MachineScanSheet').MachineScanSheet; return <C visible userId={user.id} onClose={back} />; }
    case 'sets': { const C = require('@/components/coach/SetLog').SetLog; content = <C />; break; }
    case 'nutrition-pet': { const C = require('@/components/coach/NutritionCompanion').NutritionCompanion; content = <C />; break; }
    case 'qr': { const C = require('@/components/coach/FriendPass').FriendPass; content = <C />; break; }
    case 'food': case 'recipe': {
      const C = require('@/components/FoodLoggingModal').FoodLoggingModal;
      content = <C visible initialMode={id === 'recipe' ? 'recipe' : undefined} initialSheet={id === 'food' ? 'preselected' : 'none'} onClose={back} onMealSaved={() => {}} />; break;
    }
    default: content = <T variant="body">This tool could not be found.</T>;
  }
  return <DetailPage title={toolById(id)?.title ?? 'Tools'}>{content}</DetailPage>;
}
