import { Station, YouTubePlaylist, YouTubeTrack } from '../types/radio';

const CUSTOM_YT_KEY = 'deshwave_youtube_stations_v1';
const YT_PLAYLISTS_KEY = 'deshwave_youtube_playlists_v1';
const YT_RECENT_SEARCHES_KEY = 'deshwave_yt_recent_searches_v1';
const LEGACY_DEAD_YT_ID = 'jfKfPfyJRdk';
const ACTIVE_LOFI_YT_ID = 'rFZHOHl-L8A';

export const DEFAULT_YOUTUBE_SUGGESTIONS = [
  'Bangla Lofi Song',
  'Bangla Folk Jukebox',
  'Arijit Singh Bangla Songs',
  'Habib Wahid Songs',
  'Coke Studio Bangla',
  'Tahsan Acoustic Mix',
  'Lalon Geeti Radio',
  'Rabindra Sangeet Audio',
];

export interface YouTubeSearchHit {
  videoId: string;
  title: string;
  channel: string;
  durationLabel?: string;
  isLive: boolean;
  thumbnailUrl: string;
}

export interface FetchedYouTubePlaylist {
  playlistId: string;
  title: string;
  channel: string;
  tracks: YouTubeTrack[];
}

export type ParsedYouTubeInput =
  | { kind: 'video'; videoId: string; playlistId?: string }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'search'; query: string };

export function parseYouTubeInput(raw: string): ParsedYouTubeInput {
  const input = raw.trim();
  if (!input) {
    return { kind: 'search', query: '' };
  }

  // Raw 11-char YouTube video ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) {
    return { kind: 'video', videoId: input };
  }

  // Try URL parsing
  const urlCandidate = /^https?:\/\//i.test(input)
    ? input
    : /^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(input)
      ? `https://${input}`
      : null;

  if (urlCandidate) {
    try {
      const url = new URL(urlCandidate);
      const host = url.hostname.toLowerCase();
      const listParam = url.searchParams.get('list') || undefined;

      if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
        const id = url.pathname.replace(/^\/+/, '').split('/')[0];
        if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
          return { kind: 'video', videoId: id, playlistId: listParam };
        }
      }

      if (host.includes('youtube.com')) {
        if (url.pathname.startsWith('/playlist') && listParam) {
          return { kind: 'playlist', playlistId: listParam };
        }

        const vParam = url.searchParams.get('v');
        if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
          return { kind: 'video', videoId: vParam, playlistId: listParam };
        }

        const pathMatch = url.pathname.match(/\/(?:live|shorts|embed|v)\/([a-zA-Z0-9_-]{11})/);
        if (pathMatch?.[1]) {
          return { kind: 'video', videoId: pathMatch[1], playlistId: listParam };
        }

        if (listParam) {
          return { kind: 'playlist', playlistId: listParam };
        }
      }
    } catch {
      // Fall through to search
    }
  }

  return { kind: 'search', query: input };
}

