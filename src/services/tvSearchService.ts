import { Station } from '../types/radio';

const CUSTOM_TV_KEY = 'deshwave_custom_tv_v1';
const TV_RECENT_SEARCHES_KEY = 'deshwave_tv_recent_searches_v1';

export const DEFAULT_TV_SUGGESTIONS = [
  'Somoy TV',
  'Jamuna TV',
  'T Sports',
  'Channel i',
  'NTV Bangladesh',
  'Al Jazeera',
  'BBC News',
  'Bangladesh Cricket',
];

export interface TvSearchHit {
  id: string;
  name: string;
  category: string;
  country: string;
  streamUrl: string;
  logoUrl?: string;
}

function canUseBackend(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (win.Capacitor?.isNativePlatform?.()) return false;
  if (window.location.hostname === 'localhost' && !window.location.port) return false;
  return window.location.protocol === 'http:' || window.location.protocol === 'https:';
}

let clientM3uCache: TvSearchHit[] | null = null;

function parseM3uClient(m3uText: string, countryLabel: string): TvSearchHit[] {
  const lines = m3uText.split(/\r?\n/);
  const out: TvSearchHit[] = [];
  let meta: { name: string; category: string; logoUrl: string } | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      const name = (commaIdx !== -1 ? line.slice(commaIdx + 1) : 'Live TV')
        .replace(/\s*\(\d+p\)\s*/gi, ' ')
        .replace(/\s*\[Not 24\/7\]\s*/gi, '')
        .trim();
      const groupMatch = line.match(/group-title="([^"]*)"/i);
      const logoMatch = line.match(/tvg-logo="([^"]*)"/i);
      meta = {
        name: name || 'Live TV Channel',
        category: (groupMatch?.[1] || 'General').split(';')[0].trim() || 'General',
        logoUrl: logoMatch?.[1]?.trim() || '',
      };
    } else if (!line.startsWith('#') && meta) {
      if (/^https?:\/\//i.test(line)) {
        const slug = `${meta.name}-${line}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64);
        out.push({
          id: `tv-dir-${slug}`,
          name: meta.name,
          category: meta.category,
          country: countryLabel,
          streamUrl: line,
          logoUrl: meta.logoUrl,
        });
      }
      meta = null;
    }
  }
  return out;
}

export async function searchLiveTvDirectory(rawQuery: string): Promise<TvSearchHit[]> {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];

  // Allow direct stream URL pasting (m3u8 / ts / audio stream)
  if (/^https?:\/\/\S+/i.test(trimmed)) {
    let label = 'Custom Live TV';
    try {
      const u = new URL(trimmed);
      const seg = u.pathname.split('/').filter(Boolean).pop() || u.hostname;
      label = seg.replace(/\.(m3u8|ts|mp3|aac)$/i, '').slice(0, 32) || u.hostname;
    } catch {
      // Keep default label
    }
    return [
      {
        id: `tv-direct-${Date.now().toString(36)}`,
        name: `${label} Audio`,
        category: 'Direct Stream',
        country: 'Live TV',
        streamUrl: trimmed,
      },
    ];
  }

  if (canUseBackend()) {
    try {
      const resp = await fetch(`/api/tv-search?q=${encodeURIComponent(trimmed)}`);
      if (resp.ok) {
        const data = (await resp.json()) as { results?: TvSearchHit[] };
        if (Array.isArray(data.results)) {
          return data.results;
        }
      }
    } catch {
      // Fallback to direct M3U fetch below
    }
  }

  // Client-side IPTV directory search fallback (for Capacitor Android APK)
  if (!clientM3uCache) {
    const sources = [
      { url: 'https://iptv-org.github.io/iptv/countries/bd.m3u', label: 'Bangladesh' },
      { url: 'https://iptv-org.github.io/iptv/languages/ben.m3u', label: 'Bangla' },
      { url: 'https://iptv-org.github.io/iptv/index.m3u', label: 'Global TV' },
    ];
    const merged: TvSearchHit[] = [];
    const seen = new Set<string>();
    for (const s of sources) {
      try {
        const r = await fetch(s.url);
        if (!r.ok) continue;
        const parsed = parseM3uClient(await r.text(), s.label);
        for (const item of parsed) {
          if (seen.has(item.streamUrl)) continue;
          seen.add(item.streamUrl);
          merged.push(item);
        }
      } catch {
        // Ignore single source error
      }
    }
    if (merged.length > 0) {
      clientM3uCache = merged;
    }
  }

  const list = clientM3uCache ?? [];
  const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  return list
    .filter((item) => {
      const hay = `${item.name} ${item.category} ${item.country}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    })
    .slice(0, 18);
}

