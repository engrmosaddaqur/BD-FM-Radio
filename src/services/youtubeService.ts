import { Station, YouTubePlaylist, YouTubeTrack } from '../types/radio';

const CUSTOM_YT_KEY = 'deshwave_youtube_stations_v1';
const YT_PLAYLISTS_KEY = 'deshwave_youtube_playlists_v1';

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

  // Fallback for Capacitor Android APK (no local Node server)
  const pipedInstances = [
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.adminforge.de',
  ];
  for (const base of pipedInstances) {
    try {
      const resp = await fetch(
        `${base}/search?q=${encodeURIComponent(trimmed)}&filter=videos`
      );
      if (!resp.ok) continue;
      const data = (await resp.json()) as {
        items?: Array<{
          url?: string;
          title?: string;
          uploaderName?: string;
          thumbnail?: string;
          duration?: number;
        }>;
      };
      const hits: YouTubeSearchHit[] = (data.items ?? [])
        .map((item) => {
          const m = item.url?.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
          const videoId = m?.[1];
          if (!videoId || !item.title) return null;
          const isLive = item.duration === -1;
          const dur =
            typeof item.duration === 'number' && item.duration > 0
              ? `${Math.floor(item.duration / 60)}:${String(item.duration % 60).padStart(2, '0')}`
              : isLive
                ? 'LIVE'
                : '';
          return {
            videoId,
            title: item.title,
            channel: item.uploaderName || 'YouTube',
            durationLabel: dur,
            isLive,
            thumbnailUrl: item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .slice(0, 10);
      if (hits.length > 0) return hits;
    } catch {
      // Try next instance
    }
  }

  return [];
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

  const pipedInstances = [
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.adminforge.de',
  ];
  for (const base of pipedInstances) {
    try {
      const resp = await fetch(`${base}/playlists/${encodeURIComponent(cleanId)}`);
      if (!resp.ok) continue;
      const data = (await resp.json()) as {
        name?: string;
        uploader?: string;
        relatedStreams?: Array<{
          url?: string;
          title?: string;
          uploaderName?: string;
          thumbnail?: string;
          duration?: number;
        }>;
      };
      const tracks: YouTubeTrack[] = (data.relatedStreams ?? [])
        .map((item, idx) => {
          const m = item.url?.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
          const videoId = m?.[1];
          if (!videoId || !item.title) return null;
          const dur =
            typeof item.duration === 'number' && item.duration > 0
              ? `${Math.floor(item.duration / 60)}:${String(item.duration % 60).padStart(2, '0')}`
              : undefined;
          return {
            id: `yt-trk-${videoId}-${idx}`,
            videoId,
            title: item.title,
            channel: item.uploaderName || data.uploader || 'YouTube',
            durationLabel: dur,
            thumbnailUrl: item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          } as YouTubeTrack;
        })
        .filter((x): x is YouTubeTrack => x !== null)
        .slice(0, 60);

      if (tracks.length > 0) {
        return {
          playlistId: cleanId,
          title: data.name || 'YouTube Playlist',
          channel: data.uploader || 'YouTube',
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
    return Array.isArray(parsed)
      ? parsed.filter(
          (s) =>
            s &&
            s.id &&
            s.isYouTube &&
            (s.youtubeVideoId || s.youtubePlaylistId || s.youtubeSearchQuery)
        )
      : [];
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
        videoId: 'jfKfPfyJRdk',
        title: 'Lofi Beats Radio',
        channel: 'Lofi Girl',
        thumbnailUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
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
      return parsed.filter((p) => p && p.id && p.name && Array.isArray(p.tracks));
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
