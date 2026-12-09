// Web version of react-native-maps (which has no web support), drawn with Leaflet.
// It covers what the app uses: MapView (initialRegion, mapType, light/dark, onPanDrag, onPress,
// onRegionChangeComplete, and the ref methods animateToRegion, animateCamera, fitToCoordinates,
// getCamera), Marker (custom children, pin colour, anchor, press, drag), Polyline, Circle and Polygon.
// Metro uses this file in place of react-native-maps on web only (see metro.config.js).
const React = require('react');
const { View } = require('react-native');
const { createPortal } = require('react-dom');

let L = null;
function leaflet() {
  if (!L) {
    L = require('leaflet');
    require('leaflet/dist/leaflet.css');
    injectStyles();
  }
  return L;
}

function injectStyles() {
  if (typeof document === 'undefined' || document.getElementById('rnm-web-styles')) return;
  const style = document.createElement('style');
  style.id = 'rnm-web-styles';
  // custom markers carry their own look; no Leaflet box behind them
  style.textContent =
    '.rnm-marker{background:none;border:none}' +
    '.leaflet-container{font:inherit;background:#e5e7eb}' +
    // night map: invert the street map and turn the hues back, which leaves dark land and light roads
    '.rnm-tiles-dark{filter:invert(1) hue-rotate(180deg) brightness(1.35) contrast(0.85) saturate(0.7)}' +
    '.leaflet-container:has(.rnm-tiles-dark){background:#0b0b0d}' +
    '.leaflet-control-attribution{font-size:9px}';
  document.head.appendChild(style);
}

const MapContext = React.createContext(null);

// react-native-maps describes zoom as a span of degrees (latitudeDelta); Leaflet uses zoom levels
const clampZoom = (z) => Math.max(2, Math.min(19, z));
const zoomForDelta = (delta) => clampZoom(Math.log2(360 / Math.max(1e-6, delta || 0.01)));
const deltaForZoom = (zoom) => 360 / Math.pow(2, zoom);
const zoomForAltitude = (alt) => clampZoom(Math.log2(35000000 / Math.max(50, alt)));
const altitudeForZoom = (zoom) => 35000000 / Math.pow(2, zoom);

function tileLayerFor(Lf, mapType, dark) {
  const type = String(mapType || 'standard');
  if (/satellite|hybrid/.test(type)) {
    return Lf.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Tiles &copy; Esri',
    });
  }
  // OpenStreetMap's own tiles (free, no key). Night mode darkens them with a filter (see the style rules).
  return Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    className: dark ? 'rnm-tiles-dark' : '',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });
}

const toLatLng = (c) => [c.latitude, c.longitude];
const fromLatLng = (ll) => ({ latitude: ll.lat, longitude: ll.lng });

function useLatest(value) {
  const ref = React.useRef(value);
  ref.current = value;
  return ref;
}

