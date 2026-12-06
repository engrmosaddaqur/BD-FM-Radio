import { useState } from 'react';
import {
  Disc,
  Heart,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { Station } from '../types/radio';
import { SpectrumVisualizer } from './SpectrumVisualizer';
import { StationBadge } from './StationBadge';

interface FMDialTunerProps {
  dialFreq: number;
  stations: Station[];
  activeStation: Station;
  isPlaying: boolean;
  isBuffering: boolean;
  isStaticOnly: boolean;
  isFavorite: boolean;
  isRecording: boolean;
  recDurationLabel: string;
  volume: number;
  isMuted: boolean;
  loudnessBoost: boolean;
  onDialChange: (freq: number) => void;
  onSelectStation: (station: Station) => void;
  onStepStation: (direction: -1 | 1) => void;
  onTogglePlay: () => void;
  onToggleRecord: () => void;
  onToggleFavorite: () => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleLoudnessBoost: () => void;
}

const MIN_FREQ = 88.0;
const MAX_FREQ = 108.0;

export function FMDialTuner({
  dialFreq,
  stations,
  activeStation,
  isPlaying,
  isBuffering,
  isStaticOnly,
  isFavorite,
  isRecording,
  recDurationLabel,
  volume,
  isMuted,
  loudnessBoost,
  onDialChange,
  onSelectStation,
  onStepStation,
  onTogglePlay,
  onToggleRecord,
  onToggleFavorite,
  onVolumeChange,
  onToggleMute,
  onToggleLoudnessBoost,
}: FMDialTunerProps) {
  const [showFineDial, setShowFineDial] = useState(false);

  const getPercent = (freq: number) =>
    ((Math.min(MAX_FREQ, Math.max(MIN_FREQ, freq)) - MIN_FREQ) / (MAX_FREQ - MIN_FREQ)) * 100;

  return (
    <div className="relative rounded-3xl overflow-hidden bg-gradient-to-br from-emerald-50 via-white to-slate-50 dark:from-[#0C3527] dark:via-[#081F1C] dark:to-[#07111F] border border-emerald-500/35 dark:border-emerald-400/50 p-4 sm:p-5 shadow-md">
      {/* Subtle emerald wave decoration along bottom edge */}
      <svg
        viewBox="0 0 400 90"
        preserveAspectRatio="none"
        className="absolute bottom-0 left-0 right-0 w-full h-20 pointer-events-none opacity-25 dark:opacity-35"
        aria-hidden="true"
      >
        <path
          d="M0,55 C90,25 180,85 280,45 C340,20 375,55 400,45 L400,90 L0,90 Z"
          fill="#10b981"
        />
        <path
          d="M0,68 C110,42 220,90 320,52 C360,38 385,62 400,58 L400,90 L0,90 Z"
          fill="#059669"
        />
      </svg>

      <div className="relative z-10 space-y-4">
        {/* Top Section: Station Badge + Info + Live Indicator */}
        <div className="flex items-start gap-3.5 sm:gap-4">
          <StationBadge station={activeStation} size="lg" />

          <div className="w-px h-16 bg-slate-200 dark:bg-white/15 shrink-0 self-center" />

          <div className="min-w-0 flex-1 pt-0.5 space-y-1">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
                {isStaticOnly ? `${dialFreq.toFixed(1)} FM Static` : activeStation.name}
              </h2>

              <span
                className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold tracking-wide ${
                  isBuffering
                    ? 'bg-amber-500 text-white'
                    : isPlaying && !isStaticOnly
                      ? 'bg-red-600 text-white'
                      : 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-300'
                }`}
              >
                {isPlaying && !isStaticOnly && !isBuffering && (
                  <span className="w-1.5 h-1.5 rounded-full bg-white" aria-hidden="true" />
                )}
                <span>
                  {isBuffering
                    ? 'SYNC'
                    : isPlaying && !isStaticOnly
                      ? 'LIVE'
                      : 'READY'}
                </span>
              </span>
            </div>

            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums truncate">
              {isStaticOnly
                ? 'Between Stations'
                : activeStation.isTvAudio
                  ? `${activeStation.city} · ${activeStation.frequency} MHz · TV Audio`
                  : `${activeStation.city} · ${activeStation.frequency} FM`}
            </p>

            {/* Centered Symmetrical Waveform */}
            <div className="pt-1">
              <SpectrumVisualizer isPlaying={isPlaying} isBuffering={isBuffering} variant="mirror" />
            </div>
          </div>
        </div>

        {/* Transport Controls Row */}
        <div className="flex items-center justify-between gap-2 pt-1">
          {/* Left utilities: Record & Mute */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleRecord}
              aria-label={isRecording ? 'Stop recording' : 'Record live broadcast'}
              className={`min-h-[44px] rounded-full flex items-center justify-center transition-colors ${
                isRecording
                  ? 'px-3 gap-1.5 bg-red-600 text-white'
                  : 'min-w-[44px] text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              {isRecording ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span className="font-mono text-xs font-semibold tabular-nums">
                    {recDurationLabel}
                  </span>
                </>
              ) : (
                <Disc className="w-5 h-5 text-red-500" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-red-500" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Center Prev / Play-Pause / Next matching screenshot */}
          <div className="flex items-center gap-3.5 sm:gap-4">
            <button
              type="button"
              onClick={() => onStepStation(-1)}
              aria-label="Previous station"
              className="w-11 h-11 rounded-full border-2 border-emerald-500/80 bg-white/70 dark:bg-black/25 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 active:scale-95 transition-all flex items-center justify-center"
            >
              <SkipBack className="w-4 h-4 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause radio' : 'Play radio'}
              className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white shadow-[0_0_24px_rgba(16,185,129,0.45)] active:scale-95 transition-all flex items-center justify-center"
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onStepStation(1)}
              aria-label="Next station"
              className="w-11 h-11 rounded-full border-2 border-emerald-500/80 bg-white/70 dark:bg-black/25 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 active:scale-95 transition-all flex items-center justify-center"
            >
              <SkipForward className="w-4 h-4 fill-current" aria-hidden="true" />
            </button>
          </div>

          {/* Right utilities: Favorite & Manual Dial Toggle */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleFavorite}
              aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              <Heart
                className={`w-4 h-4 transition-colors ${
                  isFavorite ? 'text-rose-500 fill-rose-500' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => setShowFineDial((prev) => !prev)}
              aria-label="Toggle frequency tuner and volume"
              aria-expanded={showFineDial}
              className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center transition-colors ${
                showFineDial
                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Optional Expandable Precision Frequency Dial & Volume */}
        {showFineDial && (
          <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-3">
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                <span>88.0</span>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                  {dialFreq.toFixed(1)} MHz
                </span>
                <span>108.0</span>
              </div>

              <div className="relative h-9 select-none flex items-center">
                <div className="w-full h-5 flex items-center justify-between px-0.5 pointer-events-none">
                  {Array.from({ length: 41 }).map((_, idx) => (
                    <div
                      key={idx}
                      className={`w-px ${
                        idx % 5 === 0
                          ? 'h-5 bg-slate-400 dark:bg-white/40'
                          : 'h-2.5 bg-slate-300 dark:bg-white/20'
                      }`}
                    />
                  ))}
                </div>

                {stations.map((station) => {
                  const leftPct = getPercent(station.freqValue);
                  const isCurrent = station.id === activeStation.id && !isStaticOnly;
                  return (
                    <button
                      key={station.id}
                      type="button"
                      onClick={() => onSelectStation(station)}
                      title={`${station.name} (${station.frequency} MHz)`}
                      style={{ left: `${leftPct}%` }}
                      className="absolute top-0 -translate-x-1/2 z-10 p-1"
                    >
                      <span
                        className={`block w-1 h-1 rounded-full ${
                          isCurrent ? 'bg-emerald-400 scale-150' : 'bg-emerald-500/40'
                        }`}
                      />
                    </button>
                  );
                })}

                <div
                  style={{ left: `${getPercent(dialFreq)}%` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-emerald-400 -translate-x-1/2 pointer-events-none z-20"
                >
                  <div className="w-3 h-3 rounded-full bg-emerald-400 absolute -bottom-0.5 left-1/2 -translate-x-1/2 shadow-[0_0_8px_rgba(16,185,129,0.7)]" />
                </div>

                <input
                  type="range"
                  min={MIN_FREQ}
                  max={MAX_FREQ}
                  step={0.1}
                  value={dialFreq}
                  onChange={(e) => onDialChange(parseFloat(e.target.value))}
                  aria-label="FM frequency tuner"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-30"
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                Volume
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={isMuted ? 0 : volume}
                onChange={(e) => onVolumeChange(parseInt(e.target.value, 10))}
                aria-label="Master volume"
                className="studio-slider flex-1 bg-slate-200 dark:bg-white/15 rounded-full h-1"
              />
              <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 w-8 text-right">
                {isMuted ? 0 : volume}%
              </span>
              <button
                type="button"
                onClick={onToggleLoudnessBoost}
                aria-pressed={loudnessBoost}
                aria-label={loudnessBoost ? 'Disable loudness boost' : 'Enable loudness boost'}
                className={`min-h-[36px] px-2.5 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors shrink-0 whitespace-nowrap ${
                  loudnessBoost
                    ? 'bg-emerald-500 border-emerald-500 text-white'
                    : 'bg-white/80 dark:bg-white/5 border-slate-200 dark:border-white/15 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Zap className="w-3 h-3" aria-hidden="true" />
                <span>Boost</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
