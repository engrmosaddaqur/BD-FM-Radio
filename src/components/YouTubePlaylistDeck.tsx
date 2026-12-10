import { FormEvent, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ListMusic,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { Station, YouTubePlaylist } from '../types/radio';

interface YouTubePlaylistDeckProps {
  playlists: YouTubePlaylist[];
  activePlaylistId: string | null;
  activeStation: Station;
  isPlaying: boolean;
  onCreatePlaylist: (name: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onPlayPlaylistTrack: (playlist: YouTubePlaylist, trackIndex: number) => void;
  onTogglePlay: () => void;
  onToggleShuffle: (playlistId: string) => void;
  onCycleRepeat: (playlistId: string) => void;
  onRemoveTrack: (playlistId: string, trackIndex: number) => void;
  onMoveTrack: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onAddCurrentStationToPlaylist?: (playlistId: string) => void;
}

export function YouTubePlaylistDeck({
  playlists,
  activePlaylistId,
  activeStation,
  isPlaying,
  onCreatePlaylist,
  onDeletePlaylist,
  onPlayPlaylistTrack,
  onTogglePlay,
  onToggleShuffle,
  onCycleRepeat,
  onRemoveTrack,
  onMoveTrack,
  onAddCurrentStationToPlaylist,
}: YouTubePlaylistDeckProps) {
  const [expandedId, setExpandedId] = useState<string | null>(
    () => activePlaylistId || playlists[0]?.id || null
  );
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed);
    setNewName('');
    setShowCreateForm(false);
  };

  const canQuickAddCurrent = Boolean(
    activeStation.isYouTube && activeStation.youtubeVideoId && onAddCurrentStationToPlaylist
  );

  return (
    <div className="rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 p-3.5 sm:p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
            <ListMusic className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              YouTube Audio Playlists
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Continuous background playback · {playlists.length}{' '}
              {playlists.length === 1 ? 'playlist' : 'playlists'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateForm((prev) => !prev)}
          className="min-h-[38px] px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>New Playlist</span>
        </button>
      </div>

      {showCreateForm && (
        <form onSubmit={handleCreate} className="flex items-center gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Playlist name (e.g. Late Night Bangla)"
            aria-label="New playlist name"
            maxLength={50}
            className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#050914] border border-slate-200 dark:border-white/10 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="min-h-[40px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white text-xs font-semibold shrink-0 transition-colors"
          >
            Create
          </button>
        </form>
      )}

      {playlists.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
          Create a playlist above or paste any YouTube playlist link to import tracks.
        </p>
      ) : (
        <div className="space-y-2.5">
          {playlists.map((pl) => {
            const isPlActive = activePlaylistId === pl.id;
            const isExpanded = expandedId === pl.id;
            const repeatMode = pl.repeat ?? 'all';
            const shuffleOn = Boolean(pl.shuffle);

            return (
              <div
                key={pl.id}
                className={`rounded-xl border transition-colors ${
                  isPlActive
                    ? 'border-emerald-500/60 bg-emerald-50/60 dark:bg-[#0D2322]/70'
                    : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]'
                }`}
              >
                <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : pl.id)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left min-h-[36px]"
                  >
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {pl.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                        {pl.tracks.length > 0 ? ` · Repeat ${repeatMode}` : ''}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleShuffle(pl.id)}
                      aria-label={shuffleOn ? `Disable shuffle for ${pl.name}` : `Shuffle ${pl.name}`}
                      aria-pressed={shuffleOn}
                      title={shuffleOn ? 'Shuffle On' : 'Shuffle Off'}
                      className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center transition-colors ${
                        shuffleOn
                          ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400 hover:text-slate-700 dark:hover:text-white'
                      }`}
                    >
                      <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onCycleRepeat(pl.id)}
                      aria-label={`Repeat mode ${repeatMode}`}
                      title={`Repeat: ${repeatMode}`}
                      className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center transition-colors ${
                        repeatMode !== 'off'
                          ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400 hover:text-slate-700 dark:hover:text-white'
                      }`}
                    >
                      {repeatMode === 'one' ? (
                        <Repeat1 className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (pl.tracks.length === 0) return;
                        if (isPlActive && isPlaying) {
                          onTogglePlay();
                        } else {
                          setExpandedId(pl.id);
                          onPlayPlaylistTrack(pl, 0);
                        }
                      }}
                      disabled={pl.tracks.length === 0}
                      aria-label={isPlActive && isPlaying ? `Pause ${pl.name}` : `Play ${pl.name}`}
                      className="min-h-[34px] px-2.5 rounded-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                    >
                      {isPlActive && isPlaying ? (
                        <>
                          <Pause className="w-3 h-3 fill-current" aria-hidden="true" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                          <span>Play</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeletePlaylist(pl.id)}
                      aria-label={`Delete playlist ${pl.name}`}
                      className="min-h-[34px] min-w-[32px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-3 pb-3 pt-1 border-t border-slate-200/70 dark:border-white/10 space-y-2">
                    {canQuickAddCurrent && (
                      <button
                        type="button"
                        onClick={() => onAddCurrentStationToPlaylist?.(pl.id)}
                        className="w-full min-h-[34px] px-3 rounded-lg border border-dashed border-emerald-500/50 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-500/10 flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Add &ldquo;{activeStation.name}&rdquo;</span>
                      </button>
                    )}

                    {pl.tracks.length === 0 ? (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 py-2 text-center">
                        Empty playlist. Search YouTube above and click &ldquo;+ List&rdquo; to add tracks.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                        {pl.tracks.map((track, idx) => {
                          const trackStationId = `yt-pl-${pl.id}-t-${track.videoId}-${idx}`;
                          const isCurrentTrack = activeStation.id === trackStationId;

                          return (
                            <div
                              key={`${track.id}-${idx}`}
                              className={`rounded-lg px-2 py-1.5 flex items-center justify-between gap-2 border ${
                                isCurrentTrack
                                  ? 'border-emerald-500/60 bg-emerald-500/10'
                                  : 'border-transparent hover:bg-black/5 dark:hover:bg-white/5'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => onPlayPlaylistTrack(pl, idx)}
                                className="flex items-center gap-2 min-w-0 flex-1 text-left"
                              >
                                <span className="w-5 text-[11px] font-mono text-slate-400 text-center shrink-0 tabular-nums">
                                  {isCurrentTrack && isPlaying ? '▶' : idx + 1}
                                </span>
                                <img
                                  src={track.thumbnailUrl}
                                  alt=""
                                  className="w-9 h-6 rounded object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                                  loading="lazy"
                                />
                                <div className="min-w-0 flex-1">
                                  <p
                                    className={`text-xs font-medium truncate ${
                                      isCurrentTrack
                                        ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                                        : 'text-slate-800 dark:text-slate-100'
                                    }`}
                                  >
                                    {track.title}
                                  </p>
                                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                    {track.channel}
                                    {track.durationLabel ? ` · ${track.durationLabel}` : ''}
                                  </p>
                                </div>
                              </button>

                              <div className="flex items-center gap-0.5 shrink-0">
                                {idx > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => onMoveTrack(pl.id, idx, idx - 1)}
                                    aria-label={`Move ${track.title} up`}
                                    className="min-h-[28px] min-w-[26px] rounded flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white"
                                  >
                                    <ArrowUp className="w-3 h-3" aria-hidden="true" />
                                  </button>
                                )}
                                {idx < pl.tracks.length - 1 && (
                                  <button
                                    type="button"
                                    onClick={() => onMoveTrack(pl.id, idx, idx + 1)}
                                    aria-label={`Move ${track.title} down`}
                                    className="min-h-[28px] min-w-[26px] rounded flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white"
                                  >
                                    <ArrowDown className="w-3 h-3" aria-hidden="true" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onRemoveTrack(pl.id, idx)}
                                  aria-label={`Remove ${track.title} from ${pl.name}`}
                                  className="min-h-[28px] min-w-[26px] rounded flex items-center justify-center text-slate-400 hover:text-rose-500"
                                >
                                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
