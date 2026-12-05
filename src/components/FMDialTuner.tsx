import {
  ChevronLeft,
  ChevronRight,
  Power,
  Square,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Station } from '../types/radio';
import { SpectrumVisualizer } from './SpectrumVisualizer';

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
  onDialChange: (freq: number) => void;
  onSelectStation: (station: Station) => void;
  onStepStation: (direction: -1 | 1) => void;
  onTogglePlay: () => void;
  onToggleRecord: () => void;
  onToggleFavorite: () => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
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
  onDialChange,
  onSelectStation,
  onStepStation,
  onTogglePlay,
  onToggleRecord,
  onToggleFavorite,
  onVolumeChange,
  onToggleMute,
}: FMDialTunerProps) {
  const ticks = [88, 90, 92, 94, 96, 98, 100, 102, 104, 106, 108];

  const getPercent = (freq: number) =>
    ((Math.min(MAX_FREQ, Math.max(MIN_FREQ, freq)) - MIN_FREQ) / (MAX_FREQ - MIN_FREQ)) * 100;

  return (
    <div className="rounded-3xl bg-white dark:bg-[#17171A] border border-neutral-200 dark:border-white/5 p-5 sm:p-6 space-y-5 shadow-sm dark:shadow-none">
      {/* Top Row: Power Circle + Record Circle on left, Mini Spectrum + Volume on right */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Power off radio' : 'Power on radio'}
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-transform active:scale-95 shadow-sm focus-visible:outline-2 focus-visible:outline-blue-500 ${
              isPlaying
                ? 'bg-white text-blue-600 ring-2 ring-blue-500/40'
                : 'bg-neutral-100 dark:bg-white text-neutral-700 dark:text-neutral-600'
            }`}
          >
            <Power className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleRecord}
            aria-label={isRecording ? 'Stop recording' : 'Start recording'}
            className={`h-11 rounded-full flex items-center justify-center transition-all active:scale-95 shadow-sm focus-visible:outline-2 focus-visible:outline-red-500 ${
              isRecording
                ? 'px-3.5 gap-2 bg-red-600 text-white'
                : 'w-11 bg-neutral-100 dark:bg-white'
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
              <span className="w-4 h-4 rounded-full bg-red-600 block" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <SpectrumVisualizer isPlaying={isPlaying} isBuffering={isBuffering} compact />
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors"
          >
            {isMuted || volume === 0 ? (
              <VolumeX className="w-4 h-4 text-red-500" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Big Frequency Readout Row: <   90.4 ☆/MHz   > */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => onStepStation(-1)}
          aria-label="Previous station"
          className="min-h-[48px] min-w-[48px] rounded-full flex items-center justify-center text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-white/5 active:scale-95 transition-all"
        >
          <ChevronLeft className="w-7 h-7" strokeWidth={1.75} aria-hidden="true" />
        </button>

        <div className="flex items-center justify-center gap-2 select-none">
          <span className="font-sans text-5xl sm:text-6xl font-normal tracking-tight tabular-nums text-neutral-900 dark:text-white leading-none">
            {dialFreq.toFixed(1)}
          </span>
          <div className="flex flex-col items-start justify-between gap-0.5">
            <button
              type="button"
              onClick={onToggleFavorite}
              aria-label={isFavorite ? 'Remove from favourites' : 'Add to favourites'}
              className="min-h-[28px] min-w-[28px] flex items-center justify-start focus-visible:outline-2 focus-visible:outline-amber-400 rounded"
            >
              <Star
                className={`w-5 h-5 transition-colors ${
                  isFavorite
                    ? 'text-amber-400 fill-amber-400'
                    : 'text-neutral-400 dark:text-neutral-500 hover:text-amber-400'
                }`}
                aria-hidden="true"
              />
            </button>
            <span className="text-lg font-normal text-neutral-600 dark:text-neutral-300 leading-none">
              MHz
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onStepStation(1)}
          aria-label="Next station"
          className="min-h-[48px] min-w-[48px] rounded-full flex items-center justify-center text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-white/5 active:scale-95 transition-all"
        >
          <ChevronRight className="w-7 h-7" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      {/* Centered Station Identity */}
      <div className="text-center space-y-0.5 px-2">
        <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
          {isStaticOnly
            ? 'Between Stations'
            : activeStation.isTvAudio
              ? `BD TV Audio · ${activeStation.city}`
              : activeStation.city}
        </p>
        <p className="text-sm font-medium text-neutral-800 dark:text-neutral-100 truncate">
          {isStaticOnly ? `${dialFreq.toFixed(1)} MHz Static` : activeStation.name}
        </p>
      </div>

      {/* Minimalist Tick-Mark Frequency Ruler with Blue Needle & Knob */}
      <div className="space-y-1.5 pt-1">
        <div className="flex justify-between px-1 text-[11px] font-sans tabular-nums text-neutral-400 dark:text-neutral-500">
          {ticks.map((tick) => (
            <span key={tick} className="hidden sm:inline">
              {tick}
            </span>
          ))}
          {[88, 91, 94, 97, 100, 103, 106, 108].map((tick) => (
            <span key={`m-${tick}`} className="sm:hidden">
              {tick}
            </span>
          ))}
        </div>

        <div className="relative h-12 select-none flex items-center">
          {/* Graduated Vertical Ticks */}
          <div className="w-full h-7 flex items-center justify-between px-1 pointer-events-none">
            {Array.from({ length: 61 }).map((_, idx) => (
              <div
                key={idx}
                className={`w-px ${
                  idx % 6 === 0
                    ? 'h-7 bg-neutral-400 dark:bg-neutral-500'
                    : 'h-3.5 bg-neutral-300 dark:bg-neutral-700'
                }`}
              />
            ))}
          </div>

          {/* Subtle Channel Indicators along top of ruler */}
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
                className="absolute top-0 -translate-x-1/2 z-10 p-1 focus-visible:outline-2 focus-visible:outline-blue-500"
              >
                <span
                  className={`block w-1 h-1 rounded-full ${
                    isCurrent
                      ? 'bg-blue-500 scale-150'
                      : station.isTvAudio
                        ? 'bg-emerald-500/60'
                        : 'bg-neutral-400/50 dark:bg-neutral-500/50'
                  }`}
                />
              </button>
            );
          })}

          {/* Vertical Blue Needle + Circular Blue Knob */}
          <div
            style={{ left: `${getPercent(dialFreq)}%` }}
            className="absolute top-0 bottom-1 w-0.5 bg-blue-500 -translate-x-1/2 pointer-events-none z-20 transition-[left] duration-100 ease-out"
          >
            <div className="w-3.5 h-3.5 rounded-full bg-blue-500 absolute -bottom-1 left-1/2 -translate-x-1/2 shadow-[0_0_8px_rgba(59,130,246,0.55)]" />
          </div>

          {/* Full-Area Touch/Mouse Range Slider */}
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

        {/* Quiet Volume Fine-Adjust Bar */}
        <div className="flex items-center gap-3 pt-2 border-t border-neutral-100 dark:border-white/5">
          <span className="text-[11px] text-neutral-400 dark:text-neutral-500 shrink-0">
            Volume
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={isMuted ? 0 : volume}
            onChange={(e) => onVolumeChange(parseInt(e.target.value, 10))}
            aria-label="Master volume"
            className="studio-slider flex-1 bg-neutral-200 dark:bg-neutral-800 rounded-full h-1"
          />
          <span className="font-mono text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400 w-8 text-right">
            {isMuted ? 0 : volume}%
          </span>
        </div>
      </div>
    </div>
  );
}
