/**
 * A real photo of a place on the map, from Wikipedia and Wikimedia Commons (free, no key).
 *
 * Only pictures that belong to the spot are used: the place's own Wikipedia article if there is one
 * within reach, otherwise a photo that was taken right there (Commons photos carry coordinates).
 * There are no stock pictures: when nothing real is found this resolves to null and the screen
 * shows the view from above instead.
 *
 * Only the place that was searched for is sent (its name is never sent, just its coordinates);
 * nothing about the person or where they are.
 */
export interface PlacePhoto {
  uri: string;
  /** Who took it and under which licence, e.g. "Jim.henderson · CC BY 3.0". Commons licences ask for this to be shown. */
  credit: string;
  /** What the picture is of, when it is not the place itself but something beside it. */
  caption?: string;
}

type Spot = { placeId: string; shortName: string; latitude: number; longitude: number };

const cache = new Map<string, Promise<PlacePhoto | null>>();

const WORDS_TO_SKIP = new Set(['the', 'and', 'of', 'at', 'de', 'la', 'le', 'du', 'des', 'el', 'los', 'las', 'von', 'der', 'die', 'das']);
const words = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 1 && !WORDS_TO_SKIP.has(w));

/** 2: the same name. 1: one name holds all the words of the other (a park and its boathouse). 0: unrelated. */
function nameMatch(place: string, title: string): number {
  const a = words(place), b = words(title);
  if (!a.length || !b.length) return 0;
  if (a.join(' ') === b.join(' ')) return 2;
  const inB = a.every(w => b.includes(w)), inA = b.every(w => a.includes(w));
  // one shared word is not enough ("Main Street" is not "Main Library")
  return (inB && a.length > 1) || (inA && b.length > 1) ? 1 : 0;
}

// drawings, scans and signs are not what the place looks like
const NOT_A_VIEW = /\b(map|plan|logo|icon|seal|flag|coat[ _]of[ _]arms|diagram|chart|sign|plaque|locator|blueprint|drawing|engraving|painting|portrait|poster|postcard|scan|document|newspaper|stamp)\b/i;
const text = (html?: string) => (html ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

/** Set when a request did not get through (no signal, "too many requests"), so "nothing found" is not remembered wrongly. */
let failed = false;

async function getJson(url: string, ms = 5000): Promise<any> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) { failed = true; return null; }
    return await res.json();
  } catch { failed = true; return null; } finally { clearTimeout(timer); }
}

const pagesOf = (data: any): any[] => (data?.query?.pages ? (Object.values(data.query.pages) as any[]).sort((x, y) => (x.index ?? 0) - (y.index ?? 0)) : []);

function creditOf(meta: any): string {
  const who = text(meta?.Artist?.value).replace(/^(photo(graph)? by|by)\s+/i, '').replace(/\s*\(talk\)\.?$/i, '').slice(0, 40);
  const licence = text(meta?.LicenseShortName?.value);
  return [who, licence].filter(Boolean).join(' · ') || 'Wikimedia Commons';
}

const coords = (s: Spot) => `${s.latitude.toFixed(5)}%7C${s.longitude.toFixed(5)}`;

/** The place's own Wikipedia article, when one with a picture sits within 2 km and carries its name. */
async function fromWikipedia(s: Spot): Promise<PlacePhoto | null> {
  const data = await getJson(`https://en.wikipedia.org/w/api.php?action=query&generator=geosearch&ggscoord=${coords(s)}&ggsradius=2000&ggslimit=20` +
    '&prop=pageimages&piprop=thumbnail%7Cname&pithumbsize=800&pilicense=any&format=json&origin=*');
  let best: any = null, bestScore = 0;
  for (const p of pagesOf(data)) {
    if (!p.thumbnail?.source || !p.pageimage || NOT_A_VIEW.test(p.pageimage) || /\.(svg|png|gif|tiff?)$/i.test(p.pageimage)) continue;
    const score = nameMatch(s.shortName, p.title);
    if (score > bestScore) { best = p; bestScore = score; }  // nearest first, so a tie keeps the closer one
  }
  if (!best) return null;
  const info = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(`File:${best.pageimage}`)}` +
    '&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist%7CLicenseShortName&format=json&origin=*', 3500);
  return { uri: best.thumbnail.source, credit: creditOf(pagesOf(info)[0]?.imageinfo?.[0]?.extmetadata) };
}

/** A photograph taken at the spot: the nearest usable one within 300 m. */
async function fromCommons(s: Spot): Promise<PlacePhoto | null> {
  const data = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggsnamespace=6&ggscoord=${coords(s)}&ggsradius=300&ggslimit=24` +
    '&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime%7Csize&iiurlwidth=800&iiextmetadatafilter=Artist%7CLicenseShortName%7CObjectName&format=json&origin=*');
  let fallback: PlacePhoto | null = null;
  for (const p of pagesOf(data)) {
    const ii = p.imageinfo?.[0];
    const uri: string | undefined = ii?.thumburl || ii?.url;
    if (!uri || ii.mime !== 'image/jpeg' || NOT_A_VIEW.test(p.title)) continue;
    if (ii.width && ii.height && (ii.width < 500 || ii.height > ii.width * 1.8 || ii.width > ii.height * 3.2)) continue; // tiny, or a sliver
    const title = String(p.title).replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/_/g, ' ');
    // "Paris from the Eiffel Tower" carries the name but shows the view from it, not the tower
    const ofPlace = nameMatch(s.shortName, title) > 0 && !/\b(from|inside|interior)\b/i.test(title);
    const photo = { uri, credit: creditOf(ii.extmetadata), caption: ofPlace ? undefined : title.replace(/\s*\d+$/, '').slice(0, 48) };
    if (!photo.caption) return photo;       // a photo named after the place itself
    fallback = fallback ?? photo;           // else the nearest one
  }
  return fallback;
}

/** Resolves to a photo of the place, or null. Never rejects. Asked once per place. */
export function placePhoto(s: Spot): Promise<PlacePhoto | null> {
  const hit = cache.get(s.placeId);
  if (hit) return hit;
  const run = (async () => {
    failed = false;
    let found: PlacePhoto | null = null;
    try { found = (await fromWikipedia(s)) ?? (await fromCommons(s)); } catch { failed = true; }
    if (!found && failed) cache.delete(s.placeId); // ask again next time rather than remember a miss that was really a failure
    return found;
  })();
  cache.set(s.placeId, run);
  if (cache.size > 60) cache.delete(cache.keys().next().value as string);
  return run;
}
