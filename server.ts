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

function pipeHlsAudioOnly(targetUrl: string, req: express.Request, res: express.Response) {
  const ffArgs = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-user_agent',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  ];

  try {
    const parsedHost = new URL(targetUrl).hostname.toLowerCase();
    if (parsedHost.endsWith('emonsa4.workers.dev')) {
      ffArgs.push('-headers', 'Referer: https://obiramtvlive.pages.dev/\r\n');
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
          'Icy-MetaData': '0',
        },
        redirect: 'follow',
      });

      clearTimeout(connectTimeout);

      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status || 502).json({ error: 'Upstream station unavailable' });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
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
          const playerMatch = html.match(/var ytInitialPlayerResponse = (\{.*?\});<\/script>/);
          if (playerMatch?.[1]) {
            const playerData = JSON.parse(playerMatch[1]) as {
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
  app.get('/api/yt-search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!query) {
      res.status(400).json({ error: 'Missing search query' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const resp = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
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
      if (!resp.ok) {
        res.status(502).json({ results: [] });
        return;
      }
      const html = await resp.text();
      const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
      if (!match?.[1]) {
        res.json({ results: [] });
        return;
      }

      const data = JSON.parse(match[1]) as {
        contents?: {
          twoColumnSearchResultsRenderer?: {
            primaryContents?: {
              sectionListRenderer?: {
                contents?: Array<{
                  itemSectionRenderer?: {
                    contents?: Array<{
                      videoRenderer?: {
                        videoId?: string;
                        title?: { runs?: Array<{ text?: string }> };
                        ownerText?: { runs?: Array<{ text?: string }> };
                        lengthText?: { simpleText?: string };
                        badges?: Array<{ metadataBadgeRenderer?: { label?: string } }>;
                      };
                    }>;
                  };
                }>;
              };
            };
          };
        };
      };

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

      for (const sec of sections) {
        const items = sec.itemSectionRenderer?.contents ?? [];
        for (const item of items) {
          const v = item.videoRenderer;
          if (!v?.videoId) continue;
          const title = v.title?.runs?.map((r) => r.text ?? '').join('').trim();
          if (!title) continue;
          const channel = v.ownerText?.runs?.[0]?.text?.trim() || 'YouTube';
          const isLive = Boolean(
            v.badges?.some((b) => /LIVE/i.test(b.metadataBadgeRenderer?.label ?? ''))
          );
          const durationLabel = isLive ? 'LIVE' : v.lengthText?.simpleText?.trim() || '';
          results.push({
            videoId: v.videoId,
            title,
            channel,
            durationLabel,
            isLive,
            thumbnailUrl: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
          });
          if (results.length >= 12) break;
        }
        if (results.length >= 12) break;
      }

      res.json({ results });
    } catch {
      clearTimeout(timeout);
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
      if (!resp.ok) {
        res.status(502).json({ error: 'Playlist unavailable' });
        return;
      }

      const html = await resp.text();
      const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
      if (!match?.[1]) {
        res.status(404).json({ error: 'Playlist tracks unavailable' });
        return;
      }

      const data = JSON.parse(match[1]) as {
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
