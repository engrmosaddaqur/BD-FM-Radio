import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { Station } from '../types/radio';
import { StationBadge } from './StationBadge';

interface MiniPlayerBarProps {
  station: Station;
  isPlaying: boolean;
  isBuffering: boolean;
  onStepStation: (direction: -1 | 1) => void;
  onTogglePlay: () => void;
  onOpenPlayer: () => void;
}

export function MiniPlayerBar({
  station,
  isPlaying,
  isBuffering,
  onStepStation,
  onTogglePlay,
  onOpenPlayer,
}: MiniPlayerBarProps) {
  return (
    <div
      className="fixed left-0 right-0 z-35 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:bottom-4 px-3 sm:px-6 pointer-events-none"
      role="region"
      aria-label="Mini radio player"
    >
      <div className="pointer-events-auto max-w-lg lg:max-w-3xl mx-auto rounded-2xl bg-white/95 dark:bg-[#0B1628]/95 backdrop-blur-md border border-emerald-500/35 dark:border-emerald-400/35 shadow-lg px-3 py-2 flex items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={onOpenPlayer}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-xl focus-visible:outline-2 focus-visible:outline-emerald-500"
          aria-label={`Open full player for ${station.name}`}
        >
          <StationBadge station={station} size="md" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                {station.name}
              </p>
              {isBuffering ? (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-bold tracking-wide">
                  SYNC
                </span>
              ) : isPlaying ? (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-bold tracking-wide">
                  LIVE
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {station.isYouTube
                ? `${station.host} · ${station.frequency} MHz · YT Audio`
                : station.isTvAudio
                  ? `${station.city} · ${station.frequency} MHz · TV Audio`
                  : `${station.city} · ${station.frequency} FM`}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onStepStation(-1)}
            aria-label="Previous station"
            className="w-10 h-10 rounded-full border border-emerald-500/70 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 active:scale-95 transition-all flex items-center justify-center"
          >
            <SkipBack className="w-4 h-4 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause radio' : 'Play radio'}
            className="w-11 h-11 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white shadow-sm active:scale-95 transition-all flex items-center justify-center"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onStepStation(1)}
            aria-label="Next station"
            className="w-10 h-10 rounded-full border border-emerald-500/70 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 active:scale-95 transition-all flex items-center justify-center"
          >
            <SkipForward className="w-4 h-4 fill-current" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
