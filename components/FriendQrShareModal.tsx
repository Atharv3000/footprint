import { useScreenInsets } from '@/constants/useScreenInsets';
import { AppModal as Modal } from '@/components/AppModal';
import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Share,
  Animated,
  Easing,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Linking from 'expo-linking';
import Svg, { Path } from 'react-native-svg';
import { BRAND_ROUNDED_FONT, BRAND_ROUNDED_FONT_EXTRA } from '@/constants/ThemeContext';
import { generateQrMatrix } from '@/constants/qrCodeEngine';

interface FriendQrShareModalProps {
  visible: boolean;
  onClose: () => void;
  username: string;
  displayName: string;
  avatarColor?: string;
  isDark: boolean;
}

const useNative = Platform.OS !== 'web';

/* ───────────────────────── Invisible ink ───────────────────────── */

// Like iMessage's invisible ink: a field of fine specks that each wander on their own small path and
// twinkle, so the whole screen shimmers. Every speck's path is a closed loop (it ends where it starts),
// driven by one looping clock, so the motion never jumps and runs on the UI thread on phones.
const INK_COUNT = 480; // phones (web draws its own, denser field on a canvas)
const INK_STOPS = 7; // points on each speck's loop
const INK_LOOP_MS = 4200;

function rand(seed: number) {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

interface InkSpeck {
  x: number; // share of the width
  y: number; // share of the height
  r: number;
  dx: number[];
  dy: number[];
  alpha: number[];
  light: boolean;
}

const INK: InkSpeck[] = Array.from({ length: INK_COUNT }, (_, i) => {
  const wander = 14 + rand(i * 7 + 5) * 26; // how far this speck drifts
  const dx: number[] = [];
  const dy: number[] = [];
  const alpha: number[] = [];
  for (let k = 0; k < INK_STOPS; k++) {
    dx.push(k === 0 || k === INK_STOPS - 1 ? 0 : (rand(i * 31 + k * 3) - 0.5) * 2 * wander);
    dy.push(k === 0 || k === INK_STOPS - 1 ? 0 : (rand(i * 17 + k * 5) - 0.5) * 2 * wander);
    alpha.push(k === INK_STOPS - 1 ? alpha[0] : rand(i * 13 + k * 11) ** 2 * 0.62);
  }
  return {
    x: rand(i * 3 + 1),
    y: rand(i * 5 + 2),
    r: 0.6 + rand(i * 11 + 3) * 0.8,
    dx,
    dy,
    alpha,
    light: rand(i * 19 + 4) > 0.3,
  };
});

const INK_INPUT = Array.from({ length: INK_STOPS }, (_, k) => k / (INK_STOPS - 1));

// Grey fog behind the card. The backdrop itself is the fog colour, slow soft patches of slightly lighter
// fog drift across it, and a dense field of fine light-grey particles moves through it. Everything sits
// close in tone, so there's no harsh contrast.
const FOG = {
  dark: { backdrop: 'rgba(78, 78, 86, 0.74)', fog: '118,118,126', speck: '212,212,220' },
  light: { backdrop: 'rgba(196, 196, 204, 0.66)', fog: '218,218,224', speck: '246,246,249' },
};

/**
 * Web: the fog and particles drawn on one canvas (hundreds of separately animated views ran at a few
 * frames a second in the browser). Each particle wanders on its own path and brightens and fades.
 */
function InvisibleInkCanvas({ isDark }: { isDark: boolean }) {
  const ref = useRef<any>(null);
  useEffect(() => {
    const canvas = ref.current as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const doc = canvas.ownerDocument;
    const dpr = Math.min(1.25, (doc.defaultView as any)?.devicePixelRatio || 1); // soft particles do not need full sharpness
    const tone = isDark ? FOG.dark : FOG.light;
    let w = 0;
    let h = 0;
    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    // soft round stamps, drawn once and reused (much cheaper than drawing shapes every frame)
    const makeSprite = (rgb: string, size: number, core: number) => {
      const c = doc.createElement('canvas');
      c.width = size;
      c.height = size;
      const cx = c.getContext('2d')!;
      const g = cx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      g.addColorStop(0, `rgba(${rgb},1)`);
      g.addColorStop(core, `rgba(${rgb},0.7)`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      cx.fillStyle = g;
      cx.fillRect(0, 0, size, size);
      return c;
    };
    const speckSprite = makeSprite(tone.speck, 16, 0.4);
    const fogSprite = makeSprite(tone.fog, 128, 0.35);

    // fog patches: big, faint, drifting slowly and breathing
    const fog = Array.from({ length: 9 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 110 + Math.random() * 130,
      vx: (Math.random() - 0.5) * 0.25,
      vy: (Math.random() - 0.5) * 0.2,
      phase: Math.random() * Math.PI * 2,
    }));

    const count = Math.round((w * h) / 72);
    const spawn = (p: any, fresh: boolean) => {
      p.x = Math.random() * w;
      p.y = Math.random() * h;
      p.dir = Math.random() * Math.PI * 2;
      p.speed = 0.15 + Math.random() * 0.45; // px per frame
      p.turn = (Math.random() - 0.5) * 0.06;
      p.size = 1.4 + Math.random() * 1.6;
      p.life = 2.5 + Math.random() * 3.5;
      p.age = fresh ? Math.random() * p.life : 0;
      p.peak = 0.3 + Math.random() * 0.45;
      return p;
    };
    const parts = Array.from({ length: count }, () => spawn({}, true));

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(48, now - last) / 16.67; // in 60 fps frames
      last = now;
      if (canvas.clientWidth !== w || canvas.clientHeight !== h) resize();
      ctx.clearRect(0, 0, w, h);
      const t = now / 1000;
      for (const f of fog) {
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        if (f.x < -f.r) f.x = w + f.r;
        else if (f.x > w + f.r) f.x = -f.r;
        if (f.y < -f.r) f.y = h + f.r;
        else if (f.y > h + f.r) f.y = -f.r;
        ctx.globalAlpha = 0.32 + 0.14 * Math.sin(t * 0.35 + f.phase);
        ctx.drawImage(fogSprite, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }
      for (const p of parts) {
        p.age += dt / 60;
        if (p.age >= p.life) spawn(p, false);
        p.dir += p.turn * dt + (Math.random() - 0.5) * 0.14 * dt;
        p.x += Math.cos(p.dir) * p.speed * dt;
        p.y += Math.sin(p.dir) * p.speed * dt;
        if (p.x < -4) p.x += w + 8;
        else if (p.x > w + 4) p.x -= w + 8;
        if (p.y < -4) p.y += h + 8;
        else if (p.y > h + 4) p.y -= h + 8;
        const k = p.age / p.life;
        const a = (k < 0.2 ? k / 0.2 : k > 0.75 ? (1 - k) / 0.25 : 1) * p.peak;
        if (a < 0.03) continue;
        ctx.globalAlpha = a;
        ctx.drawImage(speckSprite, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [isDark]);
  return React.createElement('canvas', {
    ref,
    'aria-hidden': true,
    style: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none' },
  });
}

function InvisibleInk({ isDark }: { isDark: boolean }) {
  if (Platform.OS === 'web') return <InvisibleInkCanvas isDark={isDark} />;
  return <InvisibleInkNative isDark={isDark} />;
}

function InvisibleInkNative({ isDark }: { isDark: boolean }) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const clock = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(clock, { toValue: 1, duration: INK_LOOP_MS, easing: Easing.linear, useNativeDriver: useNative }));
    loop.start();
    return () => loop.stop();
  }, [clock]);

  const specks = useMemo(
    () =>
      INK.map((s, i) => {
        // each speck runs its loop from a different starting point, so they do not move in step
        const phase = rand(i * 23 + 9);
        const t = Animated.modulo(Animated.add(clock, phase), 1);
        return {
          s,
          tx: t.interpolate({ inputRange: INK_INPUT, outputRange: s.dx }),
          ty: t.interpolate({ inputRange: INK_INPUT, outputRange: s.dy }),
          op: t.interpolate({ inputRange: INK_INPUT, outputRange: s.alpha }),
        };
      }),
    [clock],
  );

  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {box.w > 0 &&
        specks.map(({ s, tx, ty, op }, i) => (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: s.x * box.w - s.r,
              top: s.y * box.h - s.r,
              width: s.r * 2,
              height: s.r * 2,
              borderRadius: s.r,
              backgroundColor: s.light ? (isDark ? '#c4c4cc' : '#ececf0') : isDark ? '#9a9aa4' : '#d4d4da',
              opacity: op,
              transform: [{ translateX: tx }, { translateY: ty }],
            }}
          />
        ))}
    </View>
  );
}

