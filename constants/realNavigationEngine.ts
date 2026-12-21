/**
 * Real Navigation, Geocoding & Routing Engine
 * Uses OpenStreetMap Overpass/OSRM and Nominatim geocoding to generate 100% real, road-snapped routes.
 * Supports real elevation via Open-Meteo elevation profiles.
 */

export interface RouteStep {
  instruction: string;
  distanceMeters: number;
  maneuverType: string;   // 'depart' | 'arrive' | 'turn' | 'new name' | 'continue' | 'roundabout' | 'fork' | etc.
  modifier?: string;     // 'left' | 'right' | 'straight' | 'uturn' | 'slight left' | 'slight right'
  streetName?: string;
  location?: { latitude: number; longitude: number };
}

export interface RoutePoi {
  id: string;
  name: string;
  category: string;       // 'park' | 'nature' | 'monument' | 'viewpoint' | 'water' | 'trail'
  imageUrl: string;
  distanceAlongKm?: number;
  coordinate?: { latitude: number; longitude: number };
  description?: string;
  infoSnippet?: string;
}

export interface RealRouteResult {
  id: string;
  name: string;
  destinationName: string;
  distanceKm: number;
  durationMins: number;
  elevationGainMeters: number;
  coordinates: Array<{ latitude: number; longitude: number }>;
  summary: string;
  steps?: RouteStep[];
  pois?: RoutePoi[];
  bikeLaneSegments?: Array<Array<{ latitude: number; longitude: number }>>;
  /** Other OSRM alternatives (lightweight: no POIs/elevation). Only set by fetchRealRoadRoute. */
  alternatives?: RealRouteResult[];
  rerouteKind?: 'osrm' | 'straight';
}

export interface GeocodedPlace {
  placeId: string;
  displayName: string;
  shortName: string;
  latitude: number;
  longitude: number;
  distanceMeters?: number;
  category?: 'park' | 'nature' | 'water' | 'viewpoint' | 'monument' | 'trail' | 'place';
  imageUrl?: string;
  description?: string;
}

/**
 * Route customisation options.
 */
export interface RouteOptions {
  preferFastest: boolean;      // direct, quickest path with minimal detours
  preferParks: boolean;        // bias route through parks, nature preserves, and recreational greenways
  avoidTrafficLights: boolean; // route through quiet neighborhoods and trail corridors avoiding signalized arterial junctions
  avoidBusyRoads: boolean;     // avoid high-speed roads, prioritize calm paths and residential lanes
  preferCyclingLanes: boolean; // relevant for cycle mode (prioritize designated cycleways and bike paths)
}

export const DEFAULT_ROUTE_OPTIONS: RouteOptions = {
  preferFastest: true,
  preferParks: false,
  avoidTrafficLights: false,
  avoidBusyRoads: false,
  preferCyclingLanes: true,
};

// Curated high-resolution photography catalog for scenic POIs, parks, landmarks, and trails
const CURATED_POI_PHOTOS: Record<string, string[]> = {
  park: [
    'https://images.unsplash.com/photo-1519331379826-f10be5486c6f?auto=format&fit=crop&w=600&q=80', // Lush park lawn & trees
    'https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=600&q=80', // Forest canopy trail
    'https://images.unsplash.com/photo-1473448912268-2022ce9509d8?auto=format&fit=crop&w=600&q=80', // Sunlit woods
    'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=600&q=80', // Peaceful waterside park
  ],
  nature: [
    'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=600&q=80', // Sunlit deep forest
    'https://images.unsplash.com/photo-1426604966848-d7adac402bff?auto=format&fit=crop&w=600&q=80', // Mountain nature trail
    'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&w=600&q=80', // Misty hillside
  ],
  water: [
    'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=600&q=80', // Scenic river & trees
    'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=600&q=80', // Lake shoreline & trees
    'https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=600&q=80', // Waterfront boardwalk
  ],
  viewpoint: [
    'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=600&q=80', // Scenic overlook
    'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=600&q=80', // Mountain crest view
  ],
  monument: [
    'https://images.unsplash.com/photo-1541872703-74c5e44368f9?auto=format&fit=crop&w=600&q=80', // Historic landmark statue & square
    'https://images.unsplash.com/photo-1568605117036-5fe5e7bab0b7?auto=format&fit=crop&w=600&q=80', // Architectural pavilion
  ],
  trail: [
    'https://images.unsplash.com/photo-1551632811-561732d1e306?auto=format&fit=crop&w=600&q=80', // Winding hiking trail
    'https://images.unsplash.com/photo-1502082553048-f009c37129b9?auto=format&fit=crop&w=600&q=80', // Quiet woodland path
  ],
};

// In-memory cache for authentic place images fetched from Wikipedia / Wikimedia Commons
const REAL_IMAGE_CACHE = new Map<string, string>();

/**
 * Fetches an authentic photograph for a place name using Wikipedia page images API.
 * Falls back to curated high-res category imagery only if no real photograph exists.
 */
