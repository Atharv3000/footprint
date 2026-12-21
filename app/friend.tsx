import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/constants/AuthContext';
import { DetailPage } from '@/components/coach/DetailPage';
import { FriendPass } from '@/components/coach/FriendPass';
import { Button, T } from '@/components/coach/ui';

/** QR links open a confirmation screen; scanning a pass never sends a request by itself. */
export default function FriendLink() {
  const { user: username } = useLocalSearchParams<{ user?: string }>();
  const { user, isLoading } = useAuth();
  if (isLoading) return null;
  return <DetailPage title="Friend pass">{user ? <FriendPass initialUsername={username} /> : <>
    <T variant="body">Sign in to Footprint, then scan this pass or add your friend’s username.</T>
    <Button label="Sign in" onPress={() => router.replace('/sign-in')} />
  </>}</DetailPage>;
}
