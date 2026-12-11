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
            }>;
          };
          for (const st of parsedJson.stations ?? []) {
            if (!st.isTvAudio || !st.streamUrl || seenUrls.has(st.streamUrl)) continue;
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
