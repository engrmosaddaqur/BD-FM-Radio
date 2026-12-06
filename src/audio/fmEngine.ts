import Hls from 'hls.js';
import { saveRecording } from '../storage/recordingsDb';
import { AudioSourceMode, EqPreset, RecordingItem, Station, SynthProfile } from '../types/radio';

type StatusCallback = (status: {
  isPlaying: boolean;
  isBuffering: boolean;
  isStaticOnly: boolean;
  activeMode: 'live-stream' | 'studio-synth' | 'idle';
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
  updateState(options: {
    stationName: string;
    frequency: string;
    showTitle: string;
    isPlaying: boolean;
  }): Promise<void>;
  stop(): Promise<void>;
  addListener(
    eventName: 'mediaAction',
    listenerFunc: (data: { action: 'play' | 'pause' | 'prev' | 'next' | 'stop' }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

function isHlsStreamUrl(url: string): boolean {
  return /\.m3u8(\?|$|#)/i.test(url);
}

function isKnownNoCorsAudioHost(url: string): boolean {
  const lower = url.toLowerCase();
  return lower.includes('zeno.fm') || lower.includes('radioking.com');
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
  private eqPreset: EqPreset = 'flat';
  private currentStation: Station | null = null;
  private sourcePreference: AudioSourceMode = 'auto';
  private listeners = new Set<StatusCallback>();
  private recListeners = new Set<RecordingCallback>();
  private playSessionId = 0;

  private mediaHandlers: {
    onPlay: () => void;
    onPause: () => void;
    onPrev: () => void;
    onNext: () => void;
  } | null = null;
  private nativeListenerRegistered = false;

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
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!this.isPlayingState || this.isStaticOnlyState) return;
        if (this.ctx && this.ctx.state === 'suspended') {
          void this.ctx.resume();
        }
        if (
          this.activeMode === 'live-stream' &&
          this.activeAudioEl &&
          this.activeAudioEl.paused
        ) {
          void this.activeAudioEl.play().catch(() => {});
        }
      });
    }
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
      if (!this.mediaHandlers) return;
      if (action === 'play') this.mediaHandlers.onPlay();
      else if (action === 'pause' || action === 'stop') this.mediaHandlers.onPause();
      else if (action === 'prev') this.mediaHandlers.onPrev();
      else if (action === 'next') this.mediaHandlers.onNext();
    });
  }

  private syncNativeBackgroundService(isPlaying: boolean) {
    const plugin = this.getNativeBackgroundAudio();
    if (!plugin) return;
    if (!isPlaying && !this.currentStation) {
      void plugin.stop().catch(() => {});
      return;
    }
    if (!isPlaying) {
      void plugin.stop().catch(() => {});
      return;
    }
    const station = this.currentStation;
    if (!station) return;
    void plugin
      .updateState({
        stationName: station.name,
        frequency: `${station.frequency} MHz`,
        showTitle: station.currentShow || station.city,
        isPlaying,
      })
      .catch(() => {});
  }

  subscribe(cb: StatusCallback): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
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
      activeMode: this.activeMode,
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
        if (this.ctx && this.ctx.state === 'suspended' && this.isPlayingState) {
          void this.ctx.resume().catch(() => {});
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
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private computeOutputGain(): number {
    // Allow up to 1.35x output gain protected by the brickwall limiter when boost is on
    const ceiling = this.loudnessBoost ? 1.35 : 1.0;
    return this.volume * ceiling;
  }

  private applyEqValues(preset: EqPreset) {
    if (!this.lowShelf || !this.midPeak || !this.highShelf || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (preset === 'flat') {
      // HD Broadcast Clarity default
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
  }

  setLoudnessBoost(enabled: boolean) {
    this.loudnessBoost = enabled;
    if (this.preampGain && this.ctx) {
      this.preampGain.gain.setTargetAtTime(enabled ? 2.4 : 1.0, this.ctx.currentTime, 0.03);
    }
    this.setVolume(this.volume);
  }

  getLoudnessBoost(): boolean {
    return this.loudnessBoost;
  }

  private clearAttemptTimer() {
    if (this.attemptTimerId !== null) {
      window.clearTimeout(this.attemptTimerId);
      this.attemptTimerId = null;
    }
  }

  private ensureWebAudioStreamElement(): HTMLAudioElement {
    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.preload = 'none';
      this.audioEl.crossOrigin = 'anonymous';

      this.audioEl.addEventListener('playing', () => {
        if (this.activeAudioEl !== this.audioEl || !this.isPlayingState || this.isStaticOnlyState) {
          return;
        }
        this.clearAttemptTimer();
        this.isBufferingState = false;
        this.activeMode = 'live-stream';
        this.emit(null);
      });

      this.audioEl.addEventListener('waiting', () => {
        if (
          this.activeAudioEl === this.audioEl &&
          this.isPlayingState &&
          !this.isStaticOnlyState &&
          this.activeMode === 'live-stream'
        ) {
          this.isBufferingState = true;
          this.emit(null);
        }
      });

      this.audioEl.addEventListener('canplay', () => {
        if (
          this.activeAudioEl === this.audioEl &&
          this.isPlayingState &&
          !this.isStaticOnlyState &&
          this.activeMode === 'live-stream'
        ) {
          this.clearAttemptTimer();
          this.isBufferingState = false;
          this.emit(null);
        }
      });

      this.audioEl.addEventListener('error', () => {
        if (this.activeAudioEl !== this.audioEl || !this.isPlayingState || this.isStaticOnlyState) {
          return;
        }
        this.onActiveAttemptFail?.();
      });
    }

    if (!this.mediaSourceConnected) {
      try {
        const ctx = this.ensureContext();
        const entryNode = this.highpassFilter ?? this.lowShelf;
        if (entryNode) {
          const source = ctx.createMediaElementSource(this.audioEl);
          source.connect(entryNode);
          this.mediaSourceConnected = true;
        }
      } catch {
        // Ignore if binding fails
      }
    }

    return this.audioEl;
  }

  private ensureDirectOpaqueElement(): HTMLAudioElement {
    if (!this.fallbackDirectAudioEl) {
      this.fallbackDirectAudioEl = new Audio();
      this.fallbackDirectAudioEl.preload = 'none';
      this.fallbackDirectAudioEl.volume = this.volume;
      this.fallbackDirectAudioEl.muted = this.isMuted;

      this.fallbackDirectAudioEl.addEventListener('playing', () => {
        if (
          this.activeAudioEl !== this.fallbackDirectAudioEl ||
          !this.isPlayingState ||
          this.isStaticOnlyState
        ) {
          return;
        }
        this.clearAttemptTimer();
        this.isBufferingState = false;
        this.activeMode = 'live-stream';
        this.emit(null);
      });

      this.fallbackDirectAudioEl.addEventListener('waiting', () => {
        if (
          this.activeAudioEl === this.fallbackDirectAudioEl &&
          this.isPlayingState &&
          !this.isStaticOnlyState &&
          this.activeMode === 'live-stream'
        ) {
          this.isBufferingState = true;
          this.emit(null);
        }
      });

      this.fallbackDirectAudioEl.addEventListener('canplay', () => {
        if (
          this.activeAudioEl === this.fallbackDirectAudioEl &&
          this.isPlayingState &&
          !this.isStaticOnlyState &&
          this.activeMode === 'live-stream'
        ) {
          this.clearAttemptTimer();
          this.isBufferingState = false;
          this.emit(null);
        }
      });

      this.fallbackDirectAudioEl.addEventListener('error', () => {
        if (
          this.activeAudioEl !== this.fallbackDirectAudioEl ||
          !this.isPlayingState ||
          this.isStaticOnlyState
        ) {
          return;
        }
        this.onActiveAttemptFail?.();
      });
    }
    return this.fallbackDirectAudioEl;
  }

  private buildStrategies(station: Station): PlaybackStrategy[] {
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
        if (hls && hlsSupported && !isPlainHttpOnHttps) {
          // Direct CORS HLS starts in <1s with full WebAudio EQ + Boost and zero server transcoding latency
          strategies.push({ kind: 'hls-webaudio', url });
          strategies.push({
            kind: 'proxy-webaudio',
            url: this.getProxyUrl(url, station.isTvAudio),
          });
          strategies.push({ kind: 'hls-opaque', url });
        } else {
          strategies.push({
            kind: 'proxy-webaudio',
            url: this.getProxyUrl(url, station.isTvAudio),
          });
          if (hls) {
            strategies.push({ kind: 'hls-webaudio', url });
            strategies.push({ kind: 'hls-opaque', url });
          } else {
            strategies.push({ kind: 'direct-opaque', url });
          }
        }
      } else if (hls) {
        strategies.push({ kind: 'hls-webaudio', url });
        strategies.push({ kind: 'hls-opaque', url });
        strategies.push({ kind: 'direct-opaque', url });
      } else {
        if (!isKnownNoCorsAudioHost(url)) {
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

    // Fast startup timeout so stalled streams fail over promptly
    const timeoutMs = strategy.kind === 'proxy-webaudio' ? 16000 : 8500;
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

      this.activeAudioEl = targetEl;

      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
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

    this.activeAudioEl = targetEl;
    targetEl.src = strategy.url;
    targetEl.load();
    void targetEl.play().catch(() => failOnce());
  }

  private handleStreamFailure() {
    this.stopAudioElements();
    this.isBufferingState = false;
    this.isPlayingState = false;
    this.activeMode = 'idle';
    this.syncNativeBackgroundService(false);
    this.emit(
      'This channel stream is temporarily offline. Try another station or switch to Studio Ambient.'
    );
  }

  /**
   * Short realistic FM analog static sweep burst when stepping/scanning frequencies.
   */
  playTuningStatic(durationMs = 110) {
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

  /**
   * Continuous gentle FM static bed when tuned to an empty inter-station frequency.
   */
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
      this.audioEl.pause();
      this.audioEl.removeAttribute('src');
      this.audioEl.load();
    }
    if (this.fallbackDirectAudioEl) {
      this.fallbackDirectAudioEl.pause();
      this.fallbackDirectAudioEl.removeAttribute('src');
      this.fallbackDirectAudioEl.load();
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

  async playStation(station: Station, modeOverride?: AudioSourceMode) {
    const sessionId = ++this.playSessionId;
    const mode = modeOverride ?? this.sourcePreference;
    this.currentStation = station;
    this.isStaticOnlyState = false;
    this.stopStaticBed();
    this.stopStudioSynth();
    this.stopAudioElements();

    this.isPlayingState = true;
    this.ensureNativeMediaListener();
    this.updateMediaSession(station);
    this.syncNativeBackgroundService(true);

    if (mode === 'studio-synth' || !station.streamUrl) {
      this.startStudioSynth(station.synthProfile);
      return;
    }

    this.ensureContext();
    this.isBufferingState = true;
    this.activeMode = 'live-stream';
    this.emit(null);

    const strategies = this.buildStrategies(station);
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

  pause() {
    this.playSessionId++;
    this.isPlayingState = false;
    this.isBufferingState = false;
    this.isStaticOnlyState = false;
    this.stopStaticBed();
    this.stopAudioElements();
    this.stopStudioSynth();
    this.activeMode = 'idle';
    this.syncNativeBackgroundService(false);
    if ('mediaSession' in navigator) {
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
  }

  setMuted(muted: boolean) {
    this.isMuted = muted;
    this.setVolume(this.volume);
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

    this.recStation = station;
    this.recChunks = [];
    this.recBytes = 0;
    this.recStartTime = Date.now();
    this.isRecordingState = true;
    this.emitRecording(null);

    this.recTimerId = window.setInterval(() => {
      this.emitRecording(null);
    }, 500);

    // If playing Studio Ambient synth, record from Web Audio MediaStreamDestination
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

    // Live FM stream recording via same-origin /api/stream byte capture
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
      // Even if IndexedDB quota is tight, return item for current session playback/download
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
  }) {
    this.mediaHandlers = handlers;
    this.ensureNativeMediaListener();
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', handlers.onPlay);
    navigator.mediaSession.setActionHandler('pause', handlers.onPause);
    navigator.mediaSession.setActionHandler('stop', handlers.onPause);
    navigator.mediaSession.setActionHandler('previoustrack', handlers.onPrev);
    navigator.mediaSession.setActionHandler('nexttrack', handlers.onNext);
  }

  private updateMediaSession(station: Station) {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: `${station.name} (${station.frequency} MHz)`,
      artist: station.currentShow,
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
