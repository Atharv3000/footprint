import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useScreenInsets } from '@/constants/useScreenInsets';
import {
  GRID_GAP, useHeroLook, usePinnedWidgets, useWidgetData, viewLabel, WIDGET_INFO, WIDGET_LOOKS, WIDGET_ROOM, WIDGET_VIEWS, WidgetCard, widgetUnits,
  type PinnedWidget, type WidgetData, type WidgetId, type WidgetSize, type WidgetView,
} from '@/components/coach/Widgets';
import { haptic, IconButton, Press, T, useCoachColors } from '@/components/coach/ui';

type Rect = { x: number; y: number; w: number; h: number };

/**
 * Edit what's pinned on Today. At the top, the widgets as they'll look: drag the grip to move one,
 * tap − to take it off. Below, every widget gets a row with its looks one at a time; tap the widget
 * itself and it flies up into its place on Today.
 */
export default function WidgetEditor() {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const { pinned, save } = usePinnedWidgets();
  const [hero, setHero] = useHeroLook();
  const data = useWidgetData();
  const [W, setW] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<WidgetId | null>(null);
  const tiles = useRef<Partial<Record<WidgetId, any>>>({});
  const rootRef = useRef<any>(null);
  const scrollRef = useRef<any>(null);
  const scrollY = useRef(0);
  const fly = useRef(new Animated.Value(0)).current;
  const [flying, setFlying] = useState<{ w: PinnedWidget; from: Rect; to: Rect } | null>(null);
  const [hidden, setHidden] = useState<WidgetId | null>(null);

  if (!pinned) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  const list = pinned.filter(w => data.available.includes(w.id));
  const used = widgetUnits(list);
  const half = (W - GRID_GAP) / 2;

  const remove = (id: WidgetId) => { haptic.tap(); save(list.filter(w => w.id !== id)); };
  /** The same widget at the other size, in the same style if it comes in one. */
  const otherSize = (w: PinnedWidget) => {
    const want: WidgetSize = w.size === 'wide' ? 'small' : 'wide';
    const looks = WIDGET_LOOKS[w.id].filter(([, sz]) => sz === want);
    return looks.find(([v]) => v === (w.view ?? 'bars')) ?? looks[0];
  };
  const resize = (w: PinnedWidget) => {
    const to = otherSize(w);
    if (!to) return;
    haptic.select();
    save(list.map(x => (x.id === w.id ? { ...x, view: to[0], size: to[1] } : x)));
  };
  const measure = (v: any) => new Promise<Rect | null>(res => {
    if (!v?.measureInWindow) { res(null); return; }
    v.measureInWindow((x: number, y: number, width: number, height: number) => res({ x, y, w: width, h: height }));
  });
  /**
   * Pin the widget with this look (or switch a pinned one to it). A copy of the tapped preview flies
   * from where it was up into its new place on Today, while the page scrolls up to meet it.
   */
  const choose = async (id: WidgetId, view: WidgetView, size: WidgetSize, from: Rect | null) => {
    haptic.success();
    const next = list.some(w => w.id === id) ? list.map(w => (w.id === id ? { ...w, view, size } : w)) : [...list, { id, size, view }];
    const root = await measure(rootRef.current);
    if (!from || !root) { setFresh(id); save(next); return; }
    setHidden(id);
    save(next);
    // wait a frame or two for the new tile to be laid out, then see where it landed
    await new Promise(r => setTimeout(r, 60));
    const landed = await measure(tiles.current[id]);
    if (!landed) { setHidden(null); return; }
    const local = (r: Rect, dy = 0): Rect => ({ x: r.x - root.x, y: r.y - root.y + dy, w: r.w, h: r.h });
    // the page scrolls back to the top as it flies, so aim for where the tile will be then
    const to = local(landed, scrollY.current);
    fly.setValue(0);
    setFlying({ w: { id, view, size }, from: local(from), to });
    scrollRef.current?.scrollTo?.({ y: 0, animated: true });
    Animated.timing(fly, { toValue: 1, duration: 620, easing: Easing.bezier(0.3, 0, 0.2, 1), useNativeDriver: false }).start(() => {
      haptic.select();
      setHidden(null);
      setFlying(null);
    });
  };
  /** Dropped with the finger at (fx, fy) on screen: move it to the tile under the finger, if any. */
  const drop = async (id: WidgetId, fx: number, fy: number) => {
    const from = list.findIndex(w => w.id === id);
    const measured = await Promise.all(list.map(w => new Promise<Rect | null>(res => {
      const v = tiles.current[w.id];
      if (!v?.measureInWindow || w.id === id) { res(null); return; }
      v.measureInWindow((x: number, y: number, width: number, height: number) => res({ x, y, w: width, h: height }));
    })));
    const to = measured.findIndex(r => r && fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h);
    if (to < 0 || to === from) return;
    haptic.select();
    const next = [...list];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    save(next);
  };

  return (
    <View ref={rootRef} style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} size={38} tone="card" />
        <Press onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <T variant="headline" tone="accent">Done</T>
        </Press>
      </View>

      <ScrollView ref={scrollRef} scrollEnabled={!busy} scrollEventThrottle={16} onScroll={e => { scrollY.current = e.nativeEvent.contentOffset.y; }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 48, gap: 12 }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4 }}>
          <T variant="large">Widgets</T>
          <SpaceMeter used={used} />
        </View>

        <T variant="footnote" tone="secondary" weight="semibold" style={{ paddingHorizontal: 4, marginTop: 4 }}>Top card</T>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['count', 'Stats', 'stats-chart'], ['pip', 'Pip', 'paw']] as const).map(([value, label, icon]) => {
            const on = hero === value;
            return (
              <Press key={value} onPress={() => { haptic.select(); setHero(value); }} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`Top card shows ${label}`}
                style={{ flex: 1, height: 48, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: on ? c.text : c.card }}>
                <Ionicons name={icon} size={18} color={on ? c.bg : c.text2} />
                <T variant="callout" weight={on ? 'semibold' : 'regular'} color={on ? c.bg : c.text}>{label}</T>
              </Press>
            );
          })}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, marginTop: 4 }}>
          <MaterialCommunityIcons name="pin" size={15} color={c.text3} style={{ transform: [{ rotate: '30deg' }] }} />
          <T variant="footnote" tone="secondary" weight="semibold">On Today</T>
        </View>

        <View onLayout={e => setW(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP, minHeight: 96, userSelect: 'none' } as any}>
          {list.length === 0 && (
            <View style={{ flex: 1, height: 96, borderRadius: 20, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.fillStrong, alignItems: 'center', justifyContent: 'center' }}>
              <T variant="callout" tone="secondary">Pick a look below to pin it</T>
            </View>
          )}
          {W > 0 && list.map(w => (
            <EditTile key={`${w.id}-${w.size}`} w={w} data={data} width={w.size === 'wide' ? W : half} entering={fresh === w.id} hidden={hidden === w.id}
              tileRef={v => { tiles.current[w.id] = v; }}
              onBusy={setBusy}
              onRemove={() => remove(w.id)}
              resize={otherSize(w) && (w.size === 'wide' || used + 1 <= WIDGET_ROOM) ? () => resize(w) : undefined}
              otherWidth={w.size === 'wide' ? half : W}
              onDrop={(cx, cy) => drop(w.id, cx, cy)} />
          ))}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, marginTop: 16 }}>
          <Ionicons name="grid-outline" size={14} color={c.text3} />
          <T variant="footnote" tone="secondary" weight="semibold" style={{ flex: 1 }}>All widgets</T>
        </View>
        {W > 0 && data.available.map(id => {
          const current = list.find(w => w.id === id);
          const room = WIDGET_ROOM - used + (current ? (current.size === 'wide' ? 2 : 1) : 0);
          return <WidgetRow key={id} id={id} data={data} gridWidth={W} current={current} room={room}
            onChoose={(view, size, from) => choose(id, view, size, from)} />;
        })}
      </ScrollView>

      {flying && (() => {
        const { from, to } = flying;
        const lerp = (a: number, b: number) => fly.interpolate({ inputRange: [0, 1], outputRange: [a, b] });
        // a little lift in the middle of the flight
        const lift = fly.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.06, 1] });
        return (
          <Animated.View pointerEvents="none" style={{
            position: 'absolute', left: lerp(from.x, to.x), top: lerp(from.y, to.y), width: lerp(from.w, to.w), zIndex: 50,
            transform: [{ scale: lift }], borderRadius: 20,
            shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 18, shadowOffset: { width: 0, height: 10 },
          }}>
            <WidgetCard w={flying.w} data={data} live={false} width="100%" />
          </Animated.View>
        );
      })()}
    </View>
  );
}

