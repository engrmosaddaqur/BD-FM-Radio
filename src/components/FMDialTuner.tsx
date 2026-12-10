import { useState } from 'react';
import {
  AlarmClock,
  BookmarkPlus,
  Car,
  Disc,
  Heart,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Timer,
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
  liveTitle: string | null;
  sleepMinutesLeft: number | null;
  alarmEnabled: boolean;
  alarmTime: string;
  presets: (string | null)[];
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
  onOpenCarMode: () => void;
  onOpenSettings: () => void;
  onAssignPreset: (slotIdx: number, stationId: string) => void;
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
  liveTitle,
  sleepMinutesLeft,
  alarmEnabled,
  alarmTime,
  presets,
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
  onOpenCarMode,
  onOpenSettings,
  onAssignPreset,
}: FMDialTunerProps) {
  const [showFineDial, setShowFineDial] = useState(false);
  const [assigningPreset, setAssigningPreset] = useState(false);

  const getPercent = (freq: number) =>
    ((Math.min(MAX_FREQ, Math.max(MIN_FREQ, freq)) - MIN_FREQ) / (MAX_FREQ - MIN_FREQ)) * 100;

  return (
    <div className="relative rounded-3xl overflow-hidden bg-gradient-to-br from-emerald-50 via-white to-slate-50 dark:from-[#0C3527] dark:via-[#081F1C] dark:to-[#07111F] border border-emerald-500/35 dark:border-emerald-400/50 p-3.5 sm:p-5 shadow-md">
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

              <div className="flex items-center gap-1.5 shrink-0">
                {sleepMinutesLeft !== null && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    title="Sleep Timer active"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold tabular-nums"
                  >
                    <Timer className="w-3 h-3" aria-hidden="true" />
                    <span>{sleepMinutesLeft}m</span>
                  </button>
                )}

                {alarmEnabled && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    title={`Wake-up Alarm set for ${alarmTime}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-[10px] font-semibold tabular-nums"
                  >
                    <AlarmClock className="w-3 h-3" aria-hidden="true" />
                    <span>{alarmTime}</span>
                  </button>
                )}

                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold tracking-wide ${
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
            </div>

            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums truncate">
              {isStaticOnly
                ? 'Between Stations'
                : liveTitle
                  ? `${activeStation.frequency} ${activeStation.isTvAudio || activeStation.isYouTube ? 'MHz' : 'FM'} · ${liveTitle}`
                  : activeStation.isYouTube
                    ? `${activeStation.host} · ${activeStation.frequency} MHz · YT Audio`
                    : activeStation.isTvAudio
                      ? `${activeStation.city} · ${activeStation.frequency} MHz · TV Audio`
                      : `${activeStation.city} · ${activeStation.frequency} FM`}
            </p>

            {activeStation.playlistTrackLabel && !isStaticOnly && (
              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 truncate">
                Playlist · {activeStation.playlistTrackLabel}
              </p>
            )}

            {/* Centered Symmetrical Waveform */}
            <div className="pt-1">
              <SpectrumVisualizer isPlaying={isPlaying} isBuffering={isBuffering} variant="mirror" />
            </div>
          </div>
        </div>

        {/* Transport Controls Row */}
        <div className="flex items-center justify-between gap-1 pt-1">
          {/* Left utilities: Record & Mute */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onToggleRecord}
              aria-label={isRecording ? 'Stop recording' : 'Record live broadcast'}
              className={`min-h-[40px] sm:min-h-[44px] rounded-full flex items-center justify-center transition-colors ${
                isRecording
                  ? 'px-2.5 sm:px-3 gap-1.5 bg-red-600 text-white'
                  : 'min-w-[32px] sm:min-w-[40px] text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'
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
                <Disc className="w-4 h-4 sm:w-5 sm:h-5 text-red-500" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="min-h-[40px] min-w-[32px] sm:min-h-[44px] sm:min-w-[40px] rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-red-500" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Center Prev / Play-Pause / Next */}
          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            <button
              type="button"
              onClick={() => onStepStation(-1)}
              aria-label="Previous station"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full border-2 border-emerald-500/80 bg-white/70 dark:bg-black/25 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 active:scale-95 transition-all flex items-center justify-center"
            >
              <SkipBack className="w-4 h-4 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause radio' : 'Play radio'}
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white shadow-[0_0_24px_rgba(16,185,129,0.45)] active:scale-95 transition-all flex items-center justify-center"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 sm:w-6 sm:h-6 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onStepStation(1)}
              aria-label="Next station"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full border-2 border-emerald-500/80 bg-white/70 dark:bg-black/25 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 active:scale-95 transition-all flex items-center justify-center"
            >
              <SkipForward className="w-4 h-4 fill-current" aria-hidden="true" />
            </button>
          </div>

          {/* Right utilities: Favorite, Car Mode & Fine Dial */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onToggleFavorite}
              aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className="min-h-[40px] min-w-[30px] sm:min-h-[44px] sm:min-w-[38px] rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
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
              onClick={onOpenCarMode}
              aria-label="Open Car and Pocket Mode"
              title="Car & Pocket Mode"
              className="min-h-[40px] min-w-[30px] sm:min-h-[44px] sm:min-w-[38px] rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              <Car className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setShowFineDial((prev) => !prev)}
              aria-label="Toggle frequency tuner and volume"
              aria-expanded={showFineDial}
              className={`min-h-[40px] min-w-[30px] sm:min-h-[44px] sm:min-w-[38px] rounded-full flex items-center justify-center transition-colors ${
                showFineDial
                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Quick 1–6 Station Presets Bar */}
        <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 flex items-center gap-1.5">
          <div className="grid grid-cols-6 gap-1 flex-1">
            {presets.map((stationId, idx) => {
              const presetStation = stationId ? stations.find((s) => s.id === stationId) : undefined;
              const isCurrent = presetStation?.id === activeStation.id && !isStaticOnly;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    if (assigningPreset) {
                      onAssignPreset(idx, activeStation.id);
                      setAssigningPreset(false);
                    } else if (presetStation) {
                      onSelectStation(presetStation);
                    } else {
                      onAssignPreset(idx, activeStation.id);
                    }
                  }}
                  title={
                    assigningPreset
                      ? `Save ${activeStation.name} to Preset ${idx + 1}`
                      : presetStation
                        ? `Preset ${idx + 1}: ${presetStation.name}`
                        : `Tap to save ${activeStation.name} to Preset ${idx + 1}`
                  }
                  className={`min-h-[34px] px-0.5 rounded-xl border text-[10px] font-mono font-semibold tracking-tight tabular-nums transition-all truncate ${
                    assigningPreset
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300 animate-pulse'
                      : isCurrent
                        ? 'bg-emerald-500 border-emerald-500 text-white shadow-xs'
                        : 'bg-white/70 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:border-emerald-500/60'
                  }`}
                >
                  {presetStation ? presetStation.frequency : `P${idx + 1}`}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setAssigningPreset((prev) => !prev)}
            aria-pressed={assigningPreset}
            aria-label="Save current station to preset slot"
            title={assigningPreset ? 'Cancel preset save' : 'Save current channel to a preset'}
            className={`min-h-[34px] min-w-[34px] rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
              assigningPreset
                ? 'bg-amber-500 border-amber-500 text-white'
                : 'bg-white/70 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-emerald-500/50'
            }`}
          >
            <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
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