export async function fetchRealPlacePhoto(
  placeName: string,
  category: keyof typeof CURATED_POI_PHOTOS = 'park',
  seed: number = 0
): Promise<string> {
  if (!placeName) return getRandomImage(category, seed);

  // Clean place name (strip numbers, trailing addresses, parentheticals)
  const clean = placeName
    .replace(/\s*\(.*?\)\s*/g, '')
    .split(',')[0]
    .replace(/[#\d]+.*$/, '')
    .trim();

  if (clean.length < 3) return getRandomImage(category, seed);

  const cacheKey = clean.toLowerCase();
  if (REAL_IMAGE_CACHE.has(cacheKey)) {
    return REAL_IMAGE_CACHE.get(cacheKey)!;
  }

  try {
    // 1. Direct Wikipedia Page Image by Title (with redirects enabled)
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
      clean
    )}&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=800&pilicense=any&format=json&origin=*`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(wikiUrl, { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const pages = data.query?.pages ? (Object.values(data.query.pages) as any[]) : [];
      for (const pg of pages) {
        const thumb = pg?.thumbnail?.source;
        if (thumb && !isUnwantedPhoto(thumb, clean)) {
          REAL_IMAGE_CACHE.set(cacheKey, thumb);
          return thumb;
        }
      }
    }

    // 2. Wikipedia Fulltext / Title Search for landmark photos
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      clean
    )}&gsrlimit=5&prop=pageimages&piprop=thumbnail&pithumbsize=800&pilicense=any&format=json&origin=*`;

    const controller2 = new AbortController();
    const timer2 = setTimeout(() => controller2.abort(), 3500);
    const res2 = await fetch(searchUrl, { signal: controller2.signal });
    clearTimeout(timer2);

    if (res2.ok) {
      const data2 = await res2.json();
      const pages2 = data2.query?.pages ? (Object.values(data2.query.pages) as any[]) : [];
      for (const pg of pages2) {
        const thumb = pg?.thumbnail?.source;
        if (thumb && !isUnwantedPhoto(thumb, clean)) {
          REAL_IMAGE_CACHE.set(cacheKey, thumb);
          return thumb;
        }
      }
    }

    // 3. Wikimedia Commons direct photo search for real location shots
    const commonsUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      clean
    )}&gsrnamespace=6&gsrlimit=4&prop=imageinfo&iiprop=url&iiurlwidth=800&format=json&origin=*`;
    const controller3 = new AbortController();
    const timer3 = setTimeout(() => controller3.abort(), 3500);
    const res3 = await fetch(commonsUrl, { signal: controller3.signal });
    clearTimeout(timer3);

    if (res3.ok) {
      const data3 = await res3.json();
      const pages3 = data3.query?.pages ? (Object.values(data3.query.pages) as any[]) : [];
      for (const pg of pages3) {
        const imgInfo = pg?.imageinfo?.[0];
        const thumb = imgInfo?.thumburl || imgInfo?.url;
        if (thumb && !isUnwantedPhoto(thumb, clean)) {
          REAL_IMAGE_CACHE.set(cacheKey, thumb);
          return thumb;
        }
      }
    }
  } catch (_) {}

  // Fallback to high-res aesthetic photography
  const fallback = getRandomImage(category, seed);
  REAL_IMAGE_CACHE.set(cacheKey, fallback);
  return fallback;
}

function getRandomImage(category: keyof typeof CURATED_POI_PHOTOS, seed: number): string {
  const list = CURATED_POI_PHOTOS[category] || CURATED_POI_PHOTOS.park;
  return list[Math.abs(seed) % list.length];
}





/**
 * Queries Overpass API for full bike lane & cycleway geometry around a route area.
 */

/**
 * Distance from point (pLat, pLng) to line segment (aLat, aLng) -> (bLat, bLng) in meters
 */
function pointToSegmentDistanceMeters(
  pLat: number,
  pLng: number,
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  const dx = bLng - aLng;
  const dy = bLat - aLat;
  if (dx === 0 && dy === 0) {
    return haversineDistanceMeters(pLat, pLng, aLat, aLng);
  }
  const t = Math.max(0, Math.min(1, ((pLng - aLng) * dx + (pLat - aLat) * dy) / (dx * dx + dy * dy)));
  const projLat = aLat + t * dy;
  const projLng = aLng + t * dx;
  return haversineDistanceMeters(pLat, pLng, projLat, projLng);
}

/**
 * Detects and extracts sections of a planned route that coincide with
 * dedicated bike lanes, cycle paths, or trail steps.
 */
export function extractRouteBikeLaneSegments(
  routeCoords: Array<{ latitude: number; longitude: number }>,
  steps?: RouteStep[],
  nearbyBikeWays: Array<Array<{ latitude: number; longitude: number }>> = []
): Array<Array<{ latitude: number; longitude: number }>> {
  if (!routeCoords || routeCoords.length < 2) return [];

  // Flag indices in routeCoords that are within proximity of verified bike infrastructure
  // (such as an on-street painted or protected bike lane, cycleway, or cycle-designated road)
  const isBikePathPoint = new Array<boolean>(routeCoords.length).fill(false);

  // 1. Tag by step street names / directions matching bike infrastructure
  if (steps && steps.length > 0) {
    for (const s of steps) {
      const name = (s.streetName || s.instruction || '').toLowerCase();
      const isBikeStep =
        name.includes('cycle') ||
        name.includes('bike') ||
        name.includes('veloway') ||
        name.includes('greenway') ||
        name.includes('trail') ||
        name.includes('path') ||
        name.includes('boulevard') ||
        name.includes('expressway') ||
        name.includes('parkway');

      if (isBikeStep && s.location) {
        let bestIdx = -1;
        let bestD = Infinity;
        for (let i = 0; i < routeCoords.length; i++) {
          const d = haversineDistanceMeters(s.location.latitude, s.location.longitude, routeCoords[i].latitude, routeCoords[i].longitude);
          if (d < bestD) {
            bestD = d;
            bestIdx = i;
          }
        }
        if (bestIdx >= 0 && bestD < 85) {
          const radius = Math.max(4, Math.min(20, Math.round((s.distanceMeters || 100) / 12)));
          const startI = Math.max(0, bestIdx - 1);
          const endI = Math.min(routeCoords.length - 1, bestIdx + radius);
          for (let i = startI; i <= endI; i++) {
            isBikePathPoint[i] = true;
          }
        }
      }
    }
  }

  // 2. Tag by proximity to real Overpass bike ways (roads with cycleway, bike lanes, or paths)
  if (nearbyBikeWays.length > 0) {
    for (let i = 0; i < routeCoords.length; i++) {
      if (isBikePathPoint[i]) continue;
      const pt = routeCoords[i];
      for (const way of nearbyBikeWays) {
        let matched = false;
        for (let w = 0; w < way.length - 1; w++) {
          const w1 = way[w];
          const w2 = way[w + 1];
          // Bounding box pre-check (~60 meters)
          const minLat = Math.min(w1.latitude, w2.latitude) - 0.0006;
          const maxLat = Math.max(w1.latitude, w2.latitude) + 0.0006;
          const minLng = Math.min(w1.longitude, w2.longitude) - 0.0006;
          const maxLng = Math.max(w1.longitude, w2.longitude) + 0.0006;
          if (pt.latitude < minLat || pt.latitude > maxLat || pt.longitude < minLng || pt.longitude > maxLng) {
            continue;
          }
          // Segment-projected perpendicular distance to roadway centerline
          const d = pointToSegmentDistanceMeters(pt.latitude, pt.longitude, w1.latitude, w1.longitude, w2.latitude, w2.longitude);
          if (d <= 45) { // within 45 meters matches on-road or adjacent dedicated bike lane
            isBikePathPoint[i] = true;
            matched = true;
            break;
          }
        }
        if (matched) break;
      }
    }
  }

  // Group continuous runs of true into contiguous polyline segments (need >= 2 points)
  const segments: Array<Array<{ latitude: number; longitude: number }>> = [];
  let currentSeg: Array<{ latitude: number; longitude: number }> = [];

  for (let i = 0; i < routeCoords.length; i++) {
    if (isBikePathPoint[i]) {
      if (currentSeg.length === 0 && i > 0) {
        currentSeg.push(routeCoords[i - 1]);
      }
      currentSeg.push(routeCoords[i]);
    } else {
      if (currentSeg.length >= 2) {
        currentSeg.push(routeCoords[i]);
        segments.push(currentSeg);
      }
      currentSeg = [];
    }
  }
  if (currentSeg.length >= 2) {
    segments.push(currentSeg);
  }

  return segments;
}


function isUnwantedPhoto(url: string | undefined, title: string): boolean {
  if (!url) return true;
  const lowerUrl = url.toLowerCase();
  const lowerTitle = title.toLowerCase();

  // Filter out any image or title referencing people, portraits, men, women, politicians, flags, icons
  const bannedKeywords = [
    'obama', 'politician', 'president', 'portrait', 'official_portrait', 'headshot', 'person',
    'senator', 'congress', 'mayor', 'barack', 'michelle', 'white_house', 'biden', 'trump',
    'face', 'mugshot', 'profile_picture', 'member of', 'governor', 'biography', 'standing',
    'leader', 'statesman', 'candidate', 'campaign', 'minister', 'speech', 'press', 'oval_office',
    'clinton', 'bush', 'reagan', 'lincoln', 'washington',
    'woman', 'girl', 'female', 'man', 'boy', 'male', 'people', 'human', 'actor', 'actress',
    'author', 'singer', 'player', 'athlete', 'coach', 'model', 'selfie',
    'flag', 'coat_of_arms', 'logo', 'icon', 'seal', 'emblem', 'diagram', 'map', 'insignia'
  ];

  return bannedKeywords.some((k) => lowerUrl.includes(k) || lowerTitle.includes(k));
}

/**
 * Discover interesting POIs and scenic spots along the route.
 * Strictly filters out portraits/politicians (like Obama) and favors rich natural, trail, and parkway vistas.
 */




// =====================================================================
// Distance / time helpers
// =====================================================================

/** Average moving speeds (km/h) used for all app time estimates. */
const ACTIVITY_SPEED_KMH: Record<'walk' | 'run' | 'cycle', number> = {
  walk: 4.8,
  run: 9.6,
  cycle: 19.5,
};

/**
 * Estimated moving time for a distance at the app's standard pace:
 * - Walk: 4.8 km/h (~12.5 min/km)
 * - Run: 9.6 km/h (~6.25 min/km)
 * - Cycle: 19.5 km/h (~3.1 min/km)
 */
export function calculateEstimatedMinutes(
  distanceKm: number,
  activityType: 'walk' | 'run' | 'cycle' = 'walk'
): number {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return 0;
  const speedKmH = ACTIVITY_SPEED_KMH[activityType] ?? ACTIVITY_SPEED_KMH.walk;
  return Math.max(1, Math.round((distanceKm / speedKmH) * 60));
}

/**
 * Computes the distance between two coordinates in meters (Haversine).
 */
export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371e3;
  const toRad = Math.PI / 180;
  const dPhi = (lat2 - lat1) * toRad;
  const dLambda = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLambda / 2) ** 2;
  // Clamp guards against tiny floating-point overshoot (NaN for antipodal/identical points).
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
}

/**
 * Calculates the exact cumulative distance along a route polyline to the point
 * that is closest to the given target coordinate.
 * Returns the distance in kilometers.
 *
 * Projection is done in a local equirectangular frame (longitude scaled by cos(lat)),
 * so the snapped point is the true perpendicular foot even at high latitudes.
 */
export function calculateExactDistanceAlongPolyline(
  target: { latitude: number; longitude: number },
  coordinates: Array<{ latitude: number; longitude: number }>
): { distanceKm: number; snappedCoord: { latitude: number; longitude: number } } {
  if (!coordinates || coordinates.length === 0) {
    return { distanceKm: 0, snappedCoord: target };
  }
  if (coordinates.length === 1) {
    return { distanceKm: 0, snappedCoord: coordinates[0] };
  }

  const kx = Math.cos((target.latitude * Math.PI) / 180);
  let cumulativeDist = 0;
  let bestMinDist = Infinity;
  let bestDistAlong = 0;
  let bestSnappedCoord = coordinates[0];

  for (let i = 0; i < coordinates.length - 1; i++) {
    const p1 = coordinates[i];
    const p2 = coordinates[i + 1];
    const segLen = haversineDistanceMeters(p1.latitude, p1.longitude, p2.latitude, p2.longitude);

    const dX = (p2.longitude - p1.longitude) * kx;
    const dY = p2.latitude - p1.latitude;
    const segLenSq = dX * dX + dY * dY;

    let t = 0;
    if (segLenSq > 0) {
      t = (((target.longitude - p1.longitude) * kx) * dX + (target.latitude - p1.latitude) * dY) / segLenSq;
      t = Math.max(0, Math.min(1, t));
    }

    const projLat = p1.latitude + t * (p2.latitude - p1.latitude);
    const projLng = p1.longitude + t * (p2.longitude - p1.longitude);
    const distToProj = haversineDistanceMeters(target.latitude, target.longitude, projLat, projLng);

    if (distToProj < bestMinDist) {
      bestMinDist = distToProj;
      bestDistAlong = cumulativeDist + t * segLen;
      bestSnappedCoord = { latitude: projLat, longitude: projLng };
    }

    cumulativeDist += segLen;
  }

  return {
    distanceKm: parseFloat((bestDistAlong / 1000).toFixed(2)),
    snappedCoord: bestSnappedCoord,
  };
}

// =====================================================================
// OSRM transport: real pedestrian / bicycle graphs, timeouts, retry, fallback
// =====================================================================

interface OsrmEndpoint {
  /** Everything up to the coordinate list. */
  base: string;
  /** True when the server routes on a real pedestrian/bicycle graph. */
  native: boolean;
  /** Cruise speed (km/h) of the server's profile, used to rescale its durations to app paces. */
  profileSpeedKmh: number;
}

// router.project-osrm.org only hosts the car profile: whatever profile name is in the URL, it
// returns car routes (one-way streets, no footpaths, no parks). The FOSSGIS servers host real
// foot/bike graphs; the profile segment in their URLs is ignored, "driving" is the documented form.
const OSRM_ENDPOINTS: Record<'foot' | 'bike', OsrmEndpoint[]> = {
  foot: [
    { base: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving', native: true, profileSpeedKmh: 5 },
    { base: 'https://router.project-osrm.org/route/v1/driving', native: false, profileSpeedKmh: 0 },
  ],
  bike: [
    { base: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving', native: true, profileSpeedKmh: 15 },
    { base: 'https://router.project-osrm.org/route/v1/driving', native: false, profileSpeedKmh: 0 },
  ],
};

const OSRM_TIMEOUT_MS = 8000;
const OSRM_ATTEMPTS_PER_ENDPOINT = 2;
const OSRM_CACHE_TTL_MS = 60_000;
const osrmCache = new Map<string, { at: number; promise: Promise<any | null> }>();

/** Error codes for which retrying the same request cannot help. */
const OSRM_DEFINITIVE_CODES = new Set(['NoRoute', 'NoSegment', 'InvalidValue', 'InvalidQuery', 'InvalidOptions', 'InvalidUrl', 'InvalidService', 'InvalidVersion']);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves to `fallback` if `promise` rejects or takes longer than `ms`. */
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      () => { clearTimeout(timer); resolve(fallback); }
    );
  });
}

type OsrmAttempt =
  | { kind: 'ok'; json: any }
  | { kind: 'definitive'; code: string } // server answered: no route / bad input
  | { kind: 'timeout' } // server hung: move straight on to the next server
  | { kind: 'transient'; retryAfterMs?: number }; // network error, 429, 5xx: worth one retry

async function osrmAttempt(url: string): Promise<OsrmAttempt> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OSRM_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (res.status === 429 || res.status >= 500) {
      const ra = Number(res.headers.get('retry-after'));
      return { kind: 'transient', retryAfterMs: Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined };
    }
    let json: any = null;
    try { json = await res.json(); } catch { /* HTML error page etc. */ }
    if (json?.code === 'Ok' && Array.isArray(json.routes) && json.routes.length > 0) return { kind: 'ok', json };
    if (json?.code && OSRM_DEFINITIVE_CODES.has(json.code)) return { kind: 'definitive', code: json.code };
    return { kind: 'transient' };
  } catch {
    return controller.signal.aborted ? { kind: 'timeout' } : { kind: 'transient' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Requests routes for `coords` ([lng, lat] pairs) from the best server for the activity.
 * Each attempt is aborted after 8 s. 429/5xx/network errors get one retry (honouring Retry-After,
 * capped at 3 s); a timeout or second failure falls back to the next server. Identical requests within 60 s share one network call.
 */
/** Servers that just failed or hung are skipped for a minute, so one dead server doesn't slow every request. */
const osrmDownUntil = new Map<string, number>();
const OSRM_DOWN_MS = 60_000;

async function requestOsrmRoutes(
  kind: 'foot' | 'bike',
  coords: Array<[number, number]>,
  alternatives: boolean
): Promise<{ json: any; endpoint: OsrmEndpoint } | null> {
  const coordStr = coords.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');
  // OSRM only computes alternatives for 2-coordinate requests.
  const query = `overview=full&geometries=geojson&steps=true&alternatives=${alternatives && coords.length === 2 ? 3 : 'false'}`;

  const all = OSRM_ENDPOINTS[kind];
  const up = all.filter(e => (osrmDownUntil.get(e.base) ?? 0) <= Date.now());
  for (const endpoint of up.length ? up : all) {
    const url = `${endpoint.base}/${coordStr}?${query}`;
    const cached = osrmCache.get(url);
    let json: any | null = null;
    if (cached && Date.now() - cached.at < OSRM_CACHE_TTL_MS) {
      json = await cached.promise;
    } else {
      const promise = (async () => {
        for (let attempt = 0; attempt < OSRM_ATTEMPTS_PER_ENDPOINT; attempt++) {
          const r = await osrmAttempt(url);
          if (r.kind === 'ok') return r.json;
          if (r.kind === 'definitive') {
            // A real "no route" from a pedestrian/bike graph is the true answer; don't substitute a car route.
            if (endpoint.native && (r.code === 'NoRoute' || r.code === 'NoSegment')) throw new Error(r.code);
            return null;
          }
          if (r.kind === 'timeout') return null;
          if (attempt < OSRM_ATTEMPTS_PER_ENDPOINT - 1) {
            await delay(Math.min(r.retryAfterMs ?? 600 * (attempt + 1), 3000) + Math.random() * 250);
          }
        }
        return null;
      })();
      osrmCache.set(url, { at: Date.now(), promise: promise.catch(() => null) });
      try {
        json = await promise;
      } catch (e) {
        console.warn(`OSRM ${kind}: ${(e as Error).message}`);
        return null;
      }
      if (!json) osrmCache.delete(url); // only cache successes
      if (osrmCache.size > 30) osrmCache.delete(osrmCache.keys().next().value as string);
    }
    if (json) { osrmDownUntil.delete(endpoint.base); return { json, endpoint }; }
    osrmDownUntil.set(endpoint.base, Date.now() + OSRM_DOWN_MS);
    console.warn(`OSRM ${kind}: ${endpoint.base} failed, trying next server`);
  }
  return null;
}

// =====================================================================
// Turn-by-turn instructions from OSRM step maneuvers
// =====================================================================

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

function cardinalFromBearing(bearing: number): string {
  const dirs = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  return dirs[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}

/** Turn angle (bearing change, -180..180, positive = right) to an OSRM-style modifier. */
function modifierFromTurnAngle(delta: number): string {
  const a = ((delta % 360) + 540) % 360 - 180;
  const abs = Math.abs(a);
  const side = a < 0 ? 'left' : 'right';
  if (abs < 20) return 'straight';
  if (abs < 60) return `slight ${side}`;
  if (abs < 130) return side;
  if (abs < 165) return `sharp ${side}`;
  return 'uturn';
}

function sideOf(modifier?: string): 'left' | 'right' | '' {
  if (modifier?.includes('left')) return 'left';
  if (modifier?.includes('right')) return 'right';
  return '';
}

function turnPhrase(modifier?: string): string {
  switch (modifier) {
    case 'slight left': return 'Bear left';
    case 'slight right': return 'Bear right';
    case 'sharp left': return 'Turn sharp left';
    case 'sharp right': return 'Turn sharp right';
    case 'left': return 'Turn left';
    case 'right': return 'Turn right';
    case 'uturn': return 'Turn around';
    case 'straight': return 'Continue straight';
    default: return 'Continue';
  }
}

function stepWayName(step: any): string {
  const name = typeof step.name === 'string' ? step.name.trim() : '';
  if (name) return name;
  return typeof step.ref === 'string' ? step.ref.split(';')[0].trim() : '';
}

/** Human instruction for one OSRM step (via-point arrivals are filtered out before this is called). */
function buildInstruction(step: any, prevMode: string | undefined): string {
  const m = step.maneuver || {};
  const type: string = m.type || 'continue';
  const modifier: string | undefined = m.modifier;
  const way = stepWayName(step);
  const onto = way ? ` onto ${way}` : '';
  const side = sideOf(modifier);

  if (step.mode === 'ferry' && prevMode !== 'ferry') return way ? `Take the ${way} ferry` : 'Take the ferry';
  const pushSuffix = step.mode === 'pushing bike' && prevMode === 'cycling' ? ' — walk your bike here' : '';
  const remountSuffix = step.mode === 'cycling' && prevMode === 'pushing bike' ? ' — you can ride again' : '';
  const suffix = pushSuffix || remountSuffix;

  switch (type) {
    case 'depart': {
      const dir = typeof m.bearing_after === 'number' ? ` ${cardinalFromBearing(m.bearing_after)}` : '';
      return (way ? `Head${dir} on ${way}` : `Head${dir}`) + suffix;
    }
    case 'arrive': {
      const where = side ? `Your destination is on the ${side}` : 'You have arrived at your destination';
      return where;
    }
    case 'turn':
    case 'end of road': {
      if (modifier === 'straight') return (way ? `Continue straight onto ${way}` : 'Continue straight') + suffix;
      if (modifier === 'uturn') return (way ? `Turn around onto ${way}` : 'Turn around') + suffix;
      const atEnd = type === 'end of road' ? ' at the end of the road' : '';
      return `${turnPhrase(modifier)}${atEnd}${onto}${suffix}`;
    }
    case 'new name':
      if (!modifier || modifier === 'straight') return (way ? `Continue onto ${way}` : 'Continue straight') + suffix;
      return `${turnPhrase(modifier)}${onto}${suffix}`;
    case 'continue':
      if (!modifier || modifier === 'straight') return (way ? `Continue on ${way}` : 'Continue straight') + suffix;
      if (modifier === 'uturn') return 'Turn around' + suffix;
      return (way ? `Keep ${side || 'straight'} to stay on ${way}` : `Keep ${side || 'straight'}`) + suffix;
    case 'fork':
      return (side ? `Keep ${side} at the fork${onto}` : `Continue straight at the fork${onto}`) + suffix;
    case 'merge':
      return (side ? `Merge ${side}${onto}` : `Merge${onto}`) + suffix;
    case 'on ramp':
    case 'off ramp':
      return (side ? `Take the ramp on the ${side}${onto}` : `Take the ramp${onto}`) + suffix;
    case 'roundabout':
    case 'rotary': {
      const circle = type === 'rotary' && step.rotary_name ? step.rotary_name : 'the roundabout';
      const exit = Number.isInteger(m.exit) && m.exit > 0 ? (ORDINALS[m.exit - 1] ?? `${m.exit}th`) : '';
      return (exit ? `At ${circle}, take the ${exit} exit${onto}` : `Enter ${circle}${onto ? ` and exit${onto}` : ''}`) + suffix;
    }
    case 'roundabout turn':
      return `At the roundabout, ${turnPhrase(modifier).toLowerCase()}${onto}${suffix}`;
    case 'exit roundabout':
    case 'exit rotary':
      return (way ? `Exit the roundabout onto ${way}` : 'Exit the roundabout') + suffix;
    default: // 'notification', 'use lane', unknown future types
      return (way ? `Continue on ${way}` : 'Continue') + suffix;
  }
}

/** Steps shorter than this are sidewalk links / street crossings on the foot graph, not real maneuvers. */
const MICRO_STEP_METERS = 30;
const ROUNDABOUT_TYPES = new Set(['roundabout', 'rotary', 'roundabout turn', 'exit roundabout', 'exit rotary']);

interface RawStep {
  step: any;
  type: string;
  modifier?: string;
  way: string;
  mode?: string;
  dist: number;
  bearingBefore?: number;
  bearingAfter?: number;
  location?: { latitude: number; longitude: number };
}

/**
 * Converts all legs of an OSRM route into clean steps:
 * - via-point "arrive"/"depart" pairs become the real turn made at the via point (no fake mid-route "arrived"),
 * - tiny jogs (< 30 m: sidewalk links, crossings) are absorbed and the next turn is re-derived from the
 *   heading before the jog, so "left 13 m / right 80 m" across a street collapses to "continue",
 * - unnamed ways continuing straight (sidewalks) and same-street straight/bear steps are merged,
 * - notification / use lane no-ops are merged.
 */
function buildRouteSteps(route: any): RouteStep[] {
  const legs: any[] = route.legs || [];
  const raw: RawStep[] = [];
  let viaArrivalBearing: number | undefined;

  legs.forEach((leg, legIdx) => {
    const isLastLeg = legIdx === legs.length - 1;
    for (const step of leg.steps || []) {
      const m = step.maneuver || {};
      const [sLng, sLat] = Array.isArray(m.location) ? m.location : [NaN, NaN];
      const r: RawStep = {
        step,
        type: m.type || 'continue',
        modifier: m.modifier,
        way: stepWayName(step),
        mode: step.mode,
        dist: step.distance || 0,
        bearingBefore: typeof m.bearing_before === 'number' ? m.bearing_before : undefined,
        bearingAfter: typeof m.bearing_after === 'number' ? m.bearing_after : undefined,
        location: Number.isFinite(sLat) && Number.isFinite(sLng) ? { latitude: sLat, longitude: sLng } : undefined,
      };
      if (r.type === 'arrive' && !isLastLeg) {
        viaArrivalBearing = r.bearingBefore;
        continue; // via point: not a real arrival
      }
      if (r.type === 'depart' && legIdx > 0) {
        r.bearingBefore = viaArrivalBearing;
        r.modifier = viaArrivalBearing !== undefined && r.bearingAfter !== undefined
          ? modifierFromTurnAngle(r.bearingAfter - viaArrivalBearing)
          : 'straight';
        r.type = r.modifier === 'straight' ? 'new name' : 'turn';
      }
      raw.push(r);
    }
  });

  const out: RawStep[] = [];
  let pendingBearing: number | undefined; // heading before an absorbed jog
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    const prev = out[out.length - 1];
    const sameMode = !!prev && prev.mode === r.mode;
    const ordinary = r.type !== 'depart' && r.type !== 'arrive' && !ROUNDABOUT_TYPES.has(r.type);

    // 1. Absorb tiny jogs (crossing a side street, hopping between sidewalk and crossing).
    if (prev && sameMode && ordinary && r.dist < MICRO_STEP_METERS && i < raw.length - 1) {
      prev.dist += r.dist;
      if (pendingBearing === undefined) pendingBearing = r.bearingBefore;
      continue;
    }
    // 2. Re-derive the turn relative to the heading before any absorbed jog.
    if (pendingBearing !== undefined && ordinary && r.bearingAfter !== undefined) {
      r.modifier = modifierFromTurnAngle(r.bearingAfter - pendingBearing);
      if (r.type !== 'fork' && r.type !== 'merge') r.type = r.modifier === 'straight' ? 'new name' : 'turn';
    }
    pendingBearing = undefined;

    // 3. Merge steps that don't change what the walker does.
    const straightish = !r.modifier || r.modifier === 'straight';
    const sameWay = !!prev && prev.way === r.way;
    const noOp =
      r.type === 'notification' ||
      r.type === 'use lane' ||
      (ordinary && straightish && (sameWay || !r.way)) ||        // same street, or unnamed sidewalk straight ahead
      (ordinary && sameWay && !!r.way && !!r.modifier?.startsWith('slight'));
    if (prev && sameMode && noOp) {
      prev.dist += r.dist;
      continue;
    }
    out.push(r);
  }

  let prevMode: string | undefined;
  return out.map((r) => {
    const instruction = buildInstruction(
      { ...r.step, name: r.way, ref: undefined, maneuver: { ...(r.step.maneuver || {}), type: r.type, modifier: r.modifier } },
      prevMode
    );
    prevMode = r.mode;
    return {
      instruction,
      distanceMeters: Math.round(r.dist),
      maneuverType: r.type,
      modifier: r.modifier,
      streetName: r.way || undefined,
      location: r.location,
    };
  });
}

// =====================================================================
// Point-to-point routing
// =====================================================================

/** Convert an OSRM route duration to app pace (profiles add real penalties for crossings, steps, pushing). */
function osrmDurationMins(
  route: any,
  endpoint: OsrmEndpoint,
  activityType: 'walk' | 'run' | 'cycle',
  distanceKm: number
): number {
  const paceMins = calculateEstimatedMinutes(distanceKm, activityType);
  if (!endpoint.native || !(route.duration > 0) || paceMins === 0) return paceMins; // car durations are meaningless here
  const scaled = (route.duration / 60) * (endpoint.profileSpeedKmh / ACTIVITY_SPEED_KMH[activityType]);
  return Math.max(1, Math.round(Math.min(paceMins * 1.5, Math.max(paceMins * 0.9, scaled))));
}

/** Count of real junctions (3+ ways) along a route — a proxy for crossings / signals. */
function junctionCount(route: any): number {
  let n = 0;
  for (const leg of route.legs || []) {
    for (const step of leg.steps || []) {
      for (const ix of step.intersections || []) {
        if (Array.isArray(ix.bearings) && ix.bearings.length >= 3) n++;
      }
    }
  }
  return n;
}

function routeSummary(route: any): string {
  const parts: string[] = [];
  for (const leg of route.legs || []) {
    for (const p of String(leg.summary || '').split(',').map((s: string) => s.trim()).filter(Boolean)) {
      if (!parts.includes(p)) parts.push(p);
    }
  }
  return parts.slice(0, 2).join(', ');
}

function toRealRouteResult(
  route: any,
  endpoint: OsrmEndpoint,
  activityType: 'walk' | 'run' | 'cycle',
  idSuffix: string
): RealRouteResult {
  const coordinates = ((route.geometry?.coordinates || []) as [number, number][]).map(([lng, lat]) => ({
    latitude: lat,
    longitude: lng,
  }));
  const distanceKm = parseFloat(((route.distance || 0) / 1000).toFixed(2));
  const steps = buildRouteSteps(route);
  if (steps.length === 0 && coordinates.length > 0) {
    steps.push({ instruction: 'Head toward your destination', distanceMeters: Math.round(route.distance || 0), maneuverType: 'depart', location: coordinates[0] });
    steps.push({ instruction: 'You have arrived at your destination', distanceMeters: 0, maneuverType: 'arrive', location: coordinates[coordinates.length - 1] });
  }
  const summary = routeSummary(route);
  return {
    id: `real_route_${Date.now()}_${idSuffix}`,
    name: summary ? `Via ${summary}` : 'Direct route',
    destinationName: summary || 'Destination',
    distanceKm,
    durationMins: osrmDurationMins(route, endpoint, activityType, distanceKm),
    elevationGainMeters: 0,
    coordinates,
    summary,
    steps,
  };
}

/**
 * Calculates a real walking/running/cycling turn-by-turn route on the pedestrian/bicycle network.
 * - Walk/run use the FOSSGIS foot graph (footpaths, parks, crossings, both directions of one-way streets);
 *   cycle uses the FOSSGIS bike graph. The car-only demo server is a last-resort fallback.
 * - preferParks / preferCyclingLanes try a via point, but only keep it if the detour is reasonable.
 * - avoidTrafficLights / avoidBusyRoads pick the OSRM alternative with the fewest junctions.
 * - Explicit preferences win over preferFastest (callers often spread DEFAULT_ROUTE_OPTIONS, which has it on).
 * - Other OSRM alternatives are returned (lightweight: no POIs/elevation) in `alternatives`.
 */
export async function fetchRealRoadRoute(
  startLat: number,
  startLng: number,
  destLat: number,
  destLng: number,
  activityType: 'walk' | 'run' | 'cycle' = 'walk',
  options: RouteOptions = DEFAULT_ROUTE_OPTIONS
): Promise<RealRouteResult | null> {
  if (![startLat, startLng, destLat, destLng].every(Number.isFinite)) return null;
  const opts: RouteOptions = { ...DEFAULT_ROUTE_OPTIONS, ...options };
  const kind: 'foot' | 'bike' = activityType === 'cycle' ? 'bike' : 'foot';
  const midLat = (startLat + destLat) / 2;
  const midLng = (startLng + destLng) / 2;
  const straightM = haversineDistanceMeters(startLat, startLng, destLat, destLng);

  try {
    // Via point (park, or cycleway for bikes). Looked up in parallel with the direct request.
    const viaPromise: Promise<{ latitude: number; longitude: number } | null> = (async () => {
      let via: { latitude: number; longitude: number } | null = null;
      if (opts.preferParks) via = await withTimeout(findNearbyPark(midLat, midLng), 6000, null);
      if (!via && activityType === 'cycle' && opts.preferCyclingLanes) {
        const ways = await withTimeout(findNearbyBikeways(midLat, midLng, Math.min(2500, Math.max(500, straightM / 2)), 1), 6000, []);
        via = ways[0] ?? null;
      }
      if (!via) return null;
      // Useless if it sits on top of the start or destination.
      const nearEnds = Math.min(
        haversineDistanceMeters(startLat, startLng, via.latitude, via.longitude),
        haversineDistanceMeters(destLat, destLng, via.latitude, via.longitude)
      );
      return nearEnds < 150 ? null : via;
    })();

    const directPromise = requestOsrmRoutes(kind, [[startLng, startLat], [destLng, destLat]], true);
    const viaRoutePromise = viaPromise.then((via) =>
      via ? requestOsrmRoutes(kind, [[startLng, startLat], [via.longitude, via.latitude], [destLng, destLat]], false) : null
    );
    const [direct, viaRes] = await Promise.all([directPromise, viaRoutePromise]);
    if (!direct && !viaRes) return null;

    type Candidate = { route: any; endpoint: OsrmEndpoint; via: boolean };
    const directCandidates: Candidate[] = (direct?.json.routes || []).map((route: any) => ({ route, endpoint: direct!.endpoint, via: false }));
    const viaCandidate: Candidate | null = viaRes ? { route: viaRes.json.routes[0], endpoint: viaRes.endpoint, via: true } : null;

    let chosen: Candidate | null = directCandidates[0] ?? null;
    if (viaCandidate) {
      const base = chosen?.route.distance ?? 0;
      const maxDetour = activityType === 'cycle' && !opts.preferParks ? 1.25 : 1.4;
      const acceptable =
        !chosen ||
        ((viaCandidate.endpoint.native || !chosen.endpoint.native) &&
          viaCandidate.route.distance <= Math.max(base * maxDetour, base + 600));
      if (acceptable) chosen = viaCandidate;
    }
    if (chosen && !chosen.via && (opts.avoidTrafficLights || opts.avoidBusyRoads) && directCandidates.length > 1) {
      const limit = directCandidates[0].route.distance * 1.25;
      chosen = directCandidates
        .filter((c) => c.route.distance <= limit)
        .reduce((best, c) => (junctionCount(c.route) < junctionCount(best.route) ? c : best), directCandidates[0]);
    }
    if (!chosen) return null;
    if (!chosen.endpoint.native) console.warn('Routing fell back to the car network; footpaths may be missing.');

    const result = toRealRouteResult(chosen.route, chosen.endpoint, activityType, 'main');
    const { coordinates, distanceKm } = result;

    // Enrichment in parallel, each bounded so a slow Overpass/Open-Meteo call can't stall navigation.
    const [elevationGain, pois, bikeLaneSegments] = await Promise.all([
      withTimeout(calculateRealElevationGain(coordinates), 6000, 0),
      withTimeout(fetchPoisAlongRoute(coordinates, distanceKm, opts), 8000, [] as RoutePoi[]),
      activityType === 'cycle'
        ? withTimeout(
            findNearbyBikeLaneGeometries(midLat, midLng, Math.max(2500, distanceKm * 1000 * 0.8)).then((g) => {
              const segs = extractRouteBikeLaneSegments(coordinates, result.steps, g);
              return segs.length > 0 ? segs : undefined;
            }),
            8000,
            undefined
          )
        : Promise.resolve(undefined),
    ]);

    const preferenceLabels: string[] = [];
    if (opts.preferParks && chosen.via) preferenceLabels.push('Parkways');
    if (opts.avoidTrafficLights) preferenceLabels.push('Low Signals');
    if (opts.avoidBusyRoads) preferenceLabels.push('Quiet Paths');
    const prefSummary = preferenceLabels.length > 0 ? ` (${preferenceLabels.join(', ')})` : '';
    const topPoi = pois.find((p) => p.name && !p.name.includes('Route'));
    const baseName = result.summary ? `Via ${result.summary}` : topPoi?.name ? `Past ${topPoi.name}` : 'Direct route';

    const alternatives = [...directCandidates, ...(viaCandidate ? [viaCandidate] : [])]
      .filter((c) => c !== chosen)
      .map((c, i) => toRealRouteResult(c.route, c.endpoint, activityType, `alt${i}`));

    return {
      ...result,
      name: `${baseName}${prefSummary}`,
      destinationName: result.summary || topPoi?.name || 'Destination',
      elevationGainMeters: Math.round(elevationGain),
      pois,
      bikeLaneSegments,
      ...(alternatives.length > 0 ? { alternatives } : {}),
    };
  } catch (err) {
    console.warn('Real routing error:', err);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────
// Short route names
// ─────────────────────────────────────────────────────────────────

/** Room for a route name on its card: 126 px of 14 px semibold text, in units of the text size, less a little to spare. */
const ROUTE_NAME_ROOM = 8.8;

// How wide the app's semibold font draws each character, in hundredths of the text size (measured in the app).
const NAME_CHARS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ .,'-&()";
const NAME_CHAR_W = [72,39,60,61,65,62,60,55,63,60,58,67,61,67,61,40,66,59,25,25,57,25,92,59,65,67,67,36,51,41,59,55,86,54,57,47,69,69,78,74,60,58,81,73,27,39,67,54,87,74,88,65,88,65,65,53,71,68,101,64,65,58,18,35,33,29,57,77,35,35];

/** How wide a name is drawn, in units of the text size. */
export function routeNameWidth(name: string): number {
  let w = 0;
  for (const ch of name) {
    const i = NAME_CHARS.indexOf(ch);
    w += i >= 0 ? NAME_CHAR_W[i] / 100 : ch === '’' ? 0.29 : 0.7; // an unknown letter counts as a wide one
  }
  return w;
}

const WAY_SHORT: Record<string, string> = {
  street: 'St', avenue: 'Ave', boulevard: 'Blvd', road: 'Rd', drive: 'Dr', lane: 'Ln', parkway: 'Pkwy', highway: 'Hwy',
  court: 'Ct', place: 'Pl', square: 'Sq', terrace: 'Ter', crescent: 'Cres', center: 'Ctr', centre: 'Ctr',
};
const LEAD_SHORT: Record<string, string> = {
  north: 'N', south: 'S', east: 'E', west: 'W', northeast: 'NE', northwest: 'NW', southeast: 'SE', southwest: 'SW',
  mount: 'Mt', saint: 'St', fort: 'Ft',
};
const LOOSE_END = new Set(['of', 'the', 'and', 'at', 'in', 'on', 'for', 'to', 'de', 'la', 'du', '&']);

/**
 * A place or street name cut down until it fits the route card, so nothing is chopped off with dots.
 * It keeps the name whole when it fits, then shortens the usual words (Street -> St, North -> N), then
 * drops words from the end: "Franklin Park Conservatory and Botanical Gardens" -> "Franklin Park".
 * `weak` says the cut left one word of a longer name ("Avenue of the Americas" -> "Avenue"), which is
 * not much of a name; the caller should rather use another.
 */
function cutRouteName(raw: string, room = ROUTE_NAME_ROOM): { name: string; weak: boolean } {
  let name = String(raw || '').replace(/\s*\([^)]*\)/g, '').split(/\s[-–—]\s|[,;/]/)[0].replace(/\s+/g, ' ').trim();
  name = name.replace(/^the\s+/i, '');
  if (!name || routeNameWidth(name) <= room) return { name, weak: false };

  // one shortening at a time, so "North Blaney Avenue" stops at "North Blaney Ave"
  let words = name.split(' ');
  words = words.map((w, i) => (i > 0 && WAY_SHORT[w.toLowerCase()]) || w);
  if (routeNameWidth(words.join(' ')) <= room) return { name: words.join(' '), weak: false };
  if (words.length > 1) words[0] = LEAD_SHORT[words[0].toLowerCase().replace(/\.$/, '')] || words[0];
  if (routeNameWidth(words.join(' ')) <= room) return { name: words.join(' '), weak: false };

  const tidy = (ws: string[]) => { while (ws.length > 1 && LOOSE_END.has(ws[ws.length - 1].toLowerCase())) ws = ws.slice(0, -1); return ws; };
  const whole = words.length;
  // the first half of "A and B" is usually the name people use
  const joint = words.findIndex((w, i) => i > 0 && (w === '&' || w.toLowerCase() === 'and'));
  if (joint > 0) words = words.slice(0, joint);
  while (words.length > 1 && routeNameWidth(words.join(' ')) > room) words = tidy(words.slice(0, -1));
  return { name: words.join(' '), weak: words.length === 1 && whole > 1 };
}

export function shortRouteName(raw: string, room = ROUTE_NAME_ROOM): string {
  return cutRouteName(raw, room).name;
}

/** The first name on the list (best first) that fits the card and is not taken; weak cuts only when nothing else is left. */
function pickRouteName(options: string[], taken: Set<string>): string | null {
  const cuts = options
    .filter((o) => !/^\s*(untitled|unnamed|no name)\b/i.test(o)) // map entries with no real name
    .map((o) => cutRouteName(o))
    .filter((c) => c.name && routeNameWidth(c.name) <= ROUTE_NAME_ROOM && !taken.has(c.name.toLowerCase()));
  return (cuts.find((c) => !c.weak) || cuts[0])?.name ?? null;
}

const COMPASS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];

/** Which way a route heads, from its bearing (0 = north, clockwise). */
function compassWord(bearing: number): string {
  const turn = ((bearing / (2 * Math.PI)) % 1 + 1) % 1;
  return COMPASS[Math.round(turn * 8) % 8];
}

// ─────────────────────────────────────────────────────────────────────────────
// Loop / circuit planner helpers (used by generateRealCircuitSuggestions)
// ─────────────────────────────────────────────────────────────────────────────

const LOOP_MAX_REQUESTS = 9;          // hard cap of OSRM calls per suggestion request
const LOOP_MAX_CONCURRENCY = 2;       // public servers: keep bursts small
const LOOP_MIN_GAP_MS = 400;          // spacing between request starts
const LOOP_PLAN_DEADLINE_MS = 15000;  // no new routing requests after this (slow/failing servers)
const LOOP_OK_ERROR = 0.05;           // ±5 % distance is "good enough", stop refining
const LOOP_KM_PER_DEG_LAT = 111.32;

type LoopPoint = { lat: number; lng: number };

interface LoopCandidate {
  bearing: number;      // radians, direction of the loop centre (or destination) from start
  radiusKm: number;
  clockwise: boolean;
  route: any;           // raw OSRM route
  endpoint: OsrmEndpoint;
  distanceKm: number;
  overlap: number;      // 0..1 share of the route that is walked twice
  error: number;        // relative distance error, 0..1+
  score: number;        // lower is better
}

function loopOffset(p: LoopPoint, distKm: number, bearing: number): LoopPoint {
  return {
    lat: p.lat + (distKm * Math.cos(bearing)) / LOOP_KM_PER_DEG_LAT,
    lng: p.lng + (distKm * Math.sin(bearing)) / (LOOP_KM_PER_DEG_LAT * Math.cos((p.lat * Math.PI) / 180)),
  };
}

function loopBearingTo(from: LoopPoint, to: LoopPoint): number {
  const dy = to.lat - from.lat;
  const dx = (to.lng - from.lng) * Math.cos((from.lat * Math.PI) / 180);
  return Math.atan2(dx, dy);
}

function loopAngleDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

/** Waypoints for a loop whose circle passes through the start; centre lies at `bearing`. */
function loopWaypoints(start: LoopPoint, radiusKm: number, bearing: number, clockwise: boolean, n: number): LoopPoint[] {
  const centre = loopOffset(start, radiusKm, bearing);
  const startAngle = bearing + Math.PI; // angle of the start point as seen from the centre
  const step = ((2 * Math.PI) / (n + 1)) * (clockwise ? 1 : -1);
  const pts: LoopPoint[] = [];
  for (let k = 1; k <= n; k++) pts.push(loopOffset(centre, radiusKm, startAngle + step * k));
  return pts;
}

/** Straight-line perimeter factor: polygon start + n waypoints on the circle = 2(n+1)·sin(π/(n+1))·r */
function loopPolygonFactor(n: number): number {
  return 2 * (n + 1) * Math.sin(Math.PI / (n + 1));
}

/** Resamples a [lng,lat] polyline every `stepM` metres in a local metric frame. */
function loopResample(coords: [number, number][], stepM: number): Array<{ x: number; y: number; s: number }> {
  if (coords.length === 0) return [];
  const lat0 = coords[0][1];
  const kx = LOOP_KM_PER_DEG_LAT * 1000 * Math.cos((lat0 * Math.PI) / 180);
  const ky = LOOP_KM_PER_DEG_LAT * 1000;
  const pts = coords.map(([lng, lat]) => ({ x: lng * kx, y: lat * ky }));
  const out: Array<{ x: number; y: number; s: number }> = [{ x: pts[0].x, y: pts[0].y, s: 0 }];
  let s = 0;
  let nextAt = stepM;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    while (seg > 0 && nextAt <= s + seg) {
      const t = (nextAt - s) / seg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, s: nextAt });
      nextAt += stepM;
    }
    s += seg;
  }
  return out;
}

/** Share of the route (0..1) that runs within ~20 m of another part of the same route (out-and-back doubling). */
function loopSelfOverlap(coords: [number, number][]): number {
  const pts = loopResample(coords, 25);
  if (pts.length < 4) return 0;
  const near2 = 20 * 20;
  let doubled = 0;
  for (let i = 0; i < pts.length; i++) {
    for (let j = 0; j < pts.length; j++) {
      if (Math.abs(pts[i].s - pts[j].s) < 150) continue;
      const dx = pts[i].x - pts[j].x;
      const dy = pts[i].y - pts[j].y;
      if (dx * dx + dy * dy < near2) { doubled++; break; }
    }
  }
  return doubled / pts.length;
}

/** Share of route A that lies within ~30 m of route B (used to keep the suggestions distinct). */
function loopSimilarity(a: [number, number][], b: [number, number][]): number {
  const pa = loopResample(a, 50);
  const pb = loopResample(b, 25);
  if (pa.length === 0 || pb.length === 0) return 0;
  const near2 = 30 * 30;
  let shared = 0;
  for (const p of pa) {
    for (const q of pb) {
      const dx = p.x - q.x;
      const dy = p.y - q.y;
      if (dx * dx + dy * dy < near2) { shared++; break; }
    }
  }
  return shared / pa.length;
}

/**
 * Plans loop (or one-way) geometries against OSRM: probes several bearings, rescales the
 * radius from the distance OSRM actually returns, penalises out-and-back overlap and
 * returns up to `want` distinct candidates, best first. Never issues more than LOOP_MAX_REQUESTS calls.
 */
async function planLoopCandidates(
  start: LoopPoint,
  targetKm: number,
  activityType: 'walk' | 'run' | 'cycle',
  isOneWay: boolean,
  preferredBearings: number[],
  want = 3
): Promise<LoopCandidate[]> {
  const kind: 'foot' | 'bike' = activityType === 'cycle' ? 'bike' : 'foot';
  let requestsLeft = LOOP_MAX_REQUESTS;
  const startedAt = Date.now();
  let active = 0;
  let lastStart = 0;
  const waiters: Array<() => void> = [];

  // Small local limiter on top of requestOsrmRoutes (which handles timeout / 429 retry / server fallback)
  const acquire = async () => {
    while (active >= LOOP_MAX_CONCURRENCY) await new Promise<void>((r) => waiters.push(r));
    active++;
    const wait = lastStart + LOOP_MIN_GAP_MS - Date.now();
    lastStart = Math.max(Date.now(), lastStart + LOOP_MIN_GAP_MS);
    if (wait > 0) await delay(wait);
  };
  const release = () => {
    active--;
    waiters.shift()?.();
  };

  const fetchRoute = async (points: LoopPoint[]): Promise<{ route: any; endpoint: OsrmEndpoint } | null> => {
    if (requestsLeft <= 0 || Date.now() - startedAt > LOOP_PLAN_DEADLINE_MS) return null;
    requestsLeft--;
    await acquire();
    try {
      const res = await requestOsrmRoutes(kind, points.map((p) => [p.lng, p.lat] as [number, number]), false);
      // Fell back to the car-only server: the foot/bike server is struggling and every further call
      // would wait out its timeout again, so wrap up with at most one more request.
      if (res && !res.endpoint.native) requestsLeft = Math.min(requestsLeft, 1);
      return res ? { route: res.json.routes[0], endpoint: res.endpoint } : null;
    } catch {
      return null;
    } finally {
      release();
    }
  };

  const n = isOneWay ? 0 : targetKm > 6 ? 4 : 3;
  const shapeFactor = isOneWay ? 1 : loopPolygonFactor(n);
  let detour = activityType === 'cycle' ? 1.35 : 1.3; // road distance / straight-line distance, learned below
  const detourSamples: number[] = [];

  const evaluate = async (bearing: number, radiusKm: number, clockwise: boolean): Promise<LoopCandidate | null> => {
    const points = isOneWay
      ? [start, loopOffset(start, radiusKm, bearing)]
      : [start, ...loopWaypoints(start, radiusKm, bearing, clockwise, n), start];
    const res = await fetchRoute(points);
    if (!res || !res.route.distance) return null;
    const { route, endpoint } = res;
    const coords: [number, number][] = route.geometry?.coordinates || [];
    const distanceKm = route.distance / 1000;
    const overlap = isOneWay ? 0 : loopSelfOverlap(coords);
    const error = Math.abs(distanceKm - targetKm) / targetKm;
    detourSamples.push(distanceKm / (radiusKm * shapeFactor));
    return {
      bearing, radiusKm, clockwise, route, endpoint, distanceKm, overlap, error,
      // 10 % distance error ≈ 12.5 % of the loop walked twice
      score: Math.max(0, error - 0.03) + 0.8 * overlap,
    };
  };
  const updateDetour = () => {
    if (detourSamples.length === 0) return;
    const sorted = [...detourSamples].sort((a, b) => a - b);
    detour = Math.min(2.5, Math.max(1.05, sorted[Math.floor(sorted.length / 2)]));
  };
  const radiusFor = () => targetKm / (shapeFactor * detour);

  // ── Round 1: probe distinct bearings (preferred ones, e.g. towards parks, first) ──
  const probeCount = 4;
  const bearings: number[] = [];
  for (const b of preferredBearings) {
    if (bearings.length >= 2) break;
    if (bearings.every((x) => loopAngleDiff(x, b) > Math.PI / 3)) bearings.push(b);
  }
  const base = bearings[0] ?? Math.random() * 2 * Math.PI;
  for (let k = 0; bearings.length < probeCount && k < 12; k++) {
    const b = base + (k * 2 * Math.PI) / probeCount + (k >= probeCount ? Math.PI / probeCount : 0);
    if (bearings.every((x) => loopAngleDiff(x, b) > Math.PI / 4)) bearings.push(b);
  }

  const candidates: LoopCandidate[] = [];
  // First two in parallel to learn the local detour factor, then the rest with a better radius
  const first = await Promise.all(bearings.slice(0, 2).map((b, i) => evaluate(b, radiusFor(), i % 2 === 0)));
  updateDetour();
  const rest = await Promise.all(bearings.slice(2).map((b, i) => evaluate(b, radiusFor(), i % 2 === 1)));
  for (const c of [...first, ...rest]) if (c) candidates.push(c);
  updateDetour();

  // ── Rounds 2+: rescale the radius of the most promising bearings from the returned distance ──
  for (let round = 0; round < 2 && requestsLeft > 0; round++) {
    const byBearing = new Map<number, LoopCandidate>();
    for (const c of candidates) {
      const cur = byBearing.get(c.bearing);
      if (!cur || c.score < cur.score) byBearing.set(c.bearing, c);
    }
    const toRefine = [...byBearing.values()]
      .sort((a, b) => a.score - b.score)
      .slice(0, want)
      .filter((c) => c.error > LOOP_OK_ERROR && c.overlap < 0.45)
      .slice(0, Math.min(requestsLeft, want));
    if (toRefine.length === 0) break;
    const refined = await Promise.all(
      toRefine.map((c) => {
        // All evaluations of this bearing so far: use a secant step when we have two, else proportional
        const hist = candidates.filter((x) => x.bearing === c.bearing).sort((a, b) => a.radiusKm - b.radiusKm);
        let radius = c.radiusKm * Math.min(1.8, Math.max(0.55, targetKm / c.distanceKm));
        let clockwise = c.clockwise;
        if (hist.length >= 2) {
          const lo = hist[0];
          const hi = hist[hist.length - 1];
          const slope = (hi.distanceKm - lo.distanceKm) / (hi.radiusKm - lo.radiusKm || 1e-9);
          if (slope > 0.5) {
            radius = c.radiusKm + (targetKm - c.distanceKm) / slope;
          } else {
            clockwise = !clockwise; // distance doesn't respond to radius here: try the mirrored loop
          }
          radius = Math.min(c.radiusKm * 1.8, Math.max(c.radiusKm * 0.55, radius));
        }
        return evaluate(c.bearing, radius, clockwise);
      })
    );
    for (const c of refined) if (c) candidates.push(c);
  }

  // ── Pick distinct winners ──
  candidates.sort((a, b) => a.score - b.score);
  const picked: LoopCandidate[] = [];
  for (const c of candidates) {
    if (picked.length >= want) break;
    const coords = c.route.geometry?.coordinates || [];
    const tooSimilar = picked.some(
      (p) => p.bearing === c.bearing || loopSimilarity(coords, p.route.geometry?.coordinates || []) > 0.6
    );
    if (!tooSimilar) picked.push(c);
  }
  // If distinctness filtering left us short, top up with other bearings that are still decent
  for (const c of candidates) {
    if (picked.length >= want) break;
    if (picked.length > 0 && (c.error > 0.2 || c.overlap > 0.35)) continue;
    if (!picked.some((p) => p.bearing === c.bearing)) picked.push(c);
  }
  return picked;
}

/**
 * Builds real loop circuit suggestions for a target distance.
 * Probes several bearings on the foot/bike OSRM graph, rescales each loop from the
 * distance OSRM returns, penalises out-and-back overlap and returns distinct options.
 */
export async function generateRealCircuitSuggestions(
  startLat: number,
  startLng: number,
  targetDistanceKm: number,
  elevationPreference: 'flat' | 'rolling' | 'hilly' | null,
  activityType: 'walk' | 'run' | 'cycle',
  options: RouteOptions = DEFAULT_ROUTE_OPTIONS,
  routeType: 'loop' | 'oneway' = 'loop'
): Promise<RealRouteResult[]> {
  const isOneWay = routeType === 'oneway';
  const targetKm = Math.max(0.5, targetDistanceKm || 0);
  const start: LoopPoint = { lat: startLat, lng: startLng };
  const searchRadiusM = Math.max(1200, (isOneWay ? targetKm : targetKm / 2) * 1000);

  // Parks / bikeways: used to bias loop directions and for naming (only if the route really passes them)
  let nearbyParks: Array<{ latitude: number; longitude: number; name?: string }> = [];
  let nearbyBikeways: Array<{ latitude: number; longitude: number; name?: string }> = [];
  let nearbyBikeGeoms: Array<Array<{ latitude: number; longitude: number }>> = [];
  await Promise.all([
    activityType === 'cycle'
      ? withTimeout(findNearbyBikeways(startLat, startLng, searchRadiusM, 4), 6000, []).then((r) => { nearbyBikeways = r; }).catch(() => {})
      : withTimeout(findNearbyParks(startLat, startLng, searchRadiusM, 4), 6000, []).then((r) => { nearbyParks = r; }).catch(() => {}),
    activityType === 'cycle'
      ? withTimeout(findNearbyBikeLaneGeometries(startLat, startLng, Math.max(3000, searchRadiusM * 1.5)), 8000, [])
          .then((r) => { nearbyBikeGeoms = r; }).catch(() => {})
      : Promise.resolve(),
  ]);
  const anchorPoints = activityType === 'cycle' ? nearbyBikeways : nearbyParks;
  const biasTowardsAnchors = activityType === 'cycle' ? options.preferCyclingLanes : options.preferParks;
  const preferredBearings = biasTowardsAnchors
    ? anchorPoints
        .filter((a) => haversineDistanceMeters(startLat, startLng, a.latitude, a.longitude) > 150)
        .map((a) => loopBearingTo(start, { lat: a.latitude, lng: a.longitude }))
    : [];

  let planned: LoopCandidate[] = [];
  try {
    planned = await planLoopCandidates(start, targetKm, activityType, isOneWay, preferredBearings, 3);
  } catch (err) {
    console.warn('Loop planning failed:', err);
    return [];
  }

  // What each route could be called, best first; the names are picked afterwards so no two routes share one.
  const nameOptions = new Map<string, string[]>();

  // Decorate the planned routes (elevation, POIs, bike lanes, names) in parallel; each call is bounded.
  const decorated = await Promise.all(
    planned.map(async (c, idx): Promise<RealRouteResult | null> => {
      try {
        const base = toRealRouteResult(c.route, c.endpoint, activityType, `circuit${idx}`);
        const { coordinates, distanceKm } = base;
        const steps = base.steps || [];
        // toRealRouteResult words the endpoints for point-to-point routes; reword them for circuits
        if (!isOneWay && steps.length > 0) {
          const last = steps[steps.length - 1];
          if (last.maneuverType === 'arrive') last.instruction = 'Complete circuit back at start';
        }

        const [elev, circuitPois] = await Promise.all([
          withTimeout(calculateRealElevationGain(coordinates), 6000, 0),
          withTimeout(fetchPoisAlongRoute(coordinates, distanceKm, options), 8000, [] as RoutePoi[]),
        ]);

        // Named after a sight on the way, else a park/bikeway the route really passes (<=150 m), else its
        // streets, else the way it heads. Short enough to fit the route card whole.
        const topPoi = circuitPois.find((p) => p.name && !p.name.includes('Circuit') && !p.name.includes('Loop'));
        const passed = anchorPoints.filter(
          (a) =>
            a.name &&
            coordinates.some((p, i) => i % 5 === 0 && haversineDistanceMeters(p.latitude, p.longitude, a.latitude, a.longitude) < 150)
        );
        const id = `real_circuit_${idx}_${Date.now()}`;
        nameOptions.set(id, [
          ...circuitPois.filter((p) => p.name && !p.name.includes('Circuit') && !p.name.includes('Loop')).map((p) => p.name),
          ...passed.map((a) => a.name as string),
          ...(base.summary ? base.summary.split(',') : []),
          `${compassWord(c.bearing)} ${isOneWay ? 'route' : 'loop'}`,
        ]);

        let bikeLaneSegments: Array<Array<{ latitude: number; longitude: number }>> | undefined = undefined;
        if (activityType === 'cycle') {
          const segs = extractRouteBikeLaneSegments(coordinates, steps, nearbyBikeGeoms);
          if (segs.length > 0) bikeLaneSegments = segs;
        }

        return {
          ...base,
          id,
          name: '',
          destinationName: base.summary || topPoi?.name || (isOneWay ? 'Destination Point' : 'Scenic Loop'),
          elevationGainMeters: Math.round(elev),
          summary: base.summary || 'Roads & trails',
          steps,
          pois: circuitPois,
          bikeLaneSegments,
        };
      } catch (err) {
        console.warn('Circuit decoration failed:', err);
        return null;
      }
    })
  );
  const results = decorated.filter((r): r is RealRouteResult => r !== null);

  const taken = new Set<string>();
  results.forEach((r, i) => {
    r.name = pickRouteName(nameOptions.get(r.id) || [], taken) || `Route ${i + 1}`;
    taken.add(r.name.toLowerCase());
  });

  // Elevation preference: order the (already distance-accurate) options by climb
  if (elevationPreference === 'flat') results.sort((a, b) => a.elevationGainMeters - b.elevationGainMeters);
  else if (elevationPreference === 'hilly') results.sort((a, b) => b.elevationGainMeters - a.elevationGainMeters);

  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Live-navigation geometry helpers (pure)
// ─────────────────────────────────────────────────────────────────────────────

export type LatLng = { latitude: number; longitude: number };

export interface RouteIndex {
  coords: LatLng[];
  /** cumAlongM[i] = metres along the route at vertex i. */
  cumAlongM: number[];
  totalM: number;
}

const routeIndexCache = new WeakMap<LatLng[], RouteIndex>();

/** Cumulative-distance index for a polyline. Cached per coordinates array identity. */
export function buildRouteIndex(coords: LatLng[]): RouteIndex {
  const cached = routeIndexCache.get(coords);
  if (cached) return cached;
  const cumAlongM: number[] = new Array(coords.length);
  let acc = 0;
  for (let i = 0; i < coords.length; i++) {
    if (i > 0) acc += haversineDistanceMeters(coords[i - 1].latitude, coords[i - 1].longitude, coords[i].latitude, coords[i].longitude);
    cumAlongM[i] = acc;
  }
  const idx = { coords, cumAlongM, totalM: acc };
  routeIndexCache.set(coords, idx);
  return idx;
}

export interface RouteProjection {
  segIdx: number;       // segment i = coords[i] -> coords[i+1]
  t: number;            // 0..1 along that segment
  alongM: number;       // metres from route start to the snapped point
  distM: number;        // perpendicular distance user -> route (metres)
  snapped: LatLng;
}

const M_PER_DEG_LAT = 111_320;

/** Perpendicular projection of `p` onto segment a->b in a local metric (equirectangular) frame. */
function projectOntoSegment(p: LatLng, a: LatLng, b: LatLng): { t: number; distM: number; snapped: LatLng } {
  const kx = M_PER_DEG_LAT * Math.cos((p.latitude * Math.PI) / 180);
  const ax = (a.longitude - p.longitude) * kx, ay = (a.latitude - p.latitude) * M_PER_DEG_LAT;
  const bx = (b.longitude - p.longitude) * kx, by = (b.latitude - p.latitude) * M_PER_DEG_LAT;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const sx = ax + t * dx, sy = ay + t * dy;
  return {
    t,
    distM: Math.sqrt(sx * sx + sy * sy),
    snapped: { latitude: a.latitude + t * (b.latitude - a.latitude), longitude: a.longitude + t * (b.longitude - a.longitude) },
  };
}

export interface ProjectOptions {
  /** Only consider route positions with alongM >= fromAlongM. Default 0. */
  fromAlongM?: number;
  /** Only consider route positions with alongM <= toAlongM. Default route end. */
  toAlongM?: number;
  /**
   * 'nearest' (default): closest point in the window.
   * 'first': the first contiguous stretch (in route order) that comes within `firstTolM`,
   *          and the closest point inside that stretch. Use for self-overlapping routes
   *          (loops / out-and-back) so the earliest pass wins over a later overlapping pass.
   */
  mode?: 'nearest' | 'first';
  firstTolM?: number;
}

/**
 * Projects a point onto the route polyline using true perpendicular distance to segments
 * (not nearest vertex), restricted to an along-route window.
 */
export function projectOntoRoute(point: LatLng, route: RouteIndex | LatLng[], opts: ProjectOptions = {}): RouteProjection | null {
  const idx = Array.isArray(route) ? buildRouteIndex(route) : route;
  const { coords, cumAlongM } = idx;
  if (coords.length === 0) return null;
  if (coords.length === 1) {
    return { segIdx: 0, t: 0, alongM: 0, distM: haversineDistanceMeters(point.latitude, point.longitude, coords[0].latitude, coords[0].longitude), snapped: coords[0] };
  }
  const from = Math.max(0, opts.fromAlongM ?? 0);
  const to = Math.min(idx.totalM, opts.toAlongM ?? idx.totalM);
  if (to < from) return null;
  const mode = opts.mode ?? 'nearest';
  const tol = opts.firstTolM ?? 25;

  // First segment whose end is >= from (binary search).
  let lo = 0, hi = coords.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumAlongM[mid + 1] < from) lo = mid + 1; else hi = mid;
  }

  let best: RouteProjection | null = null;
  let inFirstRun = false;
  for (let i = lo; i < coords.length - 1; i++) {
    const segStart = cumAlongM[i], segEnd = cumAlongM[i + 1];
    if (segStart > to) break;
    const segLen = segEnd - segStart;
    let pr = projectOntoSegment(point, coords[i], coords[i + 1]);
    // Clamp the projection into [from, to] when the window cuts this segment.
    if (segLen > 0) {
      const tMin = Math.max(0, (from - segStart) / segLen);
      const tMax = Math.min(1, (to - segStart) / segLen);
      if (pr.t < tMin || pr.t > tMax) {
        const tc = pr.t < tMin ? tMin : tMax;
        const a = coords[i], b = coords[i + 1];
        const snapped = { latitude: a.latitude + tc * (b.latitude - a.latitude), longitude: a.longitude + tc * (b.longitude - a.longitude) };
        pr = { t: tc, snapped, distM: haversineDistanceMeters(point.latitude, point.longitude, snapped.latitude, snapped.longitude) };
      }
    }
    const cand: RouteProjection = { segIdx: i, t: pr.t, alongM: segStart + pr.t * segLen, distM: pr.distM, snapped: pr.snapped };

    if (mode === 'first') {
      if (cand.distM <= tol) {
        inFirstRun = true;
        if (!best || cand.distM < best.distM) best = cand;
        continue;
      }
      if (inFirstRun) return best; // left the first matching stretch
    }
    if (!best || cand.distM < best.distM) best = cand;
  }
  return best;
}

/** Point located `alongM` metres from the start of the route. */
export function pointAtDistance(route: RouteIndex | LatLng[], alongM: number): { point: LatLng; segIdx: number } {
  const idx = Array.isArray(route) ? buildRouteIndex(route) : route;
  const { coords, cumAlongM } = idx;
  if (coords.length < 2 || alongM <= 0) return { point: coords[0], segIdx: 0 };
  if (alongM >= idx.totalM) return { point: coords[coords.length - 1], segIdx: coords.length - 2 };
  let lo = 0, hi = coords.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumAlongM[mid + 1] < alongM) lo = mid + 1; else hi = mid;
  }
  const segLen = cumAlongM[lo + 1] - cumAlongM[lo];
  const t = segLen > 0 ? (alongM - cumAlongM[lo]) / segLen : 0;
  const a = coords[lo], b = coords[lo + 1];
  return { point: { latitude: a.latitude + t * (b.latitude - a.latitude), longitude: a.longitude + t * (b.longitude - a.longitude) }, segIdx: lo };
}

/** Splits the route at `alongM` into the walked part and the remaining part (both include the split point). */
export function splitRouteAtDistance(coords: LatLng[], alongM: number): { passed: LatLng[]; upcoming: LatLng[] } {
  if (coords.length < 2) return { passed: [], upcoming: coords };
  const { point, segIdx } = pointAtDistance(coords, alongM);
  return {
    passed: [...coords.slice(0, segIdx + 1), point],
    upcoming: [point, ...coords.slice(segIdx + 1)],
  };
}

/**
 * Along-route distance of each step's maneuver location, computed forward-only so that on loops /
 * out-and-back routes each step maps to its own pass, not an earlier/later overlapping one.
 * Steps without a location inherit the previous value. Result is non-decreasing.
 */
export function computeStepAlongs(route: RouteIndex | LatLng[], steps: RouteStep[]): number[] {
  const idx = Array.isArray(route) ? buildRouteIndex(route) : route;
  const out: number[] = [];
  let from = 0;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (i === 0 && s.maneuverType === 'depart') { out.push(0); continue; }
    if (s.maneuverType === 'arrive' && i === steps.length - 1) { out.push(idx.totalM); from = idx.totalM; continue; }
    if (!s.location) { out.push(from); continue; }
    const pr = projectOntoRoute(s.location, idx, { fromAlongM: from, mode: 'first', firstTolM: 25 });
    const a = pr ? Math.max(from, pr.alongM) : from;
    out.push(a);
    from = a;
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Live-navigation progress tracker (pure state machine — feed it every GPS fix)
// ─────────────────────────────────────────────────────────────────────────────

export interface NavConfig {
  /** Base off-route distance (m) before GPS accuracy is added. */
  offRouteBaseM: number;
  /** Max GPS accuracy (m) added to the base threshold. */
  maxAccuracyAllowanceM: number;
  /** Return-to-route threshold = enter threshold * this (hysteresis). */
  rejoinFactor: number;
  /** Consecutive bad fixes required to declare off-route. */
  offRouteFixes: number;
  /** Consecutive good fixes required to clear off-route. */
  onRouteFixes: number;
  /** Fixes worse than this accuracy (m) are ignored for off-route / arrival decisions. */
  ignoreAccuracyAboveM: number;
  /** How far behind current progress (m) a fix may still snap (absorbs GPS jitter). */
  backToleranceM: number;
  /** Forward search window (m) for normal progress; widened with elapsed time. */
  aheadWindowM: number;
  /** A maneuver counts as passed once progress is this far (m) beyond it. */
  stepPassedM: number;
  /** Arrival radius (m) before accuracy allowance. */
  arriveRadiusM: number;
  /** Minimum time between automatic reroute requests (ms). */
  rerouteMinIntervalMs: number;
  /** Extra backoff after a failed reroute (ms). */
  rerouteFailBackoffMs: number;
}

export function navConfigFor(activity: 'walk' | 'run' | 'cycle'): NavConfig {
  const cycle = activity === 'cycle';
  return {
    offRouteBaseM: cycle ? 40 : 30,
    maxAccuracyAllowanceM: 30,
    rejoinFactor: 0.6,
    offRouteFixes: cycle ? 3 : 4,
    onRouteFixes: 2,
    ignoreAccuracyAboveM: 60,
    backToleranceM: 25,
    aheadWindowM: cycle ? 300 : 150,
    stepPassedM: cycle ? 12 : 8,
    arriveRadiusM: cycle ? 30 : 20,
    rerouteMinIntervalMs: 15_000,
    rerouteFailBackoffMs: 30_000,
  };
}

export interface NavState {
  routeKey: LatLng[] | null;   // identity of the route the state belongs to
  stepAlongs: number[];
  alongM: number;              // forward-only progress along the route
  distFromRouteM: number;      // last perpendicular distance
  snapped: LatLng | null;
  offRoute: boolean;
  badFixes: number;
  goodFixes: number;
  pendingJumpAlongM: number | null; // shortcut onto a later part of the route, awaiting confirmation
  stepIdx: number;             // index of the next maneuver to execute
  arrived: boolean;
  lastFixAt: number;
  rerouteInFlight: boolean;
  nextRerouteAllowedAt: number;
}

export function createNavState(): NavState {
  return {
    routeKey: null, stepAlongs: [], alongM: 0, distFromRouteM: 0, snapped: null,
    offRoute: false, badFixes: 0, goodFixes: 0, pendingJumpAlongM: null,
    stepIdx: 0, arrived: false, lastFixAt: 0, rerouteInFlight: false, nextRerouteAllowedAt: 0,
  };
}

export interface GpsFix { latitude: number; longitude: number; accuracy?: number | null; timestamp?: number }

export interface NavUpdate {
  state: NavState;
  alongM: number;
  remainingM: number;
  distFromRouteM: number;
  snapped: LatLng | null;
  offRoute: boolean;
  /** Became off-route on this fix. */
  wentOffRoute: boolean;
  /** Back on route on this fix (after having been off). */
  backOnRoute: boolean;
  stepIdx: number;
  /** True when stepIdx increased on this fix — announce steps[stepIdx]. */
  stepAdvanced: boolean;
  /** Metres along the route to the next maneuver (never negative). */
  distToNextManeuverM: number;
  arrived: boolean;
  /** Became arrived on this fix. */
  justArrived: boolean;
  /** Caller should request a reroute now (then call markRerouteStarted). */
  shouldReroute: boolean;
}

/**
 * Consume one GPS fix. Pure: returns a new state object.
 * - perpendicular distance to segments
 * - forward-only progress (window [progress - backTol, progress + ahead]) so overlapping loop
 *   segments never snap you back; shortcuts onto a later part need 2 confirming fixes
 * - accuracy-aware threshold + hysteresis + N consecutive fixes for off-route
 */
export function updateNavProgress(prev: NavState, route: { coordinates: LatLng[]; steps?: RouteStep[] }, fix: GpsFix, cfg: NavConfig): NavUpdate {
  const coords = route.coordinates;
  let s: NavState = prev.routeKey === coords ? { ...prev } : { ...createNavState(), nextRerouteAllowedAt: prev.nextRerouteAllowedAt, routeKey: coords };
  const idx = buildRouteIndex(coords);
  if (s.stepAlongs.length !== (route.steps?.length ?? 0) || prev.routeKey !== coords) {
    s.stepAlongs = computeStepAlongs(idx, route.steps ?? []);
  }
  const now = fix.timestamp ?? Date.now();
  const acc = typeof fix.accuracy === 'number' && isFinite(fix.accuracy) ? Math.max(0, fix.accuracy) : 15;
  const reliable = acc <= cfg.ignoreAccuracyAboveM;
  const dtS = s.lastFixAt ? Math.min(60, Math.max(1, (now - s.lastFixAt) / 1000)) : 1;
  s.lastFixAt = now;

  const enterM = cfg.offRouteBaseM + Math.min(acc, cfg.maxAccuracyAllowanceM);
  const exitM = enterM * cfg.rejoinFactor;
  const p = { latitude: fix.latitude, longitude: fix.longitude };

  // 1) Windowed forward projection. Window widens with time since the last fix (~8 m/s max).
  const ahead = cfg.aheadWindowM + dtS * 8;
  const local = projectOntoRoute(p, idx, { fromAlongM: s.alongM - cfg.backToleranceM, toAlongM: s.alongM + ahead });
  let best = local;

  // 2) If not near the local window, look further ahead (shortcut / skipped part). Never behind.
  if (!local || local.distM > exitM) {
    const fwd = projectOntoRoute(p, idx, { fromAlongM: s.alongM + ahead, mode: 'first', firstTolM: exitM });
    if (fwd && fwd.distM <= exitM && reliable) {
      if (s.pendingJumpAlongM !== null && fwd.alongM >= s.pendingJumpAlongM - cfg.backToleranceM) {
        best = fwd; // confirmed by 2 consecutive fixes
        s.pendingJumpAlongM = null;
      } else {
        s.pendingJumpAlongM = fwd.alongM;
      }
    } else {
      s.pendingJumpAlongM = null;
    }
  } else {
    s.pendingJumpAlongM = null;
  }

  const distM = best ? best.distM : Infinity;
  s.distFromRouteM = distM;

  // 3) Off-route hysteresis.
  const wasOff = s.offRoute;
  if (reliable) {
    if (distM > enterM) { s.badFixes += 1; s.goodFixes = 0; }
    else if (distM <= exitM) { s.goodFixes += 1; s.badFixes = 0; }
    else { s.goodFixes = 0; s.badFixes = 0; } // dead band between exit and enter: hold state
    if (!s.offRoute && s.badFixes >= cfg.offRouteFixes) s.offRoute = true;
    else if (s.offRoute && s.goodFixes >= cfg.onRouteFixes) s.offRoute = false;
  }

  // 4) Forward-only progress: only advance while close to the line.
  if (best && (distM <= enterM || (!s.offRoute && distM <= enterM * 1.5))) {
    if (best.alongM > s.alongM) s.alongM = best.alongM;
    s.snapped = best.snapped;
  } else {
    s.snapped = null;
  }

  // 5) Next maneuver (monotonic).
  const steps = route.steps ?? [];
  let stepIdx = s.stepIdx;
  while (stepIdx < steps.length - 1 && s.stepAlongs[stepIdx] + cfg.stepPassedM <= s.alongM) stepIdx++;
  const stepAdvanced = stepIdx > prev.stepIdx && prev.routeKey === coords;
  s.stepIdx = stepIdx;
  const distToNextManeuverM = steps.length ? Math.max(0, (s.stepAlongs[stepIdx] ?? idx.totalM) - s.alongM) : Math.max(0, idx.totalM - s.alongM);

  // 6) Arrival (sticky). Requires real progress so a loop doesn't "arrive" at its start.
  const remainingM = Math.max(0, idx.totalM - s.alongM);
  const arriveR = cfg.arriveRadiusM + Math.min(acc, 25);
  const end = coords[coords.length - 1];
  const straightToEnd = end ? haversineDistanceMeters(p.latitude, p.longitude, end.latitude, end.longitude) : Infinity;
  let justArrived = false;
  if (!s.arrived && reliable && coords.length >= 2) {
    const nearEndByProgress = remainingM <= arriveR && distM <= enterM;
    const nearEndDirect = straightToEnd <= arriveR && s.alongM >= idx.totalM * 0.6;
    if (nearEndByProgress || nearEndDirect) {
      s.arrived = true;
      justArrived = true;
      s.alongM = idx.totalM;
      s.stepIdx = Math.max(0, steps.length - 1);
    }
  }

  // 7) Reroute gate: rate-limited, single in-flight request, never after arrival.
  const shouldReroute = s.offRoute && !s.arrived && !s.rerouteInFlight && now >= s.nextRerouteAllowedAt;

  return {
    state: s,
    alongM: s.alongM,
    remainingM: Math.max(0, idx.totalM - s.alongM),
    distFromRouteM: distM,
    snapped: s.snapped,
    offRoute: s.offRoute,
    wentOffRoute: s.offRoute && !wasOff,
    backOnRoute: !s.offRoute && wasOff,
    stepIdx: s.stepIdx,
    stepAdvanced: stepAdvanced || (justArrived && s.stepIdx > prev.stepIdx),
    distToNextManeuverM: s.arrived ? 0 : distToNextManeuverM,
    arrived: s.arrived,
    justArrived,
    shouldReroute,
  };
}

export function markRerouteStarted(s: NavState, now = Date.now(), cfg?: NavConfig): NavState {
  return { ...s, rerouteInFlight: true, nextRerouteAllowedAt: now + (cfg?.rerouteMinIntervalMs ?? 15_000) };
}

export function markRerouteFinished(s: NavState, ok: boolean, now = Date.now(), cfg?: NavConfig): NavState {
  return {
    ...s,
    rerouteInFlight: false,
    nextRerouteAllowedAt: ok ? s.nextRerouteAllowedAt : now + (cfg?.rerouteFailBackoffMs ?? 30_000),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Rejoin-point selection
// ─────────────────────────────────────────────────────────────────────────────

export interface RejoinChoice { alongM: number; point: LatLng; segIdx: number }

/**
 * Picks where to rejoin the planned route: the nearest point AHEAD of current progress
 * (within `searchAheadM`), then nudged `leadM` further along so the connector does not end with a
 * U-turn. Never behind `progressAlongM`.
 */
export function chooseRejoinPoint(
  user: LatLng,
  coords: LatLng[],
  progressAlongM: number,
  opts: { searchAheadM?: number; leadM?: number; skipPenalty?: number } = {}
): RejoinChoice {
  const idx = buildRouteIndex(coords);
  const from = Math.min(Math.max(0, progressAlongM), idx.totalM);
  const searchAhead = opts.searchAheadM ?? 1500;
  const lead = opts.leadM ?? 40;
  const skipPenalty = opts.skipPenalty ?? 0.25; // metres of extra walking ≈ 4 m of skipped route
  // cost = distance to reach the point + penalty for route skipped. Stops a short loop from being
  // "rejoined" at its finish when the walker strays near the start.
  let bestAlong = from, bestCost = Infinity;
  const to = Math.min(idx.totalM, from + searchAhead);
  for (let i = 0; i < coords.length - 1; i++) {
    const s0 = idx.cumAlongM[i], s1 = idx.cumAlongM[i + 1];
    if (s1 < from) continue;
    if (s0 > to) break;
    const pr = projectOntoRoute(user, idx, { fromAlongM: Math.max(s0, from), toAlongM: Math.min(s1, to) });
    if (!pr) continue;
    const cost = pr.distM + skipPenalty * (pr.alongM - from);
    if (cost < bestCost) { bestCost = cost; bestAlong = pr.alongM; }
  }
  const along = Math.min(idx.totalM, bestAlong + lead);
  const { point, segIdx } = pointAtDistance(idx, along);
  return { alongM: along, point, segIdx };
}

/** Straight-line connector used when the routing service is unavailable / slow. */
export function buildStraightConnector(user: LatLng, target: LatLng): { coords: LatLng[]; step: RouteStep } {
  const d = haversineDistanceMeters(user.latitude, user.longitude, target.latitude, target.longitude);
  return {
    coords: [user, target],
    step: {
      instruction: `Head back to your route (${Math.round(d)} m)`,
      distanceMeters: d,
      maneuverType: 'depart',
      location: user,
    },
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number, signal?: AbortSignal): Promise<any | null> {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal?.addEventListener?.('abort', onAbort);
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
}

export interface ReturnToPathOptions {
  /** Forward-only progress (m along existingRoute.coordinates) from updateNavProgress. Preferred over currentStepIdx. */
  progressAlongM?: number;
  /** OSRM timeout. Default 8000 ms. */
  timeoutMs?: number;
  /** Abort (e.g. user ended navigation). */
  signal?: AbortSignal;
  /** Fall back to a straight-line connector when OSRM fails. Default true. */
  straightLineFallback?: boolean;
  /** Recompute bike lane overlay for cycling (extra network call). Default true. */
  refreshBikeLanes?: boolean;
}

/**
 * Recalculates an off-route deviation by guiding the user BACK ONTO the planned path
 * at a forward re-entry point, preserving the remaining circuit/route so the user
 * finishes their intended route rather than discarding it for a short-cut.
 *
 * Never rejoins behind current progress. Times out and falls back to a straight-line connector.
 * Returns null only if the route is unusable or the request was aborted.
 */
export async function recalculateReturnToPathRoute(
  userLat: number,
  userLng: number,
  existingRoute: RealRouteResult,
  currentStepIdx: number,
  activityType: 'walk' | 'run' | 'cycle' = 'cycle',
  _options: RouteOptions = DEFAULT_ROUTE_OPTIONS,
  rtOpts: ReturnToPathOptions = {}
): Promise<RealRouteResult | null> {
  const originalCoords = existingRoute.coordinates;
  if (!originalCoords || originalCoords.length < 2) return null;
  const idx = buildRouteIndex(originalCoords);
  const steps = existingRoute.steps ?? [];
  const stepAlongs = computeStepAlongs(idx, steps);
  const user = { latitude: userLat, longitude: userLng };

  // 1. Progress: prefer the tracker's forward-only value; otherwise derive from the step index
  //    (the along-distance of the last maneuver already executed).
  const progress =
    typeof rtOpts.progressAlongM === 'number'
      ? rtOpts.progressAlongM
      : stepAlongs[Math.max(0, Math.min(stepAlongs.length - 1, currentStepIdx - 1))] ?? 0;

  const rejoin = chooseRejoinPoint(user, originalCoords, progress, { leadM: activityType === 'cycle' ? 60 : 40 });
  const remainingPlanned = [rejoin.point, ...originalCoords.slice(rejoin.segIdx + 1)];

  // 2. Connector leg via OSRM (with timeout), else straight line.
  const profile = activityType === 'cycle' ? 'bicycle' : 'foot';
  const url = `https://router.project-osrm.org/route/v1/${profile}/${userLng},${userLat};${rejoin.point.longitude},${rejoin.point.latitude}?overview=full&geometries=geojson&steps=true`;
  const json = await fetchJsonWithTimeout(url, rtOpts.timeoutMs ?? 8000, rtOpts.signal);
  if (rtOpts.signal?.aborted) return null;

  let connectorCoords: LatLng[] = [];
  const connectorSteps: RouteStep[] = [];
  let rerouteKind: 'osrm' | 'straight' = 'osrm';

  const osrmRoute = json && json.code === 'Ok' && json.routes?.length ? json.routes[0] : null;
  const osrmCoords: LatLng[] = (osrmRoute?.geometry?.coordinates || []).map(([lng, lat]: [number, number]) => ({ latitude: lat, longitude: lng }));
  // Reject absurd connectors (OSRM snapped somewhere far, or > 4x straight-line distance).
  const straightM = haversineDistanceMeters(userLat, userLng, rejoin.point.latitude, rejoin.point.longitude);
  const usable = osrmRoute && osrmCoords.length >= 2 && (osrmRoute.distance ?? 0) <= Math.max(300, straightM * 4);

  if (usable) {
    connectorCoords = osrmCoords;
    for (const leg of osrmRoute.legs || []) {
      for (const step of leg.steps || []) {
        const m = step.maneuver || {};
        const type: string = m.type || 'continue';
        if (type === 'arrive') continue; // replaced by a "rejoin" step below
        const modifier: string | undefined = m.modifier;
        const street: string = step.name || '';
        const [sLng, sLat] = m.location || [NaN, NaN];
        let instruction: string;
        if (type === 'depart') instruction = street ? `Head towards your route via ${street}` : 'Head towards your route';
        else if (type === 'turn' || type === 'end of road' || type === 'fork') {
          const dir = modifier ? modifier.replace('slight ', 'slightly ') : '';
          instruction = street ? `Turn ${dir} onto ${street}`.replace(/\s+/g, ' ') : `Turn ${dir}`.trim();
        } else instruction = street ? `Continue on ${street}` : 'Continue towards your route';
        connectorSteps.push({
          instruction,
          distanceMeters: step.distance || 0,
          maneuverType: type,
          modifier,
          streetName: street || undefined,
          location: Number.isFinite(sLat) && Number.isFinite(sLng) ? { latitude: sLat, longitude: sLng } : undefined,
        });
      }
    }
  } else {
    if (rtOpts.straightLineFallback === false) return null;
    const sc = buildStraightConnector(user, rejoin.point);
    connectorCoords = sc.coords;
    connectorSteps.push(sc.step);
    rerouteKind = 'straight';
  }

  // Rejoin maneuver at the junction.
  connectorSteps.push({
    instruction: 'Rejoin your planned route and continue',
    distanceMeters: 0,
    maneuverType: 'continue',
    modifier: 'straight',
    location: rejoin.point,
  });

  // 3. Splice: connector + remaining planned path (connector already ends at rejoin.point).
  const splicedCoords = [...connectorCoords, ...remainingPlanned.slice(1)];

  // Remaining original steps strictly ahead of the rejoin point (by along-distance, not by radius).
  const remainingSteps = steps.filter((_, i) => i > 0 && stepAlongs[i] > rejoin.alongM + 1);
  if (remainingSteps.length === 0 || remainingSteps[remainingSteps.length - 1].maneuverType !== 'arrive') {
    const last = steps[steps.length - 1];
    if (last && last.maneuverType === 'arrive') remainingSteps.push(last);
  }
  const splicedSteps = [...connectorSteps, ...remainingSteps];

  const connectorM = buildRouteIndex(connectorCoords).totalM;
  const distanceKm = parseFloat(((connectorM + (idx.totalM - rejoin.alongM)) / 1000).toFixed(2));

  let bikeLaneSegments = existingRoute.bikeLaneSegments;
  if (activityType === 'cycle' && rtOpts.refreshBikeLanes !== false) {
    try {
      const bikeGeoms = await findNearbyBikeLaneGeometries(userLat, userLng, 3000);
      const segs = extractRouteBikeLaneSegments(splicedCoords, splicedSteps, bikeGeoms);
      if (segs.length > 0) bikeLaneSegments = segs;
    } catch (_) {}
  }

  return {
    ...existingRoute,
    distanceKm,
    coordinates: splicedCoords,
    steps: splicedSteps,
    bikeLaneSegments,
    rerouteKind,
  };
}

