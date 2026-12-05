import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MoreVertical, RefreshCw, Search, Star } from 'lucide-react';
import { fmEngine } from './audio/fmEngine';
import { FMDialTuner } from './components/FMDialTuner';
import { RecordingsView } from './components/RecordingsView';
import { SleepTimerModal } from './components/SleepTimerModal';
import { StationRow } from './components/StationRow';
import { STATIONS } from './data/stations';
import { deleteRecording, getAllRecordings } from './storage/recordingsDb';
import { AudioSourceMode, EqPreset, RecordingItem, Station } from './types/radio';

const FAVORITES_KEY = 'deshwave_favorites_v2';
const THEME_KEY = 'deshwave_theme_v1';

const DEFAULT_FAVORITES = [
  'radio-foorti-880',
  'tv-jamuna-882',
  'tv-channeli-886',
  'tv-tsports-888',
  'tv-dbc-904',
  'tv-gtv-906',
];

type SimpleTab = 'favorites' | 'stations' | 'recordings';
type ChannelFilter = 'All' | 'FM Radio' | 'BD TV Audio';

interface RadioBrowserStation {
  stationuuid: string;
  name: string;
  url_resolved: string;
  countrycode: string;
  state: string;
  tags: string;
  language: string;
  bitrate: number;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const [stations, setStations] = useState<Station[]>(STATIONS);
  const [activeStation, setActiveStation] = useState<Station>(STATIONS[0]);
  const [dialFreq, setDialFreq] = useState<number>(STATIONS[0].freqValue);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isStaticOnly, setIsStaticOnly] = useState(false);
  const [audioPreference, setAudioPreference] = useState<AudioSourceMode>('auto');
  const [eqPreset, setEqPreset] = useState<EqPreset>('flat');
  const [volume, setVolume] = useState(80);
  const [isMuted, setIsMuted] = useState(false);

  const [activeTab, setActiveTab] = useState<SimpleTab>('stations');
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [favorites, setFavorites] = useState<string[]>(() => {
    const validIds = new Set(STATIONS.map((s) => s.id));
    try {
      const saved = localStorage.getItem(FAVORITES_KEY);
      if (saved) {
        const parsed = (JSON.parse(saved) as string[]).filter((id) => validIds.has(id));
        if (parsed.length > 0) return parsed;
      }
      return DEFAULT_FAVORITES;
    } catch {
      return DEFAULT_FAVORITES;
    }
  });

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [sleepMinutesLeft, setSleepMinutesLeft] = useState<number | null>(null);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryNotice, setDirectoryNotice] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [recDurationSec, setRecDurationSec] = useState(0);
  const [recNotice, setRecNotice] = useState<string | null>(null);

  const activeStationRef = useRef(activeStation);
  activeStationRef.current = activeStation;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  useEffect(() => {
    void getAllRecordings().then((items) => setRecordings(items));
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      // Ignore storage errors
    }
  }, [favorites]);

  useEffect(() => {
    const unsubAudio = fmEngine.subscribe((status) => {
      setIsPlaying(status.isPlaying);
      setIsBuffering(status.isBuffering);
      setIsStaticOnly(status.isStaticOnly);
      setAudioError(status.errorMessage);
    });
    const unsubRec = fmEngine.subscribeRecording((rec) => {
      setIsRecording(rec.isRecording);
      setRecDurationSec(rec.durationSec);
      if (rec.error) {
        setRecNotice(rec.error);
      }
    });
    return () => {
      unsubAudio();
      unsubRec();
    };
  }, []);

  useEffect(() => {
    if (sleepMinutesLeft === null) return;
    const id = window.setInterval(() => {
      setSleepMinutesLeft((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          fmEngine.pause();
          return null;
        }
        return prev - 1;
      });
    }, 60_000);
    return () => window.clearInterval(id);
  }, [sleepMinutesLeft]);

  const handleSelectStation = useCallback(
    (station: Station, shouldAutoPlay = true) => {
      fmEngine.playTuningStatic(95);
      setActiveStation(station);
      setDialFreq(station.freqValue);
      setIsStaticOnly(false);
      if (shouldAutoPlay || isPlayingRef.current) {
        void fmEngine.playStation(station);
      }
    },
    []
  );

  const handleTogglePlay = useCallback(() => {
    if (isPlayingRef.current) {
      fmEngine.pause();
    } else {
      void fmEngine.playStation(activeStationRef.current);
    }
  }, []);

  const handleStepStation = useCallback(
    (direction: -1 | 1) => {
      const sorted = [...stations].sort((a, b) => a.freqValue - b.freqValue);
      const idx = sorted.findIndex((s) => s.id === activeStationRef.current.id);
      const nextIndex = (idx + direction + sorted.length) % sorted.length;
      handleSelectStation(sorted[nextIndex], true);
    },
    [stations, handleSelectStation]
  );

  useEffect(() => {
    fmEngine.registerMediaSessionHandlers({
      onPlay: () => void fmEngine.playStation(activeStationRef.current),
      onPause: () => fmEngine.pause(),
      onPrev: () => handleStepStation(-1),
      onNext: () => handleStepStation(1),
    });
  }, [handleStepStation]);

  const handleDialChange = (newFreq: number) => {
    fmEngine.playTuningStatic(65);
    setDialFreq(newFreq);
    let matched: Station | undefined;
    let bestDiff = 0.14;
    for (const s of stations) {
      const diff = Math.abs(s.freqValue - newFreq);
      if (diff <= bestDiff) {
        bestDiff = diff;
        matched = s;
      }
    }
    if (matched) {
      if (matched.id !== activeStation.id || isStaticOnly) {
        setActiveStation(matched);
        if (isPlaying) {
          void fmEngine.playStation(matched);
        } else {
          setIsStaticOnly(false);
        }
      }
    } else {
      fmEngine.setInterStationStatic(true);
    }
  };

  const handleEqChange = (preset: EqPreset) => {
    setEqPreset(preset);
    fmEngine.setEqPreset(preset);
  };

  const handleToggleRecord = async () => {
    setRecNotice(null);
    if (isRecording) {
      const savedItem = await fmEngine.stopRecording();
      if (savedItem) {
        setRecordings((prev) => [savedItem, ...prev]);
        setRecNotice(
          `Saved ${formatTimer(savedItem.durationSec)} clip from ${savedItem.stationName}.`
        );
      }
      return;
    }

    if (!isPlaying) {
      void fmEngine.playStation(activeStation);
    }
    void fmEngine.startRecording(activeStation);
  };

  const handleDeleteRecording = async (id: string) => {
    await deleteRecording(id);
    setRecordings((prev) => prev.filter((r) => r.id !== id));
  };

  const handleVolumeChange = (val: number) => {
    const clamped = Math.min(100, Math.max(0, val));
    setVolume(clamped);
    if (clamped > 0 && isMuted) {
      setIsMuted(false);
      fmEngine.setMuted(false);
    }
    fmEngine.setVolume(clamped / 100);
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    fmEngine.setMuted(nextMuted);
  };

  const handleToggleFavorite = (stationId: string) => {
    setFavorites((prev) =>
      prev.includes(stationId) ? prev.filter((id) => id !== stationId) : [...prev, stationId]
    );
  };

  const handleChangeAudioMode = (mode: AudioSourceMode) => {
    setAudioPreference(mode);
    fmEngine.setSourcePreference(mode);
  };

  const handleFetchLiveDirectory = async () => {
    setDirectoryLoading(true);
    setDirectoryNotice(null);
    try {
      const resp = await fetch(
        'https://de1.api.radio-browser.info/json/stations/bycountrycodeexact/BD?limit=12&hidebroken=true&order=votes&reverse=true'
      );
      if (!resp.ok) {
        throw new Error('Directory unavailable');
      }
      const rows = (await resp.json()) as RadioBrowserStation[];
      const validStreams = rows.filter(
        (r) =>
          r.url_resolved &&
          (r.url_resolved.startsWith('https://') || r.url_resolved.startsWith('http://')) &&
          r.name.trim().length > 0
      );

      if (validStreams.length === 0) {
        setDirectoryNotice('No extra Bangladesh radio streams returned right now.');
        return;
      }

      const mapped: Station[] = validStreams.slice(0, 6).map((item, idx) => {
        const freq = (88.7 + idx * 1.6).toFixed(1);
        return {
          id: `rb-bd-${item.stationuuid}`,
          name: item.name.trim().slice(0, 34),
          frequency: freq,
          freqValue: parseFloat(freq),
          city: item.state?.trim() || 'Bangladesh',
          region: 'BD FM Radio',
          genre: item.tags?.toLowerCase().includes('news') ? 'News & Talk' : 'Urban Hits',
          language: item.language || 'Bangla',
          currentShow: 'Live Bangladesh Radio',
          host: 'Public Directory',
          bitrate: item.bitrate ? `${item.bitrate} kbps` : 'Live Stream',
          artworkUrl: STATIONS[idx % STATIONS.length].artworkUrl,
          streamUrl: item.url_resolved,
          synthProfile: 'dhaka-lofi',
          description: item.tags || 'Live internet radio broadcast from Bangladesh.',
          isCommunityFeed: true,
        };
      });

      setStations((prev) => {
        const existingIds = new Set(prev.map((s) => s.id));
        const additions = mapped.filter((m) => !existingIds.has(m.id));
        return [...prev, ...additions];
      });
      setDirectoryNotice(`Added ${mapped.length} live BD radio streams.`);
    } catch {
      setDirectoryNotice('Built-in Bangladesh radio and TV channels are ready.');
    } finally {
      setDirectoryLoading(false);
    }
  };

  const filteredStations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stations.filter((s) => {
      const matchesFilter =
        channelFilter === 'All'
          ? true
          : channelFilter === 'BD TV Audio'
            ? Boolean(s.isTvAudio)
            : !s.isTvAudio;

      const matchesQuery =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        s.currentShow.toLowerCase().includes(q) ||
        s.frequency.includes(q);

      return matchesFilter && matchesQuery;
    });
  }, [stations, channelFilter, searchQuery]);

  const favoriteStations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stations.filter((s) => {
      if (!favorites.includes(s.id)) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        s.frequency.includes(q)
      );
    });
  }, [stations, favorites, searchQuery]);

  const isActiveStationFav = favorites.includes(activeStation.id);

  const heroStatusText = isRecording
    ? `Recording · ${formatTimer(recDurationSec)}`
    : isBuffering
      ? 'Connecting...'
      : isPlaying
        ? 'Now playing'
        : 'Radio paused';

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F4F6] text-neutral-900 dark:bg-black dark:text-white">
      <main className="flex-1 w-full max-w-lg lg:max-w-5xl mx-auto px-4 sm:px-6 pt-safe pb-24 lg:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
          {/* Left / Top: Minimalist Hero + Scan/Options + Tuner Card */}
          <section className="lg:col-span-6 space-y-4">
            {/* Centered Hero Readout matching reference screenshot */}
            <header className="pt-5 pb-2 text-center space-y-1">
              <h1 className="text-2xl sm:text-3xl font-normal tracking-tight text-neutral-900 dark:text-white">
                {heroStatusText}
              </h1>
              <p className="text-2xl sm:text-3xl font-normal tracking-tight tabular-nums text-neutral-900 dark:text-white">
                {dialFreq.toFixed(1)} MHz
              </p>
              <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 truncate px-4">
                {isStaticOnly
                  ? 'Between Stations'
                  : sleepMinutesLeft !== null
                    ? `${activeStation.name} · Sleep ${sleepMinutesLeft}m`
                    : activeStation.name}
              </p>
            </header>

            {/* Right-aligned Scan + Options (⋮) row */}
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                SATHIL Radio
              </span>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepStation(1)}
                  className="min-h-[44px] px-3 rounded-full text-sm font-medium text-neutral-800 dark:text-white hover:bg-neutral-200/70 dark:hover:bg-white/10 active:scale-95 transition-all"
                >
                  Scan
                </button>
                <button
                  type="button"
                  onClick={() => setIsOptionsOpen(true)}
                  aria-label="Radio options"
                  className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-neutral-800 dark:text-white hover:bg-neutral-200/70 dark:hover:bg-white/10 active:scale-95 transition-all"
                >
                  <MoreVertical className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Rounded Tuner Card */}
            <FMDialTuner
              dialFreq={dialFreq}
              stations={stations}
              activeStation={activeStation}
              isPlaying={isPlaying}
              isBuffering={isBuffering}
              isStaticOnly={isStaticOnly}
              isFavorite={isActiveStationFav}
              isRecording={isRecording}
              recDurationLabel={formatTimer(recDurationSec)}
              volume={volume}
              isMuted={isMuted}
              onDialChange={handleDialChange}
              onSelectStation={(st) => handleSelectStation(st, true)}
              onStepStation={handleStepStation}
              onTogglePlay={handleTogglePlay}
              onToggleRecord={() => void handleToggleRecord()}
              onToggleFavorite={() => handleToggleFavorite(activeStation.id)}
              onVolumeChange={handleVolumeChange}
              onToggleMute={handleToggleMute}
            />

            {/* Quiet inline toast for saved clip or stream issue */}
            {recNotice && !isRecording && (
              <div className="rounded-2xl bg-white dark:bg-[#17171A] border border-neutral-200 dark:border-white/5 px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="text-xs text-neutral-700 dark:text-neutral-300 truncate">
                  {recNotice}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('recordings')}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                >
                  Open
                </button>
              </div>
            )}

            {audioError && (
              <div className="rounded-2xl bg-white dark:bg-[#17171A] border border-amber-500/40 px-4 py-2.5 flex items-center justify-between gap-3">
                <p className="text-xs text-neutral-700 dark:text-neutral-200">{audioError}</p>
                <button
                  type="button"
                  onClick={() => handleStepStation(1)}
                  className="min-h-[36px] px-3 rounded-full bg-blue-600 text-white text-xs font-semibold shrink-0"
                >
                  Next
                </button>
              </div>
            )}
          </section>

          {/* Right / Bottom: Clean List Card (Favourites / Stations / Recordings) */}
          <section className="lg:col-span-6 space-y-3">
            {/* Desktop Tab Switcher (mobile uses the bottom bar matching the screenshot) */}
            <div className="hidden lg:flex items-center justify-between border-b border-neutral-200 dark:border-white/10 px-1">
              <div className="flex items-center gap-6">
                {(
                  [
                    { id: 'favorites', label: `Favourites (${favoriteStations.length})` },
                    { id: 'stations', label: `Stations (${stations.length})` },
                    { id: 'recordings', label: `Recordings (${recordings.length})` },
                  ] as const
                ).map((tab) => {
                  const isCurrent = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`py-3 text-sm font-medium border-b-2 transition-colors ${
                        isCurrent
                          ? 'border-neutral-900 dark:border-white text-neutral-900 dark:text-white'
                          : 'border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact Filter + Search Row for Stations / Favourites */}
            {activeTab !== 'recordings' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {(['All', 'FM Radio', 'BD TV Audio'] as const).map((filter) => (
                      <button
                        key={filter}
                        type="button"
                        onClick={() => setChannelFilter(filter)}
                        className={`min-h-[36px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          channelFilter === filter
                            ? 'bg-neutral-900 text-white dark:bg-white dark:text-black'
                            : 'bg-white dark:bg-[#17171A] text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-white/5'
                        }`}
                      >
                        {filter}
                      </button>
                    ))}
                  </div>

                  {activeTab === 'stations' && (
                    <button
                      type="button"
                      onClick={() => void handleFetchLiveDirectory()}
                      disabled={directoryLoading}
                      aria-label="Fetch extra live Bangladesh radio streams"
                      className="min-h-[36px] px-3 rounded-full bg-white dark:bg-[#17171A] border border-neutral-200 dark:border-white/5 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${directoryLoading ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>More</span>
                    </button>
                  )}
                </div>

                <div className="relative">
                  <Search
                    className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search Bangladesh FM, TV channel, or MHz..."
                    aria-label="Search Bangladesh stations"
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white dark:bg-[#17171A] border border-neutral-200 dark:border-white/5 text-sm text-neutral-900 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                  />
                </div>

                {directoryNotice && (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 px-2">
                    {directoryNotice}
                  </p>
                )}
              </div>
            )}

            {/* List Card */}
            {activeTab === 'stations' && (
              <div className="rounded-3xl bg-white dark:bg-[#17171A] border border-neutral-200 dark:border-white/5 divide-y divide-neutral-200 dark:divide-white/10 overflow-hidden lg:max-h-[520px] lg:overflow-y-auto">
                {filteredStations.length === 0 ? (
                  <div className="p-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
                    No matching channels found.
                  </div>
                ) : (
                  filteredStations.map((station) => (
                    <StationRow
                      key={station.id}
                      station={station}
                      isActive={station.id === activeStation.id && !isStaticOnly}
                      isPlaying={isPlaying}
                      isFavorite={favorites.includes(station.id)}
                      onSelect={(st) => handleSelectStation(st, true)}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))
                )}
              </div>
            )}

            {activeTab === 'favorites' && (
              <div className="rounded-3xl bg-white dark:bg-[#17171A] border border-neutral-200 dark:border-white/5 divide-y divide-neutral-200 dark:divide-white/10 overflow-hidden lg:max-h-[520px] lg:overflow-y-auto">
                {favoriteStations.length === 0 ? (
                  <div className="p-8 text-center space-y-2.5">
                    <Star
                      className="w-6 h-6 text-neutral-400 dark:text-neutral-500 mx-auto"
                      aria-hidden="true"
                    />
                    <p className="text-sm text-neutral-600 dark:text-neutral-300">
                      No favourite channels yet
                    </p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Tap the star icon next to any radio or TV channel to save it here.
                    </p>
                  </div>
                ) : (
                  favoriteStations.map((station) => (
                    <StationRow
                      key={station.id}
                      station={station}
                      isActive={station.id === activeStation.id && !isStaticOnly}
                      isPlaying={isPlaying}
                      isFavorite
                      onSelect={(st) => handleSelectStation(st, true)}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))
                )}
              </div>
            )}

            {activeTab === 'recordings' && (
              <RecordingsView
                recordings={recordings}
                onDelete={(id) => void handleDeleteRecording(id)}
                onGoToTuner={() => setActiveTab('stations')}
              />
            )}
          </section>
        </div>
      </main>

      {/* Mobile Bottom Tab Bar matching screenshot (Favourites | Stations | Recordings) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 pb-safe bg-[#F3F4F6]/95 dark:bg-black/95 backdrop-blur-md border-t border-neutral-200 dark:border-white/10"
        aria-label="Radio sections"
      >
        <div className="max-w-lg mx-auto h-full grid grid-cols-3">
          {(
            [
              { id: 'favorites', label: 'Favourites' },
              { id: 'stations', label: 'Stations' },
              { id: 'recordings', label: 'Recordings' },
            ] as const
          ).map((tab) => {
            const isCurrent = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className="flex flex-col items-center justify-center min-h-[44px] transition-colors"
              >
                <span
                  className={`text-sm pb-1 border-b-2 transition-colors ${
                    isCurrent
                      ? 'font-medium text-neutral-900 dark:text-white border-neutral-900 dark:border-white'
                      : 'font-normal text-neutral-500 dark:text-neutral-400 border-transparent'
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Radio Options Sheet (Sleep Timer, EQ, Signal Source, Appearance) */}
      <SleepTimerModal
        isOpen={isOptionsOpen}
        onClose={() => setIsOptionsOpen(false)}
        sleepMinutesLeft={sleepMinutesLeft}
        onSetSleepTimer={(mins) => setSleepMinutesLeft(mins)}
        audioMode={audioPreference}
        onChangeAudioMode={handleChangeAudioMode}
        eqPreset={eqPreset}
        onChangeEqPreset={handleEqChange}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
      />
    </div>
  );
}
