import { spawn } from 'child_process';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { createServer as createViteServer } from 'vite';

const isProduction = process.env.NODE_ENV === 'production';

function resolvePort(): number {
  const portFlagIdx = process.argv.findIndex((arg) => arg === '--port' || arg.startsWith('--port='));
  if (portFlagIdx !== -1) {
    const arg = process.argv[portFlagIdx];
    const raw = arg.includes('=') ? arg.split('=')[1] : process.argv[portFlagIdx + 1];
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (!isProduction) {
    return Number(process.env.DEFAULT_APP_PORT || 3000);
  }
  return Number(process.env.PORT || 3000);
}

const PORT = resolvePort();

function isAllowedPublicStreamUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    // Block loopback, link-local metadata, and RFC1918 private networks
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('169.254.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractJsonAfterMarkers(html: string, markers: string[]): string | null {
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx === -1) continue;
    const start = html.indexOf('{', idx + marker.length);
    if (start === -1) continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          return html.slice(start, i + 1);
        }
      }
    }
  }
  return null;
}

function pipeHlsAudioOnly(
  targetUrl: string,
  req: express.Request,
  res: express.Response,
  customUserAgent?: string
) {
  const ua =
    customUserAgent ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36';
  const ffArgs = ['-hide_banner', '-loglevel', 'error', '-user_agent', ua];

  try {
    const parsedHost = new URL(targetUrl).hostname.toLowerCase();
    if (parsedHost.endsWith('emonsa4.workers.dev')) {
      ffArgs.push(
        '-headers',
        'Referer: https://obiramtvlive.pages.dev/\r\nOrigin: https://obiramtvlive.pages.dev\r\n'
      );
    } else if (parsedHost.endsWith('jagobd.com.bd') || parsedHost.includes('jagobd')) {
      ffArgs.push('-headers', 'Referer: https://www.jagobd.com/\r\n');
    }
  } catch {
    // Ignore URL parse error
  }

  ffArgs.push(
    '-probesize',
    '65536',
    '-analyzeduration',
    '2000000',
    '-reconnect',
    '1',
    '-reconnect_streamed',
    '1',
    '-reconnect_on_network_error',
    '1',
    '-reconnect_delay_max',
    '3',
    '-i',
    targetUrl,
    '-vn',
    '-ac',
    '2',
    '-af',
    'highpass=f=45,acompressor=threshold=-20dB:ratio=3:attack=5:release=80:makeup=3,alimiter=limit=0.95',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '192k',
    '-ar',
    '44100',
    '-f',
    'mp3',
    'pipe:1'
  );

  const ff = spawn('ffmpeg', ffArgs, { shell: false });

  let headersSent = false;
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    try {
      ff.kill('SIGKILL');
    } catch {
      // Ignore already exited
    }
  };

  req.on('close', cleanup);

  const startupTimeout = setTimeout(() => {
    if (!headersSent) {
      cleanup();
      if (!res.headersSent) {
        res.status(504).json({ error: 'TV audio stream timed out' });
      }
    }
  }, 18000);

  ff.stdout.on('data', (chunk: Buffer) => {
    if (!headersSent) {
      clearTimeout(startupTimeout);
      headersSent = true;
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    if (!res.writableEnded) {
      res.write(chunk);
    }
  });

  ff.stderr.on('data', () => {
    // Suppress verbose ffmpeg stderr warnings
  });

  ff.on('error', () => {
    clearTimeout(startupTimeout);
    if (!res.headersSent) {
      res.status(502).json({ error: 'Audio extractor unavailable' });
    } else if (!res.writableEnded) {
      res.end();
    }
  });

  ff.on('close', () => {
    clearTimeout(startupTimeout);
    if (!headersSent && !res.headersSent) {
      res.status(502).json({ error: 'Could not extract audio from TV stream' });
    } else if (!res.writableEnded) {
      res.end();
    }
  });
}

