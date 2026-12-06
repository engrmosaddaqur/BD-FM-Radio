import { spawn } from 'child_process';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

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

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
