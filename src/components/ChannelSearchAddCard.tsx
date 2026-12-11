import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Loader2,
  Play,
  Plus,
  Search,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import {
  buildCustomTvStation,
  DEFAULT_TV_SUGGESTIONS,
  fetchTvSuggestions,
  loadRecentTvSearches,
  saveRecentTvSearch,
  searchLiveTvDirectory,
  TvSearchHit,
} from '../services/tvSearchService';
import { Station } from '../types/radio';

interface ChannelSearchAddCardProps {
  existingStations: Station[];
  onAddAndPlay: (station: Station, shouldPlay?: boolean) => void;
}

export function ChannelSearchAddCard({
  existingStations,
  onAddAndPlay,
}: ChannelSearchAddCardProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<TvSearchHit[]>([]);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const [suggestions, setSuggestions] = useState<TvSearchHit[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentTvSearches());
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);

  const wrapperRef = useRef<HTMLDivElement>(null);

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
    const trimmed = query.trim();
    if (!trimmed || /^https?:\/\//i.test(trimmed)) {
      setSuggestions([]);
      setActiveSuggestionIdx(-1);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchTvSuggestions(trimmed, existingStations).then((hits) => {
        if (!cancelled) {
          setSuggestions(hits);
          setActiveSuggestionIdx(-1);
        }
      });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, existingStations]);

  const executeSearch = async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q || loading) return;

    setDropdownOpen(false);
    setActiveSuggestionIdx(-1);
    setLoading(true);
    setNotice(null);
    setSearchedQuery(q);
    setRecentSearches(saveRecentTvSearch(q));

    try {
      const hits = await searchLiveTvDirectory(q);
      setResults(hits);
      if (hits.length === 0) {
        setNotice(
          `No TV channels matched "${q}". Try another channel name or paste an .m3u8 link.`
        );
      }
    } catch {
      setNotice('Could not reach live TV directory right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    await executeSearch(query);
  };

  const handleSelectHit = (hit: TvSearchHit, playNow: boolean) => {
    setDropdownOpen(false);
    const existing = existingStations.find(
      (s) => s.isTvAudio && s.streamUrl === hit.streamUrl
    );
    if (existing) {
      if (playNow) {
        onAddAndPlay(existing, true);
      }
      setNotice(`"${existing.name}" is already in your TV Channels list.`);
      return;
    }

    const station = buildCustomTvStation(hit, existingStations);
    onAddAndPlay(station, playNow);
    setNotice(
      playNow
        ? `Added & playing ${station.name}`
        : `Added ${station.name} to your TV Channels list`
    );
  };

  const emptySuggestions = recentSearches.length > 0 ? recentSearches : DEFAULT_TV_SUGGESTIONS.slice(0, 6);
  const hasTyped = query.trim().length > 0;
  const dropdownCount = hasTyped ? suggestions.length : emptySuggestions.length;

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!dropdownOpen || dropdownCount === 0) {
      if (e.key === 'ArrowDown' && dropdownCount > 0) {
        setDropdownOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => (prev < dropdownCount - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => (prev > 0 ? prev - 1 : dropdownCount - 1));
    } else if (e.key === 'Enter' && activeSuggestionIdx >= 0) {
      e.preventDefault();
      if (hasTyped) {
        const chosenHit = suggestions[activeSuggestionIdx];
        if (chosenHit) {
          handleSelectHit(chosenHit, true);
        }
      } else {
        const chosenTerm = emptySuggestions[activeSuggestionIdx];
        if (chosenTerm) {
          setQuery(chosenTerm);
          void executeSearch(chosenTerm);
        }
      }
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
      setActiveSuggestionIdx(-1);
    }
  };

  return (
    <div className="space-y-3" ref={wrapperRef}>
      {/* Search Card */}
      <div className="rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
            <Tv className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              Search &amp; Add TV Channels
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Search Bangla, news, sports, or international TV channels (audio-only mode)
            </p>
          </div>
        </div>

        <div className="relative">
          <form onSubmit={(e) => void handleSearch(e)} className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onFocus={() => setDropdownOpen(true)}
                onKeyDown={handleInputKeyDown}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                placeholder="Search TV channel name (e.g. Somoy, Al Jazeera, BBC, Cricket)..."
                aria-label="Search live TV channels"
                aria-expanded={dropdownOpen && dropdownCount > 0}
                autoComplete="off"
                className="w-full min-h-[44px] pl-9 pr-9 rounded-xl bg-slate-50 dark:bg-[#050914] border border-slate-200 dark:border-white/10 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSuggestions([]);
                    setActiveSuggestionIdx(-1);
                  }}
                  aria-label="Clear TV search"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || !query.trim()}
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

          {/* Instant TV Channel Suggestions Dropdown */}
          {dropdownOpen && dropdownCount > 0 && (
            <div
              role="listbox"
              aria-label="TV channel suggestions"
              className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/15 shadow-xl overflow-hidden"
            >
              <div className="px-3 py-1.5 border-b border-slate-100 dark:border-white/10 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {hasTyped ? (
                  <>
                    <Sparkles className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                    <span>Matching Live TV Channels</span>
                  </>
                ) : recentSearches.length > 0 ? (
                  <>
                    <Clock className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                    <span>Recent TV Searches</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                    <span>Trending TV Channels</span>
                  </>
                )}
              </div>

              {hasTyped ? (
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100/70 dark:divide-white/5">
                  {suggestions.map((hit, idx) => {
                    const isHighlighted = idx === activeSuggestionIdx;
                    const alreadyAdded = existingStations.some(
                      (s) => s.isTvAudio && s.streamUrl === hit.streamUrl
                    );
                    return (
                      <div
                        key={hit.id}
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectHit(hit, true);
                        }}
                        className={`px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          isHighlighted
                            ? 'bg-emerald-500/15'
                            : 'hover:bg-slate-50 dark:hover:bg-white/5'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          {hit.logoUrl ? (
                            <img
                              src={hit.logoUrl}
                              alt=""
                              className="w-7 h-7 rounded-md object-contain bg-white p-0.5 shrink-0"
                            />
                          ) : (
                            <Tv className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-white truncate">
                              {hit.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {hit.category} · {hit.country}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleSelectHit(hit, false);
                            }}
                            disabled={alreadyAdded}
                            className="min-h-[28px] px-2 rounded-full border border-slate-300 dark:border-white/15 text-[11px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50"
                          >
                            {alreadyAdded ? 'Saved' : '+ Add'}
                          </button>
                          <span className="min-h-[28px] px-2.5 rounded-full bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1">
                            <Play className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                            <span>Play</span>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100/70 dark:divide-white/5">
                  {emptySuggestions.map((term, idx) => {
                    const isHighlighted = idx === activeSuggestionIdx;
                    return (
                      <button
                        key={`${term}-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setQuery(term);
                          void executeSearch(term);
                        }}
                        className={`w-full px-3 py-2.5 text-left flex items-center gap-2.5 text-xs sm:text-sm transition-colors ${
                          isHighlighted
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5'
                        }`}
                      >
                        {recentSearches.includes(term) ? (
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <Tv className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate flex-1">{term}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Quick TV Channel Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
          {DEFAULT_TV_SUGGESTIONS.slice(0, 6).map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => {
                setQuery(chip);
                void executeSearch(chip);
              }}
              className="min-h-[28px] px-2.5 rounded-full bg-slate-100 dark:bg-white/5 hover:bg-emerald-500/15 hover:text-emerald-600 dark:hover:text-emerald-300 border border-slate-200/80 dark:border-white/10 text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 transition-colors"
            >
              {chip}
            </button>
          ))}
        </div>

        {notice && (
          <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">{notice}</p>
        )}
      </div>

      {/* Results Section */}
      {results.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              TV Results for &ldquo;{searchedQuery}&rdquo; ({results.length})
            </h3>
            <button
              type="button"
              onClick={() => {
                setResults([]);
                setSearchedQuery('');
              }}
              className="text-xs font-medium text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              Clear
            </button>
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
            {results.map((hit) => {
              const alreadyAdded = existingStations.some(
                (s) => s.isTvAudio && s.streamUrl === hit.streamUrl
              );
              return (
                <div
                  key={hit.id}
                  className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] px-3 py-2 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {hit.logoUrl ? (
                      <img
                        src={hit.logoUrl}
                        alt=""
                        className="w-9 h-9 rounded-lg object-contain bg-white p-1 shrink-0"
                        loading="lazy"
                      />
                    ) : (
                      <span className="w-9 h-9 rounded-lg bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                        <Tv className="w-4 h-4" aria-hidden="true" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {hit.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {hit.category} · {hit.country}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSelectHit(hit, false)}
                      disabled={alreadyAdded}
                      className="min-h-[36px] px-2.5 rounded-full border border-slate-300 dark:border-white/15 hover:border-emerald-500/60 disabled:opacity-60 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      {alreadyAdded ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                          <span>Saved</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Add</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectHit(hit, true)}
                      className="min-h-[36px] px-3 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                      <span>Play</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
