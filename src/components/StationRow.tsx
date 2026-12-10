import { Heart, ListPlus, Pause, Play, Trash2 } from 'lucide-react';
import { Station } from '../types/radio';
import { StationBadge } from './StationBadge';

interface StationRowProps {
  station: Station;
  isActive: boolean;
  isPlaying: boolean;
  isFavorite: boolean;
  onSelect: (station: Station) => void;
  onToggleFavorite: (stationId: string) => void;
  onDelete?: (stationId: string) => void;
  onAddToPlaylist?: (station: Station) => void;
}

export function StationRow({
  station,
  isActive,
  isPlaying,
  isFavorite,
  onSelect,
  onToggleFavorite,
  onDelete,
  onAddToPlaylist,
}: StationRowProps) {
  const isCurrentlyPlaying = isActive && isPlaying;

  return (
    <div
      className={`rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
        isActive
          ? 'bg-emerald-50/90 dark:bg-[#0D2322] border-emerald-500/60'
          : 'bg-white dark:bg-[#0B1222] border-slate-200 dark:border-white/10 hover:border-emerald-500/40'
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(station)}
        className="flex items-center gap-3 min-w-0 flex-1 text-left min-h-[44px] focus-visible:outline-2 focus-visible:outline-emerald-500 rounded-xl"
      >
        <StationBadge station={station} size="md" />

        <div className="w-px h-8 bg-slate-200 dark:bg-white/10 shrink-0" />

        <div className="min-w-0 flex-1">
          <p className="text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-white truncate">
            {station.name}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate mt-0.5">
            {station.isYouTube
              ? `${station.host} · ${station.frequency} MHz · YT Audio`
              : station.isTvAudio
                ? `${station.city} · ${station.frequency} MHz`
                : `${station.city} · ${station.frequency} FM`}
          </p>
        </div>
      </button>

      <div className="flex items-center gap-1.5 shrink-0">
        {!station.isCommunityFeed && (
          <span
            className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide ${
              station.isYouTube
                ? 'bg-rose-600 text-white'
                : isCurrentlyPlaying
                  ? 'bg-red-600 text-white'
                  : 'bg-red-600/90 text-white'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-white" aria-hidden="true" />
            <span>{station.isYouTube ? 'YT' : 'LIVE'}</span>
          </span>
        )}

        {onAddToPlaylist && station.isYouTube && station.youtubeVideoId && (
          <button
            type="button"
            onClick={() => onAddToPlaylist(station)}
            aria-label={`Add ${station.name} to playlist`}
            title="Add to active playlist"
            className="min-h-[44px] min-w-[38px] flex items-center justify-center rounded-full text-slate-400 hover:text-emerald-500 transition-colors"
          >
            <ListPlus className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        {onDelete && (station.isCustomYouTube || station.isCustomTv) && (
          <button
            type="button"
            onClick={() => onDelete(station.id)}
            aria-label={`Remove ${station.name}`}
            className="min-h-[44px] min-w-[38px] flex items-center justify-center rounded-full text-slate-400 hover:text-rose-500 transition-colors"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={() => onToggleFavorite(station.id)}
          aria-label={
            isFavorite ? `Remove ${station.name} from favorites` : `Save ${station.name} to favorites`
          }
          className="min-h-[44px] min-w-[40px] flex items-center justify-center rounded-full text-slate-400 hover:text-rose-500 transition-colors"
        >
          <Heart
            className={`w-4 h-4 ${isFavorite ? 'text-rose-500 fill-rose-500' : ''}`}
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          onClick={() => onSelect(station)}
          aria-label={isCurrentlyPlaying ? `Pause ${station.name}` : `Play ${station.name}`}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-emerald-500"
        >
          <span
            className={`w-9 h-9 rounded-full border-2 flex items-center justify-center transition-colors ${
              isCurrentlyPlaying
                ? 'bg-emerald-500 border-emerald-500 text-white'
                : 'border-emerald-500 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15'
            }`}
          >
            {isCurrentlyPlaying ? (
              <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
            )}
          </span>
        </button>
      </div>
    </div>
  );
}