export function isImportablePlaylistId(listId?: string): boolean {
  return Boolean(listId && /^(PL|UU|OLAK|FL|LL)[a-zA-Z0-9_-]{6,}$/.test(listId.trim()));
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function canUseBackend(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (win.Capacitor?.isNativePlatform?.()) return false;
  if (window.location.hostname === 'localhost' && !window.location.port) return false;
  return window.location.protocol === 'http:' || window.location.protocol === 'https:';
}

export async function fetchYouTubeVideoMeta(
  videoId: string
): Promise<{ title: string; channel: string; thumbnailUrl: string } | null> {
  if (canUseBackend()) {
    try {
      const resp = await fetch(`/api/yt-info?id=${encodeURIComponent(videoId)}`);
      if (resp.ok) {
        const data = (await resp.json()) as {
          title?: string;
          channel?: string;
          thumbnailUrl?: string;
        };
        if (data.title) {
          return {
            title: data.title,
            channel: data.channel || 'YouTube Radio',
            thumbnailUrl:
              data.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          };
        }
      }
    } catch {
      // Fallback below
    }
  }

  try {
    const resp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`
    );
    if (resp.ok) {
      const data = (await resp.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
        html?: string;
      };
      let parsedTitle = data.title?.trim() || '';
      if (!parsedTitle && data.html) {
        const m = data.html.match(/\btitle="([^"]+)"/i);
        if (m?.[1]) {
          parsedTitle = decodeHtmlEntities(m[1]).trim();
        }
      }
      return {
        title: parsedTitle || `YouTube Station (${videoId})`,
        channel: data.author_name || 'YouTube Radio',
        thumbnailUrl: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };
    }
  } catch {
    // Ignore fallback error
  }

  return null;
}

export async function searchYouTubeVideos(query: string): Promise<YouTubeSearchHit[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  if (canUseBackend()) {
    try {
      const resp = await fetch(`/api/yt-search?q=${encodeURIComponent(trimmed)}`);
      if (resp.ok) {
        const data = (await resp.json()) as { results?: YouTubeSearchHit[] };
        if (Array.isArray(data.results)) {
          return data.results;
        }
      }
    } catch {
      // Try direct public API fallback below
    }
  }

  // Fallback for Capacitor Android APK (no local Node server) using public Invidious instances
  const invidiousInstances = [
    'https://inv.nadeko.net',
    'https://yewtu.be',
    'https://invidious.nerdvpn.de',
  ];
  for (const base of invidiousInstances) {
    try {
      const resp = await fetch(
        `${base}/api/v1/search?q=${encodeURIComponent(trimmed)}&type=video`
      );
      if (!resp.ok) continue;
      const data = (await resp.json()) as Array<{
        videoId?: string;
        title?: string;
        author?: string;
        lengthSeconds?: number;
        liveNow?: boolean;
        videoThumbnails?: Array<{ url?: string; quality?: string }>;
      }>;
      if (!Array.isArray(data)) continue;
      const hits: YouTubeSearchHit[] = data
        .map((item) => {
          const videoId = item.videoId;
          if (!videoId || !item.title || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
          const isLive = Boolean(item.liveNow || item.lengthSeconds === 0);
          const dur =
            typeof item.lengthSeconds === 'number' && item.lengthSeconds > 0
              ? `${Math.floor(item.lengthSeconds / 60)}:${String(item.lengthSeconds % 60).padStart(2, '0')}`
              : isLive
                ? 'LIVE'
                : '';
          const thumb =
            item.videoThumbnails?.find((t) => t.quality === 'medium' || t.quality === 'high')?.url ||
            item.videoThumbnails?.[0]?.url ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
          return {
            videoId,
            title: item.title,
            channel: item.author || 'YouTube',
            durationLabel: dur,
            isLive,
            thumbnailUrl: thumb,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .slice(0, 12);
      if (hits.length > 0) return hits;
    } catch {
      // Try next instance
    }
  }

  return [];
}

export async function fetchYouTubeSuggestions(query: string): Promise<string[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return DEFAULT_YOUTUBE_SUGGESTIONS;
  }

  if (canUseBackend()) {
    try {
      const resp = await fetch(`/api/yt-suggest?q=${encodeURIComponent(trimmed)}`);
      if (resp.ok) {
        const data = (await resp.json()) as { suggestions?: string[] };
        if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
          return data.suggestions.slice(0, 8);
        }
      }
    } catch {
      // Fallback below
    }
  }

  try {
    const resp = await fetch(
      `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(trimmed)}`
    );
    if (resp.ok) {
      const json = (await resp.json()) as [string, string[]];
      if (Array.isArray(json?.[1]) && json[1].length > 0) {
        return json[1].filter((s) => typeof s === 'string' && s.trim().length > 0).slice(0, 8);
      }
    }
  } catch {
    // Fallback to matching defaults
  }

  const lower = trimmed.toLowerCase();
  const matchedDefaults = DEFAULT_YOUTUBE_SUGGESTIONS.filter((s) =>
    s.toLowerCase().includes(lower)
  );
  return matchedDefaults.length > 0 ? matchedDefaults : [];
}

export function loadRecentYouTubeSearches(): string[] {
  try {
    const raw = localStorage.getItem(YT_RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

export function saveRecentYouTubeSearch(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return loadRecentYouTubeSearches();
  const next = [
    trimmed,
    ...loadRecentYouTubeSearches().filter((q) => q.toLowerCase() !== trimmed.toLowerCase()),
  ].slice(0, 6);
  try {
    localStorage.setItem(YT_RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export async function fetchYouTubePlaylist(
  playlistId: string
): Promise<FetchedYouTubePlaylist | null> {
  const cleanId = playlistId.trim();
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(cleanId)) return null;

  if (canUseBackend()) {
    try {
      const resp = await fetch(`/api/yt-playlist?list=${encodeURIComponent(cleanId)}`);
      if (resp.ok) {
        const data = (await resp.json()) as {
          playlistId?: string;
          title?: string;
          channel?: string;
          tracks?: Array<{
            videoId: string;
            title: string;
            channel: string;
            durationLabel?: string;
            thumbnailUrl: string;
          }>;
        };
        if (Array.isArray(data.tracks) && data.tracks.length > 0) {
          return {
            playlistId: cleanId,
            title: data.title || 'YouTube Playlist',
            channel: data.channel || 'YouTube',
            tracks: data.tracks.map((t, idx) => ({
              id: `yt-trk-${t.videoId}-${idx}-${Date.now().toString(36).slice(-3)}`,
              videoId: t.videoId,
              title: t.title,
              channel: t.channel,
              durationLabel: t.durationLabel,
              thumbnailUrl: t.thumbnailUrl,
            })),
          };
        }
      }
    } catch {
      // Try Piped fallback below
    }
  }

  const invidiousInstances = [
    'https://inv.nadeko.net',
    'https://yewtu.be',
    'https://invidious.nerdvpn.de',
  ];
  for (const base of invidiousInstances) {
    try {
      const resp = await fetch(`${base}/api/v1/playlists/${encodeURIComponent(cleanId)}`);
      if (!resp.ok) continue;
      const data = (await resp.json()) as {
        title?: string;
        author?: string;
        videos?: Array<{
          videoId?: string;
          title?: string;
          author?: string;
          lengthSeconds?: number;
          videoThumbnails?: Array<{ url?: string }>;
        }>;
      };
      const tracks: YouTubeTrack[] = (data.videos ?? [])
        .map((item, idx) => {
          const videoId = item.videoId;
          if (!videoId || !item.title || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
          const dur =
            typeof item.lengthSeconds === 'number' && item.lengthSeconds > 0
              ? `${Math.floor(item.lengthSeconds / 60)}:${String(item.lengthSeconds % 60).padStart(2, '0')}`
              : undefined;
          return {
            id: `yt-trk-${videoId}-${idx}`,
            videoId,
            title: item.title,
            channel: item.author || data.author || 'YouTube',
            durationLabel: dur,
            thumbnailUrl:
              item.videoThumbnails?.[0]?.url ||
              `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          } as YouTubeTrack;
        })
        .filter((x): x is YouTubeTrack => x !== null)
        .slice(0, 60);

      if (tracks.length > 0) {
        return {
          playlistId: cleanId,
          title: data.title || 'YouTube Playlist',
          channel: data.author || 'YouTube',
          tracks,
        };
      }
    } catch {
      // Try next instance
    }
  }

  return null;
}

