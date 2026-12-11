import Hls from 'hls.js';
import { saveRecording } from '../storage/recordingsDb';
import { AudioSourceMode, EqPreset, RecordingItem, Station, SynthProfile } from '../types/radio';
import { YouTubeAudioDriver } from './youtubePlayer';

export const APP_VERSION = '1.4.0';

type StatusCallback = (status: {
  isPlaying: boolean;
  isBuffering: boolean;
  isStaticOnly: boolean;
  isWebYouTubeActive: boolean;
  activeMode: 'live-stream' | 'studio-synth' | 'idle';
  liveTitle: string | null;
  errorMessage: string | null;
}) => void;

type NativeSyncCallback = (state: {
  stationId: string;
  isPlaying: boolean;
  isBuffering: boolean;
  liveTitle: string | null;
  errorMessage: string | null;
}) => void;

type RecordingCallback = (recState: {
  isRecording: boolean;
  durationSec: number;
  sizeBytes: number;
  stationName: string | null;
  error: string | null;
}) => void;

interface PlaybackStrategy {
  kind: 'proxy-webaudio' | 'hls-webaudio' | 'hls-opaque' | 'direct-webaudio' | 'direct-opaque';
  url: string;
}

interface BackgroundAudioPluginInterface {
  playNative(options: {
    stationId: string;
    stationName: string;
    frequency: string;
    showTitle: string;
    streamUrl: string;
    fallbackStreamUrl: string;
    isTvAudio: boolean;
    volume: number;
    isMuted: boolean;
    eqPreset: EqPreset;
    loudnessBoost: boolean;
    autoSkipOffline: boolean;
  }): Promise<void>;
  playYouTubeNative?(options: {
    stationId: string;
    stationName: string;
    frequency: string;
    showTitle: string;
    streamUrl: string;
    youtubeVideoId: string;
    inPlaylist?: boolean;
    volume: number;
    isMuted: boolean;
    eqPreset: EqPreset;
    loudnessBoost: boolean;
    autoSkipOffline: boolean;
  }): Promise<void>;
  setYouTubePlaylist?(options: { playlistJson: string; repeat: string }): Promise<void>;
  pauseNative(): Promise<void>;
  setQueue(options: { queueJson: string }): Promise<void>;
  setAudioParams(options: {
    volume?: number;
    isMuted?: boolean;
    eqPreset?: EqPreset;
    loudnessBoost?: boolean;
    autoSkipOffline?: boolean;
  }): Promise<void>;
  updateState(options: {
    stationId?: string;
    stationName: string;
    frequency: string;
    showTitle: string;
    streamUrl?: string;
    fallbackStreamUrl?: string;
    isTvAudio?: boolean;
    isYouTube?: boolean;
    youtubeVideoId?: string;
    inPlaylist?: boolean;
    isPlaying: boolean;
    isBuffering?: boolean;
  }): Promise<void>;
  getPlaybackStatus(): Promise<{
    stationId: string;
    isPlaying: boolean;
    isBuffering: boolean;
    liveTitle: string;
  }>;
  getBackgroundStatus?(): Promise<{
    ignoringBatteryOptimizations: boolean;
  }>;
  requestUnrestrictedBattery?(): Promise<void>;
  stop(): Promise<void>;
  saveRecording(options: {
    base64Data: string;
    fileName: string;
    mimeType: string;
  }): Promise<{ savedPath: string }>;
  shareRecording(options: {
    base64Data: string;
    fileName: string;
    mimeType: string;
  }): Promise<void>;
  addListener(
    eventName: 'mediaAction',
    listenerFunc: (data: { action: 'play' | 'pause' | 'prev' | 'next' | 'stop' }) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'nativePlaybackState',
    listenerFunc: (data: {
      stationId: string;
      isPlaying: boolean;
      isBuffering: boolean;
      liveTitle?: string;
      errorMessage?: string;
      fallbackToWebYouTube?: boolean;
    }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

function isHlsStreamUrl(url: string): boolean {
  return /\.m3u8(\?|$|#)/i.test(url);
}

function isKnownNoCorsAudioHost(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('zeno.fm') ||
    lower.includes('radioking.com') ||
    lower.includes('app.ncare.live')
  );
}

function requiresHeaderProxyHost(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('emonsa4.workers.dev') ||
    lower.includes('jagobd.com.bd') ||
    lower.includes('jagobd')
  );
}

class FMAudioEngine {
  private audioEl: HTMLAudioElement | null = null;
  private fallbackDirectAudioEl: HTMLAudioElement | null = null;
  private hls: Hls | null = null;
  private activeAudioEl: HTMLAudioElement | null = null;
  private activeAttemptId = 0;
  private onActiveAttemptFail: (() => void) | null = null;
  private attemptTimerId: number | null = null;

  private ctx: AudioContext | null = null;
  private highpassFilter: BiquadFilterNode | null = null;
  private preampGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private lowShelf: BiquadFilterNode | null = null;
  private midPeak: BiquadFilterNode | null = null;
  private highShelf: BiquadFilterNode | null = null;
  private mediaDest: MediaStreamAudioDestinationNode | null = null;
  private mediaSourceConnected = false;

  private synthGain: GainNode | null = null;
  private synthTimer: number | null = null;
  private droneOscs: OscillatorNode[] = [];

  private staticBedSource: AudioBufferSourceNode | null = null;
  private staticBedGain: GainNode | null = null;

  private isPlayingState = false;
  private isBufferingState = false;
  private isStaticOnlyState = false;
  private activeMode: 'live-stream' | 'studio-synth' | 'idle' = 'idle';
  private volume = 0.95;
  private isMuted = false;
  private loudnessBoost = true;
  private autoSkipOffline = true;
  private liveTitleState: string | null = null;
  private nativeExoActive = false;
  private pendingNativeStationId: string | null = null;
  private pendingNativeUntil = 0;
  private eqPreset: EqPreset = 'flat';
  private currentStation: Station | null = null;
  private sourcePreference: AudioSourceMode = 'auto';
  private listeners = new Set<StatusCallback>();
  private nativeSyncListeners = new Set<NativeSyncCallback>();
  private recListeners = new Set<RecordingCallback>();
  private playSessionId = 0;

  private mediaHandlers: {
    onPlay: () => void;
    onPause: () => void;
    onPrev: () => void;
    onNext: () => void;
    onTrackEnded?: () => void;
  } | null = null;
  private nativeListenerRegistered = false;
  private usingHardwareDirectPipeline = false;
  private isYouTubeActive = false;
  private ytProxySupported = false;
  private ytDriver: YouTubeAudioDriver;
  private keepaliveAudioEl: HTMLAudioElement | null = null;
  private keepaliveBlobUrl: string | null = null;
  private keepaliveOsc: OscillatorNode | null = null;
  private keepaliveGain: GainNode | null = null;
  private screenWakeLock: { release: () => Promise<void> } | null = null;
  private userPausedIntent = false;
  private ytAutoResumeCount = 0;
  private ytAutoResumeTimerId: number | null = null;
  private backgroundHandoffTimerId: number | null = null;
  private stallWatchdogId: number | null = null;
  private reconnectTimerId: number | null = null;
  private reconnectAttempts = 0;
  private autoSkipCount = 0;

  // Recording state
  private isRecordingState = false;
  private recAbortController: AbortController | null = null;
  private recMediaRecorder: MediaRecorder | null = null;
  private recChunks: BlobPart[] = [];
  private recBytes = 0;
  private recMimeType = 'audio/mpeg';
  private recStartTime = 0;
  private recTimerId: number | null = null;
  private recStation: Station | null = null;

  constructor() {
    this.ytDriver = new YouTubeAudioDriver({
      onState: (state, ytTitle) => {
        if (!this.isYouTubeActive) return;
        if (state === 'buffering') {
          if (this.isPlayingState) {
            this.isBufferingState = true;
            this.emit(null);
          }
        } else if (state === 'playing') {
          this.autoSkipCount = 0;
          this.ytAutoResumeCount = 0;
          this.isPlayingState = true;
          this.isBufferingState = false;
          this.activeMode = 'live-stream';
          if (ytTitle && ytTitle.trim()) {
            this.liveTitleState = ytTitle.trim();
          }
          if (!this.nativeExoActive) {
            this.startSilentKeepalive();
          }
          if (this.currentStation && !this.isCapacitorNative() && 'mediaSession' in navigator) {
            this.updateMediaSession(this.currentStation, this.liveTitleState);
            navigator.mediaSession.playbackState = 'playing';
          }
          this.syncNativeBackgroundService(true, false);
          this.emit(null);
        } else if (state === 'paused') {
          if (!this.userPausedIntent && this.isPlayingState && this.isYouTubeActive) {
            this.startSilentKeepalive();
            if (!this.isCapacitorNative() && 'mediaSession' in navigator) {
              navigator.mediaSession.playbackState = 'playing';
            }
            if (this.ytAutoResumeCount < 45) {
              this.ytAutoResumeCount += 1;
              this.clearYtAutoResumeTimer();
              const delayMs = this.ytAutoResumeCount <= 3 ? 60 : Math.min(800, 100 + this.ytAutoResumeCount * 40);
              this.ytAutoResumeTimerId = window.setTimeout(() => {
                this.ytAutoResumeTimerId = null;
                if (this.isPlayingState && this.isYouTubeActive && !this.userPausedIntent) {
                  this.ytDriver.resume();
                }
              }, delayMs);
            }
            this.emit(null);
            return;
          }
          if (this.userPausedIntent) {
            this.isPlayingState = false;
            this.isBufferingState = false;
            this.activeMode = 'idle';
            this.stopSilentKeepalive();
            this.syncNativeBackgroundService(false, false);
            this.emit(null);
          }
        } else if (state === 'ended') {
          if (!this.isPlayingState) return;
          if (this.mediaHandlers?.onTrackEnded) {
            this.mediaHandlers.onTrackEnded();
          } else if (this.mediaHandlers?.onNext) {
            this.mediaHandlers.onNext();
          } else if (this.currentStation) {
            void this.playStation(this.currentStation);
          }
        }
      },
      onError: (msg) => {
        if (!this.isYouTubeActive) return;
        if (this.autoSkipOffline && this.mediaHandlers?.onNext && this.autoSkipCount < 3) {
          this.autoSkipCount += 1;
          this.emit(`${msg} Skipping to next station...`);
          window.setTimeout(() => {
            if (this.isPlayingState) {
              this.mediaHandlers?.onNext();
            }
          }, 600);
          return;
        }
        this.autoSkipCount = 0;
        this.isYouTubeActive = false;
        this.isBufferingState = false;
        this.isPlayingState = false;
        this.activeMode = 'idle';
        this.stopSilentKeepalive();
        this.syncNativeBackgroundService(false, false);
        this.emit(msg);
      },
    });

    if (!this.isCapacitorNative() && typeof window !== 'undefined') {
      window.setTimeout(() => {
        this.ytDriver.preload();
        if (this.canUseSameOriginProxy()) {
          void fetch('/api/yt-capability')
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { supported?: boolean } | null) => {
              this.ytProxySupported = Boolean(data?.supported);
            })
            .catch(() => {
              this.ytProxySupported = false;
            });
        }
      }, 250);
    }

    const handleYouTubeBackgroundTick = (isForegroundReturn: boolean) => {
      if (!this.isPlayingState || this.isStaticOnlyState || this.nativeExoActive) return;
      if (!this.isYouTubeActive || this.userPausedIntent) return;
      this.startSilentKeepalive();
      if (isForegroundReturn) {
        this.ytAutoResumeCount = 0;
        void this.acquireScreenWakeLock();
      }
      this.ytDriver.resume();
      this.clearYtAutoResumeTimer();
      this.ytAutoResumeTimerId = window.setTimeout(() => {
        this.ytAutoResumeTimerId = null;
        if (this.isPlayingState && this.isYouTubeActive && !this.userPausedIntent) {
          this.ytDriver.resume();
        }
      }, isForegroundReturn ? 120 : 180);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('blur', () => handleYouTubeBackgroundTick(false));
      window.addEventListener('pagehide', () => handleYouTubeBackgroundTick(false));
      window.addEventListener('focus', () => handleYouTubeBackgroundTick(true));
      window.addEventListener('pageshow', () => handleYouTubeBackgroundTick(true));
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.clearBackgroundHandoffTimer();
          if (!this.isYouTubeActive) {
            void this.refreshNativePlaybackStatus();
          }
        }
        if (!this.isPlayingState || this.isStaticOnlyState || this.nativeExoActive) {
          return;
        }
        if (this.isYouTubeActive) {
          handleYouTubeBackgroundTick(document.visibilityState === 'visible');
          return;
        }
        if (this.ctx && this.ctx.state !== 'running') {
          void this.ctx.resume().catch(() => {});
        }
        if (
          this.activeMode === 'live-stream' &&
          this.activeAudioEl &&
          this.activeAudioEl.paused
        ) {
          void this.activeAudioEl.play().catch(() => {});
        }
        if (document.visibilityState === 'hidden') {
          this.scheduleBackgroundAudioCheck();
        }
      });
    }
  }

  private async refreshNativePlaybackStatus() {
    const plugin = this.getNativeBackgroundAudio();
    if (!plugin || typeof plugin.getPlaybackStatus !== 'function') return;
    try {
      const status = await plugin.getPlaybackStatus();
      if (!status || !status.stationId) return;
      if (
        this.pendingNativeStationId &&
        Date.now() < this.pendingNativeUntil &&
        status.stationId !== this.pendingNativeStationId
      ) {
        return;
      }
      if (this.nativeExoActive || status.isPlaying) {
        this.isPlayingState = Boolean(status.isPlaying);
        this.isBufferingState = Boolean(status.isBuffering);
        this.liveTitleState = status.liveTitle?.trim() ? status.liveTitle.trim() : null;
        this.activeMode = status.isPlaying ? 'live-stream' : 'idle';
        this.nativeSyncListeners.forEach((cb) =>
          cb({
            stationId: status.stationId,
            isPlaying: Boolean(status.isPlaying),
            isBuffering: Boolean(status.isBuffering),
            liveTitle: this.liveTitleState,
            errorMessage: null,
          })
        );
        this.emit(null);
      }
    } catch {
      // Ignore bridge unavailability in web browser
    }
  }

  private clearYtAutoResumeTimer() {
    if (this.ytAutoResumeTimerId !== null) {
      window.clearTimeout(this.ytAutoResumeTimerId);
      this.ytAutoResumeTimerId = null;
    }
  }

  private ensureSilentKeepaliveUrl(): string | null {
    if (this.keepaliveBlobUrl) return this.keepaliveBlobUrl;
    if (typeof Blob === 'undefined' || typeof URL === 'undefined') return null;
    try {
      // 10-second loop (>= 5s required by Chromium MediaSession/AudioFocus) with sub-audible non-zero RMS PCM
      const sampleRate = 8000;
      const numSamples = 80000;
      const dataSize = numSamples * 2;
      const buffer = new ArrayBuffer(44 + dataSize);
      const view = new DataView(buffer);
      const writeStr = (offset: number, s: string) => {
        for (let i = 0; i < s.length; i++) {
          view.setUint8(offset + i, s.charCodeAt(i));
        }
      };
      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + dataSize, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, 'data');
      view.setUint32(40, dataSize, true);
      for (let i = 0; i < numSamples; i++) {
        const sample = Math.round(Math.sin((2 * Math.PI * 30 * i) / sampleRate) * 6);
        view.setInt16(44 + i * 2, sample, true);
      }
      const blob = new Blob([buffer], { type: 'audio/wav' });
      this.keepaliveBlobUrl = URL.createObjectURL(blob);
      return this.keepaliveBlobUrl;
    } catch {
      return null;
    }
  }

  private async acquireScreenWakeLock() {
    if (
      this.isCapacitorNative() ||
      this.screenWakeLock ||
      typeof navigator === 'undefined' ||
      typeof document === 'undefined' ||
      document.visibilityState !== 'visible'
    ) {
      return;
    }
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) return;
    try {
      this.screenWakeLock = await nav.wakeLock.request('screen');
    } catch {
      this.screenWakeLock = null;
    }
  }

  private releaseScreenWakeLock() {
    if (!this.screenWakeLock) return;
    const lock = this.screenWakeLock;
    this.screenWakeLock = null;
    void lock.release().catch(() => {});
  }

  private startWebAudioKeepalive() {
    if (this.nativeExoActive || this.isCapacitorNative() || typeof window === 'undefined') return;
    try {
      const ctx = this.ensureContext();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (!this.keepaliveOsc) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 24;
        gain.gain.value = 0.00018;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        this.keepaliveOsc = osc;
        this.keepaliveGain = gain;
      }
    } catch {
      // Ignore WebAudio restriction errors
    }
  }

  private stopWebAudioKeepalive() {
    if (this.keepaliveOsc) {
      try {
        this.keepaliveOsc.stop();
        this.keepaliveOsc.disconnect();
      } catch {
        // Ignore
      }
      this.keepaliveOsc = null;
    }
    if (this.keepaliveGain) {
      try {
        this.keepaliveGain.disconnect();
      } catch {
        // Ignore
      }
      this.keepaliveGain = null;
    }
  }

  private startSilentKeepalive() {
    if (this.nativeExoActive || typeof Audio === 'undefined') return;
    const url = this.ensureSilentKeepaliveUrl();
    if (url) {
      if (!this.keepaliveAudioEl) {
        const el = new Audio(url);
        el.loop = true;
        el.volume = 0.02;
        el.setAttribute('playsinline', '');
        this.keepaliveAudioEl = el;
      }
      this.keepaliveAudioEl.volume = 0.02;
      if (this.keepaliveAudioEl.paused) {
        void this.keepaliveAudioEl.play().catch(() => {});
      }
    }
    this.startWebAudioKeepalive();
    void this.acquireScreenWakeLock();
  }

  private stopSilentKeepalive() {
    this.clearYtAutoResumeTimer();
    this.stopWebAudioKeepalive();
    this.releaseScreenWakeLock();
    if (this.keepaliveAudioEl && !this.keepaliveAudioEl.paused) {
      try {
        this.keepaliveAudioEl.pause();
      } catch {
        // Ignore
      }
    }
  }

  private clearBackgroundHandoffTimer() {
    if (this.backgroundHandoffTimerId !== null) {
      window.clearTimeout(this.backgroundHandoffTimerId);
      this.backgroundHandoffTimerId = null;
    }
  }

  private clearStallWatchdog() {
    if (this.stallWatchdogId !== null) {
      window.clearTimeout(this.stallWatchdogId);
      this.stallWatchdogId = null;
    }
  }

  private clearReconnectTimer() {
    if (this.reconnectTimerId !== null) {
      window.clearTimeout(this.reconnectTimerId);
      this.reconnectTimerId = null;
    }
  }

  private scheduleBackgroundAudioCheck() {
    this.clearBackgroundHandoffTimer();
    this.backgroundHandoffTimerId = window.setTimeout(() => {
      this.backgroundHandoffTimerId = null;
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden' &&
        this.isPlayingState &&
        !this.isStaticOnlyState &&
        this.activeMode === 'live-stream' &&
        !this.nativeExoActive &&
        !this.usingHardwareDirectPipeline &&
        this.ctx &&
        this.ctx.state !== 'running' &&
        this.currentStation
      ) {
        void this.playStation(this.currentStation, undefined, true);
      }
    }, 750);
  }

  private armStallWatchdog(sessionId: number, attemptId: number) {
    this.clearStallWatchdog();
    this.stallWatchdogId = window.setTimeout(() => {
      this.stallWatchdogId = null;
      if (
        sessionId !== this.playSessionId ||
        attemptId !== this.activeAttemptId ||
        !this.isPlayingState ||
        this.isStaticOnlyState
      ) {
        return;
      }
      this.scheduleLiveReconnect();
    }, 12000);
  }

  private scheduleLiveReconnect() {
    if (!this.isPlayingState || this.isStaticOnlyState || !this.currentStation) return;
    if (this.reconnectAttempts >= 3) {
      this.handleStreamFailure();
      return;
    }
    const station = this.currentStation;
    const delayMs = 1200 * (this.reconnectAttempts + 1);
    this.reconnectAttempts += 1;
    this.isBufferingState = true;
    this.syncNativeBackgroundService(true, true);
    this.emit(null);
    this.clearReconnectTimer();
    this.reconnectTimerId = window.setTimeout(() => {
      this.reconnectTimerId = null;
      if (!this.isPlayingState || this.isStaticOnlyState || this.currentStation?.id !== station.id) {
        return;
      }
      const forceHardware =
        this.isCapacitorNative() &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden';
      void this.playStation(station, undefined, forceHardware, true);
    }, delayMs);
  }

  private getNativeBackgroundAudio(): BackgroundAudioPluginInterface | null {
    const win = window as unknown as {
      Capacitor?: {
        Plugins?: {
          BackgroundAudio?: BackgroundAudioPluginInterface;
        };
      };
    };
    return win.Capacitor?.Plugins?.BackgroundAudio ?? null;
  }

  private ensureNativeMediaListener() {
    if (this.nativeListenerRegistered) return;
    const plugin = this.getNativeBackgroundAudio();
    if (!plugin || typeof plugin.addListener !== 'function') return;
    this.nativeListenerRegistered = true;
    void plugin.addListener('mediaAction', ({ action }) => {
      if (action === 'stop') {
        this.pause(true);
        return;
      }
      if (!this.mediaHandlers) return;
      if (action === 'play') this.mediaHandlers.onPlay();
      else if (action === 'pause') this.mediaHandlers.onPause();
      else if (action === 'prev') this.mediaHandlers.onPrev();
      else if (action === 'next') this.mediaHandlers.onNext();
    });

    void plugin.addListener('nativePlaybackState', (state) => {
      if (
        this.pendingNativeStationId &&
        Date.now() < this.pendingNativeUntil &&
        state.stationId !== this.pendingNativeStationId
      ) {
        // Ignore stale pre-switch events from the previous channel while Next/Prev is switching
        return;
      }
      if (state.stationId && state.stationId === this.pendingNativeStationId) {
        this.pendingNativeStationId = null;
      }

      // If native YouTube stream resolver could not extract an ExoPlayer URL, hand off to WebView IFrame audio
      if (state.fallbackToWebYouTube && this.currentStation?.isYouTube) {
        this.nativeExoActive = false;
        this.isYouTubeActive = true;
        this.isPlayingState = true;
        this.isBufferingState = true;
        this.activeMode = 'live-stream';
        this.startSilentKeepalive();
        this.emit(null);
        void this.ytDriver.play({
          videoId: this.currentStation.youtubeVideoId,
          playlistId: this.currentStation.youtubePlaylistId,
          searchQuery: this.currentStation.youtubeSearchQuery,
          volume: this.volume,
          isMuted: this.isMuted,
        });
        return;
      }

      if (!state.fallbackToWebYouTube && this.isYouTubeActive && state.isPlaying && !state.isBuffering) {
        // Native resolved and started playing; stop companion WebView YouTube if any
        this.isYouTubeActive = false;
        this.stopSilentKeepalive();
        this.ytDriver.stop();
      }

      this.nativeExoActive = true;
      this.isPlayingState = Boolean(state.isPlaying);
      this.isBufferingState = Boolean(state.isBuffering);
      this.liveTitleState = state.liveTitle?.trim() ? state.liveTitle.trim() : null;
      this.activeMode = state.isPlaying ? 'live-stream' : 'idle';
      this.nativeSyncListeners.forEach((cb) =>
        cb({
          stationId: state.stationId,
          isPlaying: Boolean(state.isPlaying),
          isBuffering: Boolean(state.isBuffering),
          liveTitle: this.liveTitleState,
          errorMessage: state.errorMessage ?? null,
        })
      );
      this.emit(state.errorMessage ?? null);
    });
  }

  syncStationQueue(stations: Station[]) {
    const plugin = this.getNativeBackgroundAudio();
    if (!plugin || typeof plugin.setQueue !== 'function') return;
    const payload = stations.map((s) => ({
      id: s.id,
      name: s.name,
      frequency: s.frequency,
      showTitle: s.currentShow || s.city,
      streamUrl: s.streamUrl,
      fallbackStreamUrl: s.fallbackStreamUrl ?? '',
      isTvAudio: Boolean(s.isTvAudio),
      isYouTube: Boolean(s.isYouTube),
      youtubeVideoId: s.youtubeVideoId ?? '',
    }));
    void plugin.setQueue({ queueJson: JSON.stringify(payload) }).catch(() => {});
  }

  syncYouTubePlaylistToNative(tracks: Station[], repeat: 'all' | 'one' | 'off') {
    const plugin = this.getNativeBackgroundAudio();
    if (!plugin || typeof plugin.setYouTubePlaylist !== 'function') return;
    const payload = tracks
      .filter((t) => Boolean(t.youtubeVideoId))
      .map((s) => ({
        id: s.id,
        name: s.name,
        frequency: s.frequency,
        showTitle: s.currentShow || 'YouTube Playlist',
        streamUrl: s.streamUrl,
        youtubeVideoId: s.youtubeVideoId ?? '',
      }));
    void plugin
      .setYouTubePlaylist({
        playlistJson: JSON.stringify(payload),
        repeat,
      })
      .catch(() => {});
  }

  private syncNativeAudioParams() {
    const plugin = this.getNativeBackgroundAudio();
    if (!plugin || typeof plugin.setAudioParams !== 'function') return;
    void plugin
      .setAudioParams({
        volume: this.volume,
        isMuted: this.isMuted,
        eqPreset: this.eqPreset,
        loudnessBoost: this.loudnessBoost,
        autoSkipOffline: this.autoSkipOffline,
      })
      .catch(() => {});
  }

  private syncNativeBackgroundService(isPlaying: boolean, isBuffering = this.isBufferingState) {
    const plugin = this.getNativeBackgroundAudio();
    if (!plugin) return;
    const station = this.currentStation;
    if (!station) return;
    void plugin
      .updateState({
        stationId: station.id,
        stationName: station.name,
        frequency: `${station.frequency} MHz`,
        showTitle: station.currentShow || station.city,
        streamUrl: station.streamUrl,
        fallbackStreamUrl: station.fallbackStreamUrl ?? '',
        isTvAudio: Boolean(station.isTvAudio),
        isYouTube: Boolean(station.isYouTube),
        youtubeVideoId: station.youtubeVideoId ?? '',
        inPlaylist: Boolean(station.playlistTrackLabel),
        isPlaying,
        isBuffering: isPlaying && isBuffering,
      })
      .catch(() => {});
  }

  private stopNativeBackgroundService() {
    const plugin = this.getNativeBackgroundAudio();
    if (!plugin) return;
    void plugin.stop().catch(() => {});
  }

  subscribe(cb: StatusCallback): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  subscribeNativeSync(cb: NativeSyncCallback): () => void {
    this.nativeSyncListeners.add(cb);
    return () => {
      this.nativeSyncListeners.delete(cb);
    };
  }

  subscribeRecording(cb: RecordingCallback): () => void {
    this.recListeners.add(cb);
    return () => {
      this.recListeners.delete(cb);
    };
  }

  private emit(errorMessage: string | null = null) {
    const payload = {
      isPlaying: this.isPlayingState,
      isBuffering: this.isBufferingState,
      isStaticOnly: this.isStaticOnlyState,
      isWebYouTubeActive: this.isPlayingState && this.isYouTubeActive && !this.nativeExoActive,
      activeMode: this.activeMode,
      liveTitle: this.liveTitleState,
      errorMessage,
    };
    this.listeners.forEach((cb) => cb(payload));
  }

  private emitRecording(error: string | null = null) {
    const elapsed = this.isRecordingState
      ? Math.max(0, Math.floor((Date.now() - this.recStartTime) / 1000))
      : 0;
    const payload = {
      isRecording: this.isRecordingState,
      durationSec: elapsed,
      sizeBytes: this.recBytes,
      stationName: this.recStation?.name ?? null,
      error,
    };
    this.recListeners.forEach((cb) => cb(payload));
  }

  private isCapacitorNative(): boolean {
    const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
    if (win.Capacitor?.isNativePlatform?.()) return true;
    return window.location.hostname === 'localhost' && !window.location.port;
  }

  private isMobileBrowser(): boolean {
    if (typeof navigator === 'undefined') return false;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  }

  isNativeAndroidApp(): boolean {
    return this.isCapacitorNative() && this.getNativeBackgroundAudio() !== null;
  }

  async getBatteryOptimizationStatus(): Promise<boolean> {
    const plugin = this.getNativeBackgroundAudio();
    if (!this.isCapacitorNative() || !plugin?.getBackgroundStatus) return true;
    try {
      const res = await plugin.getBackgroundStatus();
      return Boolean(res?.ignoringBatteryOptimizations);
    } catch {
      return true;
    }
  }

  async requestUnrestrictedBattery(): Promise<void> {
    const plugin = this.getNativeBackgroundAudio();
    if (!this.isCapacitorNative() || !plugin?.requestUnrestrictedBattery) return;
    try {
      await plugin.requestUnrestrictedBattery();
    } catch {
      // Ignore if OEM blocks settings intent
    }
  }

  private canUseSameOriginProxy(): boolean {
    if (this.isCapacitorNative()) return false;
    const proto = window.location.protocol;
    return proto === 'http:' || proto === 'https:';
  }

  private getProxyUrl(streamUrl: string, isTvAudio?: boolean): string {
    const endpoint =
      isTvAudio || isHlsStreamUrl(streamUrl) ? '/api/tv-audio' : '/api/stream';
    return `${endpoint}?url=${encodeURIComponent(streamUrl)}`;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.ctx.onstatechange = () => {
        if (this.ctx && this.ctx.state !== 'running' && this.isPlayingState) {
          void this.ctx.resume().catch(() => {});
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            this.scheduleBackgroundAudioCheck();
          }
        }
      };

      // Remove sub-42Hz rumble so speakers deliver cleaner, louder punch
      this.highpassFilter = this.ctx.createBiquadFilter();
      this.highpassFilter.type = 'highpass';
      this.highpassFilter.frequency.value = 42;
      this.highpassFilter.Q.value = 0.7;

      // Clean makeup preamp for Broadcast Loudness Boost
      this.preampGain = this.ctx.createGain();
      this.preampGain.gain.value = this.loudnessBoost ? 2.4 : 1.0;

      // 3-band musical EQ
      this.lowShelf = this.ctx.createBiquadFilter();
      this.lowShelf.type = 'lowshelf';
      this.lowShelf.frequency.value = 140;

      this.midPeak = this.ctx.createBiquadFilter();
      this.midPeak.type = 'peaking';
      this.midPeak.frequency.value = 2100;
      this.midPeak.Q.value = 0.85;

      this.highShelf = this.ctx.createBiquadFilter();
      this.highShelf.type = 'highshelf';
      this.highShelf.frequency.value = 6500;

      // Broadcast dynamics compressor to level up quiet voices & music
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -18;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 4.5;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.14;

      // Brickwall safety peak limiter so high loudness never clips/distorts
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -1.2;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.001;
      this.limiter.release.value = 0.05;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMuted ? 0 : this.computeOutputGain();

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.78;

      this.highpassFilter.connect(this.preampGain);
      this.preampGain.connect(this.lowShelf);
      this.lowShelf.connect(this.midPeak);
      this.midPeak.connect(this.highShelf);
      this.highShelf.connect(this.compressor);
      this.compressor.connect(this.limiter);
      this.limiter.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.applyEqValues(this.eqPreset);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private async ensureRunningContext(): Promise<boolean> {
    try {
      const ctx = this.ensureContext();
      if (ctx.state === 'running') return true;
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 250)),
      ]);
      return (ctx.state as string) === 'running';
    } catch {
      return false;
    }
  }

  private computeOutputGain(): number {
    const ceiling = this.loudnessBoost ? 1.35 : 1.0;
    return this.volume * ceiling;
  }

  private applyEqValues(preset: EqPreset) {
    if (!this.lowShelf || !this.midPeak || !this.highShelf || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (preset === 'flat') {
      this.lowShelf.gain.setTargetAtTime(1.5, t, 0.03);
      this.midPeak.gain.setTargetAtTime(1.5, t, 0.03);
      this.highShelf.gain.setTargetAtTime(2.0, t, 0.03);
    } else if (preset === 'warm-bass') {
      this.lowShelf.gain.setTargetAtTime(7.0, t, 0.03);
      this.midPeak.gain.setTargetAtTime(-1.0, t, 0.03);
      this.highShelf.gain.setTargetAtTime(0.5, t, 0.03);
    } else if (preset === 'vocal') {
      this.lowShelf.gain.setTargetAtTime(-2.0, t, 0.03);
      this.midPeak.gain.setTargetAtTime(6.0, t, 0.03);
      this.highShelf.gain.setTargetAtTime(3.0, t, 0.03);
    } else if (preset === 'late-night') {
      this.lowShelf.gain.setTargetAtTime(2.5, t, 0.03);
      this.midPeak.gain.setTargetAtTime(-1.0, t, 0.03);
      this.highShelf.gain.setTargetAtTime(-4.0, t, 0.03);
    }
  }

  setEqPreset(preset: EqPreset) {
    this.eqPreset = preset;
    this.applyEqValues(preset);
    this.syncNativeAudioParams();
  }

  setLoudnessBoost(enabled: boolean) {
    this.loudnessBoost = enabled;
    if (this.preampGain && this.ctx) {
      this.preampGain.gain.setTargetAtTime(enabled ? 2.4 : 1.0, this.ctx.currentTime, 0.03);
    }
    this.setVolume(this.volume);
    this.syncNativeAudioParams();
  }

  getLoudnessBoost(): boolean {
    return this.loudnessBoost;
  }

  setAutoSkipOffline(enabled: boolean) {
    this.autoSkipOffline = enabled;
    this.syncNativeAudioParams();
  }

  getAutoSkipOffline(): boolean {
    return this.autoSkipOffline;
  }

  private clearAttemptTimer() {
    if (this.attemptTimerId !== null) {
      window.clearTimeout(this.attemptTimerId);
      this.attemptTimerId = null;
    }
  }

  private isEventValidForElement(el: HTMLAudioElement): boolean {
    return (
      this.activeAudioEl === el &&
      el.dataset.attemptId === String(this.activeAttemptId) &&
      this.isPlayingState &&
      !this.isStaticOnlyState
    );
  }

  private ensureWebAudioStreamElement(): HTMLAudioElement {
    if (!this.audioEl) {
      const el = new Audio();
      el.preload = 'none';
      el.crossOrigin = 'anonymous';
      el.setAttribute('playsinline', '');

      el.addEventListener('playing', () => {
        if (!this.isEventValidForElement(el)) return;
        this.clearAttemptTimer();
        this.clearStallWatchdog();
        this.reconnectAttempts = 0;
        this.autoSkipCount = 0;
        this.isBufferingState = false;
        this.activeMode = 'live-stream';
        if (!this.isCapacitorNative() && 'mediaSession' in navigator) {
          navigator.mediaSession.playbackState = 'playing';
        }
        this.syncNativeBackgroundService(true, false);
        this.emit(null);
      });

      el.addEventListener('waiting', () => {
        if (!this.isEventValidForElement(el) || this.activeMode !== 'live-stream') return;
        this.isBufferingState = true;
        this.syncNativeBackgroundService(true, true);
        this.armStallWatchdog(this.playSessionId, this.activeAttemptId);
        this.emit(null);
      });

      el.addEventListener('stalled', () => {
        if (!this.isEventValidForElement(el) || this.activeMode !== 'live-stream') return;
        this.armStallWatchdog(this.playSessionId, this.activeAttemptId);
      });

      el.addEventListener('ended', () => {
        if (!this.isEventValidForElement(el) || this.activeMode !== 'live-stream') return;
        this.scheduleLiveReconnect();
      });

      el.addEventListener('canplay', () => {
        if (!this.isEventValidForElement(el) || this.activeMode !== 'live-stream') return;
        this.clearAttemptTimer();
        this.clearStallWatchdog();
        this.isBufferingState = false;
        this.syncNativeBackgroundService(true, false);
        this.emit(null);
      });

      el.addEventListener('error', () => {
        if (!this.isEventValidForElement(el)) return;
        this.onActiveAttemptFail?.();
      });

      this.audioEl = el;
    }

    if (!this.mediaSourceConnected) {
      try {
        const ctx = this.ensureContext();
        if (ctx.state === 'running') {
          const entryNode = this.highpassFilter ?? this.lowShelf;
          if (entryNode) {
            const source = ctx.createMediaElementSource(this.audioEl);
            source.connect(entryNode);
            this.mediaSourceConnected = true;
          }
        }
      } catch {
        // Ignore if binding fails
      }
    }

    if (!this.mediaSourceConnected) {
      this.audioEl.volume = this.volume;
      this.audioEl.muted = this.isMuted;
    }

    return this.audioEl;
  }

  private ensureDirectOpaqueElement(): HTMLAudioElement {
    if (!this.fallbackDirectAudioEl) {
      const el = new Audio();
      el.preload = 'none';
      el.volume = this.volume;
      el.muted = this.isMuted;
      el.setAttribute('playsinline', '');

      el.addEventListener('playing', () => {
        if (!this.isEventValidForElement(el)) return;
        this.clearAttemptTimer();
        this.clearStallWatchdog();
        this.reconnectAttempts = 0;
        this.autoSkipCount = 0;
        this.isBufferingState = false;
        this.activeMode = 'live-stream';
        if (!this.isCapacitorNative() && 'mediaSession' in navigator) {
          navigator.mediaSession.playbackState = 'playing';
        }
        this.syncNativeBackgroundService(true, false);
        this.emit(null);
      });

      el.addEventListener('waiting', () => {
        if (!this.isEventValidForElement(el) || this.activeMode !== 'live-stream') return;
        this.isBufferingState = true;
        this.syncNativeBackgroundService(true, true);
        this.armStallWatchdog(this.playSessionId, this.activeAttemptId);
        this.emit(null);
      });

      el.addEventListener('stalled', () => {
        if (!this.isEventValidForElement(el) || this.activeMode !== 'live-stream') return;
        this.armStallWatchdog(this.playSessionId, this.activeAttemptId);
      });

      el.addEventListener('ended', () => {
        if (!this.isEventValidForElement(el) || this.activeMode !== 'live-stream') return;
        this.scheduleLiveReconnect();
      });

      el.addEventListener('canplay', () => {
        if (!this.isEventValidForElement(el) || this.activeMode !== 'live-stream') return;
        this.clearAttemptTimer();
        this.clearStallWatchdog();
        this.isBufferingState = false;
        this.syncNativeBackgroundService(true, false);
        this.emit(null);
      });

      el.addEventListener('error', () => {
        if (!this.isEventValidForElement(el)) return;
        this.onActiveAttemptFail?.();
      });

      this.fallbackDirectAudioEl = el;
    }
    return this.fallbackDirectAudioEl;
  }

  private buildStrategies(station: Station, canUseWebAudio: boolean): PlaybackStrategy[] {
    const candidateUrls = [station.streamUrl];
    if (station.fallbackStreamUrl && station.fallbackStreamUrl !== station.streamUrl) {
      candidateUrls.push(station.fallbackStreamUrl);
    }

    const strategies: PlaybackStrategy[] = [];
    const useProxy = this.canUseSameOriginProxy();
    const isHttpsPage =
      typeof window !== 'undefined' && window.location.protocol === 'https:';
    const hlsSupported = Hls.isSupported();

    for (const url of candidateUrls) {
      const hls = isHlsStreamUrl(url);
      const isPlainHttpOnHttps = isHttpsPage && url.toLowerCase().startsWith('http://');

      if (useProxy) {
        const proxyStrategyKind = canUseWebAudio ? 'proxy-webaudio' : 'direct-opaque';
        const needsHeaderProxy = requiresHeaderProxyHost(url);
        if (
          hls &&
          hlsSupported &&
          !isPlainHttpOnHttps &&
          !isKnownNoCorsAudioHost(url) &&
          !needsHeaderProxy
        ) {
          if (canUseWebAudio) {
            strategies.push({ kind: 'hls-webaudio', url });
          }
          strategies.push({
            kind: proxyStrategyKind,
            url: this.getProxyUrl(url, station.isTvAudio),
          });
          strategies.push({ kind: 'hls-opaque', url });
        } else {
          strategies.push({
            kind: proxyStrategyKind,
            url: this.getProxyUrl(url, station.isTvAudio),
          });
          if (hls) {
            strategies.push({ kind: 'hls-opaque', url });
          } else {
            strategies.push({ kind: 'direct-opaque', url });
          }
        }
      } else if (hls) {
        if (canUseWebAudio && !isKnownNoCorsAudioHost(url)) {
          strategies.push({ kind: 'hls-webaudio', url });
        }
        strategies.push({ kind: 'hls-opaque', url });
        strategies.push({ kind: 'direct-opaque', url });
      } else {
        if (canUseWebAudio && !isKnownNoCorsAudioHost(url)) {
          strategies.push({ kind: 'direct-webaudio', url });
        }
        strategies.push({ kind: 'direct-opaque', url });
      }
    }

    return strategies;
  }

  private runStrategy(
    sessionId: number,
    strategy: PlaybackStrategy,
    onFailure: () => void
  ) {
    if (sessionId !== this.playSessionId || !this.isPlayingState || this.isStaticOnlyState) {
      return;
    }

    this.stopAudioElements();
    const attemptId = ++this.activeAttemptId;

    const failOnce = () => {
      if (
        sessionId !== this.playSessionId ||
        attemptId !== this.activeAttemptId ||
        !this.isPlayingState ||
        this.isStaticOnlyState
      ) {
        return;
      }
      this.onActiveAttemptFail = null;
      this.clearAttemptTimer();
      onFailure();
    };

    this.onActiveAttemptFail = failOnce;

    const isYtProxy = strategy.url.includes('/api/yt-audio');
    const timeoutMs = isYtProxy ? 5500 : strategy.kind === 'proxy-webaudio' ? 16000 : 8500;
    this.attemptTimerId = window.setTimeout(() => {
      failOnce();
    }, timeoutMs);

    if (strategy.kind === 'hls-webaudio' || strategy.kind === 'hls-opaque') {
      const targetEl =
        strategy.kind === 'hls-webaudio'
          ? this.ensureWebAudioStreamElement()
          : this.ensureDirectOpaqueElement();

      if (strategy.kind === 'hls-opaque') {
        targetEl.volume = this.volume;
        targetEl.muted = this.isMuted;
      }

      this.usingHardwareDirectPipeline = strategy.kind === 'hls-opaque';
      targetEl.dataset.attemptId = String(attemptId);
      this.activeAudioEl = targetEl;

      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: false,
          lowLatencyMode: false,
          backBufferLength: 10,
          maxBufferLength: 20,
          manifestLoadingTimeOut: 7000,
          levelLoadingTimeOut: 7000,
          fragLoadingTimeOut: 8500,
        });
        this.hls = hls;

        let mediaRecovered = false;
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (sessionId !== this.playSessionId || attemptId !== this.activeAttemptId) return;
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
            mediaRecovered = true;
            hls.recoverMediaError();
            return;
          }
          failOnce();
        });

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (sessionId !== this.playSessionId || attemptId !== this.activeAttemptId) return;
          void targetEl.play().catch(() => failOnce());
        });

        hls.loadSource(strategy.url);
        hls.attachMedia(targetEl);
        return;
      }

      if (targetEl.canPlayType('application/vnd.apple.mpegurl')) {
        targetEl.src = strategy.url;
        targetEl.load();
        void targetEl.play().catch(() => failOnce());
        return;
      }

      failOnce();
      return;
    }

    const targetEl =
      strategy.kind === 'direct-opaque'
        ? this.ensureDirectOpaqueElement()
        : this.ensureWebAudioStreamElement();

    if (strategy.kind === 'direct-opaque') {
      targetEl.volume = this.volume;
      targetEl.muted = this.isMuted;
    }

    this.usingHardwareDirectPipeline = strategy.kind === 'direct-opaque';
    targetEl.dataset.attemptId = String(attemptId);
    this.activeAudioEl = targetEl;
    targetEl.src = strategy.url;
    targetEl.load();
    void targetEl.play().catch(() => failOnce());
  }

  private handleStreamFailure() {
    this.stopAudioElements();
    if (this.autoSkipOffline && this.mediaHandlers?.onNext && this.autoSkipCount < 3) {
      this.autoSkipCount += 1;
      this.emit('Channel offline — tuning next available station...');
      window.setTimeout(() => {
        if (this.isPlayingState) {
          this.mediaHandlers?.onNext();
        }
      }, 450);
      return;
    }
    this.autoSkipCount = 0;
    this.isBufferingState = false;
    this.isPlayingState = false;
    this.activeMode = 'idle';
    this.syncNativeBackgroundService(false, false);
    this.emit(
      'This channel stream is temporarily offline. Try another station or switch to Studio Ambient.'
    );
  }

  playTuningStatic(durationMs = 110) {
    if (this.isCapacitorNative() && this.sourcePreference !== 'studio-synth') {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    try {
      const ctx = this.ensureContext();
      if (!this.masterGain) return;
      const bufferSize = Math.floor(ctx.sampleRate * (durationMs / 1000));
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const envelope = Math.sin((i / bufferSize) * Math.PI);
        data[i] = (Math.random() * 2 - 1) * 0.13 * envelope;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1850;
      bandpass.Q.value = 1.3;

      noise.connect(bandpass);
      bandpass.connect(this.masterGain);
      noise.start();
    } catch {
      // Ignore if AudioContext not yet unlocked
    }
  }

  setInterStationStatic(active: boolean) {
    if (active === this.isStaticOnlyState && (active ? this.staticBedSource !== null : true)) {
      return;
    }

    if (!active) {
      this.isStaticOnlyState = false;
      this.stopStaticBed();
      return;
    }

    this.isStaticOnlyState = true;
    this.isYouTubeActive = false;
    this.ytDriver.stop();
    this.stopAudioElements();
    this.stopStudioSynth();

    if (!this.isPlayingState) {
      this.emit(null);
      return;
    }

    try {
      const ctx = this.ensureContext();
      if (!this.masterGain) return;
      this.stopStaticBed();

      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.065;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1450;
      bandpass.Q.value = 0.8;

      const gain = ctx.createGain();
      gain.gain.value = 0.75;

      source.connect(bandpass);
      bandpass.connect(gain);
      gain.connect(this.masterGain);
      source.start();

      this.staticBedSource = source;
      this.staticBedGain = gain;
      this.isBufferingState = false;
      this.emit(null);
    } catch {
      // Ignore
    }
  }

  private stopStaticBed() {
    if (this.staticBedSource) {
      try {
        this.staticBedSource.stop();
        this.staticBedSource.disconnect();
      } catch {
        // Ignore
      }
      this.staticBedSource = null;
    }
    if (this.staticBedGain) {
      try {
        this.staticBedGain.disconnect();
      } catch {
        // Ignore
      }
      this.staticBedGain = null;
    }
  }

  private stopAudioElements() {
    this.clearAttemptTimer();
    this.clearStallWatchdog();
    this.usingHardwareDirectPipeline = false;
    this.activeAudioEl = null;
    this.onActiveAttemptFail = null;

    if (this.hls) {
      try {
        this.hls.destroy();
      } catch {
        // Ignore destroy errors
      }
      this.hls = null;
    }
    if (this.audioEl) {
      delete this.audioEl.dataset.attemptId;
      this.audioEl.pause();
      if (this.audioEl.hasAttribute('src')) {
        this.audioEl.removeAttribute('src');
      }
    }
    if (this.fallbackDirectAudioEl) {
      delete this.fallbackDirectAudioEl.dataset.attemptId;
      this.fallbackDirectAudioEl.pause();
      if (this.fallbackDirectAudioEl.hasAttribute('src')) {
        this.fallbackDirectAudioEl.removeAttribute('src');
      }
    }
  }

  private stopStudioSynth() {
    if (this.synthTimer !== null) {
      window.clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    this.droneOscs.forEach((osc) => {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore
      }
    });
    this.droneOscs = [];
    if (this.synthGain) {
      try {
        this.synthGain.disconnect();
      } catch {
        // Ignore
      }
      this.synthGain = null;
    }
  }

  private startStudioSynth(profile: SynthProfile) {
    this.stopStudioSynth();
    const ctx = this.ensureContext();
    const entryNode = this.highpassFilter ?? this.lowShelf;
    if (!entryNode) return;

    const synthGain = ctx.createGain();
    synthGain.gain.value = 0.52;
    synthGain.connect(entryNode);
    this.synthGain = synthGain;

    const scales: Record<SynthProfile, number[]> = {
      'dhaka-lofi': [220, 261.63, 293.66, 329.63, 392.0, 440],
      'sylhet-folk': [246.94, 277.18, 329.63, 369.99, 440, 493.88],
      'harbor-ambient': [196.0, 246.94, 293.66, 369.99, 440],
      'urban-groove': [261.63, 311.13, 349.23, 392.0, 466.16],
      'raga-classical': [220, 246.94, 277.18, 329.63, 369.99, 440],
      'talk-warmth': [174.61, 220, 261.63, 329.63],
    };

    const notes = scales[profile] || scales['dhaka-lofi'];
    const rootFreq = notes[0] / 2;

    [rootFreq, rootFreq * 1.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      oscGain.gain.value = idx === 0 ? 0.14 : 0.06;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 480;

      osc.connect(lpf);
      lpf.connect(oscGain);
      oscGain.connect(synthGain);
      osc.start();
      this.droneOscs.push(osc);
    });

    const playNote = () => {
      if (!this.ctx || !this.synthGain || !this.isPlayingState) return;
      const now = this.ctx.currentTime;
      const freq = notes[Math.floor(Math.random() * notes.length)];
      const osc = this.ctx.createOscillator();
      const noteGain = this.ctx.createGain();

      osc.type = profile === 'sylhet-folk' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);

      const attack = profile === 'harbor-ambient' ? 0.45 : 0.04;
      const decay = profile === 'sylhet-folk' ? 1.4 : 1.9;

      noteGain.gain.setValueAtTime(0.001, now);
      noteGain.gain.linearRampToValueAtTime(0.18, now + attack);
      noteGain.gain.exponentialRampToValueAtTime(0.001, now + attack + decay);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = profile === 'urban-groove' ? 1400 : 950;

      osc.connect(filter);
      filter.connect(noteGain);
      noteGain.connect(this.synthGain);

      osc.start(now);
      osc.stop(now + attack + decay + 0.05);
    };

    playNote();
    const intervalMs = profile === 'harbor-ambient' ? 1600 : profile === 'urban-groove' ? 680 : 1050;
    this.synthTimer = window.setInterval(playNote, intervalMs);

    this.isBufferingState = false;
    this.isPlayingState = true;
    this.activeMode = 'studio-synth';
    this.syncNativeBackgroundService(true);
    this.emit(null);
  }

  async playStation(
    station: Station,
    modeOverride?: AudioSourceMode,
    forceHardware = false,
    preserveReconnectCount = false
  ) {
    const sessionId = ++this.playSessionId;
    const mode = modeOverride ?? this.sourcePreference;
    this.userPausedIntent = false;
    this.ytAutoResumeCount = 0;
    this.currentStation = station;
    this.isStaticOnlyState = false;
    this.liveTitleState = null;
    this.clearBackgroundHandoffTimer();
    this.clearReconnectTimer();
    if (!preserveReconnectCount) {
      this.reconnectAttempts = 0;
    }
    this.stopStaticBed();
    this.stopStudioSynth();
    this.stopAudioElements();
    if (!station.isYouTube) {
      this.stopSilentKeepalive();
      this.isYouTubeActive = false;
      this.ytDriver.stop();
    } else {
      this.clearYtAutoResumeTimer();
    }

    this.isPlayingState = true;
    this.ensureNativeMediaListener();
    this.updateMediaSession(station);

    if (mode === 'studio-synth' || (!this.isCapacitorNative() && !station.isYouTube)) {
      void this.ensureContext().resume().catch(() => {});
    }

    if (mode === 'studio-synth' || (!station.streamUrl && !station.isYouTube)) {
      this.nativeExoActive = false;
      this.startSilentKeepalive();
      this.startStudioSynth(station.synthProfile);
      return;
    }

    // YouTube Radio mode: audio-only FM experience (Android tries native ExoPlayer stream first, web uses IFrame audio)
    if (station.isYouTube) {
      if (!this.isCapacitorNative()) {
        // Start keepalive synchronously inside tap gesture so mobile Chrome holds AudioFocus + MediaSession immediately
        this.startSilentKeepalive();
      }
      const nativePlugin = this.getNativeBackgroundAudio();
      if (
        this.isCapacitorNative() &&
        station.youtubeVideoId &&
        nativePlugin &&
        typeof nativePlugin.playYouTubeNative === 'function'
      ) {
        this.nativeExoActive = true;
        this.pendingNativeStationId = station.id;
        this.pendingNativeUntil = Date.now() + 3000;
        this.isBufferingState = true;
        this.activeMode = 'live-stream';
        this.emit(null);
        try {
          await nativePlugin.playYouTubeNative({
            stationId: station.id,
            stationName: station.name,
            frequency: `${station.frequency} MHz`,
            showTitle: station.currentShow || 'YouTube Radio',
            streamUrl: station.streamUrl,
            youtubeVideoId: station.youtubeVideoId,
            inPlaylist: Boolean(station.playlistTrackLabel),
            volume: this.volume,
            isMuted: this.isMuted,
            eqPreset: this.eqPreset,
            loudnessBoost: this.loudnessBoost,
            autoSkipOffline: this.autoSkipOffline,
          });
          return;
        } catch {
          this.nativeExoActive = false;
          this.pendingNativeStationId = null;
        }
      }

      const startWebYouTubeIframe = () => {
        if (sessionId !== this.playSessionId || !this.isPlayingState || this.isStaticOnlyState) {
          return;
        }
        this.stopAudioElements();
        this.nativeExoActive = false;
        this.isYouTubeActive = true;
        this.isBufferingState = true;
        this.activeMode = 'live-stream';
        this.startSilentKeepalive();
        this.syncNativeBackgroundService(true, true);
        this.emit(null);
        this.ytDriver.play({
          videoId: station.youtubeVideoId,
          playlistId: station.youtubePlaylistId,
          searchQuery: station.youtubeSearchQuery,
          volume: this.volume,
          isMuted: this.isMuted,
        });
      };

      // Only attempt /api/yt-audio proxy when server capability check confirmed direct audio works;
      // otherwise run YT IFrame synchronously right inside the user's tap gesture so mobile Chrome starts immediately.
      if (
        !this.isCapacitorNative() &&
        this.ytProxySupported &&
        this.canUseSameOriginProxy() &&
        station.youtubeVideoId
      ) {
        this.nativeExoActive = false;
        this.isYouTubeActive = false;
        this.isBufferingState = true;
        this.activeMode = 'live-stream';
        this.startSilentKeepalive();
        this.emit(null);

        const canUseWebAudio =
          !forceHardware && !this.isMobileBrowser() && (await this.ensureRunningContext());
        if (sessionId !== this.playSessionId || !this.isPlayingState || this.isStaticOnlyState) {
          return;
        }

        const audioProxyUrl = `/api/yt-audio?id=${encodeURIComponent(station.youtubeVideoId)}`;
        const strategy: PlaybackStrategy = {
          kind: canUseWebAudio ? 'proxy-webaudio' : 'direct-opaque',
          url: audioProxyUrl,
        };
        this.runStrategy(sessionId, strategy, startWebYouTubeIframe);
        return;
      }

      startWebYouTubeIframe();
      return;
    }

    // On Capacitor Android APK, use native Media3 ExoPlayer inside RadioPlaybackService
    // for rock-solid background/lock-screen playback, hardware audio focus, ICY metadata, and EQ.
    const nativePlugin = this.getNativeBackgroundAudio();
    if (this.isCapacitorNative() && nativePlugin && typeof nativePlugin.playNative === 'function') {
      this.nativeExoActive = true;
      this.pendingNativeStationId = station.id;
      this.pendingNativeUntil = Date.now() + 2500;
      this.isBufferingState = true;
      this.activeMode = 'live-stream';
      this.emit(null);
      try {
        await nativePlugin.playNative({
          stationId: station.id,
          stationName: station.name,
          frequency: `${station.frequency} MHz`,
          showTitle: station.currentShow || station.city,
          streamUrl: station.streamUrl,
          fallbackStreamUrl: station.fallbackStreamUrl ?? '',
          isTvAudio: Boolean(station.isTvAudio),
          volume: this.volume,
          isMuted: this.isMuted,
          eqPreset: this.eqPreset,
          loudnessBoost: this.loudnessBoost,
          autoSkipOffline: this.autoSkipOffline,
        });
        return;
      } catch {
        // Fallback cleanly to WebView audio if native call ever rejects
        this.nativeExoActive = false;
        this.pendingNativeStationId = null;
      }
    }

    this.nativeExoActive = false;
    this.isBufferingState = true;
    this.activeMode = 'live-stream';
    this.syncNativeBackgroundService(true, true);
    this.emit(null);

    const isHiddenPage =
      typeof document !== 'undefined' && document.visibilityState === 'hidden';

    let canUseWebAudio = !forceHardware && !isHiddenPage && !this.isMobileBrowser();
    if (canUseWebAudio) {
      const ctxRunning = await this.ensureRunningContext();
      if (sessionId !== this.playSessionId || !this.isPlayingState || this.isStaticOnlyState) {
        return;
      }
      canUseWebAudio = ctxRunning;
    }

    const strategies = this.buildStrategies(station, canUseWebAudio);
    let idx = 0;

    const tryNext = () => {
      if (sessionId !== this.playSessionId || !this.isPlayingState || this.isStaticOnlyState) {
        return;
      }
      if (idx >= strategies.length) {
        this.handleStreamFailure();
        return;
      }
      const next = strategies[idx++];
      this.runStrategy(sessionId, next, tryNext);
    };

    tryNext();
  }

  async resumeOrPlay(station: Station) {
    if (
      station.isYouTube &&
      this.currentStation?.id === station.id &&
      this.isYouTubeActive &&
      !this.nativeExoActive &&
      this.ytDriver.canResume()
    ) {
      this.userPausedIntent = false;
      this.ytAutoResumeCount = 0;
      this.isPlayingState = true;
      this.isBufferingState = false;
      this.activeMode = 'live-stream';
      this.startSilentKeepalive();
      this.ytDriver.resume();
      if (!this.isCapacitorNative() && 'mediaSession' in navigator) {
        this.updateMediaSession(station, this.liveTitleState);
        navigator.mediaSession.playbackState = 'playing';
      }
      this.syncNativeBackgroundService(true, false);
      this.emit(null);
      return;
    }
    await this.playStation(station);
  }

  pause(stopService = false) {
    this.playSessionId++;
    this.userPausedIntent = true;
    this.pendingNativeStationId = null;
    this.clearBackgroundHandoffTimer();
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.autoSkipCount = 0;
    this.isPlayingState = false;
    this.isBufferingState = false;
    this.isStaticOnlyState = false;
    this.liveTitleState = null;
    this.stopStaticBed();
    this.stopAudioElements();
    this.stopStudioSynth();
    this.stopSilentKeepalive();
    if (this.isYouTubeActive) {
      if (stopService) {
        this.isYouTubeActive = false;
        this.ytDriver.stop();
      } else {
        this.ytDriver.pause();
      }
    } else {
      this.ytDriver.stop();
    }
    this.activeMode = 'idle';
    if (stopService) {
      this.nativeExoActive = false;
      this.stopNativeBackgroundService();
    } else if (this.nativeExoActive) {
      const plugin = this.getNativeBackgroundAudio();
      if (plugin && typeof plugin.pauseNative === 'function') {
        void plugin.pauseNative().catch(() => {});
      } else {
        this.syncNativeBackgroundService(false, false);
      }
    } else {
      this.syncNativeBackgroundService(false, false);
    }
    if (!this.isCapacitorNative() && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
    this.emit(null);
  }

  setVolume(val: number) {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.isMuted ? 0 : this.computeOutputGain(),
        this.ctx.currentTime,
        0.02
      );
    }
    if (this.fallbackDirectAudioEl) {
      this.fallbackDirectAudioEl.volume = this.volume;
      this.fallbackDirectAudioEl.muted = this.isMuted;
    }
    if (this.isYouTubeActive) {
      this.ytDriver.setVolume(this.volume, this.isMuted);
    }
    this.syncNativeAudioParams();
  }

  setMuted(muted: boolean) {
    this.isMuted = muted;
    this.setVolume(this.volume);
  }

  async saveRecordingToDevice(rec: RecordingItem): Promise<string | null> {
    const ext = rec.mimeType.includes('webm')
      ? 'webm'
      : rec.mimeType.includes('aac')
        ? 'aac'
        : 'mp3';
    const dateStamp = new Date(rec.createdAt).toISOString().slice(0, 10);
    const safeName = rec.stationName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const fileName = `${safeName}-${rec.frequency}MHz-${dateStamp}.${ext}`;

    const plugin = this.getNativeBackgroundAudio();
    if (this.isCapacitorNative() && plugin && typeof plugin.saveRecording === 'function') {
      const base64Data = await this.blobToBase64(rec.blob);
      const res = await plugin.saveRecording({
        base64Data,
        fileName,
        mimeType: rec.mimeType || 'audio/mpeg',
      });
      return res.savedPath;
    }

    const url = URL.createObjectURL(rec.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return fileName;
  }

  async shareRecordingItem(rec: RecordingItem): Promise<boolean> {
    const ext = rec.mimeType.includes('webm')
      ? 'webm'
      : rec.mimeType.includes('aac')
        ? 'aac'
        : 'mp3';
    const dateStamp = new Date(rec.createdAt).toISOString().slice(0, 10);
    const safeName = rec.stationName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const fileName = `${safeName}-${rec.frequency}MHz-${dateStamp}.${ext}`;

    const plugin = this.getNativeBackgroundAudio();
    if (this.isCapacitorNative() && plugin && typeof plugin.shareRecording === 'function') {
      const base64Data = await this.blobToBase64(rec.blob);
      await plugin.shareRecording({
        base64Data,
        fileName,
        mimeType: rec.mimeType || 'audio/mpeg',
      });
      return true;
    }

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const file = new File([rec.blob], fileName, { type: rec.mimeType || 'audio/mpeg' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: `${rec.stationName} (${rec.frequency} MHz)`,
          text: 'Recorded with BD FM Radio',
          files: [file],
        });
        return true;
      }
    }
    return false;
  }

  private blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = res.indexOf(',');
        resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
      };
      reader.onerror = () => reject(new Error('Failed to encode recording'));
      reader.readAsDataURL(blob);
    });
  }

  setSourcePreference(mode: AudioSourceMode) {
    this.sourcePreference = mode;
    if (this.isPlayingState && this.currentStation) {
      void this.playStation(this.currentStation, mode);
    }
  }

  getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlayingState) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  // ==================== REAL BROADCAST RECORDER ====================

  async startRecording(station: Station): Promise<void> {
    if (this.isRecordingState) return;
    if (station.isYouTube) {
      this.emitRecording('YouTube streams play audio-only — live FM & TV channels support offline recording.');
      return;
    }

    this.recStation = station;
    this.recChunks = [];
    this.recBytes = 0;
    this.recStartTime = Date.now();
    this.isRecordingState = true;
    this.emitRecording(null);

    this.recTimerId = window.setInterval(() => {
      this.emitRecording(null);
    }, 500);

    if (this.sourcePreference === 'studio-synth' || this.activeMode === 'studio-synth') {
      try {
        const ctx = this.ensureContext();
        if (!this.masterGain) throw new Error('Audio context unavailable');
        if (!this.mediaDest) {
          this.mediaDest = ctx.createMediaStreamDestination();
          this.masterGain.connect(this.mediaDest);
        }
        const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';
        this.recMimeType = mime;
        const recorder = new MediaRecorder(this.mediaDest.stream, { mimeType: mime });
        this.recMediaRecorder = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            this.recChunks.push(ev.data);
            this.recBytes += ev.data.size;
            this.emitRecording(null);
          }
        };
        recorder.start(500);
        return;
      } catch {
        this.cleanupRecordingTimers();
        this.isRecordingState = false;
        this.emitRecording('Browser could not start studio audio recording.');
        return;
      }
    }

    const abortCtrl = new AbortController();
    this.recAbortController = abortCtrl;

    const recordUrl = this.canUseSameOriginProxy()
      ? this.getProxyUrl(station.streamUrl, station.isTvAudio)
      : station.streamUrl;

    try {
      const resp = await fetch(recordUrl, { signal: abortCtrl.signal });
      if (!resp.ok || !resp.body) {
        throw new Error('Stream unavailable for recording');
      }
      const headerType = resp.headers.get('content-type');
      this.recMimeType = headerType && headerType.includes('audio/') ? headerType : 'audio/mpeg';

      const reader = resp.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.length > 0) {
          this.recChunks.push(new Uint8Array(value));
          this.recBytes += value.length;
        }
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        this.cleanupRecordingTimers();
        this.isRecordingState = false;
        this.emitRecording('Live stream recording interrupted.');
      }
    }
  }

  async stopRecording(): Promise<RecordingItem | null> {
    if (!this.isRecordingState || !this.recStation) return null;

    const station = this.recStation;
    const durationSec = Math.max(1, Math.round((Date.now() - this.recStartTime) / 1000));

    if (this.recMediaRecorder && this.recMediaRecorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        if (!this.recMediaRecorder) {
          resolve();
          return;
        }
        this.recMediaRecorder.onstop = () => resolve();
        this.recMediaRecorder.stop();
      });
      this.recMediaRecorder = null;
    }

    if (this.recAbortController) {
      this.recAbortController.abort();
      this.recAbortController = null;
    }

    this.cleanupRecordingTimers();
    this.isRecordingState = false;

    const blob = new Blob(this.recChunks, { type: this.recMimeType });
    this.recChunks = [];

    if (blob.size === 0) {
      this.emitRecording('No audio bytes captured yet — let the broadcast stream for a moment.');
      return null;
    }

    const item: RecordingItem = {
      id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      stationId: station.id,
      stationName: station.name,
      frequency: station.frequency,
      showTitle: station.currentShow,
      createdAt: Date.now(),
      durationSec,
      sizeBytes: blob.size,
      mimeType: this.recMimeType,
      blob,
    };

    try {
      await saveRecording(item);
    } catch {
      // Ignore IndexedDB quota errors
    }

    this.emitRecording(null);
    return item;
  }

  private cleanupRecordingTimers() {
    if (this.recTimerId !== null) {
      window.clearInterval(this.recTimerId);
      this.recTimerId = null;
    }
  }

  registerMediaSessionHandlers(handlers: {
    onPlay: () => void;
    onPause: () => void;
    onPrev: () => void;
    onNext: () => void;
    onTrackEnded?: () => void;
  }) {
    this.mediaHandlers = handlers;
    this.ensureNativeMediaListener();
    if (this.isCapacitorNative() || !('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', handlers.onPlay);
    navigator.mediaSession.setActionHandler('pause', handlers.onPause);
    navigator.mediaSession.setActionHandler('stop', handlers.onPause);
    navigator.mediaSession.setActionHandler('previoustrack', handlers.onPrev);
    navigator.mediaSession.setActionHandler('nexttrack', handlers.onNext);
  }

  private updateMediaSession(station: Station, dynamicTitle?: string | null) {
    if (this.isCapacitorNative() || !('mediaSession' in navigator)) return;
    const activeTitle =
      dynamicTitle && dynamicTitle.trim()
        ? dynamicTitle.trim()
        : `${station.name} (${station.frequency} MHz)`;
    const activeArtist =
      dynamicTitle && dynamicTitle.trim() ? station.name : station.currentShow;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: activeTitle,
      artist: activeArtist,
      album: `${station.city} · BD FM Radio`,
      artwork: [
        {
          src: station.artworkUrl,
          sizes: '512x512',
          type: 'image/jpeg',
        },
      ],
    });
    navigator.mediaSession.playbackState = 'playing';
  }
}

export const fmEngine = new FMAudioEngine();