async function startServer() {
  const app = express();

  // Audio-only extractor for live Bangladeshi TV HLS streams (behaves like FM radio)
  app.get('/api/tv-audio', (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const target = isAllowedPublicStreamUrl(rawUrl);

    if (!target) {
      res.status(400).json({ error: 'Invalid or disallowed stream URL' });
      return;
    }

    pipeHlsAudioOnly(target.toString(), req, res);
  });

  // Live FM audio stream relay to bypass browser Mixed Content (HTTP->HTTPS) and CORS limits
  app.get('/api/stream', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const target = isAllowedPublicStreamUrl(rawUrl);

    if (!target) {
      res.status(400).json({ error: 'Invalid or disallowed stream URL' });
      return;
    }

    if (target.pathname.toLowerCase().includes('.m3u8')) {
      pipeHlsAudioOnly(target.toString(), req, res);
      return;
    }

    const controller = new AbortController();
    const connectTimeout = setTimeout(() => controller.abort(), 10000);

    req.on('close', () => {
      clearTimeout(connectTimeout);
      controller.abort();
    });

    try {
      const upstream = await fetch(target.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
          Accept: 'audio/*, */*',
        },
        redirect: 'follow',
      });

      clearTimeout(connectTimeout);

      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status || 502).json({ error: 'Upstream station unavailable' });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      if (contentType.toLowerCase().includes('text/html')) {
        controller.abort();
        res.status(502).json({ error: 'Upstream returned web page instead of audio stream' });
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Access-Control-Allow-Origin', '*');

      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('stream/web').ReadableStream<Uint8Array>
      );
      nodeStream.on('error', () => {
        if (!res.writableEnded) {
          res.end();
        }
      });
      nodeStream.pipe(res);
    } catch {
      clearTimeout(connectTimeout);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Could not connect to FM stream' });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Cached IPTV directory search for adding live TV channels in audio-only radio mode
  interface TvDirectoryItem {
    id: string;
    name: string;
    category: string;
    country: string;
    streamUrl: string;
    logoUrl: string;
    searchText: string;
    isBanglaPriority: boolean;
  }

  let tvDirectoryCache: { fetchedAt: number; items: TvDirectoryItem[] } | null = null;
  let tvDirectoryFetchPromise: Promise<TvDirectoryItem[]> | null = null;

  function parseM3uPlaylist(
    m3uText: string,
    defaultCountry: string,
    priority: boolean
  ): TvDirectoryItem[] {
    const lines = m3uText.split(/\r?\n/);
    const out: TvDirectoryItem[] = [];
    let currentMeta: {
      name: string;
      category: string;
      logoUrl: string;
      tvgId: string;
    } | null = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('#EXTINF:')) {
        const commaIdx = line.lastIndexOf(',');
        const name = (commaIdx !== -1 ? line.slice(commaIdx + 1) : 'Live TV')
          .replace(/\s*\(\d+p\)\s*/gi, ' ')
          .replace(/\s*\[Not 24\/7\]\s*/gi, '')
          .trim();
        const groupMatch = line.match(/group-title="([^"]*)"/i);
        const logoMatch = line.match(/tvg-logo="([^"]*)"/i);
        const idMatch = line.match(/tvg-id="([^"]*)"/i);
        currentMeta = {
          name: name || 'Live TV Channel',
          category: (groupMatch?.[1] || 'General').split(';')[0].trim() || 'General',
          logoUrl: logoMatch?.[1]?.trim() || '',
          tvgId: idMatch?.[1]?.trim() || '',
        };
      } else if (!line.startsWith('#') && currentMeta) {
        if (/^https?:\/\//i.test(line)) {
          const idSlug = `${currentMeta.tvgId || currentMeta.name}-${line}`
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .slice(0, 64);
          out.push({
            id: `tv-dir-${idSlug}`,
            name: currentMeta.name,
            category: currentMeta.category,
            country: defaultCountry,
            streamUrl: line,
            logoUrl: currentMeta.logoUrl,
            searchText: `${currentMeta.name} ${currentMeta.category} ${currentMeta.tvgId} ${defaultCountry}`.toLowerCase(),
            isBanglaPriority: priority,
          });
        }
        currentMeta = null;
      }
    }
    return out;
  }

  async function loadTvDirectory(): Promise<TvDirectoryItem[]> {
    const now = Date.now();
    if (tvDirectoryCache && now - tvDirectoryCache.fetchedAt < 15 * 60 * 1000) {
      return tvDirectoryCache.items;
    }
    if (tvDirectoryFetchPromise) {
      return tvDirectoryFetchPromise;
    }

    tvDirectoryFetchPromise = (async () => {
      const merged: TvDirectoryItem[] = [];
      const seenUrls = new Set<string>();

      try {
        const localJsonPath = path.resolve(process.cwd(), 'public', 'channels.json');
        if (fs.existsSync(localJsonPath)) {
          const parsedJson = JSON.parse(fs.readFileSync(localJsonPath, 'utf8')) as {
            stations?: Array<{
              id: string;
              name: string;
              genre?: string;
              city?: string;
              streamUrl?: string;
              isTvAudio?: boolean;
              isYouTube?: boolean;
            }>;
          };
          for (const st of parsedJson.stations ?? []) {
            if (!st.isTvAudio || st.isYouTube || !st.streamUrl || seenUrls.has(st.streamUrl)) continue;
            seenUrls.add(st.streamUrl);
            merged.push({
              id: `tv-dir-local-${st.id}`,
              name: st.name.replace(/\s+Audio$/i, ''),
              category: st.genre || 'Bangladesh TV',
              country: st.city || 'Bangladesh',
              streamUrl: st.streamUrl,
              logoUrl: '',
              searchText: `${st.name} ${st.genre ?? ''} ${st.city ?? ''} bangladesh tv`.toLowerCase(),
              isBanglaPriority: true,
            });
          }
        }
      } catch {
        // Ignore local manifest parse errors
      }

      const sources: Array<{ url: string; label: string; priority: boolean }> = [
        { url: 'https://iptv-org.github.io/iptv/countries/bd.m3u', label: 'Bangladesh', priority: true },
        { url: 'https://iptv-org.github.io/iptv/languages/ben.m3u', label: 'Bangla', priority: true },
        { url: 'https://iptv-org.github.io/iptv/index.m3u', label: 'Global TV', priority: false },
      ];

      for (const src of sources) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 9000);
        try {
          const resp = await fetch(src.url, { signal: controller.signal });
          clearTimeout(timeout);
          if (!resp.ok) continue;
          const text = await resp.text();
          const parsed = parseM3uPlaylist(text, src.label, src.priority);
          for (const item of parsed) {
            if (seenUrls.has(item.streamUrl)) continue;
            seenUrls.add(item.streamUrl);
            merged.push(item);
          }
        } catch {
          clearTimeout(timeout);
        }
      }

      if (merged.length > 0) {
        tvDirectoryCache = { fetchedAt: Date.now(), items: merged };
      }
      tvDirectoryFetchPromise = null;
      return merged;
    })();

    return tvDirectoryFetchPromise;
  }

  app.get('/api/tv-search', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!rawQuery) {
      res.status(400).json({ error: 'Missing TV search query', results: [] });
      return;
    }

    try {
      const directory = await loadTvDirectory();
      const tokens = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);
      const scored: Array<{ score: number; item: TvDirectoryItem }> = [];

      for (const item of directory) {
        const lowerName = item.name.toLowerCase();
        const matchesAll = tokens.every((t) => item.searchText.includes(t));
        if (!matchesAll) continue;
        let score = 0;
        if (lowerName === rawQuery.toLowerCase()) score += 100;
        if (lowerName.startsWith(tokens[0])) score += 35;
        if (item.isBanglaPriority) score += 25;
        if (item.streamUrl.startsWith('https://')) score += 10;
        scored.push({ score, item });
      }

      scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));

      const results = scored.slice(0, 18).map(({ item }) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        country: item.country,
        streamUrl: item.streamUrl,
        logoUrl: item.logoUrl,
      }));

      res.json({ results });
    } catch {
      res.status(502).json({ error: 'TV directory unavailable', results: [] });
    }
  });

  app.get('/api/tv-suggest', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    try {
      const directory = await loadTvDirectory();
      if (!rawQuery) {
        const defaults = directory
          .filter((item) => item.isBanglaPriority)
          .slice(0, 8)
          .map(({ id, name, category, country, streamUrl, logoUrl }) => ({
            id,
            name,
            category,
            country,
            streamUrl,
            logoUrl,
          }));
        res.json({ suggestions: defaults });
        return;
      }

      const tokens = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);
      const scored: Array<{ score: number; item: TvDirectoryItem }> = [];
      for (const item of directory) {
        const lowerName = item.name.toLowerCase();
        if (!tokens.every((t) => item.searchText.includes(t))) continue;
        let score = 0;
        if (lowerName === rawQuery.toLowerCase()) score += 100;
        if (lowerName.startsWith(tokens[0])) score += 45;
        if (lowerName.includes(tokens[0])) score += 20;
        if (item.isBanglaPriority) score += 25;
        if (item.streamUrl.startsWith('https://')) score += 10;
        scored.push({ score, item });
      }
      scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
      const suggestions = scored.slice(0, 8).map(({ item }) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        country: item.country,
        streamUrl: item.streamUrl,
        logoUrl: item.logoUrl,
      }));
      res.json({ suggestions });
    } catch {
      res.json({ suggestions: [] });
    }
  });

  const ytSuggestCache = new Map<string, { fetchedAt: number; suggestions: string[] }>();

  app.get('/api/yt-suggest', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (!rawQuery) {
      res.json({
        suggestions: [
          'Bangla Folk Songs',
          'Coke Studio Bangla',
          'Lofi Hip Hop Radio',
          'Bangla Classic Songs',
          'Atif Aslam Hits',
          'Quran Tilawat Calm',
        ],
      });
      return;
    }

    const cacheKey = rawQuery.toLowerCase();
    const cached = ytSuggestCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < 5 * 60 * 1000) {
      res.json({ suggestions: cached.suggestions });
      return;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1800);
    try {
      const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(rawQuery)}`;
      const resp = await fetch(url, {
        signal: ctrl.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        },
      });
      clearTimeout(timer);
      if (!resp.ok) {
        res.json({ suggestions: [] });
        return;
      }
      const data = (await resp.json()) as unknown[];
      const list = Array.isArray(data?.[1])
        ? (data[1] as unknown[])
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .slice(0, 8)
        : [];
      ytSuggestCache.set(cacheKey, { fetchedAt: Date.now(), suggestions: list });
      if (ytSuggestCache.size > 200) {
        const firstKey = ytSuggestCache.keys().next().value;
        if (firstKey) ytSuggestCache.delete(firstKey);
      }
      res.json({ suggestions: list });
    } catch {
      clearTimeout(timer);
      res.json({ suggestions: [] });
    }
  });

  // Cached capability check so web clients know whether direct YouTube audio works on this host
  let ytCapabilityCache: { checkedAt: number; supported: boolean } | null = null;
  let ytCapabilityProbe: Promise<boolean> | null = null;
  const ytAudioFailCache = new Map<string, number>();

  const probeYtCapability = async (): Promise<boolean> => {
    if (ytCapabilityCache && Date.now() - ytCapabilityCache.checkedAt < 10 * 60 * 1000) {
      return ytCapabilityCache.supported;
    }
    if (ytCapabilityProbe) return ytCapabilityProbe;
    ytCapabilityProbe = (async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2200);
      try {
        const resp = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
          method: 'POST',
          signal: ctrl.signal,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent':
              'com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12; en_US) gzip',
            'X-YouTube-Client-Name': '28',
            'X-YouTube-Client-Version': '1.62.27',
          },
          body: JSON.stringify({
            videoId: '88TBJ4hLqdI',
            context: {
              client: {
                clientName: 'ANDROID_VR',
                clientVersion: '1.62.27',
                androidSdkVersion: 32,
                hl: 'en',
                gl: 'US',
              },
            },
          }),
        });
        clearTimeout(timer);
        if (!resp.ok) {
          ytCapabilityCache = { checkedAt: Date.now(), supported: false };
          return false;
        }
        const payload = (await resp.json()) as {
          playabilityStatus?: { status?: string };
          streamingData?: { hlsManifestUrl?: string; adaptiveFormats?: unknown[] };
        };
        const supported =
          payload.playabilityStatus?.status === 'OK' &&
          Boolean(
            payload.streamingData?.hlsManifestUrl ||
              (payload.streamingData?.adaptiveFormats?.length ?? 0) > 0
          );
        ytCapabilityCache = { checkedAt: Date.now(), supported };
        return supported;
      } catch {
        clearTimeout(timer);
        ytCapabilityCache = { checkedAt: Date.now(), supported: false };
        return false;
      } finally {
        ytCapabilityProbe = null;
      }
    })();
    return ytCapabilityProbe;
  };

  void probeYtCapability();

  app.get('/api/yt-capability', async (_req, res) => {
    const supported = await probeYtCapability();
    res.json({ supported });
  });

  // Fast-fail native audio extractor for YouTube when running on non-blocked/compatible videos
  app.get('/api/yt-audio', async (req, res) => {
    const rawId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const probeOnly = req.query.probe === '1';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(rawId)) {
      res.status(400).json({ error: 'Invalid YouTube video ID' });
      return;
    }

    const lastFailAt = ytAudioFailCache.get(rawId);
    if (lastFailAt && Date.now() - lastFailAt < 3 * 60 * 1000) {
      res.status(503).json({ error: 'Direct YouTube audio unavailable for this video' });
      return;
    }

    try {
      let visitorData = '';
      try {
        const embedCtrl = new AbortController();
        const embedTimer = setTimeout(() => embedCtrl.abort(), 1600);
        const embedResp = await fetch(`https://www.youtube.com/embed/${rawId}`, {
          signal: embedCtrl.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          },
        });
        clearTimeout(embedTimer);
        if (embedResp.ok) {
          const html = await embedResp.text();
          const m = html.match(/"visitorData"\s*:\s*"([^"]+)"/);
          if (m?.[1]) visitorData = m[1];
        }
      } catch {
        // Proceed without visitorData
      }

      const clients = [
        {
          clientName: 'ANDROID_VR',
          clientVersion: '1.62.27',
          androidSdkVersion: 32,
          userAgent: 'com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12; en_US) gzip',
          clientId: '28',
        },
        {
          clientName: 'IOS',
          clientVersion: '20.10.4',
          userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)',
          clientId: '5',
        },
      ];

      const tryClient = async (
        c: (typeof clients)[number]
      ): Promise<{ url: string; userAgent: string } | null> => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 2000);
        try {
          const resp = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
            method: 'POST',
            signal: ctrl.signal,
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': c.userAgent,
              'X-YouTube-Client-Name': c.clientId,
              'X-YouTube-Client-Version': c.clientVersion,
              ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
            },
            body: JSON.stringify({
              videoId: rawId,
              contentCheckOk: true,
              racyCheckOk: true,
              context: {
                client: {
                  clientName: c.clientName,
                  clientVersion: c.clientVersion,
                  hl: 'en',
                  gl: 'US',
                  ...(c.androidSdkVersion ? { androidSdkVersion: c.androidSdkVersion } : {}),
                  ...(visitorData ? { visitorData } : {}),
                },
              },
            }),
          });
          clearTimeout(timer);
          if (!resp.ok) return null;
          const payload = (await resp.json()) as {
            playabilityStatus?: { status?: string };
            streamingData?: {
              hlsManifestUrl?: string;
              adaptiveFormats?: Array<{ mimeType?: string; url?: string; bitrate?: number }>;
              formats?: Array<{ mimeType?: string; url?: string; bitrate?: number }>;
            };
          };
          if (payload.playabilityStatus?.status !== 'OK' && payload.playabilityStatus?.status !== 'LIVE_STREAM_OFFLINE') {
            return null;
          }
          const audioFormats = (payload.streamingData?.adaptiveFormats ?? [])
            .filter((f) => typeof f.url === 'string' && f.mimeType?.startsWith('audio/'))
            .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
          const candidate =
            audioFormats[0]?.url ||
            payload.streamingData?.hlsManifestUrl ||
            payload.streamingData?.formats?.find((f) => typeof f.url === 'string')?.url ||
            '';
          if (candidate && isAllowedPublicStreamUrl(candidate)) {
            return { url: candidate, userAgent: c.userAgent };
          }
          return null;
        } catch {
          clearTimeout(timer);
          return null;
        }
      };

      const clientResults = await Promise.all(clients.map((c) => tryClient(c)));
      const resolved = clientResults.find((item): item is { url: string; userAgent: string } =>
        Boolean(item?.url)
      );

      if (!resolved) {
        ytAudioFailCache.set(rawId, Date.now());
        res.status(503).json({ error: 'Direct YouTube audio unavailable on server IP' });
        return;
      }

      if (probeOnly) {
        res.json({ ok: true });
        return;
      }

      pipeHlsAudioOnly(resolved.url, req, res, resolved.userAgent);
    } catch {
      if (!res.headersSent) {
        res.status(503).json({ error: 'Direct YouTube audio unavailable' });
      }
    }
  });

  // Resolve YouTube video title/channel via oEmbed + watch metadata fallback for FM Radio display
  app.get('/api/yt-info', async (req, res) => {
    const rawId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(rawId)) {
      res.status(400).json({ error: 'Invalid YouTube video ID' });
      return;
    }

    const decodeEntities = (text: string) =>
      text
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));

    let title = '';
    let channel = '';
    let thumbnailUrl = `https://i.ytimg.com/vi/${rawId}/hqdefault.jpg`;

    try {
      const resp = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${rawId}`)}&format=json`
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
          html?: string;
        };
        if (data.title?.trim()) {
          title = data.title.trim();
        } else if (data.html) {
          const titleMatch = data.html.match(/\btitle="([^"]+)"/i);
          if (titleMatch?.[1]) {
            title = decodeEntities(titleMatch[1]).trim();
          }
        }
        if (data.author_name?.trim()) {
          channel = data.author_name.trim();
        }
        if (data.thumbnail_url?.trim()) {
          thumbnailUrl = data.thumbnail_url.trim();
        }
      }
    } catch {
      // Fallback below
    }

    if (!title || !channel) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const watchResp = await fetch(`https://www.youtube.com/watch?v=${rawId}`, {
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        clearTimeout(timeout);
        if (watchResp.ok) {
          const html = await watchResp.text();
          const playerJson = extractJsonAfterMarkers(html, [
            'var ytInitialPlayerResponse = ',
            'window["ytInitialPlayerResponse"] = ',
            "window['ytInitialPlayerResponse'] = ",
          ]);
          if (playerJson) {
            const playerData = JSON.parse(playerJson) as {
              videoDetails?: { title?: string; author?: string };
            };
            if (!title && playerData.videoDetails?.title?.trim()) {
              title = playerData.videoDetails.title.trim();
            }
            if (!channel && playerData.videoDetails?.author?.trim()) {
              channel = playerData.videoDetails.author.trim();
            }
          }
          if (!title) {
            const docTitle = html.match(/<title>([^<]+)<\/title>/i)?.[1];
            if (docTitle) {
              const cleaned = decodeEntities(docTitle).replace(/\s*-\s*YouTube\s*$/i, '').trim();
              if (cleaned && cleaned.toLowerCase() !== 'youtube') {
                title = cleaned;
              }
            }
          }
        }
      } catch {
        clearTimeout(timeout);
      }
    }

    res.json({
      videoId: rawId,
      title: title || `YouTube Radio (${rawId})`,
      channel: channel || 'YouTube Radio',
      thumbnailUrl,
    });
  });

  // Search public YouTube videos/live radio feeds for tuning
  type YtSearchPayload = {
    contents?: {
      twoColumnSearchResultsRenderer?: {
        primaryContents?: {
          sectionListRenderer?: {
            contents?: Array<{
              itemSectionRenderer?: {
                contents?: Array<{
                  videoRenderer?: {
                    videoId?: string;
                    title?: { runs?: Array<{ text?: string }>; simpleText?: string };
                    ownerText?: { runs?: Array<{ text?: string }> };
                    longBylineText?: { runs?: Array<{ text?: string }> };
                    lengthText?: { simpleText?: string };
                    badges?: Array<{ metadataBadgeRenderer?: { label?: string } }>;
                  };
                  lockupViewModel?: {
                    contentId?: string;
                    contentType?: string;
                    contentImage?: {
                      thumbnailViewModel?: {
                        overlays?: Array<{
                          thumbnailBottomOverlayViewModel?: {
                            badges?: Array<{
                              thumbnailBadgeViewModel?: { text?: string; badgeStyle?: string };
                            }>;
                          };
                        }>;
                      };
                    };
                    metadata?: {
                      lockupMetadataViewModel?: {
                        title?: { content?: string };
                        metadata?: {
                          contentMetadataViewModel?: {
                            metadataRows?: Array<{
                              metadataParts?: Array<{
                                text?: { content?: string };
                              }>;
                            }>;
                          };
                        };
                      };
                    };
                  };
                }>;
              };
            }>;
          };
        };
      };
    };
  };

  function extractYtSearchResults(data: YtSearchPayload | null | undefined) {
    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents ?? [];
    const results: Array<{
      videoId: string;
      title: string;
      channel: string;
      durationLabel: string;
      isLive: boolean;
      thumbnailUrl: string;
    }> = [];
    const seenIds = new Set<string>();

    for (const sec of sections) {
      const items = sec.itemSectionRenderer?.contents ?? [];
      for (const item of items) {
        if (item.videoRenderer?.videoId) {
          const v = item.videoRenderer;
          const videoId = v.videoId;
          if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seenIds.has(videoId)) continue;
          const title =
            v.title?.runs?.map((r) => r.text ?? '').join('').trim() ||
            v.title?.simpleText?.trim() ||
            '';
          if (!title) continue;
          seenIds.add(videoId);
          const channel =
            v.ownerText?.runs?.[0]?.text?.trim() ||
            v.longBylineText?.runs?.[0]?.text?.trim() ||
            'YouTube';
          const isLive = Boolean(
            v.badges?.some((b) => /LIVE/i.test(b.metadataBadgeRenderer?.label ?? ''))
          );
          const durationLabel = isLive ? 'LIVE' : v.lengthText?.simpleText?.trim() || '';
          results.push({
            videoId,
            title,
            channel,
            durationLabel,
            isLive,
            thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          });
        } else if (item.lockupViewModel?.contentId) {
          const vm = item.lockupViewModel;
          const videoId = vm.contentId;
          if (
            !videoId ||
            !/^[a-zA-Z0-9_-]{11}$/.test(videoId) ||
            vm.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' ||
            seenIds.has(videoId)
          ) {
            continue;
          }
          const title = vm.metadata?.lockupMetadataViewModel?.title?.content?.trim() || '';
          if (!title) continue;
          seenIds.add(videoId);
          const channel =
            vm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel
              ?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content?.trim() || 'YouTube';
          const badgeText =
            vm.contentImage?.thumbnailViewModel?.overlays?.[0]?.thumbnailBottomOverlayViewModel
              ?.badges?.[0]?.thumbnailBadgeViewModel?.text?.trim() || '';
          const isLive = /\bLIVE\b/i.test(badgeText);
          results.push({
            videoId,
            title,
            channel,
            durationLabel: isLive ? 'LIVE' : badgeText,
            isLive,
            thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          });
        }
        if (results.length >= 12) break;
      }
      if (results.length >= 12) break;
    }

    return results;
  }

  app.get('/api/yt-search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!query) {
      res.status(400).json({ error: 'Missing search query' });
      return;
    }

    try {
      let results: ReturnType<typeof extractYtSearchResults> = [];

      // 1. Primary: Innertube WEB search endpoint (immune to HTML A/B script rewrites)
      const apiCtrl = new AbortController();
      const apiTimer = setTimeout(() => apiCtrl.abort(), 7000);
      try {
        const apiResp = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
          method: 'POST',
          signal: apiCtrl.signal,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
            'X-YouTube-Client-Name': '1',
            'X-YouTube-Client-Version': '2.20250312.01.00',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          body: JSON.stringify({
            query,
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: '2.20250312.01.00',
                hl: 'en',
                gl: 'US',
              },
            },
          }),
        });
        clearTimeout(apiTimer);
        if (apiResp.ok) {
          const payload = (await apiResp.json()) as YtSearchPayload;
          results = extractYtSearchResults(payload);
        }
      } catch {
        clearTimeout(apiTimer);
      }

      // 2. Fallback: scrape search HTML via brace-balanced JSON extraction
      if (results.length === 0) {
        const htmlCtrl = new AbortController();
        const htmlTimer = setTimeout(() => htmlCtrl.abort(), 7000);
        try {
          const resp = await fetch(
            `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
            {
              signal: htmlCtrl.signal,
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9',
              },
            }
          );
          clearTimeout(htmlTimer);
          if (resp.ok) {
            const html = await resp.text();
            const jsonText = extractJsonAfterMarkers(html, [
              'var ytInitialData = ',
              'window["ytInitialData"] = ',
              "window['ytInitialData'] = ",
            ]);
            if (jsonText) {
              results = extractYtSearchResults(JSON.parse(jsonText) as YtSearchPayload);
            }
          }
        } catch {
          clearTimeout(htmlTimer);
        }
      }

      res.json({ results });
    } catch {
      res.status(502).json({ results: [] });
    }
  });

  // Resolve YouTube playlist metadata & tracks for audio-only FM playlist mode
  app.get('/api/yt-playlist', async (req, res) => {
    const listId = typeof req.query.list === 'string' ? req.query.list.trim() : '';
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(listId)) {
      res.status(400).json({ error: 'Invalid YouTube playlist ID' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      let jsonStr: string | null = null;
      const resp = await fetch(
        `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`,
        {
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        }
      );
      clearTimeout(timeout);
      if (resp.ok) {
        const html = await resp.text();
        jsonStr = extractJsonAfterMarkers(html, [
          'var ytInitialData = ',
          'window["ytInitialData"] = ',
          "window['ytInitialData'] = ",
        ]);
      }

      if (!jsonStr) {
        const browseCtrl = new AbortController();
        const browseTimer = setTimeout(() => browseCtrl.abort(), 8000);
        try {
          const browseResp = await fetch(
            'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false',
            {
              method: 'POST',
              signal: browseCtrl.signal,
              headers: {
                'Content-Type': 'application/json',
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
                'X-YouTube-Client-Name': '1',
                'X-YouTube-Client-Version': '2.20250312.01.00',
              },
              body: JSON.stringify({
                browseId: listId.startsWith('VL') ? listId : `VL${listId}`,
                context: {
                  client: {
                    clientName: 'WEB',
                    clientVersion: '2.20250312.01.00',
                    hl: 'en',
                    gl: 'US',
                  },
                },
              }),
            }
          );
          clearTimeout(browseTimer);
          if (browseResp.ok) {
            jsonStr = await browseResp.text();
          }
        } catch {
          clearTimeout(browseTimer);
        }
      }

      if (!jsonStr) {
        res.status(404).json({ error: 'Playlist tracks unavailable' });
        return;
      }

      const data = JSON.parse(jsonStr) as {
        metadata?: {
          playlistMetadataRenderer?: {
            title?: string;
          };
        };
        header?: {
          playlistHeaderRenderer?: {
            title?: { simpleText?: string };
            ownerText?: { runs?: Array<{ text?: string }> };
          };
          pageHeaderRenderer?: {
            pageTitle?: string;
          };
        };
        contents?: {
          twoColumnBrowseResultsRenderer?: {
            tabs?: Array<{
              tabRenderer?: {
                content?: {
                  sectionListRenderer?: {
                    contents?: Array<{
                      itemSectionRenderer?: {
                        contents?: Array<{
                          playlistVideoListRenderer?: {
                            contents?: Array<{
                              playlistVideoRenderer?: {
                                videoId?: string;
                                title?: { runs?: Array<{ text?: string }>; simpleText?: string };
                                shortBylineText?: { runs?: Array<{ text?: string }> };
                                lengthText?: { simpleText?: string };
                              };
                            }>;
                          };
                          lockupViewModel?: {
                            contentId?: string;
                            contentImage?: {
                              thumbnailViewModel?: {
                                overlays?: Array<{
                                  thumbnailBottomOverlayViewModel?: {
                                    badges?: Array<{
                                      thumbnailBadgeViewModel?: { text?: string };
                                    }>;
                                  };
                                }>;
                              };
                            };
                            metadata?: {
                              lockupMetadataViewModel?: {
                                title?: { content?: string };
                                metadata?: {
                                  contentMetadataViewModel?: {
                                    metadataRows?: Array<{
                                      metadataParts?: Array<{
                                        text?: { content?: string };
                                      }>;
                                    }>;
                                  };
                                };
                              };
                            };
                          };
                        }>;
                      };
                    }>;
                  };
                };
              };
            }>;
          };
        };
      };

      const playlistTitle =
        data.metadata?.playlistMetadataRenderer?.title?.trim() ||
        data.header?.playlistHeaderRenderer?.title?.simpleText?.trim() ||
        data.header?.pageHeaderRenderer?.pageTitle?.trim() ||
        'YouTube Playlist';
      const playlistChannel =
        data.header?.playlistHeaderRenderer?.ownerText?.runs?.[0]?.text?.trim() || 'YouTube';

      const tracks: Array<{
        videoId: string;
        title: string;
        channel: string;
        durationLabel: string;
        thumbnailUrl: string;
      }> = [];
      const seenIds = new Set<string>();

      const pushTrack = (
        videoId: string | undefined,
        title: string,
        channel: string,
        durationLabel: string
      ) => {
        if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seenIds.has(videoId)) return;
        const cleanTitle = title.trim();
        if (!cleanTitle || cleanTitle === '[Private video]' || cleanTitle === '[Deleted video]') return;
        seenIds.add(videoId);
        tracks.push({
          videoId,
          title: cleanTitle,
          channel: channel.trim() || playlistChannel,
          durationLabel: durationLabel.trim(),
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        });
      };

      const tabs = data.contents?.twoColumnBrowseResultsRenderer?.tabs ?? [];
      for (const tab of tabs) {
        const sections = tab.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
        for (const sec of sections) {
          const inner = sec.itemSectionRenderer?.contents ?? [];
          for (const entry of inner) {
            if (entry.lockupViewModel) {
              const vm = entry.lockupViewModel;
              const title = vm.metadata?.lockupMetadataViewModel?.title?.content ?? '';
              const channel =
                vm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel
                  ?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content ?? playlistChannel;
              const durationLabel =
                vm.contentImage?.thumbnailViewModel?.overlays?.[0]
                  ?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel
                  ?.text ?? '';
              pushTrack(vm.contentId, title, channel, durationLabel);
              if (tracks.length >= 60) break;
            }
            const items = entry.playlistVideoListRenderer?.contents ?? [];
            for (const item of items) {
              const v = item.playlistVideoRenderer;
              if (!v) continue;
              const title =
                v.title?.runs?.map((r) => r.text ?? '').join('').trim() ||
                v.title?.simpleText?.trim() ||
                '';
              const channel = v.shortBylineText?.runs?.[0]?.text?.trim() || playlistChannel;
              const durationLabel = v.lengthText?.simpleText?.trim() || '';
              pushTrack(v.videoId, title, channel, durationLabel);
              if (tracks.length >= 60) break;
            }
            if (tracks.length >= 60) break;
          }
          if (tracks.length >= 60) break;
        }
      }

      res.json({
        playlistId: listId,
        title: playlistTitle,
        channel: playlistChannel,
        tracks,
      });
    } catch {
      clearTimeout(timeout);
      res.status(502).json({ error: 'Failed to load YouTube playlist' });
    }
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BD FM Radio server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