function nextYouTubeFrequency(existingStations: Station[]): { frequency: string; freqValue: number } {
  const used = new Set(
    existingStations.filter((s) => s.isYouTube).map((s) => Number(s.freqValue.toFixed(1)))
  );
  for (let f = 95.2; f <= 107.8; f += 0.4) {
    const rounded = Number(f.toFixed(1));
    if (!used.has(rounded)) {
      return { frequency: rounded.toFixed(1), freqValue: rounded };
    }
  }
  const fallback = Number((95 + Math.random() * 12).toFixed(1));
  return { frequency: fallback.toFixed(1), freqValue: fallback };
}

export function buildYouTubeStation(
  params: {
    name: string;
    channel?: string;
    videoId?: string;
    playlistId?: string;
    searchQuery?: string;
    artworkUrl?: string;
  },
  existingStations: Station[]
): Station {
  const { frequency, freqValue } = nextYouTubeFrequency(existingStations);
  const slug = params.videoId || params.playlistId || Date.now().toString(36);
  const cleanName = params.name.trim().slice(0, 42) || 'YouTube Radio';
  const streamUrl = params.videoId
    ? `https://www.youtube.com/watch?v=${params.videoId}`
    : params.playlistId
      ? `https://www.youtube.com/playlist?list=${params.playlistId}`
      : `https://www.youtube.com/results?search_query=${encodeURIComponent(params.searchQuery || cleanName)}`;

  return {
    id: `yt-custom-${slug}-${Date.now().toString(36).slice(-4)}`,
    name: cleanName,
    frequency,
    freqValue,
    city: 'YouTube',
    region: 'YouTube Radio',
    genre: 'Urban Hits',
    language: 'YouTube',
    currentShow: params.channel || 'YouTube Audio Stream',
    host: params.channel || 'YouTube',
    bitrate: 'YouTube Audio',
    artworkUrl:
      params.artworkUrl ||
      (params.videoId
        ? `https://i.ytimg.com/vi/${params.videoId}/hqdefault.jpg`
        : '/src/assets/images/station_studio_vinyl_1796491163289.jpg'),
    streamUrl,
    synthProfile: 'dhaka-lofi',
    description: 'Added YouTube channel played like an audio-only FM radio station.',
    isYouTube: true,
    isCustomYouTube: true,
    youtubeVideoId: params.videoId,
    youtubePlaylistId: params.playlistId,
    youtubeSearchQuery: params.searchQuery,
  };
}

export function stationToYouTubeTrack(station: Station): YouTubeTrack | null {
  if (!station.youtubeVideoId) return null;
  return {
    id: `yt-trk-${station.youtubeVideoId}-${Date.now().toString(36).slice(-4)}`,
    videoId: station.youtubeVideoId,
    title: station.name,
    channel: station.host || 'YouTube Radio',
    thumbnailUrl: station.artworkUrl,
  };
}

