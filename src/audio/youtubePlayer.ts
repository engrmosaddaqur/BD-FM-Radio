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
  getPlayerState?(): number;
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
  private watchdogIntervalId: number | null = null;
  private loadNudgeTimeoutId: number | null = null;
  private pauseRecoveryTimeoutId: number | null = null;
  private pauseRecoveryCount = 0;
  private shouldBePlaying = false;
  private activeToken = 0;
  private pendingRequest: YouTubePlayRequest | null = null;
  private lastLoadedRequest: YouTubePlayRequest | null = null;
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

  private clearWatchdogTimers() {
    if (this.watchdogIntervalId !== null) {
      window.clearInterval(this.watchdogIntervalId);
      this.watchdogIntervalId = null;
    }
    if (this.loadNudgeTimeoutId !== null) {
      window.clearTimeout(this.loadNudgeTimeoutId);
      this.loadNudgeTimeoutId = null;
    }
    if (this.pauseRecoveryTimeoutId !== null) {
      window.clearTimeout(this.pauseRecoveryTimeoutId);
      this.pauseRecoveryTimeoutId = null;
    }
  }

  private startWatchdog() {
    if (this.watchdogIntervalId !== null || typeof window === 'undefined') return;
    this.watchdogIntervalId = window.setInterval(() => {
      if (!this.shouldBePlaying || !this.player || !this.playerReady || !window.YT?.PlayerState) {
        return;
      }
      try {
        const st = this.player.getPlayerState?.();
        const S = window.YT.PlayerState;
        if (st === S.PAUSED || st === S.CUED || st === S.UNSTARTED) {
          this.player.playVideo();
        }
      } catch {
        // Ignore transient state errors
      }
    }, 1000);
  }

  private destroyHostElement() {
    this.clearReadyTimeout();
    this.clearWatchdogTimers();
    this.shouldBePlaying = false;
    this.pauseRecoveryCount = 0;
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
      container.style.left = '0';
      container.style.top = '0';
      container.style.width = '320px';
      container.style.height = '180px';
      container.style.zIndex = '-1';
      container.style.opacity = '1';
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
    this.shouldBePlaying = true;
    this.pauseRecoveryCount = 0;
    this.lastLoadedRequest = req;
    this.startWatchdog();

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

    if (this.loadNudgeTimeoutId !== null) {
      window.clearTimeout(this.loadNudgeTimeoutId);
    }
    const nudgeToken = this.activeToken;
    this.loadNudgeTimeoutId = window.setTimeout(() => {
      this.loadNudgeTimeoutId = null;
      if (nudgeToken !== this.activeToken || !this.shouldBePlaying || !this.player || !window.YT?.PlayerState) {
        return;
      }
      try {
        const st = this.player.getPlayerState?.();
        const S = window.YT.PlayerState;
        if (st === S.CUED || st === S.UNSTARTED || st === S.PAUSED) {
          this.player.playVideo();
        }
      } catch {
        // Ignore
      }
    }, 900);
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
            if (this.shouldBePlaying || this.pendingRequest) {
              try {
                ev.target.playVideo();
              } catch {
                // Ignore
              }
            }
          } else if (ev.data === S.PLAYING) {
            this.pauseRecoveryCount = 0;
            if (this.pauseRecoveryTimeoutId !== null) {
              window.clearTimeout(this.pauseRecoveryTimeoutId);
              this.pauseRecoveryTimeoutId = null;
            }
            const title = ev.target.getVideoData?.()?.title?.trim() || null;
            this.callbacks.onState('playing', title);
          } else if (ev.data === S.PAUSED) {
            if (this.shouldBePlaying) {
              // Synchronously counter Chromium background/visibility auto-pause before grace window expires
              try {
                ev.target.playVideo();
              } catch {
                // Ignore
              }
              if (this.pauseRecoveryCount < 45) {
                this.pauseRecoveryCount += 1;
                if (this.pauseRecoveryTimeoutId !== null) {
                  window.clearTimeout(this.pauseRecoveryTimeoutId);
                }
                const retryToken = this.activeToken;
                this.pauseRecoveryTimeoutId = window.setTimeout(() => {
                  this.pauseRecoveryTimeoutId = null;
                  if (retryToken !== this.activeToken || !this.shouldBePlaying || !this.player) {
                    return;
                  }
                  try {
                    const st = this.player.getPlayerState?.();
                    if (st === S.PAUSED || st === S.CUED) {
                      this.player.playVideo();
                    }
                  } catch {
                    // Ignore
                  }
                }, 65);
              }
            }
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
    this.shouldBePlaying = true;
    this.pauseRecoveryCount = 0;
    this.pendingRequest = req;
    this.lastLoadedRequest = req;
    this.startWatchdog();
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
          this.shouldBePlaying = false;
          this.clearWatchdogTimers();
          this.callbacks.onError((err as Error)?.message || 'YouTube player failed to load.');
        }
      });
  }

  canResume(): boolean {
    return Boolean(this.player && this.playerReady && (this.pendingRequest || this.lastLoadedRequest));
  }

  pause() {
    this.shouldBePlaying = false;
    this.clearWatchdogTimers();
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
    this.shouldBePlaying = true;
    if (!this.pendingRequest && this.lastLoadedRequest) {
      this.pendingRequest = this.lastLoadedRequest;
    }
    this.startWatchdog();
    if (this.player && this.playerReady) {
      try {
        this.player.playVideo();
      } catch {
        // Ignore
      }
      const token = this.activeToken;
      window.setTimeout(() => {
        if (token !== this.activeToken || !this.shouldBePlaying || !this.player || !window.YT?.PlayerState) {
          return;
        }
        try {
          const st = this.player.getPlayerState?.();
          const S = window.YT.PlayerState;
          if (st === S.PAUSED || st === S.CUED || st === S.UNSTARTED) {
            this.player.playVideo();
          }
        } catch {
          // Ignore
        }
      }, 150);
    } else if (this.lastLoadedRequest) {
      this.play(this.lastLoadedRequest);
    }
  }

  stop() {
    this.activeToken++;
    this.shouldBePlaying = false;
    this.pauseRecoveryCount = 0;
    this.clearWatchdogTimers();
    this.pendingRequest = null;
    this.lastLoadedRequest = null;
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
    if (this.lastLoadedRequest) {
      this.lastLoadedRequest.volume = volume;
      this.lastLoadedRequest.isMuted = isMuted;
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