/**
 * Calculates a real walking/running/cycling route passing through an ordered series of waypoints/stops.
 */
export async function fetchMultiStopRoute(
  waypoints: Array<{ latitude: number; longitude: number; name?: string }>,
  activityType: 'walk' | 'run' | 'cycle' = 'walk',
  options: RouteOptions = DEFAULT_ROUTE_OPTIONS
): Promise<RealRouteResult | null> {
  if (!waypoints || waypoints.length < 2) return null;

  const profile = activityType === 'cycle' ? 'bicycle' : 'foot';
  const coordsParam = waypoints
    .map((wp) => `${wp.longitude.toFixed(5)},${wp.latitude.toFixed(5)}`)
    .join(';');

  const url = `https://router.project-osrm.org/route/v1/${profile}/${coordsParam}?overview=full&geometries=geojson&steps=true`;

  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();

    if (json.code !== 'Ok' || !json.routes || json.routes.length === 0) {
      return null;
    }

    const primaryRoute = json.routes[0];
    const geoCoords: [number, number][] = primaryRoute.geometry?.coordinates || [];

    const coordinates = geoCoords.map(([lng, lat]) => ({
      latitude: lat,
      longitude: lng,
    }));

    const distanceMeters = primaryRoute.distance || 0;
    const distanceKm = parseFloat((distanceMeters / 1000).toFixed(2));
    const durationMins = calculateEstimatedMinutes(distanceKm, activityType);
    const elevationGain = await calculateRealElevationGain(coordinates);

    const steps: RouteStep[] = [];
    for (const leg of primaryRoute.legs || []) {
      for (const step of leg.steps || []) {
        const maneuver = step.maneuver || {};
        const type: string = maneuver.type || 'continue';
        const modifier: string | undefined = maneuver.modifier;
        const street: string = step.name || '';
        const dist: number = step.distance || 0;
        const [sLng, sLat] = maneuver.location || [0, 0];

        let instruction = '';
        if (type === 'depart') {
          instruction = street ? `Head onto ${street}` : 'Start your route';
        } else if (type === 'arrive') {
          instruction = 'Arrive at destination or waypoint';
        } else if (type === 'turn') {
          const dir = modifier ? modifier.replace('slight ', 'slightly ') : '';
          instruction = street ? `Turn ${dir} onto ${street}` : `Turn ${dir}`;
        } else if (type === 'new name') {
          instruction = street ? `Continue onto ${street}` : 'Continue straight';
        } else if (type === 'continue') {
          instruction = street ? `Continue on ${street}` : 'Continue straight';
        } else if (type === 'roundabout' || type === 'rotary') {
          const exit = maneuver.exit ? ` — take exit ${maneuver.exit}` : '';
          instruction = `Enter the roundabout${exit}`;
        } else if (type === 'fork') {
          const dir = modifier === 'left' ? 'left' : 'right';
          instruction = street ? `Keep ${dir} onto ${street}` : `Keep ${dir} at the fork`;
        } else {
          instruction = street ? `Head onto ${street}` : 'Continue';
        }

        steps.push({
          instruction,
          distanceMeters: dist,
          maneuverType: type,
          modifier,
          streetName: street || undefined,
          location: sLat !== 0 ? { latitude: sLat, longitude: sLng } : undefined,
        });
      }
    }

    const pois = await fetchPoisAlongRoute(coordinates, distanceKm, options);
    const firstName = waypoints[0]?.name || 'Start';
    const lastName = waypoints[waypoints.length - 1]?.name || 'Destination';

    return {
      id: `real_multi_route_${Date.now()}`,
      name: `${firstName} to ${lastName} (${waypoints.length - 2} stop${waypoints.length - 2 === 1 ? '' : 's'})`,
      destinationName: lastName,
      distanceKm,
      durationMins: durationMins || calculateEstimatedMinutes(distanceKm, activityType),
      elevationGainMeters: Math.round(elevationGain),
      coordinates,
      summary: `${waypoints.length} stops itinerary`,
      steps: steps.length > 0 ? steps : undefined,
      pois,
    };
  } catch (err) {
    console.warn('fetchMultiStopRoute error:', err);
    return null;
  }
}

