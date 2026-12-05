import { Star } from 'lucide-react';
import { Station } from '../types/radio';

interface StationRowProps {
  station: Station;
  isActive: boolean;
  isPlaying: boolean;
  isFavorite: boolean;
  onSelect: (station: Station) => void;
  onToggleFavorite: (stationId: string) => void;
}

export function StationRow({
  station,
  isActive,
  isPlaying,
  isFavorite,
  onSelect,
  onToggleFavorite,
}: StationRowProps) {
  return (
    <div
      className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors ${
        isActive
          ? 'bg-blue-50/80 dark:bg-blue-500/10'
          : 'hover:bg-neutral-50 dark:hover:bg-white/[0.03]'
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(station)}
        className="flex items-center justify-between gap-3 min-w-0 flex-1 text-left min-h-[44px] focus-visible:outline-2 focus-visible:outline-blue-500 rounded-lg"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2.5">
            <span
              className={`text-base font-medium tabular-nums shrink-0 ${
                isActive
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-neutral-900 dark:text-white'
              }`}
            >
              {station.frequency} MHz
            </span>
            <span className="text-sm text-neutral-700 dark:text-neutral-300 truncate">
              {station.name}
            </span>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
            {isActive && isPlaying ? 'Playing · ' : ''}
            {station.isTvAudio ? 'BD TV Audio' : station.city}
            {' · '}
            {station.currentShow}
          </p>
        </div>
      </button>

      <button
        type="button"
        onClick={() => onToggleFavorite(station.id)}
        aria-label={
          isFavorite ? `Remove ${station.name} from favourites` : `Save ${station.name} to favourites`
        }
        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full shrink-0 hover:bg-neutral-100 dark:hover:bg-white/5 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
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
    </div>
  );
}
