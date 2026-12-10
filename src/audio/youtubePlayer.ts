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
    const host = document.getElementById('bd-fm-yt-audio-host');
    if (host && host.parentNode) {
      host.parentNode.removeChild(host);
    }
    const fallbackWrap = document.getElementById('bd-fm-yt-audio-wrap');
    if (fallbackWrap && fallbackWrap.parentNode) {
      fallbackWrap.parentNode.removeChild(fallbackWrap);
    }
  }

  private ensureHostElement(): string {
    const id = 'bd-fm-yt-audio-host';
    const mountSlot = document.getElementById('bd-fm-yt-audio-mount');
    if (mountSlot) {
      let target = document.getElementById(id);
      if (!target || target.parentNode !== mountSlot) {
        mountSlot.innerHTML = '';
        target = document.createElement('div');
        target.id = id;
        target.style.width = '100%';
        target.style.height = '100%';
        mountSlot.appendChild(target);
      }
      return id;
    }

    let container = document.getElementById('bd-fm-yt-audio-wrap');
    if (!container) {
      container = document.createElement('div');
      container.id = 'bd-fm-yt-audio-wrap';
      container.style.position = 'fixed';
      container.style.bottom = '0';
      container.style.right = '0';
      container.style.width = '2px';
      container.style.height = '2px';
      container.style.opacity = '0.01';
      container.style.pointerEvents = 'none';
      container.style.overflow = 'hidden';

      const target = document.createElement('div');
      target.id = id;
      target.style.width = '100%';
      target.style.height = '100%';
      container.appendChild(target);
      document.body.appendChild(container);
    }
    return id;
  }

  preload(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    void this.loadApi()
      .then((YT) => {
        if (!this.player) {
          this.createPlayerInstance(YT, undefined, true);
        }
      })
      .catch(() => {
        // Retry lazily when user taps Play
      });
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

  private createPlayerInstance(
    YT: YTGlobal,
    initialReq?: YouTubePlayRequest,
    isPrewarm = false
  ) {
    const hostId = this.ensureHostElement();
    const playerVars: Record<string, string | number> = {
      autoplay: isPrewarm ? 0 : 1,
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
    if (initialReq?.playlistId) {
      playerVars.listType = 'playlist';
      playerVars.list = initialReq.playlistId;
    } else if (initialReq?.searchQuery) {
      playerVars.listType = 'search';
      playerVars.list = initialReq.searchQuery;
    }

    const token = this.activeToken;
    this.clearReadyTimeout();
    if (!isPrewarm) {
      this.readyTimeoutId = window.setTimeout(() => {
        this.readyTimeoutId = null;
        if (!this.playerReady) {
          this.destroyHostElement();
          if (this.activeToken === token && this.pendingRequest) {
            this.callbacks.onError('YouTube player took too long to initialize.');
          }
        }
      }, 6500);
    }

    this.player = new YT.Player(hostId, {
      width: '100%',
      height: '100%',
      videoId: initialReq?.videoId,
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
          } else if (ev.data === S.CUED || ev.data === S.UNSTARTED) {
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
          if (this.activeToken === 0 || !this.pendingRequest) return;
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

  play(req: YouTubePlayRequest): void {
    const token = ++this.activeToken;
    this.pendingRequest = req;
    this.callbacks.onState('buffering', null);

    // Synchronous path when API & prewarmed player are already ready (preserves mobile tap gesture)
    if (this.player && this.playerReady) {
      this.applyRequest(this.player, req);
      return;
    }

    if (window.YT?.Player) {
      if (this.player && !this.playerReady) {
        // Wait for existing onReady to consume updated this.pendingRequest
        return;
      }
      this.createPlayerInstance(window.YT, req, false);
      return;
    }

    void this.loadApi()
      .then((YT) => {
        if (token !== this.activeToken) return;
        if (this.player && this.playerReady) {
          this.applyRequest(this.player, req);
          return;
        }
        if (this.player && !this.playerReady) {
          return;
        }
        this.createPlayerInstance(YT, req, false);
      })
      .catch((err) => {
        if (token === this.activeToken) {
          this.callbacks.onError((err as Error)?.message || 'YouTube player failed to load.');
        }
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