// =====================================================================================
// Network helpers: timeouts, small caches, polite rate limiting, Overpass mirror fallback
// =====================================================================================

/** Generic app identifier. No personal data, no contact address. */
const APP_USER_AGENT = 'Footprint/1.0 (com.footprint.app; walking route planner)';

/**
 * Browsers ignore/forbid a custom User-Agent (and Firefox would add a CORS preflight for it), but they
 * send their own UA + Referer, which is what OSM services accept from web apps. React Native's fetch
 * sends a bare okhttp/CFNetwork UA, so identify the app there.
 */
const IS_BROWSER =
  typeof document !== 'undefined' &&
  typeof navigator !== 'undefined' &&
  (navigator as any).product !== 'ReactNative';

function identifyingHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return IS_BROWSER ? { ...extra } : { 'User-Agent': APP_USER_AGENT, ...extra };
}

class HttpError extends Error {
  constructor(public status: number, public retryAfterMs?: number) {
    super(`HTTP ${status}`);
  }
}

// uses the file's existing delay() and withTimeout() helpers

function parseRetryAfter(h: string | null): number | undefined {
  if (!h) return undefined;
  const secs = Number(h);
  if (Number.isFinite(secs)) return secs * 1000;
  const at = Date.parse(h);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

/** fetch + JSON parse under ONE timeout (covers a slow body too). Non-2xx and non-JSON bodies throw. */
async function fetchJson<T = any>(url: string, init: RequestInit = {}, timeoutMs = 5000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new HttpError(res.status, parseRetryAfter(res.headers.get('retry-after')));
    const text = await res.text();
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new HttpError(502); // e.g. Overpass answers 200 with an HTML error page
    }
  } finally {
    clearTimeout(timer);
  }
}