const MapView = React.forwardRef(function MapView(props, ref) {
  const { style, initialRegion, region, mapType, userInterfaceStyle, children } = props;
  const host = React.useRef(null);
  const mapRef = React.useRef(null);
  const [map, setMap] = React.useState(null);
  const handlers = useLatest(props);

  React.useEffect(() => {
    const Lf = leaflet();
    const el = host.current;
    if (!el) return undefined;
    const start = region || initialRegion || { latitude: 37.33182, longitude: -122.03118, latitudeDelta: 0.01 };
    const m = Lf.map(el, { zoomControl: false, attributionControl: true }).setView(toLatLng(start), zoomForDelta(start.latitudeDelta));
    m.attributionControl.setPrefix(false);
    m.on('dragstart', () => handlers.current.onPanDrag && handlers.current.onPanDrag());
    m.on('moveend', () => {
      const c = m.getCenter();
      const b = m.getBounds();
      handlers.current.onRegionChangeComplete &&
        handlers.current.onRegionChangeComplete({
          latitude: c.lat,
          longitude: c.lng,
          latitudeDelta: b.getNorth() - b.getSouth(),
          longitudeDelta: b.getEast() - b.getWest(),
        });
    });
    m.on('click', (e) => handlers.current.onPress && handlers.current.onPress({ nativeEvent: { coordinate: fromLatLng(e.latlng) } }));
    // keep the map filling its box when the layout changes size
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => m.invalidateSize());
      ro.observe(el);
    }
    mapRef.current = m;
    setMap(m);
    return () => {
      if (ro) ro.disconnect();
      mapRef.current = null;
      m.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // base map: street map by day, dark street map by night, or satellite imagery
  React.useEffect(() => {
    if (!map) return undefined;
    const layer = tileLayerFor(leaflet(), mapType, userInterfaceStyle === 'dark').addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, mapType, userInterfaceStyle]);

  // a controlled `region` prop moves the map
  React.useEffect(() => {
    if (map && region) map.setView(toLatLng(region), zoomForDelta(region.latitudeDelta), { animate: true });
  }, [map, region && region.latitude, region && region.longitude, region && region.latitudeDelta]);

  React.useImperativeHandle(
    ref,
    () => ({
      animateToRegion(r, duration = 500) {
        const m = mapRef.current;
        if (!m || !r) return;
        m.flyTo(toLatLng(r), zoomForDelta(r.latitudeDelta), { duration: Math.max(0.1, duration / 1000) });
      },
      animateCamera(camera = {}, opts = {}) {
        const m = mapRef.current;
        if (!m) return;
        const center = camera.center ? toLatLng(camera.center) : m.getCenter();
        const zoom = typeof camera.zoom === 'number' ? clampZoom(camera.zoom) : typeof camera.altitude === 'number' ? zoomForAltitude(camera.altitude) : m.getZoom();
        const duration = typeof opts.duration === 'number' ? opts.duration : 500;
        if (duration <= 0) m.setView(center, zoom, { animate: false });
        else m.flyTo(center, zoom, { duration: Math.max(0.1, duration / 1000) });
      },
      setCamera(camera = {}) {
        this.animateCamera(camera, { duration: 0 });
      },
      fitToCoordinates(coords = [], opts = {}) {
        const m = mapRef.current;
        if (!m || !coords.length) return;
        const p = opts.edgePadding || {};
        m.fitBounds(leaflet().latLngBounds(coords.map(toLatLng)), {
          paddingTopLeft: [p.left || 20, p.top || 20],
          paddingBottomRight: [p.right || 20, p.bottom || 20],
          animate: opts.animated !== false,
        });
      },
      async getCamera() {
        const m = mapRef.current;
        if (!m) return { center: { latitude: 0, longitude: 0 }, pitch: 0, heading: 0, altitude: 0, zoom: 0 };
        const zoom = m.getZoom();
        return { center: fromLatLng(m.getCenter()), pitch: 0, heading: 0, zoom, altitude: altitudeForZoom(zoom) };
      },
      async getMapBoundaries() {
        const m = mapRef.current;
        if (!m) return null;
        const b = m.getBounds();
        return { northEast: fromLatLng(b.getNorthEast()), southWest: fromLatLng(b.getSouthWest()) };
      },
    }),
    [],
  );

  return React.createElement(
    View,
    { style: [{ overflow: 'hidden' }, style] },
    React.createElement(View, { ref: host, style: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } }),
    map ? React.createElement(MapContext.Provider, { value: map }, children) : null,
  );
});
MapView.Animated = MapView;

function DefaultPin({ color }) {
  return React.createElement(View, {
    style: {
      width: 16,
      height: 16,
      borderRadius: 8,
      backgroundColor: color || '#ef4444',
      borderWidth: 3,
      borderColor: '#ffffff',
      shadowColor: '#000',
      shadowOpacity: 0.3,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 1 },
    },
  });
}

