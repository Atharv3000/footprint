import { confirmedCameraWeight } from '@/constants/workoutSessionLogging';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { AppModal as Modal } from '@/components/AppModal';
import { BoxingPads } from '@/components/BoxingPads';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Image, Linking, Share, Platform, ScrollView, StyleSheet, TextInput, View, KeyboardAvoidingView } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import Svg, { Circle, Line } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/constants/AuthContext';
import { Button, FONT, IconButton, plural, Press, Segmented, T, Toggle, useCoachColors } from '@/components/coach/ui';
import { DragSlider } from '@/components/DragSlider';
import { landmarkFrame, previewFrame } from '@/constants/cameraFraming';
import { WorkoutTrackingData } from '@/constants/workoutStorage';
import { BattleState, getRepAuthToken, Joint, ownShare, PoseFrame, RepConnection, repServerUrl } from '@/constants/repTrackerProtocol';

interface Props {
  visible: boolean;
  weightUnit?: 'kg' | 'lb';
  onClose: () => void;
  onSaveTrackedWorkout: (data: WorkoutTrackingData) => void | Promise<void>;
}
export type TrackableExercise = 'pushups' | 'squats' | 'bicep_curls' | 'boxing';
// At most 6 photos a second: the rep counter is trained on 2–6 fps.
const MIN_CAPTURE_GAP_MS = 167;
const bones = [['shoulder_l', 'shoulder_r'], ['shoulder_l', 'elbow_l'], ['elbow_l', 'wrist_l'],
  ['shoulder_r', 'elbow_r'], ['elbow_r', 'wrist_r'], ['shoulder_l', 'hip_l'], ['shoulder_r', 'hip_r'],
  ['hip_l', 'hip_r'], ['hip_l', 'knee_l'], ['hip_r', 'knee_r'], ['knee_l', 'ankle_l'], ['knee_r', 'ankle_r']];

// Over the video the chrome stays dark whatever the app theme.
const HUD = 'rgba(0,0,0,0.6)';
const WHITE = '#ffffff';
const WHITE2 = 'rgba(255,255,255,0.7)';
const ERROR_TEXT = '#fca5a5';
const COUNTING = 'Counting';
// The server counts these and nothing else.
const EXERCISES = ['boxing', 'pushups', 'squats', 'bicep_curls'] as const;
const EXERCISE_LABEL: Record<TrackableExercise, string> = { boxing: 'Boxing', pushups: 'Push-ups', squats: 'Squats', bicep_curls: 'Curls' };
const MODES: { value: 'solo' | 'battle'; label: string }[] = [{ value: 'solo', label: 'Solo' }, { value: 'battle', label: 'Competition' }];

/** A kit button that fills its row and dims when disabled. */
function Act({ grow = true, ...props }: React.ComponentProps<typeof Button> & { grow?: boolean }) {
  return <View style={[grow && { flexGrow: 1 }, props.disabled && { opacity: .4 }]}><Button {...props} /></View>;
}

/** Round button for the bar over the video. */
function HudCircle({ label, onPress, disabled, on, children }: { label: string; onPress: () => void; disabled?: boolean; on?: boolean; children: React.ReactNode }) {
  const c = useCoachColors();
  return <View style={disabled && { opacity: .45 }}>
    <Press accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} hitSlop={6}
      onPress={onPress} style={[styles.hudCircle, on && { backgroundColor: c.accent }]}>{children}</Press>
  </View>;
}

