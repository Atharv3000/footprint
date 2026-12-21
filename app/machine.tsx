import React from 'react';
import { router } from 'expo-router';
import { MachineScanSheet } from '@/components/coach/MachineScanSheet';
import { useAuth } from '@/constants/AuthContext';

/** The machine scanner as a screen of its own (/machine), so it can be opened straight from a link or a shortcut. */
export default function MachineScreen() {
  const { user } = useAuth();
  return <MachineScanSheet visible userId={user?.id} onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))} />;
}