function Marker(props) {
  const { coordinate, children, anchor, zIndex, draggable, title, description, pinColor } = props;
  const map = React.useContext(MapContext);
  const handlers = useLatest(props);
  const markerRef = React.useRef(null);
  const [el, setEl] = React.useState(null);
  // react-native-maps anchors custom markers at bottom-centre by default; the plain pin sits centred
  const ax = anchor && typeof anchor.x === 'number' ? anchor.x : 0.5;
  const ay = anchor && typeof anchor.y === 'number' ? anchor.y : children ? 1 : 0.5;

  React.useEffect(() => {
    if (!map || !coordinate) return undefined;
    const Lf = leaflet();
    const box = document.createElement('div');
    box.style.position = 'absolute';
    box.style.left = '0';
    box.style.top = '0';
    const icon = Lf.divIcon({ html: box, className: 'rnm-marker', iconSize: [0, 0] });
    const mk = Lf.marker(toLatLng(coordinate), { icon, draggable: !!draggable, zIndexOffset: (zIndex || 0) * 100, keyboard: false });
    mk.on('click', () => {
      if (handlers.current.onPress) handlers.current.onPress({ nativeEvent: { coordinate: handlers.current.coordinate } });
      else if (handlers.current.title) mk.bindPopup(`<b>${escapeHtml(handlers.current.title)}</b>${handlers.current.description ? `<br/>${escapeHtml(handlers.current.description)}` : ''}`).openPopup();
    });
    mk.on('dragend', () => {
      if (handlers.current.onDragEnd) handlers.current.onDragEnd({ nativeEvent: { coordinate: fromLatLng(mk.getLatLng()) } });
    });
    mk.addTo(map);
    markerRef.current = mk;
    setEl(box);
    return () => {
      markerRef.current = null;
      mk.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  React.useEffect(() => {
    if (markerRef.current && coordinate) markerRef.current.setLatLng(toLatLng(coordinate));
  }, [coordinate && coordinate.latitude, coordinate && coordinate.longitude]);
  React.useEffect(() => {
    if (markerRef.current) markerRef.current.setZIndexOffset((zIndex || 0) * 100);
  }, [zIndex]);
  React.useEffect(() => {
    const mk = markerRef.current;
    if (!mk || !mk.dragging) return;
    if (draggable) mk.dragging.enable();
    else mk.dragging.disable();
  }, [draggable, el]);

  if (!el) return null;
  const content = React.createElement(
    'div',
    { style: { position: 'absolute', transform: `translate(${-ax * 100}%, ${-ay * 100}%)`, cursor: 'pointer' }, title: title || undefined },
    children || React.createElement(DefaultPin, { color: pinColor }),
  );
  return createPortal(content, el);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// A vector shape (line, circle, polygon) that is created once and then kept in step with its props.
function useShape(create, update, deps) {
  const map = React.useContext(MapContext);
  const shape = React.useRef(null);
  React.useEffect(() => {
    if (!map) return undefined;
    const s = create(leaflet());
    if (!s) return undefined;
    s.addTo(map);
    shape.current = s;
    return () => {
      shape.current = null;
      s.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);
  React.useEffect(() => {
    if (shape.current) update(shape.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

const lineStyle = (p) => ({
  color: p.strokeColor || '#000000',
  weight: p.strokeWidth || 1,
  lineCap: p.lineCap || 'round',
  lineJoin: p.lineJoin || 'round',
  dashArray: Array.isArray(p.lineDashPattern) && p.lineDashPattern.length ? p.lineDashPattern.join(',') : null,
  opacity: 1,
});
const fillStyle = (p) => ({
  fillColor: p.fillColor || 'transparent',
  // an rgba() fill carries its own alpha
  fillOpacity: p.fillColor ? (/rgba|hsla|#[0-9a-f]{8}$/i.test(p.fillColor) ? 1 : 0.25) : 0,
});

function Polyline(props) {
  const coords = props.coordinates || [];
  const key = coords.length ? `${coords.length}:${coords[0].latitude},${coords[0].longitude}:${coords[coords.length - 1].latitude},${coords[coords.length - 1].longitude}` : '';
  useShape(
    (Lf) => Lf.polyline(coords.map(toLatLng), { ...lineStyle(props), interactive: !!props.onPress }),
    (s) => {
      s.setLatLngs((props.coordinates || []).map(toLatLng));
      s.setStyle(lineStyle(props));
    },
    [key, props.strokeColor, props.strokeWidth, props.lineDashPattern && props.lineDashPattern.join(',')],
  );
  return null;
}

function Circle(props) {
  const c = props.center;
  useShape(
    (Lf) => (c ? Lf.circle(toLatLng(c), { radius: props.radius || 10, ...lineStyle(props), ...fillStyle(props), interactive: false }) : null),
    (s) => {
      if (props.center) s.setLatLng(toLatLng(props.center));
      s.setRadius(props.radius || 10);
      s.setStyle({ ...lineStyle(props), ...fillStyle(props) });
    },
    [c && c.latitude, c && c.longitude, props.radius, props.strokeColor, props.fillColor, props.strokeWidth],
  );
  return null;
}

function Polygon(props) {
  const coords = props.coordinates || [];
  useShape(
    (Lf) => Lf.polygon(coords.map(toLatLng), { ...lineStyle(props), ...fillStyle(props), interactive: false }),
    (s) => {
      s.setLatLngs((props.coordinates || []).map(toLatLng));
      s.setStyle({ ...lineStyle(props), ...fillStyle(props) });
    },
    [coords.length, props.strokeColor, props.fillColor],
  );
  return null;
}

const Callout = () => null;
const Overlay = () => null;
const UrlTile = () => null;
const Heatmap = () => null;

module.exports = MapView;
module.exports.default = MapView;
module.exports.MapView = MapView;
module.exports.Marker = Marker;
module.exports.Polyline = Polyline;
module.exports.Circle = Circle;
module.exports.Polygon = Polygon;
module.exports.Callout = Callout;
module.exports.Overlay = Overlay;
module.exports.UrlTile = UrlTile;
module.exports.Heatmap = Heatmap;
module.exports.PROVIDER_GOOGLE = 'google';
module.exports.PROVIDER_DEFAULT = null;
