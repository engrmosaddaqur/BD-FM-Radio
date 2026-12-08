interface YTPlayerInstance {
  loadVideoById(videoId: string): void;
  loadPlaylist(options: { list: string; listType: 'playlist' | 'search'; index?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  getVideoData?(): { video_id?: string; title?: string; author?: string };
}

interface YTGlobal {
  Player: new (
    elementId: string,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

export interface YouTubePlayRequest {
  videoId?: string;
  playlistId?: string;
  searchQuery?: string;
  volume: number;
  isMuted: boolean;
}

export interface YouTubeDriverCallbacks {
  onState: (state: 'buffering' | 'playing' | 'paused' | 'ended', liveTitle: string | null) => void;
  onError: (message: string) => void;
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export class YouTubeAudioDriver {
  private apiPromise: Promise<YTGlobal> | null = null;
  private player: YTPlayerInstance | null = null;
  private playerReady = false;
  private readyTimeoutId: number | null = null;
  private activeToken = 0;
  private pendingRequest: YouTubePlayRequest | null = null;
  private callbacks: YouTubeDriverCallbacks;

  constructor(callbacks: YouTubeDriverCallbacks) {
    this.callbacks = callbacks;
  }

  private clearReadyTimeout() {
    if (this.readyTimeoutId !== null) {
      window.clearTimeout(this.readyTimeoutId);
      this.readyTimeoutId = null;
    }
  }

  private destroyHostElement() {
    this.clearReadyTimeout();
    this.player = null;
    this.playerReady = false;
    const container = document.getElementById('bd-fm-yt-audio-wrap');
    if (container && container.parentNode) {
      container.parentNode.removeChild(container);
    }
  }

  private ensureHostElement(): string {
    const id = 'bd-fm-yt-audio-host';
    let container = document.getElementById('bd-fm-yt-audio-wrap');
    if (!container) {
      container = document.createElement('div');
      container.id = 'bd-fm-yt-audio-wrap';
      container.setAttribute('aria-hidden', 'true');
      container.style.position = 'fixed';
      container.style.right = '0px';
      container.style.bottom = '0px';
      container.style.width = '1px';
      container.style.height = '1px';
      container.style.opacity = '0.001';
      container.style.pointerEvents = 'none';
      container.style.overflow = 'hidden';
      container.style.zIndex = '1';

      const target = document.createElement('div');
      target.id = id;
      container.appendChild(target);
      document.body.appendChild(container);
    }
    return id;
  }

  private loadApi(): Promise<YTGlobal> {
    if (window.YT?.Player) {
      return Promise.resolve(window.YT);
    }
    if (this.apiPromise) return this.apiPromise;

    this.apiPromise = new Promise<YTGlobal>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        this.apiPromise = null;
        reject(new Error('YouTube audio player timed out while loading.'));
      }, 12000);

      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        window.clearTimeout(timeout);
        if (typeof prevReady === 'function') prevReady();
        if (window.YT?.Player) {
          resolve(window.YT);
        } else {
          this.apiPromise = null;
          reject(new Error('YouTube IFrame API unavailable.'));
        }
      };

      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.onerror = () => {
          window.clearTimeout(timeout);
          this.apiPromise = null;
          reject(new Error('Could not reach YouTube audio player.'));
        };
        document.head.appendChild(script);
      }
    });

    return this.apiPromise;
  }

  private applyRequest(player: YTPlayerInstance, req: YouTubePlayRequest) {
    player.setVolume(Math.round(Math.max(0, Math.min(1, req.volume)) * 100));
    if (req.isMuted) {
      player.mute();
    } else {
      player.unMute();
    }

    if (req.videoId) {
      player.loadVideoById(req.videoId);
      try {
        player.playVideo();
      } catch {
        // Ignore if player starts asynchronously on state change
      }
    } else if (req.playlistId) {
      player.loadPlaylist({ list: req.playlistId, listType: 'playlist', index: 0 });
    } else if (req.searchQuery) {
      player.loadPlaylist({ list: req.searchQuery, listType: 'search', index: 0 });
    }
  }

  async play(req: YouTubePlayRequest): Promise<void> {
    const token = ++this.activeToken;
    this.pendingRequest = req;
    this.callbacks.onState('buffering', null);

    let YT: YTGlobal;
    try {
      YT = await this.loadApi();
    } catch (err) {
      if (token === this.activeToken) {
        this.callbacks.onError((err as Error)?.message || 'YouTube player failed to load.');
      }
      return;
    }

    if (token !== this.activeToken) return;

    if (this.player && this.playerReady) {
      this.applyRequest(this.player, req);
      return;
    }

    if (this.player && !this.playerReady) {
      // Wait for existing onReady (bounded by readyTimeoutId) to consume updated this.pendingRequest
      return;
    }

    const hostId = this.ensureHostElement();
    const playerVars: Record<string, string | number> = {
      autoplay: 1,
      controls: 0,
      disablekb: 1,
      enablejsapi: 1,
      fs: 0,
      iv_load_policy: 3,
      modestbranding: 1,
      playsinline: 1,
      rel: 0,
    };
    if (window.location.origin && window.location.origin.startsWith('http')) {
      playerVars.origin = window.location.origin;
    }
    if (req.playlistId) {
      playerVars.listType = 'playlist';
      playerVars.list = req.playlistId;
    } else if (req.searchQuery) {
      playerVars.listType = 'search';
      playerVars.list = req.searchQuery;
    }

    this.clearReadyTimeout();
    this.readyTimeoutId = window.setTimeout(() => {
      this.readyTimeoutId = null;
      if (!this.playerReady) {
        this.destroyHostElement();
        if (this.activeToken === token && this.pendingRequest) {
          this.callbacks.onError('YouTube player took too long to initialize.');
        }
      }
    }, 6500);

    this.player = new YT.Player(hostId, {
      width: 220,
      height: 160,
      videoId: req.videoId,
      playerVars,
      events: {
        onReady: (ev) => {
          this.clearReadyTimeout();
          this.playerReady = true;
          const latest = this.pendingRequest;
          if (!latest || this.activeToken === 0) return;
          this.applyRequest(ev.target, latest);
        },
        onStateChange: (ev) => {
          if (this.activeToken === 0) return;
          const S = window.YT?.PlayerState;
          if (!S) return;
          if (ev.data === S.BUFFERING) {
            this.callbacks.onState('buffering', null);
          } else if (ev.data === S.CUED) {
            if (this.pendingRequest) {
              try {
                ev.target.playVideo();
              } catch {
                // Ignore
              }
            }
          } else if (ev.data === S.PLAYING) {
            const title = ev.target.getVideoData?.()?.title?.trim() || null;
            this.callbacks.onState('playing', title);
          } else if (ev.data === S.PAUSED) {
            this.callbacks.onState('paused', null);
          } else if (ev.data === S.ENDED) {
            this.callbacks.onState('ended', null);
          }
        },
        onError: (ev) => {
          if (this.activeToken === 0) return;
          const msg =
            ev.data === 101 || ev.data === 150
              ? 'This YouTube owner disabled audio embedding — try another YouTube channel.'
              : ev.data === 100
                ? 'This YouTube video is private or unavailable.'
                : 'Could not stream this YouTube station right now.';
          this.callbacks.onError(msg);
        },
      },
    });
  }

  pause() {
    this.pendingRequest = null;
    if (this.player && this.playerReady) {
      try {
        this.player.pauseVideo();
      } catch {
        // Ignore
      }
    }
  }

  resume() {
    if (this.player && this.playerReady) {
      try {
        this.player.playVideo();
      } catch {
        // Ignore
      }
    }
  }

  stop() {
    this.activeToken++;
    this.pendingRequest = null;
    this.clearReadyTimeout();
    if (this.player && this.playerReady) {
      try {
        this.player.stopVideo();
      } catch {
        // Ignore
      }
    }
  }

  setVolume(volume: number, isMuted: boolean) {
    if (this.pendingRequest) {
      this.pendingRequest.volume = volume;
      this.pendingRequest.isMuted = isMuted;
    }
    if (this.player && this.playerReady) {
      try {
        this.player.setVolume(Math.round(Math.max(0, Math.min(1, volume)) * 100));
        if (isMuted) {
          this.player.mute();
        } else {
          this.player.unMute();
        }
      } catch {
        // Ignore
      }
    }
  }
}
