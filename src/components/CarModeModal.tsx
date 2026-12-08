import { Car, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react';
import { Station } from '../types/radio';
import { SpectrumVisualizer } from './SpectrumVisualizer';
import { StationBadge } from './StationBadge';

interface CarModeModalProps {
  isOpen: boolean;
  onClose: () => void;
  station: Station;
  isPlaying: boolean;
  isBuffering: boolean;
  liveTitle: string | null;
  isMuted: boolean;
  onTogglePlay: () => void;
  onStepStation: (direction: -1 | 1) => void;
  onToggleMute: () => void;
}

export function CarModeModal({
  isOpen,
  onClose,
  station,
  isPlaying,
  isBuffering,
  liveTitle,
  isMuted,
  onTogglePlay,
  onStepStation,
  onToggleMute,
}: CarModeModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#050914] text-white flex flex-col justify-between p-5 sm:p-8 pt-safe pb-safe"
      role="dialog"
      aria-modal="true"
      aria-label="Car and Pocket Mode Player"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-xs font-semibold">
          <Car className="w-4 h-4" aria-hidden="true" />
          <span>Car &amp; Pocket Mode</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute radio' : 'Mute radio'}
            className="min-h-[48px] min-w-[48px] rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center transition-colors"
          >
            {isMuted ? (
              <VolumeX className="w-5 h-5 text-red-400" aria-hidden="true" />
            ) : (
              <Volume2 className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Car Mode"
            className="min-h-[48px] px-4 rounded-full bg-white/10 hover:bg-white/15 text-sm font-semibold flex items-center gap-1.5 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
            <span>Exit</span>
          </button>
        </div>
      </div>

      {/* Center Giant Readout */}
      <div className="flex flex-col items-center text-center space-y-5 my-auto py-6">
        <StationBadge station={station} size="lg" />

        <div className="space-y-2 max-w-md w-full px-2">
          <div className="flex items-center justify-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold tracking-wider ${
                isBuffering
                  ? 'bg-amber-500 text-white'
                  : isPlaying
                    ? 'bg-red-600 text-white'
                    : 'bg-white/15 text-slate-300'
              }`}
            >
              {isPlaying && !isBuffering && (
                <span className="w-2 h-2 rounded-full bg-white" aria-hidden="true" />
              )}
              <span>{isBuffering ? 'CONNECTING' : isPlaying ? 'LIVE ON AIR' : 'PAUSED'}</span>
            </span>
          </div>

          <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white leading-tight truncate">
            {station.name}
          </h2>

          <p className="font-mono text-xl sm:text-2xl font-bold text-emerald-400 tabular-nums">
            {station.frequency}{' '}
            {station.isYouTube ? 'MHz · YT Audio' : station.isTvAudio ? 'MHz · TV Audio' : 'FM'}
          </p>

          <p className="text-sm text-slate-300 truncate">
            {liveTitle || station.currentShow || station.city}
          </p>
        </div>

        <div className="w-full max-w-xs">
          <SpectrumVisualizer isPlaying={isPlaying} isBuffering={isBuffering} variant="mirror" />
        </div>
      </div>

      {/* Bottom Oversized Driving Controls */}
      <div className="flex items-center justify-center gap-6 sm:gap-10 pb-4">
        <button
          type="button"
          onClick={() => onStepStation(-1)}
          aria-label="Previous station"
          className="w-20 h-20 rounded-full border-2 border-emerald-400/80 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 active:scale-95 transition-all flex items-center justify-center"
        >
          <SkipBack className="w-8 h-8 fill-current" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause radio' : 'Play radio'}
          className="w-24 h-24 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white shadow-[0_0_36px_rgba(16,185,129,0.5)] active:scale-95 transition-all flex items-center justify-center"
        >
          {isPlaying ? (
            <Pause className="w-10 h-10 fill-current" aria-hidden="true" />
          ) : (
            <Play className="w-10 h-10 fill-current ml-1" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onStepStation(1)}
          aria-label="Next station"
          className="w-20 h-20 rounded-full border-2 border-emerald-400/80 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 active:scale-95 transition-all flex items-center justify-center"
        >
          <SkipForward className="w-8 h-8 fill-current" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