export function CameraFormTrackerModal({ visible, onClose, onSaveTrackedWorkout, weightUnit = 'lb' }: Props) {
  const screenInsets = useScreenInsets();
  const hudTop = screenInsets.top + 54;
  const deckBottom = screenInsets.bottom + 12;
  const safeStyles = React.useMemo(() => ({ ...styles,
    topBar: { ...styles.topBar, top: screenInsets.top + 8, left: screenInsets.left + 12, right: screenInsets.right + 12 },
    hudOverlay: { ...styles.hudOverlay, top: hudTop, left: screenInsets.left + 16, right: screenInsets.right + 16 },
    bottomDeck: { ...styles.bottomDeck, bottom: deckBottom, left: screenInsets.left + 16, right: screenInsets.right + 16 },
  }), [screenInsets.top, screenInsets.left, screenInsets.right, hudTop, deckBottom]);

  const { user } = useAuth();
  const c = useCoachColors();
  const [isUltraWide, setIsUltraWide] = useState(false);
  const [ultraWideLens, setUltraWideLens] = useState<string>();
  const [standardLens, setStandardLens] = useState<string>();
  const [cameraZoom, setCameraZoom] = useState(0);
  const [fitFullFrame, setFitFullFrame] = useState(false);
  const [showZoomControls, setShowZoomControls] = useState(false);
  const [cameraAspect, setCameraAspect] = useState(.75);
  const discoveredFacing = useRef<string | null>(null);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const facingRef = useRef(facing);
  facingRef.current = facing;
  const [mode, setMode] = useState<'solo' | 'battle'>('solo');
  const [weightUsed, setWeightUsed] = useState('');
  const [exercise, setExercise] = useState<TrackableExercise>('pushups');
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [playerId, setPlayerId] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [pictureSize, setPictureSize] = useState<string>();
  const [running, setRunning] = useState(false);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [pose, setPose] = useState<PoseFrame | null>(null);
  const [battle, setBattle] = useState<BattleState | null>(null);
  const [opponentFrame, setOpponentFrame] = useState<string | null>(null);
  const [opponentPose, setOpponentPose] = useState<{ keypoints: Record<string, Joint>; aspect: number } | null>(null);
  const [opponentAt, setOpponentAt] = useState(0);
  const [shareBattleVideo, setShareBattleVideo] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(Date.now());
  const [viewSize, setViewSize] = useState({ width: 300, height: 350 });
  const camera = useRef<CameraView>(null);
  const socket = useRef<RepConnection | null>(null);
  const framePending = useRef(false);
  const frameSentAt = useRef(0);
  const capturing = useRef(false);
  // Next photo, taken while the previous one is still being analysed, so the
  // camera and the network work in parallel instead of taking turns.
  const heldFrame = useRef<{ image: string; capturedAt: number } | null>(null);
  const lastCaptureAt = useRef(0);
  const commandPending = useRef(false);
  const commandTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const resetting = useRef(false);
  const lastPoseAt = useRef(0);
  const startedAt = useRef(Date.now());
  const saved = useRef(false);
  const ignoredRooms = useRef(new Set<string>());
  const current = useRef({ running, active, battle, mode, exercise });
  current.current = { running, active, battle, mode, exercise };

  const send = (message: object) => {
    if (socket.current?.readyState !== RepConnection.OPEN) { setError('Connect to the rep server first.'); return false; }
    socket.current.send(JSON.stringify(message)); return true;
  };

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    activateKeepAwakeAsync('footprint-rep-tracker').then(() => {
      if (cancelled) deactivateKeepAwake('footprint-rep-tracker').catch(() => {});
    }).catch(() => {});
    return () => { cancelled = true; deactivateKeepAwake('footprint-rep-tracker').catch(() => {}); };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    setRunning(false); setBattle(null); setPose(null); setMode('solo'); setExercise('pushups');
    setError(''); setOpponentFrame(null); setOpponentPose(null); setShareBattleVideo(false); setJoinCode(''); setPending(false); saved.current = false;
    ignoredRooms.current.clear();
    setCameraReady(false); setCameraError(''); setShowInfoModal(false); setShowZoomControls(false); setWeightUsed('');
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const timer = setInterval(() => setTick(Date.now()), 250);
    const listener = AppState.addEventListener('change', state => {
      const foreground = state === 'active'; setActive(foreground);
      if (!foreground) {
        setRunning(false);
        if (socket.current?.readyState === RepConnection.OPEN) socket.current.send(JSON.stringify({ type: 'pause' }));
        if (current.current.battle) {
          ignoredRooms.current.add(current.current.battle.code);
          setError('You left the competition when the app moved to the background.');
        }
        setBattle(null); setOpponentFrame(null); setOpponentPose(null);
      }
    });
    return () => { clearInterval(timer); listener.remove(); };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    let ws: RepConnection | undefined;
    setConnected(false); setConnecting(true); setPlayerId(''); setPending(false);
    framePending.current = false; commandPending.current = false; resetting.current = false;
    const timeout = setTimeout(() => {
      if (!alive) return;
      setConnecting(false); setError('Rep server timed out. Start it with npm run start:reps:tunnel, then reconnect.');
      ws?.close();
    }, 12000);
    (async () => {
      try {
        const token = await getRepAuthToken();
        if (!alive) return;
        const conn = new RepConnection(repServerUrl());
        ws = conn;
        socket.current = conn;
        conn.onopen = () => conn.send(JSON.stringify({ type: 'auth', token }));
        conn.onmessage = event => {
          if (!alive) return;
          try {
            const message = JSON.parse(event.data);
            if (message.type === 'connected') {
              clearTimeout(timeout); setPlayerId(message.player_id); setConnected(true); setConnecting(false); setError('');
            } else if (message.type === 'pose') {
              framePending.current = false;
              if (!resetting.current) {
                lastPoseAt.current = Date.now(); setPose(message);
                if (message.boxing?.finished) setRunning(false);
              }
            } else if (message.type === 'frame_skipped') {
              framePending.current = false;
            } else if (message.type === 'reset') {
              resetting.current = false; setPose(null); saved.current = false; startedAt.current = Date.now();
            } else if (message.type === 'battle_state') {
              if (ignoredRooms.current.has(message.code)) return;
              const previous = current.current.battle;
              if (previous && previous.code === message.code && previous.revision > message.revision) return;
              current.current = { ...current.current, battle: message };
              clearTimeout(commandTimer.current);
              commandPending.current = false; setPending(false); setError('');
              setBattle(message);
              if (message.status === 'active' && previous?.status !== 'active') { saved.current = false; startedAt.current = Date.now(); }
              if (message.status === 'finished' || message.status === 'cancelled') {
                setRunning(false); setOpponentFrame(null); setOpponentPose(null);
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              }
            } else if (message.type === 'opponent_frame') {
              setOpponentFrame(`data:image/jpeg;base64,${message.image}`); setOpponentPose(null); setOpponentAt(Date.now());
            } else if (message.type === 'opponent_pose') {
              setOpponentFrame(null); setOpponentPose({ keypoints: message.keypoints || {}, aspect: message.aspect || .75 }); setOpponentAt(Date.now());
            } else if (message.type === 'left') {
              clearTimeout(commandTimer.current);
              commandPending.current = false; setPending(false); setBattle(null); setOpponentFrame(null); setOpponentPose(null);
              if (current.current.mode === 'battle') setPose(null);
            } else if (message.type === 'error') {
              clearTimeout(commandTimer.current);
              framePending.current = false; commandPending.current = false; resetting.current = false;
              setPending(false); setError(message.message);
              if (current.current.mode === 'battle' && !current.current.battle) setRunning(false);
            }
          } catch { setError('The rep server sent an invalid response. Reconnect to start again.'); }
        };
        conn.onerror = () => setError('Cannot reach the rep server. Keep npm run start:reps:tunnel running.');
        conn.onclose = () => {
          if (!alive) return;
          clearTimeout(timeout); setConnected(false); setConnecting(false); setRunning(false);
          setBattle(null); setPose(null); setOpponentFrame(null); setOpponentPose(null); setPending(false);
          setError('Connection closed. Reconnect to begin a new session.');
        };
      } catch (failure) { if (alive) { setConnecting(false); setError((failure as Error).message); clearTimeout(timeout); } }
    })();
    const heartbeat = setInterval(() => { if (ws?.readyState === RepConnection.OPEN) ws.send(JSON.stringify({ type: 'ping' })); }, 15000);
    return () => {
      alive = false; clearTimeout(timeout); clearInterval(heartbeat);
      clearTimeout(commandTimer.current);
      ws?.close(); socket.current = null; framePending.current = false;
    };
  }, [visible, connectionAttempt]);

  useEffect(() => {
    if (!visible || !connected || !permission?.granted || !cameraReady || !active || !running) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function nextFrame() {
      const state = current.current;
      if (!alive || !state.running || !state.active) return;
      if (framePending.current && Date.now() - frameSentAt.current > 10000) {
        setRunning(false); setError('Camera analysis stalled. Reconnect before continuing.'); return;
      }
      const open = socket.current?.readyState === RepConnection.OPEN;
      const idle = !commandPending.current && !resetting.current;
      if (heldFrame.current && !framePending.current) {
        const held = heldFrame.current; heldFrame.current = null;
        // A photo that waited too long would show stale feedback; take a fresh one instead.
        if (idle && open && Date.now() - held.capturedAt <= 1000) {
          framePending.current = true; frameSentAt.current = Date.now();
          socket.current!.send(JSON.stringify({ type: 'frame', image: held.image, captured_at: held.capturedAt }));
        }
      }
      if (!capturing.current && !heldFrame.current && idle && Date.now() - lastCaptureAt.current >= MIN_CAPTURE_GAP_MS && camera.current) {
        capturing.current = true;
        let uri: string | undefined;
        try {
          const capturedAt = Date.now(); lastCaptureAt.current = capturedAt;
          const photo = await camera.current.takePictureAsync({ quality: .5, base64: true, exif: false, shutterSound: false });
          uri = photo?.uri;
          if (alive && current.current.running && current.current.active && photo?.base64
              && !commandPending.current && !resetting.current && socket.current?.readyState === RepConnection.OPEN) {
            if (framePending.current) heldFrame.current = { image: photo.base64, capturedAt };
            else {
              framePending.current = true; frameSentAt.current = Date.now();
              // captured_at lets the server time each rep by when the photo was taken, not when it arrived.
              socket.current.send(JSON.stringify({ type: 'frame', image: photo.base64, captured_at: capturedAt }));
            }
          }
        } catch { if (alive) { setError('Camera capture failed. Check camera access and try again.'); setRunning(false); } }
        finally {
          capturing.current = false;
          if (uri && FileSystem.cacheDirectory && uri.startsWith(FileSystem.cacheDirectory)) {
            FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
          }
        }
      }
      if (alive) timer = setTimeout(nextFrame, 40);
    }
    nextFrame();
    return () => { alive = false; clearTimeout(timer); heldFrame.current = null; };
  }, [visible, connected, permission?.granted, cameraReady, active, running, facing]);

  function reset(ex: TrackableExercise = exercise) {
    setPose(null); setError(''); resetting.current = true; heldFrame.current = null;
    if (!send({ type: 'reset', exercise: ex })) resetting.current = false;
    saved.current = false; startedAt.current = Date.now();
  }

  function roomCommand(type: 'create' | 'join' | 'ready', ready?: boolean) {
    if (commandPending.current) return;
    commandPending.current = true; setPending(true); setError('');
    clearTimeout(commandTimer.current);
    commandTimer.current = setTimeout(() => {
      commandPending.current = false; setPending(false); setRunning(false);
      setError('Request timed out. Reconnect and try again.');
      socket.current?.close();
    }, 10000);
    if (send({ type, name: user?.name || 'Player', code: joinCode.trim().toUpperCase(), ready, share_video: shareBattleVideo })) {
      if (type !== 'ready') { setPose(null); setOpponentFrame(null); setOpponentPose(null); setRunning(true); saved.current = false; }
    } else { clearTimeout(commandTimer.current); commandPending.current = false; setPending(false); }
  }

  function leaveBattle() {
    if (battle) ignoredRooms.current.add(battle.code);
    send({ type: 'leave' }); setRunning(false); setBattle(null); setPose(null); setOpponentFrame(null); setOpponentPose(null); setShareBattleVideo(false); setError('');
  }

  function changeMode(next: 'solo' | 'battle') {
    if (battle || pending) return;
    setRunning(false); setMode(next); setPose(null); setError('');
    reset(next === 'battle' ? 'pushups' : exercise);
  }

  function close() {
    if (battle && ['waiting', 'countdown', 'active'].includes(battle.status)) {
      Alert.alert('Leave competition?', 'Leaving now forfeits it to your friend.', [
        { text: 'Stay', style: 'cancel' }, { text: 'Leave', style: 'destructive', onPress: () => { leaveBattle(); onClose(); } },
      ]);
    } else onClose();
  }

  const boxing = exercise === 'boxing' && mode === 'solo';
  const ownReps = battle ? battle.counts[playerId] || 0 : pose?.rep_count || 0;
  async function save() {
    if (!ownReps || saved.current) return;
    let confirmedWeight: number;
    try {
      confirmedWeight = confirmedCameraWeight(battle || mode === 'battle' ? 'pushups' : exercise, weightUsed);
    } catch (error) {
      setRunning(false);
      Alert.alert('Confirm weight', error instanceof Error ? error.message : 'Enter the weight you used.');
      return;
    }
    saved.current = true; setRunning(false);
    try {
      await onSaveTrackedWorkout({ exerciseType: battle || mode === 'battle' ? 'pushups' : exercise, repCount: ownReps,
        confirmedWeight, confirmedWeightUnit: weightUnit,
        averageFormScore: 0, formAdvice: [exercise === 'boxing' ? 'Shadowboxing pad hits, not a boxing technique or impact-force assessment.' : 'Camera-counted repetitions. A biomechanical form score was not assessed.'],
        boxingScore: pose?.boxing?.score, boxingMisses: pose?.boxing?.misses, boxingBestCombo: pose?.boxing?.best_combo,
        feedbackHighlights: [exercise === 'boxing' ? 'Camera shadowboxing pad hits; experimental direction heuristics.' : battle ? 'Live push-up battle.' : 'Pose-based camera rep tracking.', 'Only complete visible cycles counted.'],
        durationSeconds: Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)),
      });
      onClose();
    } catch (error) {
      saved.current = false;
      Alert.alert('Workout not saved', error instanceof Error ? error.message : 'Please try saving again.');
    }
  }

  const opponent = battle?.players.find(p => p !== playerId);
  const opponentName = opponent ? battle?.names[opponent] || 'Friend' : 'Your friend';
  const ready = !!battle?.ready.includes(playerId);
  const canReady = pose?.valid && pose.calibrated && pose.view_mode === 'side' && pose.state === 'up' && tick - lastPoseAt.current < 2000;
  const share = battle ? ownShare(battle, playerId) : .5;
  const finished = battle?.status === 'finished' || battle?.status === 'cancelled';
  const countdown = battle?.start_at ? Math.max(0, Math.ceil(battle.start_at - tick / 1000)) : 3;
  const cameraStyle = useMemo(() => ({ position: 'absolute' as const,
    ...previewFrame(viewSize, cameraAspect, fitFullFrame) }),
  [viewSize.width, viewSize.height, cameraAspect, fitFullFrame]);
  const projected = landmarkFrame(cameraStyle, pose?.aspect);
  const frameWidth = projected.width;
  const frameHeight = projected.height;
  const framingLocked = running || !!battle;

  const hasUltraWide = !!ultraWideLens;
  function toggleUltraWide() {
    if (framingLocked) return;
    Haptics.selectionAsync().catch(() => {});
    if (isUltraWide) {
      // Switch back to normal standard lens
      setIsUltraWide(false);
      setCameraZoom(0);
      setFitFullFrame(true);
    } else {
      // Switch to actual hardware ultrawide lens (or ultra-wide FOV mode)
      setIsUltraWide(true);
      setCameraZoom(0);
      setFitFullFrame(true);
    }
    setPose(previous => previous ? { ...previous, valid: false, calibrated: false, keypoints: {} } : null);
  }

  function changeFraming(apply: () => void) {
    if (current.current.running || current.current.battle) return;
    apply();
    // Keep recorded reps available to save. Starting the next set recalibrates.
    setPose(previous => previous ? { ...previous, valid: false, calibrated: false, keypoints: {} } : null);
  }

  const poseFresh = tick - lastPoseAt.current < 1600;
  const bodyDetected = poseFresh && !!pose && Object.values(pose.keypoints).some(point => point.visibility >= .4);
  const trackingStatus = connecting ? 'Connecting' : !connected ? 'Offline' : !running ? 'Ready'
    : boxing ? pose?.boxing?.finished ? 'Round complete' : !bodyDetected ? 'Finding hands' : !pose?.calibrated ? 'Raise your guard' : 'Boxing'
    : !bodyDetected ? 'Finding body' : !pose?.valid ? 'Check setup'
    : (exercise === 'pushups' || mode === 'battle') && pose.view_mode === 'head_on' ? 'Turn side-on'
    : !pose.calibrated ? 'Calibrating' : COUNTING;
  // Status colours for the framing guide drawn over the video.
  const guideColor = poseFresh && pose?.valid ? '#22c55e' : '#f59e0b';
  const feedback = running ? poseFresh && pose ? (boxing ? pose.feedback.replace('as the pad reaches the ring', 'when HIT NOW appears') : pose.feedback) : 'Looking for you'
    : boxing ? 'Face the camera at chest height, hands up. Blue is left, pink is right.'
    : exercise === 'pushups' || mode === 'battle' ? 'Phone low beside you. Turn side-on and start in a straight-arm plank.'
    : exercise === 'squats' ? 'Phone at waist height. Keep hips, knees and ankles in view.' : 'Keep shoulders, elbows and wrists in view.';

  const shownExercise: TrackableExercise = mode === 'battle' ? 'pushups' : exercise;
  const card = { backgroundColor: c.card, borderRadius: 22, padding: 14, gap: 12 };
  const input = { height: 44, borderRadius: 14, backgroundColor: c.fill, color: c.text, paddingHorizontal: 14, fontFamily: FONT.medium, fontSize: 15.5 };
  const videoRow = (onChange: (value: boolean) => void) => <View style={styles.between}>
    <View style={{ flex: 1 }}>
      <T variant="headline">Share my video</T>
      <T variant="footnote" tone="secondary">{shareBattleVideo ? 'Low-res, no sound, not recorded' : 'Your friend sees a stick figure'}</T>
    </View>
    <Toggle label="Share my video" value={shareBattleVideo} onChange={onChange} />
  </View>;
  const tips: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
    { icon: 'phone-portrait-outline', text: boxing ? 'Phone steady at chest height, facing you. Keep shoulders, elbows and hands in view and punch into open space.'
      : shownExercise === 'pushups' ? 'Phone upright at floor height beside you. Turn side-on so one shoulder, elbow, wrist and hip are in view.'
      : shownExercise === 'squats' ? 'Phone at waist height. Keep hips, knees and ankles in view.' : 'Face the camera with shoulders, elbows and wrists in view.' },
    { icon: 'scan-outline', text: boxing ? 'Raise both hands to start. Blue pads are for your left hand, pink for your right. Punch forward for straights, across for hooks, up for uppercuts. Hit when the pad glows, then return to guard.'
      : shownExercise === 'pushups' ? 'Hold a straight-arm plank to calibrate, lower fully, then push back up. Leave the phone where it is.'
      : 'Move through the full range, then return to the start.' },
    { icon: 'body-outline', text: boxing ? 'One round is 60 seconds. A missed pad resets your combo. The camera estimates direction only, not impact or technique.'
      : 'Only complete, visible reps count. Form is not scored.' },
  ];

  return <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close} edgeToEdge>
    <View style={styles.container} onLayout={event => setViewSize(event.nativeEvent.layout)}>
      {visible && active && permission?.granted && !cameraError ? <>
        <CameraView ref={camera} key={facing} style={cameraStyle} facing={facing} mirror={false}
          animateShutter={false} flash="off" pictureSize={pictureSize} zoom={cameraZoom} selectedLens={isUltraWide ? ultraWideLens : standardLens}
          onCameraReady={async () => {
            setCameraReady(true);
            try {
              const sizes = await camera.current?.getAvailablePictureSizesAsync();
              const ordered = sizes?.map(size => ({ size, pixels: size.split('x').reduce((a, n) => a * Number(n), 1) }))
                .filter(v => v.pixels >= 300000).sort((a, b) => a.pixels - b.pixels);
              if (ordered?.[0] && facingRef.current === facing) {
                setPictureSize(ordered[0].size);
                const dimensions = ordered[0].size.split('x').map(Number);
                setCameraAspect(Math.min(...dimensions) / Math.max(...dimensions));
              }
            } catch {}
            try {
              const lenses = await camera.current?.getAvailableLensesAsync();
              if (facingRef.current !== facing) return;
              const ultra = lenses?.find(lens => /ultra.?wide|0\.5/i.test(`${lens.deviceType} ${lens.localizedName}`))?.deviceType;
              const standard = lenses?.find(lens => /BuiltInWideAngleCamera/i.test(lens.deviceType))?.deviceType;
              setUltraWideLens(ultra); setStandardLens(standard);
              if (discoveredFacing.current !== facing) {
                discoveredFacing.current = facing;
                if (!current.current.running && !current.current.battle) setIsUltraWide(!!ultra);
              }
            } catch {}
          }} onMountError={event => { setCameraError(event.message); setRunning(false); }} />
        {boxing && <BoxingPads state={pose?.boxing} frame={projected} running={running} fresh={poseFresh && !!pose?.valid} />}
        {running && pose && bodyDetected && <Svg pointerEvents="none" width={viewSize.width} height={viewSize.height} style={StyleSheet.absoluteFill}>
          {bones.map(([a, b]) => {
            const p = pose.keypoints[a], q = pose.keypoints[b];
            if (!p || !q || p.visibility < .4 || q.visibility < .4) return null;
            const x1 = p.x * frameWidth + projected.left;
            const y1 = p.y * frameHeight + projected.top;
            const x2 = q.x * frameWidth + projected.left;
            const y2 = q.y * frameHeight + projected.top;
            const color = !pose.valid ? '#f59e0b' : a.startsWith('hip') || a.startsWith('knee') ? '#eab308' : '#22c55e';
            return <React.Fragment key={a+b}>
              <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={10} opacity={.35} strokeLinecap="round" />
              <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={4.5} opacity={.9} strokeLinecap="round" />
              <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fff" strokeWidth={1.5} opacity={.8} strokeLinecap="round" />
            </React.Fragment>;
          })}
          {Object.values(pose.keypoints).filter(p => p.visibility >= .4).map(p => {
            const x = p.x * frameWidth + projected.left;
            const y = p.y * frameHeight + projected.top;
            const color = pose.valid ? '#22c55e' : '#f59e0b';
            return <React.Fragment key={p.id}><Circle cx={x} cy={y} r={11} fill={color} opacity={.25} />
              <Circle cx={x} cy={y} r={5.5} fill={color} stroke="#fff" strokeWidth={1.8} />
              <Circle cx={x} cy={y} r={2} fill="#fff" /></React.Fragment>;
          })}
        </Svg>}
      </> : <View style={styles.fallback}>
        <Ionicons name="camera-outline" size={44} color={WHITE2} />
        <T variant="title" color={WHITE} style={{ textAlign: 'center' }}>{cameraError ? 'Camera unavailable' : 'Camera access needed'}</T>
        {!!cameraError && <T variant="callout" color={WHITE2} style={{ textAlign: 'center' }}>{cameraError}</T>}
        <Button style={{ marginTop: 8 }} label={cameraError ? 'Retry' : permission?.canAskAgain === false ? 'Open settings' : 'Allow camera'} onPress={() => {
          if (cameraError) { setCameraError(''); setCameraReady(false); }
          else if (permission?.canAskAgain !== false) requestPermission().catch(() => setError('Could not request camera access.'));
          else Linking.openSettings();
        }} />
      </View>}

      <View style={safeStyles.topBar}>
        <HudCircle label="Close rep counter" onPress={close}>
          <Ionicons name="close" size={22} color={WHITE} />
        </HudCircle>
        <View style={styles.picker}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pickerRow}>
            {EXERCISES.map(ex => {
              const selected = shownExercise === ex;
              return <Press key={ex} disabled={running || mode === 'battle'} accessibilityRole="button"
                accessibilityState={{ selected }} accessibilityLabel={EXERCISE_LABEL[ex]}
                style={[styles.pickerPill, selected && { backgroundColor: c.accent }]}
                onPress={() => { Haptics.selectionAsync().catch(() => {}); setExercise(ex); setWeightUsed(''); reset(ex); }}>
                <T variant="footnote" weight="semibold" color={selected ? c.onAccent : WHITE}>{EXERCISE_LABEL[ex]}</T>
              </Press>;
            })}
          </ScrollView>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <HudCircle label="Switch between wide and normal lens" disabled={framingLocked} on={isUltraWide} onPress={toggleUltraWide}>
            <T variant="footnote" weight="bold" color={isUltraWide ? c.onAccent : WHITE}>{isUltraWide ? '.5x' : '1x'}</T>
          </HudCircle>
          <HudCircle label="Flip camera" disabled={running || !!battle} onPress={() => {
            discoveredFacing.current = null; setUltraWideLens(undefined); setStandardLens(undefined);
            setIsUltraWide(false); setCameraZoom(0); setCameraAspect(.75); setPictureSize(undefined);
            setCameraReady(false); setFacing(f => f === 'front' ? 'back' : 'front'); setPose(null); setCameraError('');
          }}>
            <Ionicons name="camera-reverse" size={20} color={WHITE} />
          </HudCircle>
        </View>
      </View>

      <View style={safeStyles.hudOverlay}>
        {battle ? <View style={[styles.hudCard, { gap: 8 }]}>
          <View style={styles.between}>
            <T variant="footnote" weight="semibold" color={WHITE} num>You · {ownReps}</T>
            <T variant="footnote" weight="semibold" color={WHITE} num numberOfLines={1} style={{ flexShrink: 1 }}>{opponentName} · {opponent ? battle.counts[opponent] || 0 : 0}</T>
          </View>
          <View accessibilityRole="progressbar" accessibilityLabel="Your share of the push-up competition" accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }} style={[styles.bar, { backgroundColor: c.violet }]}>
            <View style={{ height: '100%', width: `${share * 100}%`, backgroundColor: c.accent }} />
            <View style={[styles.marker, { left: `${Math.max(1, Math.min(99, share * 100))}%` }]} /><View style={styles.midline} />
          </View>
          <T variant="footnote" color={WHITE2} num>Lead by {battle.lead_to_win} to win</T>
        </View> : <View style={[styles.hudCard, styles.between, boxing && { flexWrap: 'wrap' }]}>
          <View>
            <T variant="footnote" color={WHITE2}>{boxing ? 'Score' : 'Reps'}</T>
            <T variant="display" color={WHITE} num>{boxing ? pose?.boxing?.score || 0 : ownReps}</T>
            {boxing && <T variant="footnote" color={WHITE2} num>{ownReps} hits · {pose?.boxing?.misses || 0} misses · x{pose?.boxing?.combo || 0}</T>}
          </View>
          <View style={styles.statusPill}>
            <View style={[styles.statusDot, { backgroundColor: !connected || running && trackingStatus !== COUNTING ? c.amber : c.accent }]} />
            <T variant="footnote" weight="semibold" color={WHITE} num>{boxing ? `${pose?.boxing?.remaining ?? 60}s · ${pose?.boxing?.finished ? 'Round complete' : pose?.boxing?.result || trackingStatus}` : trackingStatus}</T>
          </View>
        </View>}
        {(!boxing || !running || !pose?.calibrated || !!error) && <View style={[styles.hudCard, { gap: 8 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name={error ? 'warning-outline' : 'scan-outline'} size={17} color={guideColor} />
            <T variant="footnote" accessibilityLiveRegion="polite" numberOfLines={error ? undefined : 2}
              color={error ? ERROR_TEXT : WHITE} style={{ flex: 1 }}>{error || feedback}</T>
            <Press accessibilityRole="button" accessibilityLabel="Setup guide" hitSlop={8} onPress={() => setShowInfoModal(true)}>
              <Ionicons name="information-circle-outline" size={22} color={WHITE} />
            </Press>
          </View>
          {!connected && !connecting && <Press accessibilityRole="button" onPress={() => setConnectionAttempt(n => n + 1)} style={{ alignSelf: 'flex-start' }}>
            <T variant="footnote" weight="semibold" color={c.accent}>Reconnect</T>
          </Press>}
        </View>}
      </View>

      {opponent && !finished && <View style={styles.friendPreview}>
        {opponentFrame && tick - opponentAt < 2500 ? <Image source={{ uri: opponentFrame }} style={StyleSheet.absoluteFill} resizeMode="contain" />
          : opponentPose && tick - opponentAt < 2500 && Object.values(opponentPose.keypoints).some(pt => pt.visibility >= .4) ? <Svg viewBox="0 0 100 130" style={StyleSheet.absoluteFill}>
            {bones.map(([a, b]) => {
              const p = opponentPose.keypoints[a], q = opponentPose.keypoints[b];
              if (!p || !q || p.visibility < .4 || q.visibility < .4) return null;
              return <Line key={a + b} x1={p.x * 100} y1={p.y * 130} x2={q.x * 100} y2={q.y * 130} stroke={c.accent} strokeWidth={2.5} strokeLinecap="round" />;
            })}
            {Object.values(opponentPose.keypoints).filter(pt => pt.visibility >= .4).map(pt => (
              <Circle key={pt.id} cx={pt.x * 100} cy={pt.y * 130} r={2.8} fill="#fff" stroke={c.accent} strokeWidth={1.2} />
            ))}
          </Svg>
          : <View style={styles.center}><Ionicons name="videocam-off-outline" size={26} color={WHITE2} /></View>}
        <View style={styles.videoLabel}>
          <T variant="footnote" weight="semibold" color={WHITE} numberOfLines={1} style={{ fontSize: 11, lineHeight: 14 }}>{opponentName}{tick - opponentAt < 2500 ? '' : ' · waiting'}</T>
        </View>
      </View>}
      {battle?.status === 'countdown' && <View pointerEvents="none" style={styles.countdown}>
        <T variant="large" color={c.accent} num style={{ fontSize: 100, lineHeight: 110 }}>{countdown || 'Go'}</T>
        <T variant="headline" color={WHITE}>Hold your plank</T>
      </View>}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={safeStyles.bottomDeck}>
        <View style={{ gap: 10 }}>
        {!battle && !boxing && <Segmented options={MODES} value={mode} onChange={changeMode} />}
        {finished ? <View style={card}>
          <T variant="title">{battle?.status === 'cancelled' ? 'Competition cancelled' : battle?.winner === playerId ? 'You won' : `${opponentName} won`}</T>
          <T variant="callout" tone="secondary" num>{battle?.reason === 'opponent_left' ? 'A player left' : plural(ownReps, 'rep')}</T>
          <View style={styles.row}>
            <Act label="Save reps" disabled={!ownReps} onPress={save} />
            <Act kind="secondary" label="New competition" onPress={leaveBattle} />
          </View>
        </View> : mode === 'battle' && !battle ? <View style={card}>
          {videoRow(setShareBattleVideo)}
          <View style={styles.row}>
            <Act grow={false} compact label={pending ? 'Opening' : 'Create'} disabled={!connected || !cameraReady || pending} onPress={() => roomCommand('create')} />
            <TextInput accessibilityLabel="Competition code" autoCapitalize="characters" autoCorrect={false} maxLength={8} placeholder="Code"
              placeholderTextColor={c.text3} value={joinCode} onChangeText={setJoinCode} style={[input, { flex: 1, minWidth: 90, height: 40, letterSpacing: 1 }]} />
            <Act grow={false} compact kind="secondary" label="Join" disabled={!connected || !cameraReady || pending || joinCode.trim().length !== 8} onPress={() => roomCommand('join')} />
          </View>
        </View> : mode === 'battle' && battle ? <>
          {battle.status === 'waiting' && <View style={card}>
            <View style={styles.between}>
              <T variant="display" num selectable style={{ letterSpacing: 2 }}>{battle.code.slice(0, 4)} {battle.code.slice(4)}</T>
              <Button kind="plain" compact icon="share-outline" label="Invite"
                onPress={() => Share.share({ message: `Push-up competition? In Footprint, open the rep counter, choose Competition and join ${battle.code}. Lead by ${battle.lead_to_win} reps to win.` }).catch(() => setError('Could not share. Send your friend the code instead.'))} />
            </View>
            {videoRow(next => { setShareBattleVideo(next); send({ type: 'privacy', share_video: next }); })}
            <View style={styles.row}>
              <Act label={ready ? 'Undo ready' : 'Ready'} disabled={pending || (!ready && !canReady)} onPress={() => roomCommand('ready', !ready)} />
              <Act kind="secondary" label="Leave" onPress={leaveBattle} />
            </View>
            <T variant="footnote" tone="secondary" num>{battle.ready.length} of 2 ready</T>
          </View>}
          {battle.status === 'active' && <Act grow={false} kind="secondary" label="Leave" onPress={close} />}
        </> : <>
          {!running && ownReps > 0 && (exercise === 'squats' || exercise === 'bicep_curls') && <View style={card}>
            <T variant="headline">Weight ({weightUnit})</T>
            <TextInput accessibilityLabel={`Weight used in ${weightUnit}`} keyboardType="decimal-pad"
              value={weightUsed} onChangeText={setWeightUsed} placeholder="0 if none"
              placeholderTextColor={c.text3} style={input} />
          </View>}
          <View style={styles.row}>
            <Act kind={running || ownReps > 0 ? 'secondary' : 'primary'} icon={running ? 'pause' : undefined} disabled={!connected || !cameraReady}
              label={running ? 'Pause' : boxing ? 'Start round' : ownReps ? 'New set' : 'Start'}
              onPress={() => {
                if (running) { setRunning(false); send({ type: 'pause' }); }
                else { reset(); setRunning(true); }
              }} />
            {(running || ownReps > 0) && <Act disabled={!ownReps || resetting.current} label={`Save ${plural(ownReps, boxing ? 'hit' : 'rep')}`} onPress={save} />}
          </View>
        </>}
        </View>
      </KeyboardAvoidingView>

      {!boxing && visible && active && permission?.granted && !cameraError && <View pointerEvents="none"
        style={[styles.framingGuideBox, { borderColor: guideColor, top: screenInsets.top + 2,
          bottom: screenInsets.bottom + 2, left: screenInsets.left + 4, right: screenInsets.right + 4 }]}>
        <View style={[styles.guideCorner, styles.guideCornerTL, { borderColor: guideColor }]} />
        <View style={[styles.guideCorner, styles.guideCornerTR, { borderColor: guideColor }]} />
        <View style={[styles.guideCorner, styles.guideCornerBL, { borderColor: guideColor }]} />
        <View style={[styles.guideCorner, styles.guideCornerBR, { borderColor: guideColor }]} />
      </View>}

      <Modal visible={visible && showZoomControls} transparent animationType="fade" onRequestClose={() => setShowZoomControls(false)}>
        <View style={[styles.backdrop, { backgroundColor: c.scrim }]}><View style={[styles.dialog, { backgroundColor: c.card }]}>
          <View style={styles.between}>
            <T variant="title">Framing</T>
            <IconButton icon="close" label="Close" size={32} onPress={() => setShowZoomControls(false)} />
          </View>
          <View style={styles.between}><T variant="callout">Zoom</T><T variant="callout" tone="secondary" num>{Math.round(cameraZoom * 100)}%</T></View>
          <View pointerEvents={framingLocked ? 'none' : 'auto'} style={framingLocked && { opacity: .4 }}>
            <DragSlider label="Camera zoom" hideHeader value={Math.round(cameraZoom * 100)} min={0} max={100} step={1}
              color={c.accent} unit="%" onValueChange={value => changeFraming(() => setCameraZoom(Math.max(0, Math.min(1, value / 100))))} />
          </View>
          <View style={styles.row}>
            <Act compact disabled={framingLocked} label="Widest" onPress={() => changeFraming(() => {
              discoveredFacing.current = facing; setCameraZoom(0); setIsUltraWide(!!ultraWideLens); setFitFullFrame(true);
            })} />
            <Act compact kind="secondary" disabled={framingLocked} label="Standard" onPress={() => changeFraming(() => {
              discoveredFacing.current = facing; setCameraZoom(0); setIsUltraWide(false);
            })} />
            {!!ultraWideLens && <Act compact kind="secondary" disabled={framingLocked} label={isUltraWide ? 'Ultra-wide on' : 'Ultra-wide'} onPress={() => changeFraming(() => {
              discoveredFacing.current = facing; setCameraZoom(0); setIsUltraWide(true);
            })} />}
          </View>
          <View pointerEvents={framingLocked ? 'none' : 'auto'} style={[styles.between, framingLocked && { opacity: .4 }]}>
            <T variant="callout" style={{ flex: 1 }}>Show the full camera view</T>
            <Toggle label="Show the full camera view" value={fitFullFrame} onChange={() => changeFraming(() => setFitFullFrame(value => !value))} />
          </View>
          {framingLocked && <T variant="footnote" tone="secondary">{battle ? 'Locked during a competition' : 'Pause to change framing'}</T>}
          <Button label="Done" onPress={() => setShowZoomControls(false)} />
        </View></View>
      </Modal>

      <Modal visible={visible && showInfoModal} transparent animationType="fade" onRequestClose={() => setShowInfoModal(false)}>
        <View style={[styles.backdrop, { backgroundColor: c.scrim }]}><View style={[styles.dialog, { backgroundColor: c.card }]}>
          <View style={styles.between}>
            <T variant="title">{EXERCISE_LABEL[boxing ? 'boxing' : shownExercise]} setup</T>
            <IconButton icon="close" label="Close setup guide" size={32} onPress={() => setShowInfoModal(false)} />
          </View>
          {tips.map(tip => <View key={tip.icon} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
            <Ionicons name={tip.icon} size={20} color={c.text2} style={{ marginTop: 1 }} />
            <T variant="callout" tone="secondary" style={{ flex: 1 }}>{tip.text}</T>
          </View>)}
          <Button label="Done" onPress={() => setShowInfoModal(false)} />
        </View></View>
      </Modal>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#09090b' },
  fallback: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28, gap: 10 },
  framingGuideBox: { position: 'absolute', zIndex: 30, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 24, justifyContent: 'flex-start', alignItems: 'center', padding: 10 },
  guideCorner: { position: 'absolute', width: 24, height: 24, borderWidth: 3 },
  guideCornerTL: { top: -2, left: -2, borderBottomWidth: 0, borderRightWidth: 0, borderTopLeftRadius: 22 },
  guideCornerTR: { top: -2, right: -2, borderBottomWidth: 0, borderLeftWidth: 0, borderTopRightRadius: 22 },
  guideCornerBL: { bottom: -2, left: -2, borderTopWidth: 0, borderRightWidth: 0, borderBottomLeftRadius: 22 },
  guideCornerBR: { bottom: -2, right: -2, borderTopWidth: 0, borderLeftWidth: 0, borderBottomRightRadius: 22 },
  topBar: { position: 'absolute', top: Platform.OS === 'ios' ? 44 : 14, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 38, zIndex: 20 },
  hudCircle: { width: 38, height: 38, borderRadius: 19, backgroundColor: HUD, justifyContent: 'center', alignItems: 'center' },
  picker: { flex: 1, maxWidth: 230, height: 38, borderRadius: 19, backgroundColor: HUD, overflow: 'hidden', marginHorizontal: 8, justifyContent: 'center' },
  pickerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, gap: 2, height: 38 },
  pickerPill: { height: 30, paddingHorizontal: 11, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  hudOverlay: { position: 'absolute', top: Platform.OS === 'ios' ? 90 : 58, left: 16, right: 16, gap: 8, zIndex: 10 },
  hudCard: { backgroundColor: HUD, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 14 },
  statusPill: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  bar: { height: 16, borderRadius: 8, overflow: 'hidden' },
  marker: { position: 'absolute', width: 3, height: '100%', backgroundColor: '#fff', marginLeft: -1.5 },
  midline: { position: 'absolute', left: '50%', height: '100%', width: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  friendPreview: { position: 'absolute', right: 16, top: '41%', width: '32%', height: '24%', borderRadius: 16, overflow: 'hidden', backgroundColor: '#09090b' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  videoLabel: { position: 'absolute', bottom: 6, left: 6, right: 6, backgroundColor: HUD, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 10 },
  countdown: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  bottomDeck: { position: 'absolute', bottom: Platform.OS === 'ios' ? 24 : 12, left: 16, right: 16, zIndex: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  dialog: { width: '100%', maxWidth: 380, borderRadius: 22, padding: 18, gap: 14 },
});
