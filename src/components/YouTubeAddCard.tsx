import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  Clock,
  ListPlus,
  Loader2,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
  Youtube,
} from 'lucide-react';
import {
  buildYouTubeStation,
  DEFAULT_YOUTUBE_SUGGESTIONS,
  FetchedYouTubePlaylist,
  fetchYouTubePlaylist,
  fetchYouTubeSuggestions,
  fetchYouTubeVideoMeta,
  isImportablePlaylistId,
  loadRecentYouTubeSearches,
  parseYouTubeInput,
  saveRecentYouTubeSearch,
  searchYouTubeVideos,
  YouTubeSearchHit,
} from '../services/youtubeService';
import { Station, YouTubePlaylist, YouTubeTrack } from '../types/radio';

interface YouTubeAddCardProps {
  existingStations: Station[];
  playlists: YouTubePlaylist[];
  onAddAndPlay: (station: Station) => void;
  onImportPlaylist: (fetched: FetchedYouTubePlaylist, startVideoId?: string) => void;
  onAddTrackToPlaylist: (playlistId: string, track: YouTubeTrack) => void;
  onCreatePlaylistWithTrack: (name: string, track: YouTubeTrack) => void;
}

export function YouTubeAddCard({
  existingStations,
  playlists,
  onAddAndPlay,
  onImportPlaylist,
  onAddTrackToPlaylist,
  onCreatePlaylistWithTrack,
}: YouTubeAddCardProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [results, setResults] = useState<YouTubeSearchHit[]>([]);
  const [lastQuery, setLastQuery] = useState('');
  const [pickingTrackFor, setPickingTrackFor] = useState<YouTubeSearchHit | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadRecentYouTubeSearches()
  );
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);

  const wrapperRef = useRef<HTMLDivElement>(null);

  const hitToTrack = (hit: YouTubeSearchHit): YouTubeTrack => ({
    id: `yt-trk-${hit.videoId}-${Date.now().toString(36).slice(-4)}`,
    videoId: hit.videoId,
    title: hit.title,
    channel: hit.channel,
    durationLabel: hit.durationLabel,
    thumbnailUrl: hit.thumbnailUrl,
  });

  useEffect(() => {
    const onOutsideClick = (ev: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(ev.target as Node)) {
        setDropdownOpen(false);
        setActiveSuggestionIdx(-1);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  useEffect(() => {
    const trimmed = input.trim();
    if (!trimmed) {
      setSuggestions([]);
      setActiveSuggestionIdx(-1);
      return;
    }
    const parsed = parseYouTubeInput(trimmed);
    if (parsed.kind !== 'search') {
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchYouTubeSuggestions(trimmed).then((items) => {
        if (!cancelled) {
          setSuggestions(items);
          setActiveSuggestionIdx(-1);
        }
      });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [input]);

  const executeQuery = async (rawValue: string) => {
    const raw = rawValue.trim();
    if (!raw || loading) return;

    setDropdownOpen(false);
    setActiveSuggestionIdx(-1);
    setNotice(null);
    setPickingTrackFor(null);
    setNewPlaylistName('');
    setLoading(true);
    const parsed = parseYouTubeInput(raw);

    try {
      if (parsed.kind === 'video') {
        if (parsed.playlistId && isImportablePlaylistId(parsed.playlistId)) {
          const fetched = await fetchYouTubePlaylist(parsed.playlistId);
          if (fetched && fetched.tracks.length > 0) {
            onImportPlaylist(fetched, parsed.videoId);
            setInput('');
            setResults([]);
            setNotice(`Imported "${fetched.title}" (${fetched.tracks.length} tracks) & tuned in.`);
            return;
          }
        }

        const existing = existingStations.find(
          (s) => s.isYouTube && s.youtubeVideoId === parsed.videoId
        );
        if (existing) {
          onAddAndPlay(existing);
          setInput('');
          setResults([]);
          setNotice(`Tuned into ${existing.name}`);
          return;
        }

        const meta = await fetchYouTubeVideoMeta(parsed.videoId);
        const station = buildYouTubeStation(
          {
            name: meta?.title || `YouTube (${parsed.videoId})`,
            channel: meta?.channel || 'YouTube Radio',
            videoId: parsed.videoId,
            playlistId: parsed.playlistId,
            artworkUrl: meta?.thumbnailUrl,
          },
          existingStations
        );
        onAddAndPlay(station);
        setInput('');
        setResults([]);
        setNotice(`Added & playing: ${station.name}`);
        return;
      }

      if (parsed.kind === 'playlist') {
        const fetched = await fetchYouTubePlaylist(parsed.playlistId);
        if (fetched && fetched.tracks.length > 0) {
          onImportPlaylist(fetched);
          setInput('');
          setResults([]);
          setNotice(
            `Imported "${fetched.title}" (${fetched.tracks.length} tracks) & playing track 1.`
          );
          return;
        }

        const existing = existingStations.find(
          (s) => s.isYouTube && s.youtubePlaylistId === parsed.playlistId
        );
        if (existing) {
          onAddAndPlay(existing);
          setInput('');
          setResults([]);
          return;
        }
        const station = buildYouTubeStation(
          {
            name: 'YouTube Playlist Mix',
            channel: 'Playlist Radio',
            playlistId: parsed.playlistId,
          },
          existingStations
        );
        onAddAndPlay(station);
        setInput('');
        setResults([]);
        setNotice('Added & playing YouTube playlist in audio mode.');
        return;
      }

      setRecentSearches(saveRecentYouTubeSearch(parsed.query));
      setLastQuery(parsed.query);
      const hits = await searchYouTubeVideos(parsed.query);
      setResults(hits);
      if (hits.length === 0) {
        setNotice('No direct search results returned — you can still tune this topic below.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await executeQuery(input);
  };

  const displayedSuggestions = input.trim()
    ? suggestions
    : recentSearches.length > 0
      ? recentSearches
      : DEFAULT_YOUTUBE_SUGGESTIONS.slice(0, 6);

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!dropdownOpen || displayedSuggestions.length === 0) {
      if (e.key === 'ArrowDown' && displayedSuggestions.length > 0) {
        setDropdownOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) =>
        prev < displayedSuggestions.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) =>
        prev > 0 ? prev - 1 : displayedSuggestions.length - 1
      );
    } else if (e.key === 'Enter' && activeSuggestionIdx >= 0) {
      e.preventDefault();
      const chosen = displayedSuggestions[activeSuggestionIdx];
      if (chosen) {
        setInput(chosen);
        void executeQuery(chosen);
      }
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
      setActiveSuggestionIdx(-1);
    }
  };

  const handlePickSuggestion = (text: string) => {
    setInput(text);
    void executeQuery(text);
  };

  const handlePlayHit = (hit: YouTubeSearchHit) => {
    const existing = existingStations.find(
      (s) => s.isYouTube && s.youtubeVideoId === hit.videoId
    );
    if (existing) {
      onAddAndPlay(existing);
      setNotice(`Playing ${existing.name}`);
      return;
    }
    const station = buildYouTubeStation(
      {
        name: hit.title,
        channel: hit.channel,
        videoId: hit.videoId,
        artworkUrl: hit.thumbnailUrl,
      },
      existingStations
    );
    onAddAndPlay(station);
    setNotice(`Playing: ${station.name}`);
  };

  const handleCreatePlaylistInline = (e: FormEvent, hit: YouTubeSearchHit) => {
    e.preventDefault();
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    onCreatePlaylistWithTrack(trimmed, hitToTrack(hit));
    setNotice(`Created "${trimmed}" and added "${hit.title}"`);
    setNewPlaylistName('');
    setPickingTrackFor(null);
  };

  const handleTuneTopicMix = () => {
    const q = (lastQuery || input).trim();
    if (!q) return;
    const station = buildYouTubeStation(
      {
        name: `${q} Mix (YT)`,
        channel: 'YouTube Auto-Mix',
        searchQuery: q,
      },
      existingStations
    );
    onAddAndPlay(station);
    setInput('');
    setResults([]);
  };

  return (
    <div className="space-y-3" ref={wrapperRef}>
      {/* Search Card */}
      <div className="rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
            <Youtube className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              Search YouTube Audio
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Search songs or channels to listen in background and save into playlists
            </p>
          </div>
        </div>

        <div className="relative">
          <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={input}
                onFocus={() => setDropdownOpen(true)}
                onKeyDown={handleInputKeyDown}
                onChange={(e) => {
                  setInput(e.target.value);
                  setDropdownOpen(true);
                }}
                placeholder="Search YouTube songs, artists, or paste video/playlist URL..."
                aria-label="Search YouTube or paste link"
                aria-expanded={dropdownOpen && displayedSuggestions.length > 0}
                autoComplete="off"
                className="w-full min-h-[44px] pl-9 pr-9 rounded-xl bg-slate-50 dark:bg-[#050914] border border-slate-200 dark:border-white/10 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
              />
              {input && (
                <button
                  type="button"
                  onClick={() => {
                    setInput('');
                    setSuggestions([]);
                    setActiveSuggestionIdx(-1);
                  }}
                  aria-label="Clear search"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="w-4 h-4" aria-hidden="true" />
              )}
              <span>Search</span>
            </button>
          </form>

          {/* Live Suggestions & Recent Search Dropdown */}
          {dropdownOpen && displayedSuggestions.length > 0 && (
            <div
              role="listbox"
              aria-label="YouTube search suggestions"
              className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/15 shadow-xl overflow-hidden"
            >
              <div className="px-3 py-1.5 border-b border-slate-100 dark:border-white/10 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {input.trim() ? (
                  <>
                    <Sparkles className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                    <span>Suggestions</span>
                  </>
                ) : recentSearches.length > 0 ? (
                  <>
                    <Clock className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                    <span>Recent Searches</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                    <span>Popular Audio Picks</span>
                  </>
                )}
              </div>
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100/70 dark:divide-white/5">
                {displayedSuggestions.map((item, idx) => {
                  const isHighlighted = idx === activeSuggestionIdx;
                  return (
                    <button
                      key={`${item}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handlePickSuggestion(item);
                      }}
                      className={`w-full px-3 py-2.5 text-left flex items-center gap-2.5 text-xs sm:text-sm transition-colors ${
                        isHighlighted
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5'
                      }`}
                    >
                      {!input.trim() && recentSearches.includes(item) ? (
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate flex-1">{item}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Quick Topic Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
          {DEFAULT_YOUTUBE_SUGGESTIONS.slice(0, 5).map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => handlePickSuggestion(chip)}
              className="min-h-[28px] px-2.5 rounded-full bg-slate-100 dark:bg-white/5 hover:bg-emerald-500/15 hover:text-emerald-600 dark:hover:text-emerald-300 border border-slate-200/80 dark:border-white/10 text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 transition-colors"
            >
              {chip}
            </button>
          ))}
        </div>

        {notice && (
          <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">{notice}</p>
        )}

        {lastQuery && results.length === 0 && !loading && (
          <button
            type="button"
            onClick={handleTuneTopicMix}
            className="w-full min-h-[40px] px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-emerald-500/20 transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span>Listen to &ldquo;{lastQuery}&rdquo; as YouTube Mix</span>
          </button>
        )}
      </div>

      {/* Results Section */}
      {results.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Results{lastQuery ? ` for “${lastQuery}”` : ''} ({results.length})
            </h3>
            <button
              type="button"
              onClick={() => {
                setResults([]);
                setLastQuery('');
                setPickingTrackFor(null);
              }}
              className="text-xs font-medium text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              Clear
            </button>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
            {results.map((hit) => {
              const isPicking = pickingTrackFor?.videoId === hit.videoId;
              return (
                <div
                  key={hit.videoId}
                  className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] px-2.5 py-2 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <img
                      src={hit.thumbnailUrl}
                      alt=""
                      className="w-12 h-9 rounded-lg object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                      loading="lazy"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {hit.title}
                      </p>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {hit.isLive && (
                          <span className="px-1.5 py-0.2 rounded bg-red-600 text-white text-[9px] font-bold">
                            LIVE
                          </span>
                        )}
                        <span className="truncate">
                          {hit.channel}
                          {hit.durationLabel && !hit.isLive ? ` · ${hit.durationLabel}` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPickingTrackFor((prev) =>
                            prev?.videoId === hit.videoId ? null : hit
                          );
                          setNewPlaylistName('');
                        }}
                        aria-label={`Add ${hit.title} to playlist`}
                        className={`min-h-[36px] px-2.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1 transition-colors ${
                          isPicking
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-300 dark:border-white/15 hover:border-emerald-500/60 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Playlist</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePlayHit(hit)}
                        aria-label={`Listen to ${hit.title}`}
                        className="min-h-[36px] px-3 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        <span>Listen</span>
                      </button>
                    </div>
                  </div>

                  {isPicking && (
                    <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-2">
                      {playlists.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            Save to:
                          </span>
                          {playlists.map((pl) => (
                            <button
                              key={pl.id}
                              type="button"
                              onClick={() => {
                                onAddTrackToPlaylist(pl.id, hitToTrack(hit));
                                setPickingTrackFor(null);
                                setNotice(`Added "${hit.title}" to ${pl.name}`);
                              }}
                              className="min-h-[30px] px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-medium"
                            >
                              + {pl.name}
                            </button>
                          ))}
                        </div>
                      )}

                      <form
                        onSubmit={(e) => handleCreatePlaylistInline(e, hit)}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={newPlaylistName}
                          onChange={(e) => setNewPlaylistName(e.target.value)}
                          placeholder="Or create new playlist name..."
                          aria-label="New playlist name"
                          maxLength={50}
                          className="flex-1 min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#050914] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                        />
                        <button
                          type="submit"
                          disabled={!newPlaylistName.trim()}
                          className="min-h-[36px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Create &amp; Add</span>
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
