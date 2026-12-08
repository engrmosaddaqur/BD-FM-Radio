import { FormEvent, useState } from 'react';
import { ListPlus, Loader2, Play, Plus, Search, Youtube } from 'lucide-react';
import {
  buildYouTubeStation,
  FetchedYouTubePlaylist,
  fetchYouTubePlaylist,
  fetchYouTubeVideoMeta,
  isImportablePlaylistId,
  parseYouTubeInput,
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
}

export function YouTubeAddCard({
  existingStations,
  playlists,
  onAddAndPlay,
  onImportPlaylist,
  onAddTrackToPlaylist,
}: YouTubeAddCardProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [results, setResults] = useState<YouTubeSearchHit[]>([]);
  const [lastQuery, setLastQuery] = useState('');
  const [pickingTrackFor, setPickingTrackFor] = useState<YouTubeSearchHit | null>(null);

  const hitToTrack = (hit: YouTubeSearchHit): YouTubeTrack => ({
    id: `yt-trk-${hit.videoId}-${Date.now().toString(36).slice(-4)}`,
    videoId: hit.videoId,
    title: hit.title,
    channel: hit.channel,
    durationLabel: hit.durationLabel,
    thumbnailUrl: hit.thumbnailUrl,
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const raw = input.trim();
    if (!raw || loading) return;

    setNotice(null);
    setPickingTrackFor(null);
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
        setNotice(`Added & tuned: ${station.name}`);
        return;
      }

      if (parsed.kind === 'playlist') {
        const fetched = await fetchYouTubePlaylist(parsed.playlistId);
        if (fetched && fetched.tracks.length > 0) {
          onImportPlaylist(fetched);
          setInput('');
          setResults([]);
          setNotice(`Imported "${fetched.title}" (${fetched.tracks.length} tracks) & playing track 1.`);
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
        setNotice('Added & tuned YouTube playlist in FM audio mode.');
        return;
      }

      setLastQuery(parsed.query);
      const hits = await searchYouTubeVideos(parsed.query);
      setResults(hits);
      if (hits.length === 0) {
        setNotice('No direct search results returned — you can still tune this topic as an auto-mix below.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePlayHit = (hit: YouTubeSearchHit) => {
    const existing = existingStations.find(
      (s) => s.isYouTube && s.youtubeVideoId === hit.videoId
    );
    if (existing) {
      onAddAndPlay(existing);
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
    setNotice(`Added to YouTube Radio: ${station.name}`);
  };

  const handleQuickAddPlaylist = (hit: YouTubeSearchHit) => {
    if (playlists.length === 1) {
      onAddTrackToPlaylist(playlists[0].id, hitToTrack(hit));
      setNotice(`Added "${hit.title}" to ${playlists[0].name}`);
      return;
    }
    setPickingTrackFor((prev) => (prev?.videoId === hit.videoId ? null : hit));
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
    <div className="rounded-2xl overflow-hidden bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 p-3.5 sm:p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
            <Youtube className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              Add YouTube Link, Playlist, or Search
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Paste a video/playlist link to import tracks or search audio streams
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Paste YouTube video/playlist URL or search Bangla songs..."
            aria-label="YouTube link or search query"
            className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-[#050914] border border-slate-200 dark:border-white/10 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="min-h-[44px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="w-4 h-4" aria-hidden="true" />
          )}
          <span>Tune</span>
        </button>
      </form>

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
          <span>Tune &ldquo;{lastQuery}&rdquo; as YouTube Mix Radio</span>
        </button>
      )}

      {results.length > 0 && (
        <div className="space-y-2 pt-1 max-h-72 overflow-y-auto pr-0.5">
          {results.map((hit) => (
            <div
              key={hit.videoId}
              className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] px-2.5 py-2 space-y-2"
            >
              <div className="flex items-center justify-between gap-2.5">
                <img
                  src={hit.thumbnailUrl}
                  alt=""
                  className="w-11 h-8 rounded-lg object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                  loading="lazy"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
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
                  {playlists.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleQuickAddPlaylist(hit)}
                      aria-label={`Add ${hit.title} to playlist`}
                      title="Add to playlist"
                      className="min-h-[34px] px-2.5 rounded-full border border-slate-300 dark:border-white/15 hover:border-emerald-500/60 text-slate-700 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>List</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handlePlayHit(hit)}
                    aria-label={`Play and save ${hit.title}`}
                    className="min-h-[34px] px-3 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                    <span>Play</span>
                  </button>
                </div>
              </div>

              {pickingTrackFor?.videoId === hit.videoId && playlists.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/70 dark:border-white/10">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Add to:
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
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium"
                    >
                      {pl.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