export async function fetchTvSuggestions(
  rawQuery: string,
  existingStations: Station[]
): Promise<TvSearchHit[]> {
  const trimmed = rawQuery.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return [];

  if (canUseBackend()) {
    try {
      const resp = await fetch(`/api/tv-suggest?q=${encodeURIComponent(trimmed)}`);
      if (resp.ok) {
        const data = (await resp.json()) as {
          suggestions?: TvSearchHit[];
          results?: TvSearchHit[];
        };
        const items = data.suggestions ?? data.results;
        if (Array.isArray(items) && items.length > 0) {
          return items.slice(0, 8);
        }
      }
    } catch {
      // Fallback below
    }
  }

  const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  const localHits: TvSearchHit[] = existingStations
    .filter((s) => s.isTvAudio)
    .filter((s) => {
      const hay = `${s.name} ${s.currentShow} ${s.city} ${s.genre}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    })
    .map((s) => ({
      id: s.id,
      name: s.name.replace(/\s+Audio$/i, ''),
      category: s.genre,
      country: s.city || 'Bangladesh',
      streamUrl: s.streamUrl,
    }));

  const m3uMatches = (clientM3uCache ?? []).filter((item) => {
    const hay = `${item.name} ${item.category} ${item.country}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });

  const merged: TvSearchHit[] = [];
  const seen = new Set<string>();
  for (const hit of [...localHits, ...m3uMatches]) {
    if (seen.has(hit.streamUrl)) continue;
    seen.add(hit.streamUrl);
    merged.push(hit);
    if (merged.length >= 8) break;
  }
  return merged;
}

export function loadRecentTvSearches(): string[] {
  try {
    const raw = localStorage.getItem(TV_RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

export function saveRecentTvSearch(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return loadRecentTvSearches();
  const next = [
    trimmed,
    ...loadRecentTvSearches().filter((q) => q.toLowerCase() !== trimmed.toLowerCase()),
  ].slice(0, 6);
  try {
    localStorage.setItem(TV_RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

function nextTvFrequency(existingStations: Station[]): { frequency: string; freqValue: number } {
  const used = new Set(
    existingStations.filter((s) => s.isTvAudio).map((s) => Number(s.freqValue.toFixed(1)))
  );
  for (let f = 88.2; f <= 107.8; f += 0.2) {
    const rounded = Number(f.toFixed(1));
    if (!used.has(rounded)) {
      return { frequency: rounded.toFixed(1), freqValue: rounded };
    }
  }
  const fallback = Number((88 + Math.random() * 19).toFixed(1));
  return { frequency: fallback.toFixed(1), freqValue: fallback };
}

export function buildCustomTvStation(hit: TvSearchHit, existingStations: Station[]): Station {
  const { frequency, freqValue } = nextTvFrequency(existingStations);
  const cleanName = hit.name.replace(/\s+Audio$/i, '').trim().slice(0, 38);
  const displayName = `${cleanName} Audio`;
  const lowerCat = hit.category.toLowerCase();
  const genre: Station['genre'] =
    lowerCat.includes('music') || lowerCat.includes('entertainment')
      ? 'Urban Hits'
      : lowerCat.includes('religious') || lowerCat.includes('islamic')
        ? 'Classical & Tagore'
        : 'News & Talk';

  return {
    id: `tv-custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name: displayName,
    frequency,
    freqValue,
    city: hit.country || 'Live TV',
    region: 'BD TV Audio',
    genre,
    language: hit.country === 'Bangladesh' || hit.country === 'Bangla' ? 'Bangla' : 'Live TV',
    currentShow: `${hit.category || 'Live'} Audio Broadcast`,
    host: cleanName,
    bitrate: '192 kbps Audio',
    artworkUrl: '/src/assets/images/hero_broadcast_booth_1796491162360.jpg',
    streamUrl: hit.streamUrl,
    synthProfile: 'talk-warmth',
    description: `Added live TV channel (${hit.category}) played in audio-only radio mode.`,
    isTvAudio: true,
    isCustomTv: true,
  };
}

export function loadCustomTvStations(): Station[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TV_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Station[];
    return Array.isArray(parsed)
      ? parsed.filter((s) => s && s.id && s.isTvAudio && s.streamUrl)
      : [];
  } catch {
    return [];
  }
}

export function saveCustomTvStations(customStations: Station[]): void {
  try {
    localStorage.setItem(CUSTOM_TV_KEY, JSON.stringify(customStations));
  } catch {
    // Ignore storage quota errors
  }
}
