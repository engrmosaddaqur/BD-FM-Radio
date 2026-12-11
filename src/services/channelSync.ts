import { APP_VERSION } from '../audio/fmEngine';
import { Station } from '../types/radio';

const REMOTE_CHANNELS_CACHE_KEY = 'deshwave_remote_channels_v6';
const REMOTE_CHANNELS_URL =
  'https://raw.githubusercontent.com/engrmosaddaqur/BD-FM-Radio/main/public/channels.json';
const GITHUB_LATEST_RELEASE_API =
  'https://api.github.com/repos/engrmosaddaqur/BD-FM-Radio/releases/latest';

export interface RemoteChannelsManifest {
  version?: number;
  updatedAt?: string;
  stations: Station[];
}

export interface UpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'unknown';
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string;
  releaseNotes?: string;
}

function normalizeStationList(base: Station[], remote: Station[]): Station[] {
  const byId = new Map<string, Station>();
  for (const s of base) {
    byId.set(s.id, s);
  }
  for (const r of remote) {
    if (!r || typeof r.id !== 'string' || typeof r.streamUrl !== 'string') continue;
    const raw = r as unknown as Record<string, unknown>;
    if (
      raw.isYouTube === true ||
      raw.region === 'YouTube Radio' ||
      r.id.startsWith('yt-') ||
      /youtube\.com|youtu\.be/i.test(r.streamUrl)
    ) {
      continue;
    }
    const prev = byId.get(r.id);
    if (prev) {
      byId.set(r.id, { ...prev, ...r });
    } else if (r.name && r.frequency && Number.isFinite(r.freqValue)) {
      byId.set(r.id, r);
    }
  }
  return Array.from(byId.values());
}

export function loadCachedStations(baseStations: Station[]): Station[] {
  try {
    localStorage.removeItem('deshwave_remote_channels_v1');
    localStorage.removeItem('deshwave_remote_channels_v2');
    localStorage.removeItem('deshwave_remote_channels_v3');
    localStorage.removeItem('deshwave_remote_channels_v4');
    localStorage.removeItem('deshwave_remote_channels_v5');
    const raw = localStorage.getItem(REMOTE_CHANNELS_CACHE_KEY);
    if (!raw) return baseStations;
    const parsed = JSON.parse(raw) as RemoteChannelsManifest;
    if ((parsed?.version ?? 1) >= 6 && Array.isArray(parsed?.stations) && parsed.stations.length > 0) {
      return normalizeStationList(baseStations, parsed.stations);
    }
  } catch {
    // Ignore invalid local cache
  }
  return baseStations;
}

export async function fetchRemoteChannelUpdates(
  baseStations: Station[]
): Promise<{ stations: Station[]; updated: boolean; count: number }> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 5500);
  try {
    const res = await fetch(REMOTE_CHANNELS_URL, {
      signal: ctrl.signal,
      cache: 'no-cache',
    });
    window.clearTimeout(timer);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const manifest = (await res.json()) as RemoteChannelsManifest;
    if (
      (manifest?.version ?? 1) < 6 ||
      !Array.isArray(manifest?.stations) ||
      manifest.stations.length === 0
    ) {
      return { stations: baseStations, updated: false, count: baseStations.length };
    }
    try {
      localStorage.setItem(REMOTE_CHANNELS_CACHE_KEY, JSON.stringify(manifest));
    } catch {
      // Ignore storage quota
    }
    const merged = normalizeStationList(baseStations, manifest.stations);
    return { stations: merged, updated: true, count: merged.length };
  } catch {
    window.clearTimeout(timer);
    return { stations: loadCachedStations(baseStations), updated: false, count: baseStations.length };
  }
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export async function checkLatestApkRelease(): Promise<UpdateCheckResult> {
  const fallbackUrl = 'https://github.com/engrmosaddaqur/BD-FM-Radio/releases/latest';
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_API, {
      signal: ctrl.signal,
      headers: { Accept: 'application/vnd.github+json' },
    });
    window.clearTimeout(timer);
    if (!res.ok) {
      return {
        status: 'unknown',
        currentVersion: APP_VERSION,
        latestVersion: null,
        releaseUrl: fallbackUrl,
      };
    }
    const json = (await res.json()) as {
      tag_name?: string;
      name?: string;
      html_url?: string;
      body?: string;
    };
    const tag = (json.tag_name || '').trim();
    const versionMatch = tag.match(/(\d+\.\d+\.\d+)/) || (json.name || '').match(/(\d+\.\d+\.\d+)/);
    const latestVersion = versionMatch ? versionMatch[1] : tag || null;
    const apkDirectUrl =
      'https://github.com/engrmosaddaqur/BD-FM-Radio/releases/latest/download/BD-FM-Radio.apk';

    if (latestVersion && /^\d+\.\d+/.test(latestVersion)) {
      const cmp = compareSemver(latestVersion, APP_VERSION);
      return {
        status: cmp > 0 ? 'update-available' : 'up-to-date',
        currentVersion: APP_VERSION,
        latestVersion,
        releaseUrl: cmp > 0 ? apkDirectUrl : json.html_url || fallbackUrl,
        releaseNotes: json.body?.slice(0, 140),
      };
    }
    return {
      status: 'up-to-date',
      currentVersion: APP_VERSION,
      latestVersion: tag || APP_VERSION,
      releaseUrl: json.html_url || fallbackUrl,
    };
  } catch {
    window.clearTimeout(timer);
    return {
      status: 'unknown',
      currentVersion: APP_VERSION,
      latestVersion: null,
      releaseUrl: fallbackUrl,
    };
  }
}