/** Tiny LRU+TTL cache that also coalesces concurrent identical loads. Failed loads are never cached. */
class TtlCache<V> {
  private map = new Map<string, { v: V; exp: number }>();
  private inflight = new Map<string, Promise<V>>();
  constructor(private max: number, private ttlMs: number) {}

  get(key: string): V | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (e.exp < Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key); // refresh LRU position
    this.map.set(key, e);
    return e.v;
  }

  set(key: string, v: V, ttlMs = this.ttlMs) {
    this.map.delete(key);
    this.map.set(key, { v, exp: Date.now() + ttlMs });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }

  /** ttlFor lets callers keep empty results for a shorter time. */
  getOrLoad(key: string, load: () => Promise<V>, ttlFor?: (v: V) => number | undefined): Promise<V> {
    const hit = this.get(key);
    if (hit !== undefined) return Promise.resolve(hit);
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const p = load()
      .then((v) => {
        this.set(key, v, ttlFor?.(v) ?? this.ttlMs);
        return v;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }
}

// ---- Nominatim: max 1 request/second across the whole app (OSMF usage policy) ----
let nominatimLastAt = 0;
let nominatimBlockedUntil = 0;
const NOMINATIM_CACHE = new TtlCache<any>(40, 30 * 60_000);

async function nominatimJson(url: string, isStale?: () => boolean, timeoutMs = 6000): Promise<any> {
  // Wait for a free 1.1 s slot; a superseded search gives up instead of holding a slot in the queue.
  for (;;) {
    if (isStale?.()) throw new Error('superseded');
    const wait = Math.max(nominatimLastAt + 1100, nominatimBlockedUntil) - Date.now();
    if (wait <= 0) break;
    await delay(wait);
  }
  nominatimLastAt = Date.now();
  try {
    return await fetchJson(url, { headers: identifyingHeaders({ 'Accept-Language': 'en' }) }, timeoutMs);
  } catch (e) {
    if (e instanceof HttpError && (e.status === 429 || e.status === 403)) {
      nominatimBlockedUntil = Date.now() + (e.retryAfterMs ?? 30000); // back off hard when told to
    }
    throw e;
  }
}

// ---- Overpass: mirror fallback, per-mirror cooldown, 2 concurrent queries, cached ----
const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter', // slow (~7 s) but often up when others are not
  'https://lz4.overpass-api.de/api/interpreter', // same operator/capacity as overpass-api.de: last
];
const overpassCooldownUntil = new Map<string, number>();
let overpassPreferred = 0; // sticky: start with the mirror that last answered
const OVERPASS_CACHE = new TtlCache<any[]>(40, 15 * 60_000);
let overpassActive = 0;
const overpassQueue: Array<() => void> = [];