/* ───────────────────────── Card ───────────────────────── */

const PULL_MS = 1150; // fed out through the slot at the top
const RETRACT_MS = 420;
// The card comes out through a narrow slot in the top edge of the screen, like a tissue from a box: the part
// still near the slot is squeezed to the slot's width and it widens the further below the slot it gets.
const CARD_W = 260;
const SLOT_W = 92; // width of the opening
const SLOT_RATIO = SLOT_W / CARD_W;
// Horizontal bands, each squeezed by its own amount. Thin enough (about 2-3 px) that the edges read as a
// smooth taper rather than steps.
const STRIPS = Platform.OS === 'web' ? 120 : 72;

export function FriendQrShareModal({
  visible,
  onClose,
  username,
  displayName,
  isDark,
}: FriendQrShareModalProps) {
  const screenInsets = useScreenInsets();
  const slotY = 0; // the very top edge of the screen
  const restGap = screenInsets.top + 16; // where the card rests once it has come all the way out

  const cleanUsername = (username || 'user').toLowerCase().replace(/^@/, '');
  const shareUrl = Linking.createURL(`friend?user=${cleanUsername}`);

  const isClosingRef = useRef(false);
  const [mounted, setMounted] = useState(visible);
  const [settled, setSettled] = useState(false); // fully out: show one plain card instead of the bands
  const [cardHeight, setCardHeight] = useState(290);

  // how many px of card have come out of the slot: 0 = all inside, cardHeight + restGap = resting
  const fed = useRef(new Animated.Value(0)).current;
  const backdrop = useRef(new Animated.Value(0)).current;
  const travel = cardHeight + restGap;

  const matrix = useMemo(() => generateQrMatrix(`https://footprint.app/add/${cleanUsername}`), [cleanUsername]);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      setSettled(false);
      isClosingRef.current = false;
      fed.setValue(0);
      backdrop.setValue(0);
      Animated.timing(backdrop, { toValue: 1, duration: 300, easing: Easing.out(Easing.quad), useNativeDriver: useNative }).start();
      // a steady pull that eases off as the card comes free; no overshoot
      Animated.timing(fed, { toValue: travel, duration: PULL_MS, easing: Easing.bezier(0.3, 0.12, 0.2, 1), useNativeDriver: useNative }).start(({ finished }) => {
        if (finished) {
          setSettled(true);
          Haptics.selectionAsync().catch(() => {});
        }
      });
    } else if (mounted) {
      retract(() => setMounted(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const retract = (done: () => void) => {
    // drawn back up into the slot
    setSettled(false);
    Animated.parallel([
      Animated.timing(backdrop, { toValue: 0, duration: RETRACT_MS, useNativeDriver: useNative }),
      Animated.timing(fed, { toValue: 0, duration: RETRACT_MS, easing: Easing.in(Easing.cubic), useNativeDriver: useNative }),
    ]).start(done);
  };

  const handleClose = () => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    Haptics.selectionAsync().catch(() => {});
    retract(() => {
      isClosingRef.current = false;
      setMounted(false);
      onClose();
    });
  };

  const handleNativeShare = async () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      await Share.share({
        message: `Add me on Footprint: ${shareUrl}`,
        url: shareUrl,
        title: `Add ${displayName || cleanUsername} on Footprint`,
      });
    } catch {
      // dismissed
    }
  };

  if (!mounted) return null;

  const qrBoxSize = 200;
  const cellSize = qrBoxSize / matrix.length;
  const qrPath = qrCellsPath(matrix, cellSize);
  const qrInk = isDark ? '#fafafa' : '#09090b';
  // On web the card is drawn once per band, so the code is a single image the browser decodes once.
  const qrWebUri = Platform.OS === 'web'
    ? `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${qrBoxSize}" height="${qrBoxSize}" viewBox="0 0 ${qrBoxSize} ${qrBoxSize}"><path d="${qrPath}" fill="${qrInk}"/></svg>`)}`
    : null;
  const faceBg = isDark ? '#18181b' : '#ffffff';

  const cardBody = (interactive: boolean) => (
    <View style={{ alignItems: 'center', width: '100%' }} pointerEvents={interactive ? 'auto' : 'none'}>
      <View style={styles.cardHeaderRow}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={[styles.cardTitle, { color: isDark ? '#fafafa' : '#09090b' }]} numberOfLines={1}>
            {displayName || cleanUsername}
          </Text>
          <Text style={[styles.handleText, { color: isDark ? '#a1a1aa' : '#71717a' }]}>@{cleanUsername}</Text>
        </View>
        <View style={styles.topRightActions}>
          <TouchableOpacity
            style={[styles.actionIconBtn, { backgroundColor: isDark ? '#27272a' : '#f4f4f5' }]}
            onPress={handleNativeShare}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Share Friend Link"
          >
            <Ionicons name="share-outline" size={17} color={isDark ? '#fafafa' : '#09090b'} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionIconBtn, { backgroundColor: isDark ? '#27272a' : '#f4f4f5' }]}
            onPress={handleClose}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={17} color={isDark ? '#fafafa' : '#09090b'} />
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.qrWrapper}>
        {qrWebUri ? (
          React.createElement('img', { src: qrWebUri, width: qrBoxSize, height: qrBoxSize, alt: '', draggable: false, style: { display: 'block' } })
        ) : (
          <Svg width={qrBoxSize} height={qrBoxSize} viewBox={`0 0 ${qrBoxSize} ${qrBoxSize}`}>
            <Path d={qrPath} fill={qrInk} />
          </Svg>
        )}
      </View>
    </View>
  );

  // The card is fed straight down out of the top edge; everything above the edge is hidden. Its width
  // tapers along its whole length the entire time it comes out: squeezed to the slot's width where it
  // leaves the edge and wider the further out it is, the leading edge itself only reaching full width
  // late. When the last of it clears the edge, the whole taper relaxes flat as it settles.
  const H = cardHeight;
  const stripH = H / STRIPS;
  const translateY = Animated.subtract(fed, H);
  const restSpan = Math.max(1, travel - H);
  const samples = Array.from({ length: 57 }, (_, k) => (k / 56) * travel);
  const widthAt = (fedPx: number, mid: number) => {
    const out = Math.min(fedPx, H); // how much of the card is outside
    if (out <= 0.5) return SLOT_RATIO;
    // leading edge widens as more comes out, full width only by ~80% out
    const lead = SLOT_RATIO + (1 - SLOT_RATIO) * (1 - (1 - Math.min(1, out / (H * 0.8))) ** 2);
    const d = Math.max(0, out - (H - mid)); // this band's distance past the edge (while feeding)
    const taper = SLOT_RATIO + (lead - SLOT_RATIO) * Math.min(1, d / out) ** 0.8;
    if (fedPx <= H) return taper;
    const k = Math.min(1, (fedPx - H) / restSpan);
    const ease = 1 - (1 - k) ** 3;
    return taper + (1 - taper) * ease;
  };
  const strips = [];
  for (let i = 0; i < STRIPS; i++) {
    const mid = (i + 0.5) * stripH;
    const widths = samples.map((f) => widthAt(f, mid));
    const scaleX = fed.interpolate({ inputRange: samples, outputRange: widths, extrapolate: 'clamp' });
    const shade = fed.interpolate({
      inputRange: samples,
      outputRange: widths.map((w) => ((1 - w) / (1 - SLOT_RATIO)) * (isDark ? 0.5 : 0.24)),
      extrapolate: 'clamp',
    });
    strips.push(
      <Animated.View
        key={i}
        style={[styles.strip, { top: i * stripH, height: stripH + 0.75, transform: [{ scaleX }] }]}
      >
        <View style={[styles.cardFace, { top: -i * stripH, backgroundColor: faceBg }]}>{cardBody(false)}</View>
        <Animated.View style={[styles.stripShade, { opacity: shade }]} />
      </Animated.View>,
    );
  }

  return (
    <Modal visible transparent animationType="none" onRequestClose={handleClose} edgeToEdge>
      <View style={styles.viewport}>
        {/* Dim layer with invisible-ink shimmer over the rest of the screen */}
        <Animated.View
          style={[styles.backdrop, { opacity: backdrop, backgroundColor: isDark ? FOG.dark.backdrop : FOG.light.backdrop }]}
        >
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={handleClose} accessibilityLabel="Close" />
          <InvisibleInk isDark={isDark} />
        </Animated.View>

        {/* measures the card once, invisibly */}
        <View
          pointerEvents="none"
          style={[styles.cardFace, { opacity: 0, top: -2000 }]}
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (h > 0 && Math.abs(h - cardHeight) > 1) setCardHeight(h);
          }}
        >
          {cardBody(false)}
        </View>

        {/* everything above the slot is clipped away */}
        <View pointerEvents="box-none" style={[styles.chute, { top: slotY, height: travel + 4 }]}>
          {settled ? (
            <View style={[styles.cardFace, { top: restGap, backgroundColor: faceBg }]}>{cardBody(true)}</View>
          ) : (
            <Animated.View pointerEvents="none" style={[styles.stripStack, { height: H, transform: [{ translateY }] }]}>
              {strips}
            </Animated.View>
          )}
        </View>

      </View>
    </Modal>
  );
}

// One path for all the QR cells (rounded squares), far lighter than hundreds of separate shapes.
function qrCellsPath(matrix: boolean[][], cell: number) {
  const s = cell - 0.6;
  const r = cell * 0.22;
  let d = '';
  for (let row = 0; row < matrix.length; row++) {
    for (let col = 0; col < matrix[row].length; col++) {
      if (!matrix[row][col]) continue;
      const x = col * cell + 0.3;
      const y = row * cell + 0.3;
      d += `M${x + r} ${y}h${s - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${s - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(s - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(s - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
    }
  }
  return d;
}

// Re-export alias for compatibility
export const FriendBarcodeShareModal = FriendQrShareModal;

const styles = StyleSheet.create({
  viewport: {
    flex: 1,
    alignItems: 'center',
    overflow: 'hidden',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  chute: {
    position: 'absolute',
    left: '50%',
    marginLeft: -CARD_W / 2,
    width: CARD_W,
    overflow: 'hidden',
  },
  stripStack: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: CARD_W,
  },
  strip: {
    position: 'absolute',
    left: 0,
    width: CARD_W,
    overflow: 'hidden',
  },
  stripShade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#000',
  },
  cardFace: {
    position: 'absolute',
    left: 0,
    width: CARD_W,
    borderRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 22,
    alignItems: 'center',
    overflow: 'hidden',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginBottom: 16,
  },
  cardTitle: {
    fontFamily: BRAND_ROUNDED_FONT_EXTRA,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  handleText: {
    fontFamily: BRAND_ROUNDED_FONT,
    fontSize: 12,
    marginTop: 1,
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
});
