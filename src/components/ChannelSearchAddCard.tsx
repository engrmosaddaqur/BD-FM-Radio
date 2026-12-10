import { FormEvent, useState } from 'react';
import { Check, Loader2, Play, Plus, Search, Tv } from 'lucide-react';
import {
  buildCustomTvStation,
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

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q || loading) return;

    setLoading(true);
    setNotice(null);
    setSearchedQuery(q);
    try {
      const hits = await searchLiveTvDirectory(q);
      setResults(hits);
      if (hits.length === 0) {
        setNotice(`No TV channels matched "${q}". Try another channel name or paste an .m3u8 link.`);
      }
    } catch {
      setNotice('Could not reach live TV directory right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectHit = (hit: TvSearchHit, playNow: boolean) => {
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

  return (
    <div className="space-y-3">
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

        <form onSubmit={(e) => void handleSearch(e)} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search TV channel name (e.g. Somoy, Al Jazeera, BBC, Cricket)..."
              aria-label="Search live TV channels"
              className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-[#050914] border border-slate-200 dark:border-white/10 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
            />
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