async function withOverpassSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (overpassActive >= 2) await new Promise<void>((r) => overpassQueue.push(r));
  overpassActive++;
  try {
    return await fn();
  } finally {
    overpassActive--;
    overpassQueue.shift()?.();
  }
}

/** Runs an Overpass QL query (POST, so no URL-length limits and no CORS preflight) and returns `elements`. */
function overpassElements(query: string, perMirrorTimeoutMs = 5000, budgetMs = 10000): Promise<any[]> {
  return OVERPASS_CACHE.getOrLoad(
    query,
    () =>
      withOverpassSlot(async () => {
        const deadline = Date.now() + budgetMs;
        const now = Date.now();
        const order = OVERPASS_MIRRORS.map((_, i) => (overpassPreferred + i) % OVERPASS_MIRRORS.length);
        const ready = order.filter((i) => (overpassCooldownUntil.get(OVERPASS_MIRRORS[i]) ?? 0) <= now);
        // Every mirror failed recently: fail fast so callers reach their fallback without waiting.
        let lastErr: unknown = new Error('All Overpass mirrors are cooling down');
        for (const i of ready) {
          const remaining = deadline - Date.now();
          if (remaining < 1000) break;
          const url = OVERPASS_MIRRORS[i];
          try {
            const data = await fetchJson<any>(
              url,
              {
                method: 'POST',
                headers: identifyingHeaders({ 'Content-Type': 'application/x-www-form-urlencoded' }),
                body: `data=${encodeURIComponent(query)}`,
              },
              Math.min(perMirrorTimeoutMs, remaining)
            );
            // Overpass reports bans/overload/runtime errors with HTTP 200 + {error}/{remark}.
            if (!Array.isArray(data?.elements)) throw new Error(String(data?.error || 'bad Overpass response'));
            if (data.elements.length === 0 && /runtime error|timed out|out of memory/i.test(String(data.remark || ''))) {
              throw new Error(String(data.remark));
            }
            overpassPreferred = i;
            return data.elements as any[];
          } catch (e) {
            lastErr = e;
            const coolMs = e instanceof HttpError && e.status === 429 ? e.retryAfterMs ?? 30000 : 60000;
            overpassCooldownUntil.set(url, Date.now() + Math.min(coolMs, 5 * 60_000));
          }
        }
        throw lastErr;
      }),
    (els) => (els.length ? undefined : 3 * 60_000)
  );
}

