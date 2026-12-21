import { FirstRunTutorial, TutorialTabButton } from '@/components/FirstRunTutorial';
import React, { useEffect } from 'react';
import { Tabs, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Platform, View, ActivityIndicator, Image } from 'react-native';
import { useAuth } from '@/constants/AuthContext';
import { useTheme } from '@/constants/ThemeContext';
import { COACH_MODE, FEATURES } from '@/constants/coach/flags';
import { useCoach } from '@/constants/coach/CoachContext';
import { CoachTour } from '@/components/coach/CoachTour';
import { CoachTabBar } from '@/components/coach/CoachTabBar';

/** Routes from the classic app. They stay in the project but are hidden while the coach app is on. */
const CLASSIC_ROUTES = ['map', 'log', 'nutrition', 'community', 'profile', 'history', 'activity', 'squads'];

export default function TabLayout() {
  return COACH_MODE && !FEATURES.classicTabs ? <CoachTabs /> : <ClassicTabs />;
}

function CoachTabs() {
  const { user, profile, isLoading } = useAuth();
  const { colors } = useTheme();
  const coach = useCoach();

  useEffect(() => {
    if (isLoading) return;
    if (!user) router.replace('/sign-in');
    else if (!profile.hasCompletedSetup) router.replace('/onboarding');
    else if (coach.ready && !coach.settings) router.replace('/plan-setup');
  }, [user, isLoading, profile.hasCompletedSetup, coach.ready, coach.settings]);

  if (isLoading || (user && !coach.ready)) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }
  if (!user || !profile.hasCompletedSetup) return null;

  return (
    <CoachTour><Tabs tabBar={props => <CoachTabBar {...(props as any)} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Today' }} />
      <Tabs.Screen name="progress" options={{ title: 'Progress' }} />
      <Tabs.Screen name="friends" options={{ title: 'Friends' }} />
      <Tabs.Screen name="you" options={{ title: 'You' }} />
      {CLASSIC_ROUTES.map(name => <Tabs.Screen key={name} name={name} options={{ href: null }} />)}
    </Tabs></CoachTour>
  );
}

function ClassicTabs() {
const { user, profile, isLoading } = useAuth();
const { colors, theme, isDark } = useTheme();

useEffect(() => {
if (!isLoading && !user) {
router.replace('/sign-in');
} else if (!isLoading && user && !profile.hasCompletedSetup) {
router.replace('/onboarding');
}
}, [user, isLoading, profile.hasCompletedSetup]);

if (isLoading) {
return (
<View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
<ActivityIndicator size="large" color={colors.primary} />
</View>
);
}

if (!user || !profile.hasCompletedSetup) return null;
return (
<FirstRunTutorial key={user.id}><Tabs
screenOptions={{
tabBarActiveTintColor: colors.primary,
tabBarInactiveTintColor: colors.textMuted,
headerStyle: {
backgroundColor: colors.background,
shadowColor: 'transparent',
borderBottomWidth: 1,
borderBottomColor: colors.border,
},
headerTintColor: colors.text,
headerTitleStyle: {
fontWeight: '700',
fontSize: 16,
},
        tabBarShowLabel: false,
        tabBarItemStyle: {
          justifyContent: 'center',
          alignItems: 'center',
          height: '100%',
          paddingVertical: 4,
        },
        tabBarStyle: {
          // follows the theme: white with a light rule by day, the app's dark background by night
          backgroundColor: isDark ? colors.background : '#ffffff',
          borderTopColor: isDark ? colors.border : '#e5e7eb',
          borderTopWidth: 1,
          height: Platform.OS === 'ios' ? 76 : 68,
          paddingBottom: Platform.OS === 'ios' ? 20 : 8,
          paddingTop: 6,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -2 },
          shadowOpacity: 0.05,
          shadowRadius: 8,
          elevation: 6,
        },
      }}>
      <Tabs.Screen
        name="history"
        options={{
          href: null,
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="activity"
        options={{
          href: null,
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="log"
        options={{
          tabBarButton: props => <TutorialTabButton {...props} tutorialId="workouts" />,
          title: 'Log',
          headerShown: false,
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'barbell' : 'barbell-outline'}
              size={26}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="nutrition"
        options={{
          tabBarButton: props => <TutorialTabButton {...props} tutorialId="nutrition" />,
          title: 'Calorie Tracker',
          headerShown: false,
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'restaurant' : 'restaurant-outline'}
              size={25}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          tabBarButton: props => <TutorialTabButton {...props} tutorialId="map" />,
          title: 'Track',
          headerShown: false,
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'compass' : 'compass-outline'}
              size={27}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="community"
        options={{
          tabBarButton: props => <TutorialTabButton {...props} tutorialId="community" />,
          title: 'Community',
          headerShown: false,
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'people' : 'people-outline'}
              size={25}
              color={color}
            />
          ),
        }}
      />

<Tabs.Screen
name="profile"
options={{
tabBarButton: props => <TutorialTabButton {...props} tutorialId="account" />,
title: 'Profile',
headerShown: false,
tabBarIcon: ({ color, focused }) => {
  const iconSize = 28;
  if (profile.avatarUrl) {
    return (
      // a photo stays round, but with no ring or backing; dimmed when the tab isn't selected
      <View
        style={{
          width: iconSize - 2,
          height: iconSize - 2,
          borderRadius: (iconSize - 2) / 2,
          overflow: 'hidden',
          opacity: focused ? 1 : 0.7,
        }}
      >
        <Image
          source={{ uri: profile.avatarUrl }}
          style={{ width: '100%', height: '100%' }}
          resizeMode="cover"
        />
      </View>
    );
  }
  // a plain icon like the other tabs: no ring, no tinted circle behind it
  return (
    <Ionicons
      name={focused ? 'person' : 'person-outline'}
      size={26}
      color={color}
    />
  );
},
}}
/>
{['index', 'progress', 'friends', 'you'].map(name => <Tabs.Screen key={name} name={name} options={{ href: null }} />)}
</Tabs></FirstRunTutorial>
);
}
