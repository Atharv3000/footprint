import React, { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useAuth } from '@/constants/AuthContext';
import { useTheme } from '@/constants/ThemeContext';
import { getOrCreateMyUsername, sendFriendRequest } from '@/constants/socialEngine';
import { FriendQrShareModal } from '@/components/FriendQrShareModal';
import { Button, T, useCoachColors } from './ui';

export function FriendPass({ initialUsername = '' }: { initialUsername?: string }) {
  const { user, profile } = useAuth(); const { isDark } = useTheme(); const c = useCoachColors();
  const [me, setMe] = useState(''); const [share, setShare] = useState(false); const [scan, setScan] = useState(false);
  const [candidate, setCandidate] = useState(/^[a-z0-9_]{3,20}$/i.test(initialUsername) ? initialUsername : ''); const [message, setMessage] = useState(''); const [pending, setPending] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  useEffect(() => { if (user) getOrCreateMyUsername(user.id, profile.name).then(setMe).catch(() => setMessage('Could not load your username.')); }, [user]);
  const read = (value: string) => {
    let handle = value.trim().replace(/^@/, '');
    if (value.includes('://')) { try { handle = new URL(value).searchParams.get('user') ?? ''; } catch { handle = ''; } }
    if (!/^[a-z0-9_]{3,20}$/i.test(handle)) { setMessage('That is not a Footprint friend pass.'); return; }
    setCandidate(handle.toLowerCase()); setScan(false); setMessage('Check the username, then send a request.');
  };
  return <View style={{ gap: 12 }}>
    <T variant="body" tone="secondary">Share your pass, or scan a friend’s. Location sharing starts only after a request is accepted and privacy allows it.</T>
    <Button label="Show my QR code" icon="qr-code" disabled={!me} onPress={() => setShare(true)} />
    <Button label="Scan friend pass" kind="secondary" icon="scan-outline" onPress={async () => { if (permission?.granted || (await requestPermission()).granted) setScan(true); else setMessage('Allow camera access, or enter the username below.'); }} />
    {scan && <><CameraView style={{ height: 260, borderRadius: 20 }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => read(data)} /><Button label="Stop camera" kind="plain" onPress={() => setScan(false)} /></>}
    <TextInput accessibilityLabel="Friend username or pass link" value={candidate} onChangeText={setCandidate} placeholder="@username or friend pass link" placeholderTextColor={c.text3} autoCapitalize="none" style={{ height: 48, borderRadius: 14, paddingHorizontal: 14, backgroundColor: c.card, color: c.text }} />
    <Button label={pending ? 'Sending…' : 'Send friend request'} disabled={pending || !candidate.trim()} onPress={async () => {
      if (!user) return; setPending(true);
      try { let handle = candidate.trim().replace(/^@/, ''); if (handle.includes('://')) handle = new URL(handle).searchParams.get('user') ?? ''; await sendFriendRequest(user.id, handle, profile.name); setMessage(`Request sent to @${handle}.`); setCandidate(''); }
      catch (e: any) { setMessage(e?.message ?? 'Could not send request.'); } finally { setPending(false); }
    }} />
    {!!message && <T variant="callout" tone="secondary">{message}</T>}
    <FriendQrShareModal visible={share} onClose={() => setShare(false)} username={me} displayName={profile.name} isDark={isDark} />
  </View>;
}