function sortByDistanceNamedFirst<T extends { latitude: number; longitude: number; name?: string; _named?: boolean }>(
  items: T[],
  lat: number,
  lng: number
): T[] {
  return items
    .map((it) => ({ it, d: haversineDistanceMeters(lat, lng, it.latitude, it.longitude) }))
    .sort((a, b) => Number(!!b.it._named) - Number(!!a.it._named) || a.d - b.d)
    .map((x) => x.it);
}

/** Overpass element list -> de-duplicated points (by OSM id and by name), nearest named first. */
function overpassToPoints(
  elements: any[],
  lat: number,
  lng: number,
  limit: number,
  fallbackName: string
): Array<{ latitude: number; longitude: number; name?: string }> {
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const pts: Array<{ latitude: number; longitude: number; name?: string; _named?: boolean }> = [];
  for (const el of elements) {
    const pLat = el.center?.lat ?? el.lat;
    const pLng = el.center?.lon ?? el.lon;
    if (typeof pLat !== 'number' || typeof pLng !== 'number') continue;
    const id = `${el.type}${el.id}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const name: string | undefined = el.tags?.name;
    pts.push({ latitude: pLat, longitude: pLng, name: name || fallbackName, _named: !!name });
  }
  const out: Array<{ latitude: number; longitude: number; name?: string }> = [];
  for (const p of sortByDistanceNamedFirst(pts, lat, lng)) {
    if (p._named) {
      const k = p.name!.toLowerCase();
      if (seenNames.has(k)) continue; // a park split into several ways, a cycleway in many segments
      seenNames.add(k);
    }
    out.push({ latitude: p.latitude, longitude: p.longitude, name: p.name });
    if (out.length >= limit) break;
  }
  return out;
}

// =====================================================================================
// Elevation
// =====================================================================================

const ELEVATION_CACHE = new TtlCache<number>(30, 30 * 60_000);

/** Evenly spaced points along the polyline by distance (not by vertex index), endpoints included. */
function sampleAlongRoute(
  coords: Array<{ latitude: number; longitude: number }>,
  maxPoints: number,
  minSpacingM: number
): Array<{ latitude: number; longitude: number }> {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(cum[i - 1] + haversineDistanceMeters(coords[i - 1].latitude, coords[i - 1].longitude, coords[i].latitude, coords[i].longitude));
  }
  const total = cum[cum.length - 1];
  if (total <= 0) return [coords[0]];
  const spacing = Math.max(minSpacingM, total / (maxPoints - 1));
  const out: Array<{ latitude: number; longitude: number }> = [];
  let seg = 0;
  for (let d = 0; d < total; d += spacing) {
    while (seg < cum.length - 2 && cum[seg + 1] < d) seg++;
    const segLen = cum[seg + 1] - cum[seg] || 1;
    const t = Math.min(1, Math.max(0, (d - cum[seg]) / segLen));
    const a = coords[seg];
    const b = coords[seg + 1];
    out.push({ latitude: a.latitude + (b.latitude - a.latitude) * t, longitude: a.longitude + (b.longitude - a.longitude) * t });
  }
  out.push(coords[coords.length - 1]);
  return out.slice(0, maxPoints);
}

/**
 * Open-Meteo's Copernicus DEM is a surface model: single samples can land on a building or a bridge.
 * A 3-point median drops those one-sample spikes before climbs are summed.
 */
function median3(h: number[]): number[] {
  return h.map((_, i) => [h[Math.max(0, i - 1)], h[i], h[Math.min(h.length - 1, i + 1)]].sort((a, b) => a - b)[1]);
}

/** Sum climbs, ignoring wiggles smaller than `threshold` metres (DEM noise). */
function climbWithHysteresis(heights: number[], threshold: number): number {
  let gain = 0;
  let ref = heights[0];
  for (let i = 1; i < heights.length; i++) {
    const h = heights[i];
    if (h > ref + threshold) {
      gain += h - ref;
      ref = h;
    } else if (h < ref) {
      ref = h;
    }
  }
  return gain;
}

/**
 * Query real Open-Meteo elevation data (Copernicus 90 m DEM) at points spaced evenly by distance along
 * the route (>= 90 m apart, at most 100 points = one request) and compute total uphill gain in meters.
 */
export async function calculateRealElevationGain(
  coordinates: Array<{ latitude: number; longitude: number }>
): Promise<number> {
  if (!coordinates || coordinates.length < 2) return 0;
  try {
    const samples = sampleAlongRoute(coordinates, 100, 90);
    if (samples.length < 2) return 0;
    const latsStr = samples.map((p) => p.latitude.toFixed(5)).join(',');
    const lngsStr = samples.map((p) => p.longitude.toFixed(5)).join(',');
    return await ELEVATION_CACHE.getOrLoad(`${latsStr}|${lngsStr}`, async () => {
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${latsStr}&longitude=${lngsStr}`;
      let data: any;
      try {
        data = await fetchJson(url, {}, 5000);
      } catch (e) {
        if (!(e instanceof HttpError && e.status === 429)) throw e;
        await delay(Math.min(e.retryAfterMs ?? 1500, 3000)); // one polite retry
        data = await fetchJson(url, {}, 5000);
      }
      const heights: number[] = (data?.elevation || []).filter((h: unknown) => typeof h === 'number' && Number.isFinite(h));
      if (heights.length < 2) throw new Error('no elevation data');
      return Math.round(climbWithHysteresis(median3(heights), 3));
    });
  } catch (_) {
    return 0;
  }
}

// =====================================================================================
// Parks, bikeways, bike-lane geometry (Overpass)
// =====================================================================================

/**
 * Finds nearby parks, recreation grounds, or reserves using Overpass API (mirror fallback),
 * then Nominatim. Returns up to `limit` points, nearest named places first.
 */
export async function findNearbyParks(
  lat: number,
  lng: number,
  radiusMeters = 1500,
  limit = 2
): Promise<Array<{ latitude: number; longitude: number; name?: string }>> {
  const r = Math.round(radiusMeters);
  const at = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  try {
    const q = `[out:json][timeout:8];(
      way["leisure"~"^(park|nature_reserve)$"](around:${r},${at});
      relation["leisure"~"^(park|nature_reserve)$"](around:${r},${at});
      way["landuse"="recreation_ground"](around:${r},${at});
    );out tags center 80;`;
    const elements = await overpassElements(q, 4000, 5000);
    const results = overpassToPoints(elements, lat, lng, limit, 'Local Park & Green Space');
    if (results.length > 0) return results;
  } catch {}

  // Fallback: Nominatim (rate limited to 1 req/s, cached by the Overpass-independent key below)
  try {
    const dLat = (radiusMeters / 111000) * 1.2;
    const dLng = dLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const url =
      `https://nominatim.openstreetmap.org/search?format=jsonv2&q=park&limit=15` +
      `&bounded=1&viewbox=${(lng - dLng).toFixed(4)},${(lat + dLat).toFixed(4)},${(lng + dLng).toFixed(4)},${(lat - dLat).toFixed(4)}`;
    const nomData = await NOMINATIM_CACHE.getOrLoad(url, () => nominatimJson(url));
    const pts = (Array.isArray(nomData) ? nomData : [])
      .filter((item: any) => {
        const cls = item.category ?? item.class;
        return (
          (cls === 'leisure' && /^(park|garden|nature_reserve|common|recreation_ground|playground)$/.test(item.type)) ||
          (cls === 'landuse' && /^(recreation_ground|village_green)$/.test(item.type)) ||
          (cls === 'boundary' && /^(national_park|protected_area)$/.test(item.type))
        );
      })
      .map((item: any) => ({
        latitude: parseFloat(item.lat),
        longitude: parseFloat(item.lon),
        name: item.name || (item.display_name || '').split(',')[0] || 'Local Park',
        _named: true,
      }))
      .filter((p: any) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
    return sortByDistanceNamedFirst(pts, lat, lng)
      .slice(0, limit)
      .map(({ latitude, longitude, name }) => ({ latitude, longitude, name }));
  } catch {}

  return [];
}

const CYCLE_LANE_VALUES = '^(lane|track|shared_lane|share_busway|opposite_lane|opposite_track)$';

/**
 * Finds nearby dedicated cycleways, bike trails, paths, and cycle infrastructure via Overpass API.
 */
export async function findNearbyBikeways(
  lat: number,
  lng: number,
  radiusMeters = 2000,
  limit = 4
): Promise<Array<{ latitude: number; longitude: number; name?: string }>> {
  const r = Math.round(radiusMeters);
  const at = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  try {
    // NB: a bare ["cycleway"] also matches cycleway=no / separate, so match real lane values only.
    const q = `[out:json][timeout:8];(
      way["highway"="cycleway"](around:${r},${at});
      way["bicycle"="designated"](around:${r},${at});
      way["cycleway"~"${CYCLE_LANE_VALUES}"](around:${r},${at});
      way["cycleway:both"~"${CYCLE_LANE_VALUES}"](around:${r},${at});
      way["cycleway:right"~"${CYCLE_LANE_VALUES}"](around:${r},${at});
      way["cycleway:left"~"${CYCLE_LANE_VALUES}"](around:${r},${at});
      way["highway"="path"]["bicycle"="yes"](around:${r},${at});
    );out tags center 150;`;
    const elements = await overpassElements(q, 4000, 5000);
    return overpassToPoints(elements, lat, lng, limit, 'Protected Cycleway & Bike Trail');
  } catch {}
  return [];
}

/**
 * Queries Overpass API for full bike lane & cycleway geometry around a route area.
 * Includes designated bike paths, dedicated on-road bike lanes, cycle tracks, and multi-use paths.
 */
export async function findNearbyBikeLaneGeometries(
  lat: number,
  lng: number,
  radiusMeters = 4000
): Promise<Array<Array<{ latitude: number; longitude: number }>>> {
  try {
    const radius = Math.min(radiusMeters, 6000); // bigger boxes time out on busy mirrors
    const dLat = radius / 111000;
    const dLng = dLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180)); // longitude degrees shrink with latitude
    const bbox = `${(lat - dLat).toFixed(4)},${(lng - dLng).toFixed(4)},${(lat + dLat).toFixed(4)},${(lng + dLng).toFixed(4)}`;
    // ["bicycle"="yes"] on any road just means "bikes allowed" (most roads) - not a bike lane; left out.
    const q = `[out:json][timeout:10][bbox:${bbox}];(
      way["highway"="cycleway"];
      way["bicycle"="designated"];
      way["cycleway"~"${CYCLE_LANE_VALUES}"];
      way["cycleway:both"~"${CYCLE_LANE_VALUES}"];
      way["cycleway:right"~"${CYCLE_LANE_VALUES}"];
      way["cycleway:left"~"${CYCLE_LANE_VALUES}"];
      way["highway"~"^(path|footway)$"]["bicycle"="yes"];
    );out skel geom 2000;`;
    const elements = await overpassElements(q, 10000, 14000);
    const bikeWays: Array<Array<{ latitude: number; longitude: number }>> = [];
    for (const el of elements) {
      if (Array.isArray(el.geometry) && el.geometry.length > 1) {
        bikeWays.push(el.geometry.map((pt: any) => ({ latitude: pt.lat, longitude: pt.lon })));
      }
    }
    return bikeWays;
  } catch {
    return [];
  }
}

/**
 * Backwards compatibility helper
 */
export async function findNearbyPark(
  lat: number,
  lng: number
): Promise<{ latitude: number; longitude: number; name?: string } | null> {
  const parks = await findNearbyParks(lat, lng, 1200, 1);
  return parks.length > 0 ? parks[0] : null;
}

// =====================================================================================
// POIs along a route (Wikipedia geosearch + OSM parks)
// =====================================================================================

const WIKI_GEO_CACHE = new TtlCache<any[]>(60, 30 * 60_000);
let wikiBlockedUntil = 0; // honour Wikimedia 429 Retry-After instead of hammering
const WIKI_SKIP_TITLE =
  /obama|president|politician|barack|michelle|birth|election|school district|high school|elementary|census-designated|unincorporated|community board|constituency|electoral|^list of/i;

/**
 * Discover interesting POIs and scenic spots along the route.
 * Strictly filters out portraits/politicians (like Obama) and favors rich natural, trail, and parkway vistas.
 * Calculates exact distance along the route polyline for every discovered spot.
 */