/**
 * One widget's row: its name, then one look at a time on a tinted stage, at the size it'll be on
 * Today. Swipe sideways (the dots follow along) and tap the widget to put it on Today.
 */
function WidgetRow({ id, data, gridWidth, current, room, onChoose }: {
  id: WidgetId; data: WidgetData; gridWidth: number; current?: PinnedWidget; room: number;
  onChoose: (v: WidgetView, s: WidgetSize, from: Rect | null) => void;
}) {
  const c = useCoachColors();
  const info = WIDGET_INFO[id];
  const looks = WIDGET_LOOKS[id];
  const halfW = (gridWidth - GRID_GAP) / 2;
  const start = Math.max(0, current ? looks.findIndex(([v, sz]) => v === (current.view ?? 'bars') && sz === current.size) : 0);
  const [page, setPage] = useState(start);
  const [stageW, setStageW] = useState(0);
  const ref = useRef<any>(null);
  const cards = useRef<any[]>([]);
  const placed = useRef(false);
  const x = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const [view, size] = looks[page] ?? looks[0];
  const isOn = (v: WidgetView, sz: WidgetSize) => !!current && (current.view ?? 'bars') === v && current.size === sz;
  const many = looks.length > 1;
  const label = `${WIDGET_VIEWS[id].length > 1 ? `${viewLabel(id, view)} · ` : ''}${size === 'wide' ? 'Wide' : 'Small'}`;
  const go = (i: number) => ref.current?.scrollTo?.({ x: i * stageW, animated: true });
  // when the pinned look changes from the grid above (say, stretched to wide), slide the row to it
  const pinnedLook = current ? `${current.view ?? 'bars'}-${current.size}` : '';
  useEffect(() => {
    if (!pinnedLook || !stageW) return;
    const i = looks.findIndex(([v, sz]) => `${v}-${sz}` === pinnedLook);
    if (i >= 0 && i !== page) go(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinnedLook]);

  const tap = (i: number) => {
    const [v, sz] = looks[i];
    if (isOn(v, sz)) { haptic.select(); return; }
    if ((sz === 'wide' ? 2 : 1) > room) {
      // no room: a quick shake instead
      haptic.tap();
      Animated.sequence([-1, 1, -1, 1, 0].map(t => Animated.timing(shake, { toValue: t * 6, duration: 50, useNativeDriver: false }))).start();
      return;
    }
    const el = cards.current[i];
    if (el?.measureInWindow) el.measureInWindow((px: number, py: number, w: number, h: number) => onChoose(v, sz, { x: px, y: py, w, h }));
    else onChoose(v, sz, null);
  };

  return (
    <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 14, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={info.icon} size={18} color={c.text} />
        </View>
        <View style={{ flex: 1 }}>
          <T variant="headline">{info.title}</T>
          <T variant="footnote" tone="tertiary">{label}</T>
        </View>
        {current && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 26, paddingHorizontal: 10, borderRadius: 13, backgroundColor: c.fill }}>
            <MaterialCommunityIcons name="pin" size={13} color={c.accent} />
            <T variant="footnote" weight="semibold" tone="accent">On Today</T>
          </View>
        )}
      </View>

      {/* the stage: a darker backdrop so the widget stands out, at its real size */}
      <View onLayout={e => setStageW(e.nativeEvent.layout.width)} style={{ backgroundColor: c.bg, borderRadius: 20, paddingVertical: 18, overflow: 'hidden' }}>
        {stageW > 0 && (
          <Animated.ScrollView ref={ref} horizontal pagingEnabled={many} scrollEnabled={many} showsHorizontalScrollIndicator={false} scrollEventThrottle={16}
            onLayout={() => { if (!placed.current) { placed.current = true; if (start) { ref.current?.scrollTo?.({ x: start * stageW, animated: false }); x.setValue(start * stageW); } } }}
            onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], {
              useNativeDriver: false,
              listener: (e: any) => { const i = Math.round(e.nativeEvent.contentOffset.x / stageW); if (i !== page && i >= 0 && i < looks.length) { setPage(i); haptic.select(); } },
            })}>
            {looks.map(([v, sz], i) => {
              const on = isOn(v, sz);
              const fits = on || (sz === 'wide' ? 2 : 1) <= room;
              return (
                <View key={`${v}-${sz}`} style={{ width: stageW, alignItems: 'center', justifyContent: 'center' }}>
                  <Animated.View style={{ transform: [{ translateX: i === page ? shake : 0 }] }}>
                    <Press onPress={() => tap(i)} scaleTo={0.96} accessibilityRole="button"
                      accessibilityLabel={on ? `${info.title}, on Today` : `Add ${info.title}, ${viewLabel(id, v)}, ${sz}`}
                      style={{ width: sz === 'wide' ? stageW - 28 : Math.min(halfW, stageW - 28), borderRadius: 20, opacity: fits ? 1 : 0.45,
                        shadowColor: '#000', shadowOpacity: c.isDark ? 0.4 : 0.09, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }}>
                      <View ref={el => { cards.current[i] = el; }} pointerEvents="none">
                        <WidgetCard w={{ id, view: v, size: sz }} data={data} live={false} width="100%" />
                        {/* the outline sits inside the card's own edge, so it never spills past it */}
                        {on && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 20, borderWidth: 2, borderColor: c.accent }} />}
                      </View>
                    </Press>
                  </Animated.View>
                </View>
              );
            })}
          </Animated.ScrollView>
        )}
      </View>

      {many && stageW > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 8 }}>
          {looks.map(([v, sz], i) => {
            const range = [(i - 1) * stageW, i * stageW, (i + 1) * stageW];
            const width = x.interpolate({ inputRange: range, outputRange: [8, 22, 8], extrapolate: 'clamp' });
            const opacity = x.interpolate({ inputRange: range, outputRange: [0.22, 1, 0.22], extrapolate: 'clamp' });
            return (
              <Pressable key={i} hitSlop={8} onPress={() => go(i)} accessibilityRole="button" accessibilityLabel={`Look ${i + 1} of ${looks.length}`}>
                <Animated.View style={{ width, height: 8, borderRadius: 4, backgroundColor: isOn(v, sz) ? c.accent : c.text, opacity }} />
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** Six small squares, filled for the space in use. */
function SpaceMeter({ used }: { used: number }) {
  const c = useCoachColors();
  return (
    <View accessibilityLabel={`${used} of ${WIDGET_ROOM} spaces used`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ flexDirection: 'row', gap: 3 }}>
        {Array.from({ length: WIDGET_ROOM }, (_, i) => (
          <View key={i} style={{ width: 8, height: 8, borderRadius: 2.5, backgroundColor: i < used ? c.text : c.fillStrong }} />
        ))}
      </View>
      <T variant="footnote" tone="secondary" num>{used}/{WIDGET_ROOM}</T>
    </View>
  );
}

function EditTile({ w, data, width, otherWidth, entering, hidden, tileRef, onBusy, onRemove, onDrop, resize }: {
  w: PinnedWidget; data: WidgetData; width: number; otherWidth: number; entering: boolean; hidden?: boolean; resize?: () => void;
  tileRef: (v: any) => void; onBusy: (b: boolean) => void; onRemove: () => void; onDrop: (cx: number, cy: number) => void;
}) {
  const c = useCoachColors();
  const pan = useRef(new Animated.ValueXY()).current;
  const lift = useRef(new Animated.Value(0)).current;
  const appear = useRef(new Animated.Value(entering ? 0 : 1)).current;
  const [dragging, setDragging] = useState(false);
  // how far the tile is being stretched (or squeezed) by its corner, in px
  const stretch = useRef(new Animated.Value(0)).current;
  const [stretching, setStretching] = useState(false);
  // a small tile in the right-hand column grows to the left, everything else to the right
  const [onRight, setOnRight] = useState(false);
  const live = useRef({ onDrop, onBusy, resize, width, otherWidth, onRight });
  live.current = { onDrop, onBusy, resize, width, otherWidth, onRight };

  useEffect(() => {
    if (entering) Animated.spring(appear, { toValue: 1, useNativeDriver: false, friction: 6, tension: 80 }).start();
  }, [entering, appear]);

  const drag = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      setDragging(true);
      live.current.onBusy(true);
      haptic.select();
      Animated.spring(lift, { toValue: 1, useNativeDriver: false, friction: 7 }).start();
    },
    onPanResponderMove: Animated.event([null, { dx: pan.x, dy: pan.y }], { useNativeDriver: false }),
    onPanResponderRelease: (_, g) => {
      live.current.onDrop(g.moveX, g.moveY);
      live.current.onBusy(false);
      setDragging(false);
      Animated.parallel([
        Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: false, friction: 8 }),
        Animated.spring(lift, { toValue: 0, useNativeDriver: false, friction: 8 }),
      ]).start();
    },
    onPanResponderTerminate: () => {
      live.current.onBusy(false);
      setDragging(false);
      Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: false }).start();
      lift.setValue(0);
    },
  }), [pan, lift]);

  /**
   * Grab the corner and pull: the tile stretches with your finger, and past halfway it snaps to the
   * other size when you let go. A plain tap on the corner still switches size too.
   */
  const pull = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { setStretching(true); live.current.onBusy(true); haptic.select(); },
    onPanResponderMove: (_, g) => {
      const { width: from, otherWidth: to, onRight: left } = live.current;
      const d = left ? -g.dx : g.dx;
      const span = to - from; // + when growing, − when shrinking
      stretch.setValue(span > 0 ? Math.max(-12, Math.min(span + 12, d)) : Math.min(12, Math.max(span - 12, d)));
    },
    onPanResponderRelease: (_, g) => {
      const { width: from, otherWidth: to, onRight: left, resize: flip } = live.current;
      const d = left ? -g.dx : g.dx;
      const span = to - from;
      live.current.onBusy(false);
      const tapped = Math.abs(g.dx) < 4 && Math.abs(g.dy) < 4;
      if (flip && (tapped || d / span > 0.4)) {
        Animated.timing(stretch, { toValue: span, duration: 140, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(() => {
          haptic.success();
          flip();
        });
      } else {
        Animated.spring(stretch, { toValue: 0, useNativeDriver: false, friction: 7 }).start(() => setStretching(false));
      }
    },
    onPanResponderTerminate: () => {
      live.current.onBusy(false);
      Animated.spring(stretch, { toValue: 0, useNativeDriver: false }).start(() => setStretching(false));
    },
  }), [stretch]);

  const leave = () => {
    Animated.timing(appear, { toValue: 0, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: false }).start(() => onRemove());
  };

  const scale = Animated.multiply(
    appear.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }),
    lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }),
  );
  const info = WIDGET_INFO[w.id];

  return (
    <Animated.View
      ref={tileRef}
      onLayout={e => setOnRight(w.size === 'small' && e.nativeEvent.layout.x > 1)}
      style={{
        width: Animated.add(width, stretch), opacity: hidden ? 0 : appear, zIndex: dragging || stretching ? 20 : 1,
        transform: [{ translateX: Animated.add(pan.x, onRight ? Animated.multiply(stretch, -1) : 0) }, { translateY: pan.y }, { scale }],
        shadowColor: '#000', shadowOpacity: dragging ? 0.18 : 0, shadowRadius: 14, shadowOffset: { width: 0, height: 6 },
      }}>
      <WidgetCard w={w} data={data} live={false} width="100%" />

      <Pressable onPress={leave} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${info.title}`}
        style={{ position: 'absolute', top: -7, left: -7, width: 24, height: 24, borderRadius: 12, backgroundColor: c.fillStrong, borderWidth: 2, borderColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="remove" size={14} color={c.text} />
      </Pressable>

      {resize && (
        <>
          {/* the whole side edge can be grabbed, not just the knob */}
          <View {...pull.panHandlers} style={{ position: 'absolute', top: 24, bottom: 0, width: 22, [onRight ? 'left' : 'right']: -8, cursor: 'ew-resize' } as any} />
          <View {...pull.panHandlers} accessibilityRole="adjustable" accessibilityLabel={w.size === 'wide' ? `Drag to make ${info.title} small` : `Drag to make ${info.title} wide`}
            style={{ position: 'absolute', bottom: -7, [onRight ? 'left' : 'right']: -7, width: 28, height: 28, borderRadius: 14, backgroundColor: c.text, borderWidth: 2, borderColor: c.bg, alignItems: 'center', justifyContent: 'center', cursor: 'ew-resize' } as any}>
            <MaterialCommunityIcons name={w.size === 'wide' ? 'arrow-collapse-horizontal' : 'arrow-expand-horizontal'} size={15} color={c.bg} />
          </View>
        </>
      )}

      <View {...drag.panHandlers} accessibilityRole="adjustable" accessibilityLabel={`Move ${info.title}`}
        style={{ position: 'absolute', top: -7, right: -7, width: 24, height: 24, borderRadius: 12, backgroundColor: c.fillStrong, borderWidth: 2, borderColor: c.bg, alignItems: 'center', justifyContent: 'center', cursor: 'grab' } as any}>
        <MaterialCommunityIcons name="drag" size={14} color={c.text} />
      </View>
    </Animated.View>
  );
}