export function playlistTrackToStation(
  track: YouTubeTrack,
  playlist: YouTubePlaylist,
  trackIndex: number
): Station {
  const freq = (96.0 + ((trackIndex * 0.4) % 11.6)).toFixed(1);
  return {
    id: `yt-pl-${playlist.id}-t-${track.videoId}-${trackIndex}`,
    name: track.title,
    frequency: freq,
    freqValue: parseFloat(freq),
    city: playlist.name,
    region: 'YouTube Radio',
    genre: 'Urban Hits',
    language: 'YouTube',
    currentShow: `${playlist.name} · Track ${trackIndex + 1}/${playlist.tracks.length}`,
    host: track.channel || 'YouTube Playlist',
    bitrate: 'YouTube Audio',
    artworkUrl: track.thumbnailUrl || `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`,
    streamUrl: `https://www.youtube.com/watch?v=${track.videoId}`,
    synthProfile: 'dhaka-lofi',
    description: `Playing from YouTube playlist: ${playlist.name}`,
    isYouTube: true,
    youtubeVideoId: track.videoId,
    playlistTrackLabel: `${playlist.name} · ${trackIndex + 1}/${playlist.tracks.length}`,
  };
}

export function loadCustomYouTubeStations(): Station[] {
  try {
    const raw = localStorage.getItem(CUSTOM_YT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Station[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (s) =>
          s &&
          s.id &&
          s.isYouTube &&
          (s.youtubeVideoId || s.youtubePlaylistId || s.youtubeSearchQuery)
      )
      .map((s) =>
        s.youtubeVideoId === LEGACY_DEAD_YT_ID
          ? {
              ...s,
              youtubeVideoId: ACTIVE_LOFI_YT_ID,
              streamUrl: `https://www.youtube.com/watch?v=${ACTIVE_LOFI_YT_ID}`,
              artworkUrl: `https://i.ytimg.com/vi/${ACTIVE_LOFI_YT_ID}/hqdefault.jpg`,
            }
          : s
      );
  } catch {
    return [];
  }
}

export function saveCustomYouTubeStations(customStations: Station[]): void {
  try {
    localStorage.setItem(CUSTOM_YT_KEY, JSON.stringify(customStations));
  } catch {
    // Ignore storage quota errors
  }
}

const DEFAULT_PLAYLISTS: YouTubePlaylist[] = [
  {
    id: 'pl-bd-vibes',
    name: 'Bangla Chill & Folk Mix',
    createdAt: 1700000000000,
    repeat: 'all',
    shuffle: false,
    tracks: [
      {
        id: 'seed-trk-1',
        videoId: '88TBJ4hLqdI',
        title: 'Bangla Folk Jukebox',
        channel: 'Times Music Bangla',
        thumbnailUrl: 'https://i.ytimg.com/vi/88TBJ4hLqdI/hqdefault.jpg',
      },
      {
        id: 'seed-trk-2',
        videoId: 'lg8gc_5hK48',
        title: 'Lalon Geeti Radio',
        channel: 'Baul Tube',
        thumbnailUrl: 'https://i.ytimg.com/vi/lg8gc_5hK48/hqdefault.jpg',
      },
      {
        id: 'seed-trk-3',
        videoId: ACTIVE_LOFI_YT_ID,
        title: 'Lofi Beats Radio',
        channel: 'Lofi Girl',
        thumbnailUrl: `https://i.ytimg.com/vi/${ACTIVE_LOFI_YT_ID}/hqdefault.jpg`,
      },
    ],
  },
];

export function loadYouTubePlaylists(): YouTubePlaylist[] {
  try {
    const raw = localStorage.getItem(YT_PLAYLISTS_KEY);
    if (!raw) return DEFAULT_PLAYLISTS;
    const parsed = JSON.parse(raw) as YouTubePlaylist[];
    if (Array.isArray(parsed)) {
      return parsed
        .filter((p) => p && p.id && p.name && Array.isArray(p.tracks))
        .map((p) => ({
          ...p,
          tracks: p.tracks.map((t) =>
            t.videoId === LEGACY_DEAD_YT_ID
              ? {
                  ...t,
                  videoId: ACTIVE_LOFI_YT_ID,
                  thumbnailUrl: `https://i.ytimg.com/vi/${ACTIVE_LOFI_YT_ID}/hqdefault.jpg`,
                }
              : t
          ),
        }));
    }
    return DEFAULT_PLAYLISTS;
  } catch {
    return DEFAULT_PLAYLISTS;
  }
}

export function saveYouTubePlaylists(playlists: YouTubePlaylist[]): void {
  try {
    localStorage.setItem(YT_PLAYLISTS_KEY, JSON.stringify(playlists));
  } catch {
    // Ignore storage quota errors
  }
}