export async function fetchPoisAlongRoute(
  coordinates: Array<{ latitude: number; longitude: number }>,
  totalDistanceKm: number,
  options?: RouteOptions
): Promise<RoutePoi[]> {
  if (!coordinates || coordinates.length < 2) return [];

  const cumDists: number[] = [0];
  for (let i = 0; i < coordinates.length - 1; i++) {
    cumDists.push(
      cumDists[i] +
        haversineDistanceMeters(coordinates[i].latitude, coordinates[i].longitude, coordinates[i + 1].latitude, coordinates[i + 1].longitude)
    );
  }
  const trueTotalMeters = cumDists[cumDists.length - 1] || totalDistanceKm * 1000 || 1;

  // 5 evenly-spaced stations along the route: 15%, 35%, 55%, 75%, 90%
  const samplePoints = [0.15, 0.35, 0.55, 0.75, 0.9].map((ratio) => {
    const targetMeters = trueTotalMeters * ratio;
    let idx = 0;
    while (idx < cumDists.length - 1 && cumDists[idx + 1] < targetMeters) idx++;
    return { lat: coordinates[idx].latitude, lng: coordinates[idx].longitude };
  });

  // 1. Wikipedia geosearch for every station, 2 at a time (Wikimedia asks clients not to burst), cached.
  const stationPages: any[][] = samplePoints.map(() => []);
  let next = 0;
  const wikiDeadline = Date.now() + 5000; // callers give the whole function 8 s
  const worker = async () => {
    while (next < samplePoints.length && Date.now() < wikiDeadline && Date.now() >= wikiBlockedUntil) {
      const i = next++;
      const sp = samplePoints[i];
      const key = `${sp.lat.toFixed(3)}|${sp.lng.toFixed(3)}`; // ~100 m buckets
      try {
        stationPages[i] = await WIKI_GEO_CACHE.getOrLoad(key, async () => {
          const url =
            `https://en.wikipedia.org/w/api.php?action=query&generator=geosearch&ggscoord=${sp.lat.toFixed(5)}|${sp.lng.toFixed(5)}` +
            `&ggsradius=1400&ggslimit=5&prop=pageimages|extracts|description|coordinates&piprop=thumbnail&pithumbsize=800` +
            `&exintro=1&explaintext=1&exchars=240&format=json&origin=*`;
          const data = await fetchJson<any>(url, { headers: identifyingHeaders() }, 2500);
          const pages = data.query?.pages ? (Object.values(data.query.pages) as any[]) : [];
          // Generator results come back keyed by page id, not by distance: order them nearest-first.
          return pages
            .map((pg) => {
              const c = pg.coordinates?.[0];
              const d = c ? haversineDistanceMeters(sp.lat, sp.lng, c.lat, c.lon) : Infinity;
              return { pg, d };
            })
            .sort((a, b) => a.d - b.d)
            .map((x) => x.pg);
        });
      } catch (e) {
        if (e instanceof HttpError && e.status === 429) wikiBlockedUntil = Date.now() + (e.retryAfterMs ?? 30000);
      }
    }
  };
  await Promise.all([worker(), worker()]);

  const rawPois: RoutePoi[] = [];
  const seenTitles = new Set<string>();
  const photoJobs: Array<Promise<void>> = [];

  for (let s = 0; s < samplePoints.length && rawPois.length < 6; s++) {
    const sp = samplePoints[s];
    for (const pg of stationPages[s]) {
      const title = (pg.title || '').trim();
      const lowerTitle = title.toLowerCase();
      if (!title || WIKI_SKIP_TITLE.test(title) || seenTitles.has(lowerTitle)) continue;
      seenTitles.add(lowerTitle);

      const cat =
        /\b(park|garden|gardens)\b/.test(lowerTitle) ? 'park'
        : /\b(river|lake|creek|pond|beach|harbou?r|reservoir)\b/.test(lowerTitle) ? 'water'
        : /\b(trail|path|ridge|walk|greenway)\b/.test(lowerTitle) ? 'trail'
        : /\b(lookout|view|hill|mountain|peak)\b/.test(lowerTitle) ? 'viewpoint'
        : 'monument';

      const c = pg.coordinates?.[0];
      const rawCoord = c ? { latitude: c.lat, longitude: c.lon } : { latitude: sp.lat, longitude: sp.lng };
      const { distanceKm, snappedCoord } = calculateExactDistanceAlongPolyline(rawCoord, coordinates);
      const snippet = (pg.description || pg.extract || '').replace(/\s+/g, ' ').trim();

      let thumbUrl: string | undefined = pg.thumbnail?.source;
      if (isUnwantedPhoto(thumbUrl, title)) thumbUrl = undefined;
      const poi: RoutePoi = {
        id: `wiki_${pg.pageid || Math.random()}`,
        name: title,
        category: cat,
        imageUrl: thumbUrl || getRandomImage(cat as keyof typeof CURATED_POI_PHOTOS, rawPois.length * 13 + 5),
        distanceAlongKm: distanceKm,
        coordinate: snappedCoord,
        description: snippet,
        infoSnippet: snippet,
      };
      if (!thumbUrl) {
        const seed = rawPois.length * 13 + 5;
        photoJobs.push(
          fetchRealPlacePhoto(title, cat as keyof typeof CURATED_POI_PHOTOS, seed).then((u) => {
            if (u) poi.imageUrl = u;
          })
        );
      }
      rawPois.push(poi);
      break; // at most 1 stop per station keeps them evenly spread
    }
  }

  // 2. OSM parks near the middle of the route if Wikipedia was thin
  if (rawPois.length < 3) {
    try {
      const midPoint = coordinates[Math.floor(coordinates.length / 2)];
      const osmParks = await findNearbyParks(midPoint.latitude, midPoint.longitude, 2500, 3);
      for (const park of osmParks) {
        if (!park.name || park.name === 'Local Park & Green Space' || seenTitles.has(park.name.toLowerCase())) continue;
        seenTitles.add(park.name.toLowerCase());
        const { distanceKm, snappedCoord } = calculateExactDistanceAlongPolyline(park, coordinates);
        const seed = rawPois.length * 9 + 2;
        const poi: RoutePoi = {
          id: `osm_park_${park.latitude.toFixed(5)}_${park.longitude.toFixed(5)}`,
          name: park.name,
          category: 'park',
          imageUrl: getRandomImage('park', seed),
          distanceAlongKm: distanceKm,
          coordinate: snappedCoord,
          description: `Scenic public park and recreation greenway along your path.`,
          infoSnippet: `Scenic public park and recreation greenway along your path.`,
        };
        photoJobs.push(
          fetchRealPlacePhoto(park.name, 'park', seed).then((u) => {
            if (u) poi.imageUrl = u;
          })
        );
        rawPois.push(poi);
      }
    } catch (_) {}
  }

  // Real photos are a nice-to-have: wait at most 1.5 s for them (lookups keep warming the photo cache).
  await withTimeout(Promise.all(photoJobs).then(() => undefined), 1500, undefined);

  if (totalDistanceKm < 1.5 && rawPois.length === 0) return [];

  rawPois.sort((a, b) => (a.distanceAlongKm ?? 0) - (b.distanceAlongKm ?? 0));
  const minSeparationKm = Math.max(0.4, (trueTotalMeters / 1000) * 0.2);
  const spreadPois: RoutePoi[] = [];
  for (const p of rawPois) {
    const last = spreadPois[spreadPois.length - 1];
    if (!last || (p.distanceAlongKm ?? 0) - (last.distanceAlongKm ?? 0) >= minSeparationKm) spreadPois.push(p);
  }
  return spreadPois.slice(0, 4);
}

// =====================================================================================
// Destination search (Photon primary, Nominatim fallback)
// =====================================================================================

type PlaceCategory = NonNullable<GeocodedPlace['category']>;

/** Category from OSM tags (reliable), with a whole-word name fallback ("Golden Gate Bridge" is not a ridge). */
function categoryFromOsm(key: string | undefined, value: string | undefined, name: string): PlaceCategory {
  const k = (key || '').toLowerCase();
  const v = (value || '').toLowerCase();
  if ((k === 'leisure' && /^(park|garden|playground|recreation_ground|dog_park|common)$/.test(v)) || (k === 'landuse' && /^(recreation_ground|village_green)$/.test(v))) return 'park';
  if ((k === 'leisure' && v === 'nature_reserve') || (k === 'boundary' && /^(national_park|protected_area)$/.test(v)) || (k === 'natural' && /^(wood|scrub|heath|grassland|wetland|fell)$/.test(v)) || (k === 'landuse' && /^(forest|meadow)$/.test(v))) return 'nature';
  if (k === 'waterway' || (k === 'natural' && /^(water|beach|bay|coastline|spring|strait)$/.test(v)) || (k === 'leisure' && /^(marina|beach_resort|swimming_area)$/.test(v)) || (k === 'place' && v === 'island')) return 'water';
  if ((k === 'tourism' && v === 'viewpoint') || (k === 'natural' && /^(peak|hill|ridge|saddle|volcano|cliff)$/.test(v))) return 'viewpoint';
  if ((k === 'highway' && /^(path|footway|track|cycleway|bridleway|steps|pedestrian)$/.test(v)) || (k === 'route' && /^(hiking|foot|bicycle)$/.test(v))) return 'trail';
  if (k === 'historic' || k === 'memorial' || (k === 'tourism' && /^(attraction|museum|artwork|monument|gallery)$/.test(v)) || (k === 'man_made' && /^(tower|lighthouse|obelisk|bridge)$/.test(v))) return 'monument';
  if (k) return 'place'; // streets, shops, cafes, stations, buildings, towns
  const s = name.toLowerCase();
  if (/\b(park|gardens?|playground|recreation)\b/.test(s)) return 'park';
  if (/\b(trail|path|footway|walkway|greenway)\b/.test(s)) return 'trail';
  if (/\b(lake|river|creek|bay|beach|marina|harbou?r)\b/.test(s)) return 'water';
  if (/\b(forest|reserve|woods?|meadow)\b/.test(s)) return 'nature';
  if (/\b(viewpoint|lookout|peak|hill|mountain)\b/.test(s)) return 'viewpoint';
  return 'place';
}

interface PlaceCandidate extends GeocodedPlace {
  osmKey?: string;
  osmValue?: string;
  osmRef: string; // e.g. W427818536 - stable id for de-duplication
}

const normName = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
const STREET_WORDS = /\b(st|street|rd|road|ave|avenue|blvd|boulevard|lane|ln|way|drive|dr|place|pl|court|ct|terrace|highway|hwy)\b/i;

/**
 * Keep the geocoder's relevance order but nudge it by distance, exact-name match and walking-friendly
 * destinations; then drop duplicates (same OSM object, street split into segments, same name a few
 * hundred metres apart).
 */
function rankAndDedupe(cands: PlaceCandidate[], query: string): PlaceCandidate[] {
  const nq = normName(query);
  const queryIsStreet = STREET_WORDS.test(query);
  const scored = cands.map((c, idx) => {
    const nn = normName(c.shortName);
    let score = idx; // provider relevance (0 = best)
    if (c.distanceMeters !== undefined) score += 1.25 * Math.log2(1 + c.distanceMeters / 1000);
    if (nn === nq) score -= 3;
    else if (nn.startsWith(nq)) score -= 1;
    if (c.category && c.category !== 'place') score -= 0.5; // parks, trails, water, viewpoints, landmarks
    const isRoad = c.osmKey === 'highway' && c.category !== 'trail';
    if (isRoad && !queryIsStreet) score += 1;
    return { c, score, nn, isRoad };
  });
  scored.sort((a, b) => a.score - b.score);

  const kept: typeof scored = [];
  const refs = new Set<string>();
  for (const s of scored) {
    if (refs.has(s.c.osmRef)) continue;
    const dup = kept.some((k) => {
      if (k.nn !== s.nn) return false;
      const d = haversineDistanceMeters(k.c.latitude, k.c.longitude, s.c.latitude, s.c.longitude);
      const sameKind = k.isRoad === s.isRoad && (k.isRoad || k.c.osmValue === s.c.osmValue);
      return d < (sameKind ? (s.isRoad ? 3000 : 1000) : 600);
    });
    if (dup) continue;
    refs.add(s.c.osmRef);
    kept.push(s);
  }
  return kept.map((s) => s.c);
}

function placeImage(category: PlaceCategory, lat: number, lng: number, idx: number): string {
  const photoKey = (category === 'place' ? 'park' : category) as keyof typeof CURATED_POI_PHOTOS;
  return getRandomImage(photoKey, Math.round(Math.abs(lat) * 1000 + Math.abs(lng) * 1000 + idx));
}

function photonToCandidate(f: any, idx: number, q: string, userLat?: number, userLng?: number): PlaceCandidate | null {
  const p = f?.properties || {};
  const [pLng, pLat] = f?.geometry?.coordinates || [];
  if (typeof pLat !== 'number' || typeof pLng !== 'number') return null;
  const shortName = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || q;
  const subtitle = [p.name ? p.housenumber : undefined, p.name ? p.street : undefined, p.city || p.town || p.village || p.district || p.county, p.state, p.country]
    .filter(Boolean)
    .join(', ');
  const category = categoryFromOsm(p.osm_key, p.osm_value, shortName);
  const placeType = p.osm_value ? String(p.osm_value).replace(/_/g, ' ') : '';
  return {
    placeId: `${p.osm_type || ''}${p.osm_id ?? idx}`,
    osmRef: `${p.osm_type || ''}${p.osm_id ?? `${pLat},${pLng}`}`,
    osmKey: p.osm_key,
    osmValue: p.osm_value,
    displayName: subtitle ? `${shortName}, ${subtitle}` : shortName,
    shortName,
    latitude: pLat,
    longitude: pLng,
    distanceMeters: userLat !== undefined && userLng !== undefined ? haversineDistanceMeters(userLat, userLng, pLat, pLng) : undefined,
    category,
    imageUrl: placeImage(category, pLat, pLng, idx),
    description: subtitle ? `${placeType ? placeType.toUpperCase() + ' • ' : ''}${subtitle}` : category !== 'place' ? `${category.toUpperCase()} • Notable location` : shortName,
  };
}

function nominatimToCandidate(item: any, idx: number, q: string, userLat?: number, userLng?: number): PlaceCandidate | null {
  const pLat = parseFloat(item.lat);
  const pLng = parseFloat(item.lon);
  if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) return null;
  const parts = String(item.display_name || '').split(',').map((s: string) => s.trim());
  const shortName = item.name || parts[0] || q;
  const subtitle = parts.slice(1, 3).join(', ');
  const cls = item.category ?? item.class;
  const category = categoryFromOsm(cls, item.type, shortName);
  let img = item.extratags?.image;
  if (!img || typeof img !== 'string' || !img.startsWith('http')) img = placeImage(category, pLat, pLng, idx);
  const placeType = item.type ? String(item.type).replace(/_/g, ' ') : '';
  return {
    placeId: String(item.place_id ?? `${item.osm_type}${item.osm_id}`),
    osmRef: `${String(item.osm_type || '').charAt(0).toUpperCase()}${item.osm_id ?? item.place_id}`,
    osmKey: cls,
    osmValue: item.type,
    displayName: subtitle ? `${shortName}, ${subtitle}` : shortName,
    shortName,
    latitude: pLat,
    longitude: pLng,
    distanceMeters: userLat !== undefined && userLng !== undefined ? haversineDistanceMeters(userLat, userLng, pLat, pLng) : undefined,
    category,
    imageUrl: img,
    description: subtitle
      ? `${placeType ? placeType.toUpperCase() + ' • ' : ''}${subtitle}`
      : category !== 'place' ? `${category.toUpperCase()} • ${cls ? String(cls).replace(/_/g, ' ') : 'Notable location'}` : shortName,
  };
}

const SEARCH_CACHE = new TtlCache<GeocodedPlace[]>(60, 10 * 60_000);
let searchGeneration = 0;

async function loadPlaces(q: string, userLat: number | undefined, userLng: number | undefined, gen: number): Promise<GeocodedPlace[]> {
  const hasLoc = userLat !== undefined && userLng !== undefined;
  let cands: PlaceCandidate[] = [];

  // PRIMARY: Photon (typo-tolerant, built for search-as-you-type, location-biased)
  try {
    let url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=20&lang=en`;
    if (hasLoc) url += `&lat=${userLat!.toFixed(5)}&lon=${userLng!.toFixed(5)}&zoom=14&location_bias_scale=0.2`;
    const data = await fetchJson<any>(url, { headers: identifyingHeaders() }, 4500);
    cands = (data.features || [])
      .map((f: any, i: number) => photonToCandidate(f, i, q, userLat, userLng))
      .filter(Boolean) as PlaceCandidate[];
  } catch {}

  // FALLBACK: Nominatim, only when Photon had nothing, for 3+ chars, 1 req/s, skipped if superseded
  if (cands.length === 0 && q.length >= 3) {
    let url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&limit=10&extratags=1&accept-language=en`;
    if (hasLoc) {
      const d = 0.5;
      url += `&viewbox=${(userLng! - d).toFixed(4)},${(userLat! + d).toFixed(4)},${(userLng! + d).toFixed(4)},${(userLat! - d).toFixed(4)}`;
    }
    const data = await nominatimJson(url, () => gen !== searchGeneration);
    cands = (Array.isArray(data) ? data : [])
      .map((it: any, i: number) => nominatimToCandidate(it, i, q, userLat, userLng))
      .filter(Boolean) as PlaceCandidate[];
  }

  const top = rankAndDedupe(cands, q).slice(0, 8);
  const results: GeocodedPlace[] = top.map(({ osmKey, osmValue, osmRef, ...place }) => place);

  // Real photos for the top landmark-type results only (a cafe's name finds random Wikipedia pages), max 1.2 s wait.
  const jobs = results
    .filter((p) => p.category !== 'place' && (!p.imageUrl || p.imageUrl.includes('unsplash.com')))
    .slice(0, 3) // each lookup can cost 3 Wikimedia requests; more than this per keystroke draws 429s
    .map((place, idx) =>
      fetchRealPlacePhoto(place.shortName, (place.category === 'place' ? 'monument' : place.category) as keyof typeof CURATED_POI_PHOTOS, idx).then((u) => {
        if (u) place.imageUrl = u;
      })
    );
  await withTimeout(Promise.all(jobs).then(() => undefined), 1200, undefined);
  return results;
}

/**
 * Search real locations / addresses (Photon, Nominatim fallback), ranked by relevance and distance
 * from the user, de-duplicated, cached for 10 minutes per query + ~1 km area.
 */
export async function searchPlaces(
  query: string,
  userLat?: number,
  userLng?: number
): Promise<GeocodedPlace[]> {
  if (!query || query.trim().length < 2) return [];
  const cleanQuery = query.trim().replace(/\s+/g, ' ');
  const hasLoc = Number.isFinite(userLat) && Number.isFinite(userLng);
  const lat = hasLoc ? userLat : undefined;
  const lng = hasLoc ? userLng : undefined;
  const key = `${cleanQuery.toLowerCase()}|${hasLoc ? `${lat!.toFixed(2)},${lng!.toFixed(2)}` : 'any'}`;
  const gen = ++searchGeneration;
  try {
    const results = await SEARCH_CACHE.getOrLoad(key, () => loadPlaces(cleanQuery, lat, lng, gen), (r) => (r.length ? undefined : 60_000));
    // Fresh copies (callers may hold them) with distance from the exact current position.
    return results.map((p) => ({
      ...p,
      distanceMeters: hasLoc ? haversineDistanceMeters(lat!, lng!, p.latitude, p.longitude) : p.distanceMeters,
    }));
  } catch (err) {
    if ((err as Error)?.message !== 'superseded') console.warn('Place search error:', err);
    return [];
  }
}
