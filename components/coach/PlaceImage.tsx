import React, { useEffect, useRef, useState } from 'react';
import { Image, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import MapView from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { placePhoto, type PlacePhoto } from '@/constants/coach/placePhoto';
import { useScreenInsets } from '@/constants/useScreenInsets';
import { haptic, IconButton, T, useCoachColors } from './ui';

type Spot = { placeId: string; shortName: string; latitude: number; longitude: number };

const HEIGHT = 148;

/**
 * What the place looks like, on top of its card: a real photo of it when one exists, and the view
 * from above. On an iPhone the view from above is Apple Maps' own 3D picture of the spot, tilted
 * like a photo; elsewhere it is the satellite picture. Swipe between the two.
 */
export function PlaceImage({ place }: { place: Spot }) {
  const c = useCoachColors();
  const insets = useScreenInsets();
  const [photo, setPhoto] = useState<PlacePhoto | null | undefined>(undefined); // undefined: still looking
  const [broken, setBroken] = useState(false);
  const [w, setW] = useState(0);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    let live = true;
    setPhoto(undefined); setBroken(false); setPage(0);
    strip.current?.scrollTo({ x: 0, animated: false });
    placePhoto(place).then(p => { if (live) setPhoto(p); });
    return () => { live = false; };
    // a new place, not a new object for the same one
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.placeId]);

  const shown = photo && !broken ? photo : null;
  const looking = photo === undefined;
  const pages = (shown || looking ? 1 : 0) + 1;
  const center = { latitude: place.latitude, longitude: place.longitude };

  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)} style={{ height: HEIGHT, borderRadius: 16, overflow: 'hidden', backgroundColor: c.fill }}>
      {w > 0 && (
        <ScrollView ref={strip} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEnabled={pages > 1} scrollEventThrottle={32} nestedScrollEnabled
          onScroll={e => setPage(Math.round(e.nativeEvent.contentOffset.x / w))}>
          {(shown || looking) && (
            <Pressable disabled={!shown} onPress={() => { haptic.select(); setOpen(true); }} accessibilityRole="imagebutton"
              accessibilityLabel={shown ? `Photo of ${shown.caption ?? place.shortName}. Open` : 'Looking for a photo'} style={{ width: w, height: HEIGHT }}>
              {shown && <Image source={{ uri: shown.uri }} resizeMode="cover" onError={() => setBroken(true)} style={{ width: w, height: HEIGHT }} />}
              {shown && (
                <View style={{ position: 'absolute', left: 8, bottom: 8, maxWidth: w - 16, paddingHorizontal: 8, height: 22, borderRadius: 11, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' }}>
                  <T variant="footnote" color="#ffffff" numberOfLines={1} style={{ fontSize: 11 }}>{shown.caption ? `${shown.caption} · ` : ''}{shown.credit}</T>
                </View>
              )}
            </Pressable>
          )}
          {/* the view from above; it only shows, the big map behind is the one to move */}
          <View pointerEvents="none" accessible accessibilityRole="image" accessibilityLabel={`${place.shortName} from above`} style={{ width: w, height: HEIGHT }}>
            <MapView key={place.placeId} style={{ width: w, height: HEIGHT }}
              mapType={Platform.OS === 'ios' ? 'satelliteFlyover' : 'satellite'}
              {...(Platform.OS === 'ios'
                ? { initialCamera: { center, pitch: 55, heading: 0, altitude: 420 } }
                : { initialRegion: { ...center, latitudeDelta: 0.0035, longitudeDelta: 0.0035 } })}
              liteMode scrollEnabled={false} zoomEnabled={false} rotateEnabled={false} pitchEnabled={false}
              toolbarEnabled={false} showsCompass={false} showsUserLocation={false} />
          </View>
        </ScrollView>
      )}
      {pages > 1 && (
        <View pointerEvents="none" style={{ position: 'absolute', right: 10, bottom: 12, flexDirection: 'row', gap: 4 }}>
          {[0, 1].map(i => <View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: i === page ? '#ffffff' : 'rgba(255,255,255,0.45)' }} />)}
        </View>
      )}

      {shown && (
        <Modal visible={open} animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent>
          <View style={{ flex: 1, backgroundColor: '#000000', paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 }}>
              <IconButton icon="close" label="Close photo" onPress={() => setOpen(false)} size={38} tone="card" />
              <T variant="headline" color="#ffffff" numberOfLines={1} style={{ flex: 1 }}>{shown.caption ?? place.shortName}</T>
            </View>
            <Image source={{ uri: shown.uri }} resizeMode="contain" accessibilityIgnoresInvertColors style={{ flex: 1, width: '100%', marginVertical: 12 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20 }}>
              <Ionicons name="camera-outline" size={14} color="rgba(255,255,255,0.6)" />
              <T variant="footnote" color="rgba(255,255,255,0.6)" numberOfLines={2} style={{ flex: 1 }}>{shown.credit} · Wikimedia Commons</T>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}
