import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, ScrollView, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ExerciseDemo } from '@/components/ExerciseDemo';
import { MACHINE_WORKOUT_ID, addMachineToWorkout, identifyMachineAsync, listMachinesAsync, machineImage, type GymMachine, type MachineScan } from '@/constants/machineScan';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { shrinkOnWeb } from './ScanSheet';
import { Button, haptic, IconButton, Press, T, useCoachColors } from './ui';

/**
 * Point the camera at a gym machine: what it is, which muscles it works, how to use it in three steps, and a
 * button that puts it in a workout. The scanner's first answer is a best guess from a photo, so the next most
 * likely machines sit right under it and the whole list is one tap away.
 */
export function MachineScanSheet({ visible, userId, onClose }: { visible: boolean; userId?: string; onClose: () => void }) {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const [uri, setUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState<MachineScan | null>(null);
  const [machine, setMachine] = useState<GymMachine | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [everything, setEverything] = useState<GymMachine[] | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  const reset = () => { setUri(null); setBusy(false); setScan(null); setMachine(null); setProblem(null); setEverything(null); setAdded(null); };
  useEffect(() => { if (visible) reset(); }, [visible]);

  const analyse = async (asset: ImagePicker.ImagePickerAsset) => {
    setUri(asset.uri);
    setBusy(true);
    setScan(null);
    setMachine(null);
    setProblem(null);
    setAdded(null);
    try {
      const small = await shrinkOnWeb(asset.uri, 1024);
      const b64 = small || asset.base64 || (asset.uri.startsWith('data:') ? asset.uri.split(',')[1] : '');
      if (!b64) { setProblem('That photo could not be read. Try another one.'); return; }
      const r = await identifyMachineAsync(b64);
      if (!r.ok) { setProblem(r.error); return; }
      setScan(r.scan);
      if (r.scan.found && r.scan.machine) { setMachine(r.scan.machine); haptic.success(); }
      else setProblem(r.scan.reason || "That doesn't look like gym equipment.");
    } catch {
      setProblem('Something went wrong reading that photo.');
    } finally {
      setBusy(false);
    }
  };

  const pick = async (from: 'camera' | 'library') => {
    haptic.tap();
    setProblem(null);
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, base64: true };
    try {
      if (from === 'camera') {
        // in a browser the picker has to open straight from the tap, so there is no permission step first
        if (Platform.OS !== 'web') {
          const p = await ImagePicker.requestCameraPermissionsAsync();
          if (!p.granted) { setProblem('Allow camera access in Settings to take a photo, or choose one instead.'); return; }
        }
        const r = await ImagePicker.launchCameraAsync(options);
        if (!r.canceled && r.assets?.[0]) await analyse(r.assets[0]);
      } else {
        const r = await ImagePicker.launchImageLibraryAsync(options);
        if (!r.canceled && r.assets?.[0]) await analyse(r.assets[0]);
      }
    } catch {
      setProblem(from === 'camera' ? 'The camera could not be opened. Choose a photo instead.' : 'Photos could not be opened.');
    }
  };

  const showAll = async () => {
    haptic.tap();
    const list = await listMachinesAsync();
    if (list.length) setEverything([...list].sort((a, b) => a.name.localeCompare(b.name)));
    else setProblem('The machine list could not be loaded. Check your connection.');
  };
  const choose = (m: GymMachine) => { haptic.select(); setMachine(m); setEverything(null); setProblem(null); setAdded(null); };

  const add = async () => {
    if (!machine || !userId) return;
    try {
      const { already } = await addMachineToWorkout(userId, machine);
      haptic.success();
      setAdded(already ? 'Already in your Gym machines workout' : 'Added to your Gym machines workout');
    } catch {
      setProblem('That could not be saved. Try again.');
    }
  };

  // the other machines it might be: the scan's runners-up, plus its first answer once another has been picked
  const others = scan ? [scan.machine, ...scan.options].filter((m): m is GymMachine => !!m && m.key !== machine?.key).slice(0, 3) : [];
  const guess = !!machine && scan?.machine?.key === machine.key && !scan.sure;
  const start = !uri && !busy && !machine && !everything;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconButton icon={everything ? 'chevron-back' : 'close'} label={everything ? 'Back' : 'Close'} onPress={everything ? () => setEverything(null) : onClose} size={36} tone="card" />
          <T variant="title" style={{ flex: 1 }}>{everything ? 'All machines' : 'Machine scanner'}</T>
          {!start && !busy && !everything && <Button label="Scan again" kind="secondary" compact onPress={reset} />}
        </View>

        {everything ? (
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
            <View style={{ backgroundColor: c.card, borderRadius: 20, overflow: 'hidden' }}>
              {everything.map((m, i) => (
                <Press key={m.key} scaleTo={0.99} accessibilityRole="button" accessibilityLabel={m.name} onPress={() => choose(m)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: c.separator }}>
                  <View style={{ flex: 1 }}>
                    <T variant="callout" weight="semibold" numberOfLines={1}>{m.name}</T>
                    <T variant="footnote" tone="tertiary" numberOfLines={1}>{m.muscles.join(', ')}</T>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={c.text3} />
                </Press>
              ))}
            </View>
          </ScrollView>
        ) : start ? (
          <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: insets.bottom + 16, gap: 12 }}>
            <View style={{ flex: 1, borderRadius: 28, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 }}>
              <View style={{ width: 84, height: 84, borderRadius: 28, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="scan" size={38} color={c.accentInk} />
              </View>
              <T variant="title" style={{ textAlign: 'center' }}>What's this machine?</T>
              <T variant="callout" tone="secondary" style={{ textAlign: 'center' }}>{problem || 'Step back so the whole machine is in the photo.'}</T>
            </View>
            <Button label="Scan machine" icon="camera" onPress={() => pick('camera')} />
            <Button label="Choose photo" icon="images" kind="secondary" onPress={() => pick('library')} />
            <Button label="Pick from a list" kind="plain" onPress={showAll} />
          </View>
        ) : (
          <>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 150, gap: 12 }} showsVerticalScrollIndicator={false}>
              {!!uri && (!machine || busy) && (
                <View style={{ height: 220, borderRadius: 24, overflow: 'hidden', backgroundColor: c.fill }}>
                  <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
                  {busy && (
                    <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                      <ActivityIndicator color="#fff" />
                      <T variant="callout" weight="semibold" color="#fff">Working out what this is</T>
                    </View>
                  )}
                </View>
              )}

              {!!problem && !busy && (
                <View style={{ backgroundColor: c.card, borderRadius: 20, padding: 16, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <Ionicons name="alert-circle" size={24} color={c.amber} />
                  <T variant="callout" tone="secondary" style={{ flex: 1 }}>{problem}</T>
                </View>
              )}

              {machine && !busy && (
                <>
                  <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 14 }}>
                    <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
                      {!!uri && <Image source={{ uri }} style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: c.fill }} resizeMode="cover" accessibilityIgnoresInvertColors />}
                      <View style={{ flex: 1, gap: 2 }}>
                        {guess && <T variant="footnote" tone="tertiary">Best guess</T>}
                        <T variant="title" numberOfLines={2}>{machine.name}</T>
                        <T variant="callout" tone="secondary" numberOfLines={2}>Works your {machine.muscles.join(', ').toLowerCase()}</T>
                      </View>
                    </View>
                    <View style={{ alignItems: 'center' }}>
                      <ExerciseDemo imageUrl={machineImage(machine)} name={machine.name} size={200} radius={24} />
                    </View>
                  </View>

                  <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 18, gap: 14 }}>
                    <T variant="headline">How to use it</T>
                    {machine.steps.map((s, i) => (
                      <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
                        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                          <T variant="footnote" weight="semibold" color={c.accentInk} num>{i + 1}</T>
                        </View>
                        <T variant="callout" style={{ flex: 1 }}>{s}</T>
                      </View>
                    ))}
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1, backgroundColor: c.fill, borderRadius: 14, padding: 12, gap: 2 }}>
                        <T variant="footnote" tone="tertiary">First time</T>
                        <T variant="callout" weight="semibold">{machine.start}</T>
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                      <Ionicons name="bulb-outline" size={18} color={c.amber} style={{ marginTop: 2 }} />
                      <T variant="callout" tone="secondary" style={{ flex: 1 }}>{machine.tip}</T>
                    </View>
                  </View>
                </>
              )}

              {!busy && (machine || scan) && (
                <View style={{ gap: 8 }}>
                  <T variant="footnote" tone="tertiary" style={{ paddingHorizontal: 4 }}>{machine ? 'Not this one?' : 'Is it one of these?'}</T>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {others.map(m => (
                      <Press key={m.key} accessibilityRole="button" accessibilityLabel={m.name} onPress={() => choose(m)}
                        style={{ height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: c.card, justifyContent: 'center' }}>
                        <T variant="callout" weight="semibold">{m.name}</T>
                      </Press>
                    ))}
                    <Press accessibilityRole="button" accessibilityLabel="See all machines" onPress={showAll}
                      style={{ height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: c.fill, justifyContent: 'center' }}>
                      <T variant="callout" tone="secondary" weight="semibold">See all</T>
                    </Press>
                  </View>
                </View>
              )}
            </ScrollView>
            {!busy && machine && !!userId && machine.reps > 0 && (
              <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16, gap: 8 }}>
                {added
                  ? <>
                      <T variant="footnote" tone="secondary" style={{ textAlign: 'center' }}>{added}</T>
                      <Button label="Start the workout" icon="play" onPress={() => { onClose(); router.push({ pathname: '/workout', params: { custom: MACHINE_WORKOUT_ID } }); }} />
                    </>
                  : <Button label="Add to my workout" icon="add" onPress={add} />}
              </View>
            )}
          </>
        )}
      </View>
    </Modal>
  );
}
