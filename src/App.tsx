import { KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Clock,
  Compass,
  Headphones,
  Heart,
  Home,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Tv,
  X,
  Youtube,
} from 'lucide-react';
import { fmEngine } from './audio/fmEngine';
import { CarModeModal } from './components/CarModeModal';
import { ChannelSearchAddCard } from './components/ChannelSearchAddCard';
import { FMDialTuner } from './components/FMDialTuner';
import { MiniPlayerBar } from './components/MiniPlayerBar';
import { RecordingsView } from './components/RecordingsView';
import { SleepTimerModal } from './components/SleepTimerModal';
import { SpectrumVisualizer } from './components/SpectrumVisualizer';
import { StationRow } from './components/StationRow';
import { YouTubeAddCard } from './components/YouTubeAddCard';
import { YouTubePlaylistDeck } from './components/YouTubePlaylistDeck';
import { STATIONS } from './data/stations';
import { fetchRemoteChannelUpdates, loadCachedStations } from './services/channelSync';
import { loadCustomTvStations, saveCustomTvStations } from './services/tvSearchService';
import {
  FetchedYouTubePlaylist,
  loadCustomYouTubeStations,
  loadYouTubePlaylists,
  playlistTrackToStation,
  saveCustomYouTubeStations,
  saveYouTubePlaylists,
  stationToYouTubeTrack,
} from './services/youtubeService';
import { deleteRecording, getAllRecordings } from './storage/recordingsDb';
import {
  AudioSourceMode,
  EqPreset,
  RecordingItem,
  Station,
  YouTubePlaylist,
  YouTubeTrack,
} from './types/radio';

const FAVORITES_KEY = 'deshwave_favorites_v2';
const THEME_KEY = 'deshwave_theme_v1';
const PRESETS_KEY = 'deshwave_presets_v1';
const RECENT_KEY = 'deshwave_recent_v1';
const ALARM_KEY = 'deshwave_alarm_v1';
const LAST_STATION_KEY = 'deshwave_last_station_v1';
const EXPLORE_RECENT_KEY = 'deshwave_explore_recent_v1';

const EXPLORE_QUICK_CHIPS = ['News', 'Sports', 'Dhaka', 'Music', 'Folk', 'Quran', 'YouTube'];

const DEFAULT_FAVORITES = [
  'radio-foorti-880',
  'tv-somoy-910',
  'tv-ntv-902',
  'tv-tsports-888',
  'tv-boishakhi-912',
  'tv-btv-948',
];

const DEFAULT_PRESETS: (string | null)[] = [
  'radio-foorti-880',
  'radio-today-896',
  'betar-dhaka-900',
  'tv-somoy-910',
  'tv-ntv-902',
  'tv-tsports-888',
];

type MainTab = 'home' | 'explore' | 'favorites';
type BroadcastMode = 'fm' | 'tv' | 'youtube';
type FavoritesSubTab = 'channels' | 'recordings';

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

function shortenTvLabel(name: string): string {
  return name
    .replace(/\s+Audio$/i, '')
    .replace(/\s+BD$/i, '')
    .replace(/^BTV\s+National/i, 'BTV')
    .replace(/^NTV\s+Bangladesh/i, 'NTV')
    .replace(/^Ekushey\s+TV\s+\(ETV\)/i, 'Ekushey TV')
    .trim();
}

function getStationBroadcastMode(station: Station): BroadcastMode {
  if (station.isTvAudio) return 'tv';
  if (station.isYouTube) return 'youtube';
  return 'fm';
}

function buildInitialStations(): Station[] {
  return [
    ...loadCachedStations(STATIONS),
    ...loadCustomTvStations(),
    ...loadCustomYouTubeStations(),
  ];
}

function getInitialActiveStation(allStations: Station[]): Station {
  try {
    const savedId = localStorage.getItem(LAST_STATION_KEY);
    if (savedId) {
      const found = allStations.find((s) => s.id === savedId);
      if (found) return found;
    }
  } catch {
    // Ignore storage errors
  }
  return allStations[0];
}

function loadExploreRecents(): string[] {
  try {
    const raw = localStorage.getItem(EXPLORE_RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [stations, setStations] = useState<Station[]>(() => buildInitialStations());
  const [activeStation, setActiveStation] = useState<Station>(() =>
    getInitialActiveStation(buildInitialStations())
  );
  const [dialFreq, setDialFreq] = useState<number>(
    () => getInitialActiveStation(buildInitialStations()).freqValue
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isStaticOnly, setIsStaticOnly] = useState(false);
  const [liveTitle, setLiveTitle] = useState<string | null>(null);
  const [audioPreference, setAudioPreference] = useState<AudioSourceMode>('auto');
  const [eqPreset, setEqPreset] = useState<EqPreset>('flat');
  const [volume, setVolume] = useState(95);
  const [isMuted, setIsMuted] = useState(false);
  const [loudnessBoost, setLoudnessBoost] = useState<boolean>(() => fmEngine.getLoudnessBoost());
  const [autoSkipOffline, setAutoSkipOffline] = useState<boolean>(() =>
    fmEngine.getAutoSkipOffline()
  );

  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [broadcastMode, setBroadcastMode] = useState<BroadcastMode>(() =>
    getStationBroadcastMode(getInitialActiveStation(buildInitialStations()))
  );
  const [favoritesSubTab, setFavoritesSubTab] = useState<FavoritesSubTab>('channels');
  const [searchQuery, setSearchQuery] = useState('');
  const [exploreDropdownOpen, setExploreDropdownOpen] = useState(false);
  const [exploreActiveIdx, setExploreActiveIdx] = useState(-1);
  const [exploreRecents, setExploreRecents] = useState<string[]>(() => loadExploreRecents());

  const [favorites, setFavorites] = useState<string[]>(() => {
    const validIds = new Set(buildInitialStations().map((s) => s.id));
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

  const [presets, setPresets] = useState<(string | null)[]>(() => {
    const validIds = new Set(buildInitialStations().map((s) => s.id));
    try {
      const saved = localStorage.getItem(PRESETS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as (string | null)[];
        if (Array.isArray(parsed) && parsed.length === 6) {
          return parsed.map((id, idx) =>
            id && validIds.has(id) ? id : DEFAULT_PRESETS[idx]
          );
        }
      }
    } catch {
      // Ignore
    }
    return DEFAULT_PRESETS;
  });

  const [recentlyPlayed, setRecentlyPlayed] = useState<string[]>(() => {
    const validIds = new Set(buildInitialStations().map((s) => s.id));
    try {
      const saved = localStorage.getItem(RECENT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as string[];
        if (Array.isArray(parsed)) {
          return parsed.filter((id) => validIds.has(id)).slice(0, 6);
        }
      }
    } catch {
      // Ignore
    }
    return [];
  });

  const [alarmEnabled, setAlarmEnabled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(ALARM_KEY);
      if (raw) return Boolean((JSON.parse(raw) as { enabled?: boolean }).enabled);
    } catch {
      // Ignore
    }
    return false;
  });

  const [alarmTime, setAlarmTime] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(ALARM_KEY);
      if (raw) {
        const t = (JSON.parse(raw) as { time?: string }).time;
        if (t && /^\d{2}:\d{2}$/.test(t)) return t;
      }
    } catch {
      // Ignore
    }
    return '07:00';
  });

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isCarModeOpen, setIsCarModeOpen] = useState(false);
  const [sleepMinutesLeft, setSleepMinutesLeft] = useState<number | null>(null);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryNotice, setDirectoryNotice] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [recDurationSec, setRecDurationSec] = useState(0);
  const [recNotice, setRecNotice] = useState<string | null>(null);

  const [playlists, setPlaylists] = useState<YouTubePlaylist[]>(() => loadYouTubePlaylists());
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [activePlaylistIndex, setActivePlaylistIndex] = useState<number>(0);
  const [playlistNotice, setPlaylistNotice] = useState<string | null>(null);

  const activeStationRef = useRef(activeStation);
  activeStationRef.current = activeStation;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const stationsRef = useRef(stations);
  stationsRef.current = stations;
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  const activePlaylistIdRef = useRef(activePlaylistId);
  activePlaylistIdRef.current = activePlaylistId;
  const activePlaylistIndexRef = useRef(activePlaylistIndex);
  activePlaylistIndexRef.current = activePlaylistIndex;
  const shuffleOrderRef = useRef<{ playlistId: string; order: number[] } | null>(null);
  const lastAlarmFiredMinuteRef = useRef<string>('');
  const pendingStationSwitchRef = useRef<{ id: string; until: number } | null>(null);
  const exploreWrapperRef = useRef<HTMLDivElement>(null);

  const pushRecent = useCallback((stationId: string) => {
    setRecentlyPlayed((prev) => [stationId, ...prev.filter((id) => id !== stationId)].slice(0, 6));
  }, []);

  const saveExploreRecent = useCallback((term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setExploreRecents((prev) => {
      const next = [
        trimmed,
        ...prev.filter((q) => q.toLowerCase() !== trimmed.toLowerCase()),
      ].slice(0, 6);
      try {
        localStorage.setItem(EXPLORE_RECENT_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    void getAllRecordings().then((items) => setRecordings(items));
    void fetchRemoteChannelUpdates(STATIONS).then((res) => {
      if (res.updated && res.stations.length > 0) {
        setStations((prev) => {
          const remoteIds = new Set(res.stations.map((s) => s.id));
          const customItems = prev.filter(
            (s) => (s.isCustomYouTube || s.isCustomTv) && !remoteIds.has(s.id)
          );
          return [...res.stations, ...customItems];
        });
      }
    });
  }, []);

  useEffect(() => {
    const sorted = [...stations].sort(
      (a, b) => a.freqValue - b.freqValue || a.name.localeCompare(b.name)
    );
    fmEngine.syncStationQueue(sorted);
  }, [stations]);

  useEffect(() => {
    saveYouTubePlaylists(playlists);
  }, [playlists]);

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
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
    } catch {
      // Ignore storage errors
    }
  }, [presets]);

  useEffect(() => {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recentlyPlayed));
    } catch {
      // Ignore storage errors
    }
  }, [recentlyPlayed]);

  useEffect(() => {
    try {
      localStorage.setItem(ALARM_KEY, JSON.stringify({ enabled: alarmEnabled, time: alarmTime }));
    } catch {
      // Ignore storage errors
    }
  }, [alarmEnabled, alarmTime]);

  useEffect(() => {
    if (activeStation?.id && !activeStation.id.startsWith('yt-pl-')) {
      try {
        localStorage.setItem(LAST_STATION_KEY, activeStation.id);
      } catch {
        // Ignore storage errors
      }
    }
  }, [activeStation.id]);

  useEffect(() => {
    const onOutside = (ev: MouseEvent) => {
      if (exploreWrapperRef.current && !exploreWrapperRef.current.contains(ev.target as Node)) {
        setExploreDropdownOpen(false);
        setExploreActiveIdx(-1);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    const unsubAudio = fmEngine.subscribe((status) => {
      isPlayingRef.current = status.isPlaying;
      setIsPlaying(status.isPlaying);
      setIsBuffering(status.isBuffering);
      setIsStaticOnly(status.isStaticOnly);
      setLiveTitle(status.liveTitle);
      setAudioError(status.errorMessage);
    });
    const unsubNative = fmEngine.subscribeNativeSync((nativeState) => {
      const pending = pendingStationSwitchRef.current;
      if (pending && Date.now() < pending.until && nativeState.stationId !== pending.id) {
        return;
      }
      if (pending && nativeState.stationId === pending.id) {
        pendingStationSwitchRef.current = null;
      }
      if (nativeState.stationId) {
        if (nativeState.stationId.startsWith('yt-pl-')) {
          for (const pl of playlistsRef.current) {
            const idx = pl.tracks.findIndex(
              (t, i) => playlistTrackToStation(t, pl, i).id === nativeState.stationId
            );
            if (idx !== -1) {
              const matched = playlistTrackToStation(pl.tracks[idx], pl, idx);
              activePlaylistIdRef.current = pl.id;
              activePlaylistIndexRef.current = idx;
              setActivePlaylistId(pl.id);
              setActivePlaylistIndex(idx);
              if (matched.id !== activeStationRef.current.id) {
                activeStationRef.current = matched;
                setActiveStation(matched);
                setDialFreq(matched.freqValue);
                setBroadcastMode('youtube');
                setIsStaticOnly(false);
              }
              break;
            }
          }
        } else {
          const matched = stationsRef.current.find((s) => s.id === nativeState.stationId);
          if (matched && matched.id !== activeStationRef.current.id) {
            activePlaylistIdRef.current = null;
            setActivePlaylistId(null);
            activeStationRef.current = matched;
            setActiveStation(matched);
            setDialFreq(matched.freqValue);
            setBroadcastMode(getStationBroadcastMode(matched));
            setIsStaticOnly(false);
            pushRecent(matched.id);
          }
        }
      }
      isPlayingRef.current = nativeState.isPlaying;
      setIsPlaying(nativeState.isPlaying);
      setIsBuffering(nativeState.isBuffering);
      setLiveTitle(nativeState.liveTitle);
      if (nativeState.errorMessage !== null) {
        setAudioError(nativeState.errorMessage);
      }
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
      unsubNative();
      unsubRec();
    };
  }, [pushRecent]);

  useEffect(() => {
    if (sleepMinutesLeft === null) return;
    const id = window.setInterval(() => {
      setSleepMinutesLeft((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          fmEngine.pause(true);
          return null;
        }
        return prev - 1;
      });
    }, 60_000);
    return () => window.clearInterval(id);
  }, [sleepMinutesLeft]);

  useEffect(() => {
    if (!alarmEnabled) return;
    const checkAlarm = () => {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const hhmm = `${hh}:${mm}`;
      const stamp = `${now.toISOString().slice(0, 10)} ${hhmm}`;
      if (hhmm === alarmTime && lastAlarmFiredMinuteRef.current !== stamp) {
        lastAlarmFiredMinuteRef.current = stamp;
        if (!isPlayingRef.current) {
          void fmEngine.playStation(activeStationRef.current);
        }
      }
    };
    checkAlarm();
    const id = window.setInterval(checkAlarm, 15_000);
    return () => window.clearInterval(id);
  }, [alarmEnabled, alarmTime]);

  const getPlaylistOrder = useCallback((pl: YouTubePlaylist, pinnedIndex?: number): number[] => {
    const n = pl.tracks.length;
    if (n === 0) return [];
    if (!pl.shuffle) {
      return Array.from({ length: n }, (_, i) => i);
    }
    const existing = shuffleOrderRef.current;
    if (
      existing &&
      existing.playlistId === pl.id &&
      existing.order.length === n &&
      existing.order.every((v) => v >= 0 && v < n)
    ) {
      return existing.order;
    }
    const indices = Array.from({ length: n }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    if (typeof pinnedIndex === 'number' && pinnedIndex >= 0 && pinnedIndex < n) {
      const pos = indices.indexOf(pinnedIndex);
      if (pos > 0) {
        [indices[0], indices[pos]] = [indices[pos], indices[0]];
      }
    }
    shuffleOrderRef.current = { playlistId: pl.id, order: indices };
    return indices;
  }, []);

  const handlePlayPlaylistTrack = useCallback(
    (pl: YouTubePlaylist, trackIndex: number) => {
      if (!pl.tracks[trackIndex]) return;
      const order = getPlaylistOrder(pl, trackIndex);
      const station = playlistTrackToStation(pl.tracks[trackIndex], pl, trackIndex);
      const nativeStations = order.map((idx) => playlistTrackToStation(pl.tracks[idx], pl, idx));
      fmEngine.syncYouTubePlaylistToNative(nativeStations, pl.repeat ?? 'all');

      activePlaylistIdRef.current = pl.id;
      activePlaylistIndexRef.current = trackIndex;
      setActivePlaylistId(pl.id);
      setActivePlaylistIndex(trackIndex);

      activeStationRef.current = station;
      setActiveStation(station);
      setDialFreq(station.freqValue);
      setBroadcastMode('youtube');
      setIsStaticOnly(false);

      pendingStationSwitchRef.current = { id: station.id, until: Date.now() + 2500 };
      isPlayingRef.current = true;
      void fmEngine.playStation(station);
    },
    [getPlaylistOrder]
  );

  const handleSelectStation = useCallback(
    (station: Station, shouldAutoPlay = true) => {
      activePlaylistIdRef.current = null;
      setActivePlaylistId(null);
      fmEngine.playTuningStatic(95);
      activeStationRef.current = station;
      setActiveStation(station);
      setDialFreq(station.freqValue);
      setBroadcastMode(getStationBroadcastMode(station));
      setIsStaticOnly(false);
      pushRecent(station.id);
      if (shouldAutoPlay || isPlayingRef.current) {
        pendingStationSwitchRef.current = { id: station.id, until: Date.now() + 2500 };
        isPlayingRef.current = true;
        void fmEngine.playStation(station);
      }
    },
    [pushRecent]
  );

  const handleToggleStation = useCallback(
    (station: Station) => {
      if (station.id === activeStationRef.current.id && !isStaticOnly) {
        if (isPlayingRef.current) {
          fmEngine.pause();
        } else {
          void fmEngine.resumeOrPlay(station);
        }
      } else {
        handleSelectStation(station, true);
      }
    },
    [handleSelectStation, isStaticOnly]
  );

  const handleTogglePlay = useCallback(() => {
    if (isPlayingRef.current) {
      fmEngine.pause();
    } else {
      void fmEngine.resumeOrPlay(activeStationRef.current);
    }
  }, []);

  const handleStepStation = useCallback(
    (direction: -1 | 1) => {
      const current = activeStationRef.current;
      const plId = activePlaylistIdRef.current;
      if (plId && current.playlistTrackLabel) {
        const pl = playlistsRef.current.find((p) => p.id === plId);
        if (pl && pl.tracks.length > 0) {
          const order = getPlaylistOrder(pl, activePlaylistIndexRef.current);
          const pos = order.indexOf(activePlaylistIndexRef.current);
          const safePos = pos === -1 ? 0 : pos;
          const nextOrderPos = (safePos + direction + order.length) % order.length;
          handlePlayPlaylistTrack(pl, order[nextOrderPos]);
          return;
        }
      }

      const targetMode = getStationBroadcastMode(current);
      const modeList = stations.filter((s) => getStationBroadcastMode(s) === targetMode);
      const pool = modeList.length > 0 ? modeList : stations;

      const sorted = [...pool].sort(
        (a, b) => a.freqValue - b.freqValue || a.name.localeCompare(b.name)
      );
      const idx = sorted.findIndex((s) => s.id === current.id);
      const nextIndex =
        idx === -1
          ? direction === 1
            ? 0
            : sorted.length - 1
          : (idx + direction + sorted.length) % sorted.length;
      handleSelectStation(sorted[nextIndex], true);
    },
    [stations, handleSelectStation, getPlaylistOrder, handlePlayPlaylistTrack]
  );

  const handleTrackEnded = useCallback(() => {
    const current = activeStationRef.current;
    const plId = activePlaylistIdRef.current;
    if (plId && current.playlistTrackLabel) {
      const pl = playlistsRef.current.find((p) => p.id === plId);
      if (pl && pl.tracks.length > 0) {
        const rep = pl.repeat ?? 'all';
        if (rep === 'one') {
          handlePlayPlaylistTrack(pl, activePlaylistIndexRef.current);
          return;
        }
        const order = getPlaylistOrder(pl, activePlaylistIndexRef.current);
        const pos = order.indexOf(activePlaylistIndexRef.current);
        const safePos = pos === -1 ? 0 : pos;
        if (rep === 'off' && safePos >= order.length - 1) {
          fmEngine.pause();
          return;
        }
        const nextPos = (safePos + 1) % order.length;
        handlePlayPlaylistTrack(pl, order[nextPos]);
        return;
      }
    }
    handleStepStation(1);
  }, [getPlaylistOrder, handlePlayPlaylistTrack, handleStepStation]);

  useEffect(() => {
    fmEngine.registerMediaSessionHandlers({
      onPlay: () => void fmEngine.resumeOrPlay(activeStationRef.current),
      onPause: () => fmEngine.pause(),
      onPrev: () => handleStepStation(-1),
      onNext: () => handleStepStation(1),
      onTrackEnded: handleTrackEnded,
    });
  }, [handleStepStation, handleTrackEnded]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'MediaTrackNext' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepStation(1);
      } else if (e.key === 'MediaTrackPrevious' || e.key === 'ArrowLeft') {
        e.preventDefault();
        handleStepStation(-1);
      } else if (e.key === 'MediaPlayPause') {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStepStation, handleTogglePlay]);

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

  const handleToggleLoudnessBoost = () => {
    setLoudnessBoost((prev) => {
      const next = !prev;
      fmEngine.setLoudnessBoost(next);
      return next;
    });
  };

  const handleToggleAutoSkipOffline = () => {
    setAutoSkipOffline((prev) => {
      const next = !prev;
      fmEngine.setAutoSkipOffline(next);
      return next;
    });
  };

  const handleAssignPreset = useCallback((slotIdx: number, stationId: string) => {
    setPresets((prev) => {
      const next = [...prev];
      next[slotIdx] = stationId;
      return next;
    });
  }, []);

  const handleSyncRemoteChannels = async (): Promise<string> => {
    const res = await fetchRemoteChannelUpdates(STATIONS);
    if (res.updated) {
      setStations((prev) => {
        const remoteIds = new Set(res.stations.map((s) => s.id));
        const customItems = prev.filter(
          (s) => (s.isCustomYouTube || s.isCustomTv) && !remoteIds.has(s.id)
        );
        return [...res.stations, ...customItems];
      });
      return `Synced ${res.count} live BD channels`;
    }
    return 'Using built-in verified channel catalog';
  };

  const handleAddTvStation = useCallback(
    (newStation: Station, shouldPlay = true) => {
      setStations((prev) => {
        const existing = prev.find(
          (s) =>
            s.id === newStation.id ||
            (s.isTvAudio && s.streamUrl === newStation.streamUrl)
        );
        if (existing) return prev;
        const next = [newStation, ...prev];
        saveCustomTvStations(next.filter((s) => s.isCustomTv));
        return next;
      });
      if (shouldPlay) {
        handleSelectStation(newStation, true);
      }
    },
    [handleSelectStation]
  );

  const handleAddYouTubeStation = useCallback(
    (newStation: Station) => {
      setStations((prev) => {
        const existing = prev.find(
          (s) =>
            s.id === newStation.id ||
            (s.isYouTube &&
              newStation.youtubeVideoId &&
              s.youtubeVideoId === newStation.youtubeVideoId)
        );
        if (existing) return prev;
        const next = [newStation, ...prev];
        saveCustomYouTubeStations(next.filter((s) => s.isCustomYouTube));
        return next;
      });
      handleSelectStation(newStation, true);
    },
    [handleSelectStation]
  );

  const handleDeleteCustomStation = useCallback(
    (stationId: string) => {
      setStations((prev) => {
        const next = prev.filter((s) => s.id !== stationId);
        saveCustomYouTubeStations(next.filter((s) => s.isCustomYouTube));
        saveCustomTvStations(next.filter((s) => s.isCustomTv));
        return next;
      });
      setFavorites((prev) => prev.filter((id) => id !== stationId));
      if (activeStationRef.current.id === stationId) {
        const mode = getStationBroadcastMode(activeStationRef.current);
        const sameMode = stationsRef.current.find(
          (s) => getStationBroadcastMode(s) === mode && s.id !== stationId
        );
        const fallback = sameMode || stationsRef.current[0];
        if (fallback) {
          if (isPlayingRef.current) {
            handleSelectStation(fallback, true);
          } else {
            activeStationRef.current = fallback;
            setActiveStation(fallback);
            setDialFreq(fallback.freqValue);
          }
        }
      }
    },
    [handleSelectStation]
  );

  const handleCreatePlaylist = useCallback((name: string) => {
    const created: YouTubePlaylist = {
      id: `pl-${Date.now().toString(36)}`,
      name,
      tracks: [],
      createdAt: Date.now(),
      repeat: 'all',
      shuffle: false,
    };
    setPlaylists((prev) => [created, ...prev]);
    setPlaylistNotice(`Created playlist "${name}".`);
  }, []);

  const handleCreatePlaylistWithTrack = useCallback((name: string, track: YouTubeTrack) => {
    const created: YouTubePlaylist = {
      id: `pl-${Date.now().toString(36)}`,
      name,
      tracks: [track],
      createdAt: Date.now(),
      repeat: 'all',
      shuffle: false,
    };
    setPlaylists((prev) => [created, ...prev]);
    setPlaylistNotice(`Created "${name}" and added "${track.title}".`);
  }, []);

  const handleDeletePlaylist = useCallback((playlistId: string) => {
    setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
    if (activePlaylistIdRef.current === playlistId) {
      activePlaylistIdRef.current = null;
      setActivePlaylistId(null);
      fmEngine.syncYouTubePlaylistToNative([], 'all');
    }
  }, []);

  const handleImportYouTubePlaylist = useCallback(
    (fetched: FetchedYouTubePlaylist, startVideoId?: string) => {
      const existing = playlistsRef.current.find(
        (p) => p.sourcePlaylistId === fetched.playlistId
      );
      const targetPl: YouTubePlaylist = existing
        ? {
            ...existing,
            name: fetched.title || existing.name,
            tracks: fetched.tracks,
          }
        : {
            id: `pl-${Date.now().toString(36)}`,
            name: fetched.title || 'YouTube Playlist',
            sourcePlaylistId: fetched.playlistId,
            tracks: fetched.tracks,
            createdAt: Date.now(),
            repeat: 'all',
            shuffle: false,
          };

      setPlaylists((prev) =>
        existing
          ? prev.map((p) => (p.id === existing.id ? targetPl : p))
          : [targetPl, ...prev]
      );
      const startIdx = startVideoId
        ? Math.max(0, targetPl.tracks.findIndex((t) => t.videoId === startVideoId))
        : 0;
      handlePlayPlaylistTrack(targetPl, startIdx);
    },
    [handlePlayPlaylistTrack]
  );

  const handleAddTrackToPlaylist = useCallback((playlistId: string, track: YouTubeTrack) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        if (pl.tracks.some((t) => t.videoId === track.videoId)) {
          setPlaylistNotice(`"${track.title}" is already in ${pl.name}.`);
          return pl;
        }
        const updated = { ...pl, tracks: [...pl.tracks, track] };
        if (activePlaylistIdRef.current === pl.id) {
          shuffleOrderRef.current = null;
          const nativeStations = updated.tracks.map((t, idx) =>
            playlistTrackToStation(t, updated, idx)
          );
          fmEngine.syncYouTubePlaylistToNative(nativeStations, updated.repeat ?? 'all');
        }
        setPlaylistNotice(`Added "${track.title}" to ${pl.name}.`);
        return updated;
      })
    );
  }, []);

  const handleAddStationToPlaylist = useCallback(
    (station: Station, explicitPlaylistId?: string) => {
      const track = stationToYouTubeTrack(station);
      if (!track) return;
      const targetId =
        explicitPlaylistId ||
        activePlaylistIdRef.current ||
        playlistsRef.current[0]?.id;
      if (targetId) {
        handleAddTrackToPlaylist(targetId, track);
        return;
      }
      const created: YouTubePlaylist = {
        id: `pl-${Date.now().toString(36)}`,
        name: 'My YouTube Mix',
        tracks: [track],
        createdAt: Date.now(),
        repeat: 'all',
        shuffle: false,
      };
      setPlaylists((prev) => [created, ...prev]);
      setPlaylistNotice(`Created "My YouTube Mix" with "${track.title}".`);
    },
    [handleAddTrackToPlaylist]
  );

  const handleTogglePlaylistShuffle = useCallback((playlistId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const nextShuffle = !pl.shuffle;
        const updated = { ...pl, shuffle: nextShuffle };
        shuffleOrderRef.current = null;
        if (activePlaylistIdRef.current === pl.id) {
          const order = getPlaylistOrder(updated, activePlaylistIndexRef.current);
          const nativeStations = order.map((idx) =>
            playlistTrackToStation(updated.tracks[idx], updated, idx)
          );
          fmEngine.syncYouTubePlaylistToNative(nativeStations, updated.repeat ?? 'all');
        }
        return updated;
      })
    );
  }, [getPlaylistOrder]);

  const handleCyclePlaylistRepeat = useCallback((playlistId: string) => {
    const nextMap: Record<'all' | 'one' | 'off', 'all' | 'one' | 'off'> = {
      all: 'one',
      one: 'off',
      off: 'all',
    };
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const nextRep = nextMap[pl.repeat ?? 'all'];
        const updated = { ...pl, repeat: nextRep };
        if (activePlaylistIdRef.current === pl.id) {
          const order = getPlaylistOrder(updated, activePlaylistIndexRef.current);
          const nativeStations = order.map((idx) =>
            playlistTrackToStation(updated.tracks[idx], updated, idx)
          );
          fmEngine.syncYouTubePlaylistToNative(nativeStations, nextRep);
        }
        return updated;
      })
    );
  }, [getPlaylistOrder]);

  const handleRemovePlaylistTrack = useCallback((playlistId: string, trackIndex: number) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const nextTracks = pl.tracks.filter((_, idx) => idx !== trackIndex);
        const updated = { ...pl, tracks: nextTracks };
        if (activePlaylistIdRef.current === pl.id) {
          shuffleOrderRef.current = null;
          const nativeStations = nextTracks.map((t, idx) =>
            playlistTrackToStation(t, updated, idx)
          );
          fmEngine.syncYouTubePlaylistToNative(nativeStations, updated.repeat ?? 'all');
        }
        return updated;
      })
    );
  }, []);

  const handleMovePlaylistTrack = useCallback(
    (playlistId: string, fromIndex: number, toIndex: number) => {
      setPlaylists((prev) =>
        prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= pl.tracks.length ||
            toIndex >= pl.tracks.length
          ) {
            return pl;
          }
          const copy = [...pl.tracks];
          const [moved] = copy.splice(fromIndex, 1);
          copy.splice(toIndex, 0, moved);
          const updated = { ...pl, tracks: copy };
          if (activePlaylistIdRef.current === pl.id) {
            shuffleOrderRef.current = null;
            const nativeStations = copy.map((t, idx) =>
              playlistTrackToStation(t, updated, idx)
            );
            fmEngine.syncYouTubePlaylistToNative(nativeStations, updated.repeat ?? 'all');
          }
          return updated;
        })
      );
    },
    []
  );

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
        setDirectoryNotice('No additional Bangladesh radio streams returned right now.');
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
      setDirectoryNotice('Built-in Bangladesh radio & TV feeds remain ready.');
    } finally {
      setDirectoryLoading(false);
    }
  };

  const primaryListStations = useMemo(() => {
    return stations.filter((s) => getStationBroadcastMode(s) === broadcastMode);
  }, [stations, broadcastMode]);

  const homePrimaryPreview = useMemo(() => {
    if (broadcastMode === 'youtube') {
      return primaryListStations.slice(0, 6);
    }
    const others = primaryListStations.filter((s) => s.id !== activeStation.id);
    return (others.length >= 3 ? others : primaryListStations).slice(0, 6);
  }, [primaryListStations, activeStation.id, broadcastMode]);

  const homeSecondaryStrip = useMemo(() => {
    if (broadcastMode === 'fm') {
      const priorityIds = [
        'tv-jamuna-882',
        'tv-somoy-910',
        'tv-channel24-894',
        'tv-channeli-898',
        'tv-atnbangla-916',
        'tv-ntv-902',
        'tv-rtv-920',
        'tv-ekattor-924',
        'tv-independent-930',
        'tv-banglavision-936',
        'tv-etv-942',
        'tv-btv-948',
      ];
      const allTv = stations.filter((s) => s.isTvAudio);
      const priority = priorityIds
        .map((id) => allTv.find((s) => s.id === id))
        .filter((s): s is Station => Boolean(s));
      const rest = allTv.filter((s) => !priorityIds.includes(s.id));
      return [...priority, ...rest].slice(0, 12);
    }
    return stations.filter((s) => !s.isTvAudio && !s.isYouTube).slice(0, 12);
  }, [stations, broadcastMode]);

  const exploreStations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stations.filter((s) => {
      const matchesMode = getStationBroadcastMode(s) === broadcastMode;
      const matchesQuery =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        s.host.toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q) ||
        s.currentShow.toLowerCase().includes(q) ||
        s.frequency.includes(q);
      return q ? matchesQuery : matchesMode;
    });
  }, [stations, broadcastMode, searchQuery]);

  const exploreSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const scored = stations
      .map((s) => {
        const nameLower = s.name.toLowerCase();
        const hay = `${s.name} ${s.city} ${s.host} ${s.genre} ${s.currentShow} ${s.frequency}`.toLowerCase();
        if (!hay.includes(q)) return null;
        let score = 1;
        if (nameLower.startsWith(q)) score += 6;
        else if (nameLower.includes(q)) score += 3;
        if (s.frequency.includes(q)) score += 3;
        if (getStationBroadcastMode(s) === broadcastMode) score += 1;
        return { station: s, score };
      })
      .filter((x): x is { station: Station; score: number } => x !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 7)
      .map((x) => x.station);
    return scored;
  }, [stations, searchQuery, broadcastMode]);

  const favoriteStations = useMemo(
    () => stations.filter((s) => favorites.includes(s.id)),
    [stations, favorites]
  );

  const recentStations = useMemo(
    () =>
      recentlyPlayed
        .map((id) => stations.find((s) => s.id === id))
        .filter((s): s is Station => s !== undefined && s.id !== activeStation.id),
    [recentlyPlayed, stations, activeStation.id]
  );

  const isActiveStationFav = favorites.includes(activeStation.id);

  return (
    <div className="relative min-h-screen bg-[#F4F7FA] text-slate-900 dark:bg-[#050914] dark:text-white">
      {/* In-viewport behind opaque UI shell so Chromium/WebView keep YouTube audio alive in background with zero visible video box */}
      <div
        id="bd-fm-yt-audio-mount"
        aria-hidden="true"
        className="fixed top-0 left-0 w-[320px] h-[180px] z-0 opacity-100 pointer-events-none overflow-hidden"
      />

      <div className="relative z-10 min-h-screen flex flex-col bg-[#F4F7FA] text-slate-900 dark:bg-[#050914] dark:text-white">
        {/* Top Bar */}
        <header className="lg:sticky lg:top-0 z-30 h-14 pt-safe bg-[#F4F7FA]/90 dark:bg-[#050914]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-white/5">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          {/* Brand Lockup matching screenshot */}
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-2.5 shrink-0 min-h-[44px] focus-visible:outline-2 focus-visible:outline-emerald-500 rounded-lg"
          >
            <img
              src="/app-icon.png"
              alt=""
              aria-hidden="true"
              className="w-9 h-9 rounded-xl object-cover shrink-0 shadow-xs"
            />

            <span className="w-px h-5 bg-slate-300 dark:bg-white/20" aria-hidden="true" />

            <span className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              BD FM Radio
            </span>

            {/* Bangladesh Flag SVG */}
            <svg
              viewBox="0 0 28 18"
              className="w-6 h-4 rounded-[2px] shrink-0 shadow-xs"
              aria-label="Bangladesh"
            >
              <rect width="28" height="18" fill="#006A4E" />
              <circle cx="12.5" cy="9" r="5.2" fill="#F42A41" />
            </svg>
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium" aria-label="Primary navigation">
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'explore', label: 'Explore' },
                { id: 'favorites', label: 'Favorites' },
              ] as const
            ).map((tab) => {
              const current = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    current
                      ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Settings Gear Button */}
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            aria-label="Open BD FM Radio settings"
            className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors shrink-0"
          >
            <Settings className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 w-full max-w-lg lg:max-w-6xl mx-auto px-4 sm:px-6 pt-4 lg:py-8 space-y-5 ${
          activeTab !== 'home' ? 'pb-40 lg:pb-28' : 'pb-24'
        }`}
      >
        {/* Top Segmented Mode Toggle: FM Radio | TV Channel | YouTube */}
        <div className="max-w-xl mx-auto lg:mx-0">
          <div className="grid grid-cols-3 p-1 rounded-full bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 shadow-xs">
            <button
              type="button"
              onClick={() => {
                setBroadcastMode('fm');
                const firstFm = stations.find((s) => !s.isTvAudio && !s.isYouTube);
                if ((activeStation.isTvAudio || activeStation.isYouTube) && firstFm && !isPlaying) {
                  setActiveStation(firstFm);
                  setDialFreq(firstFm.freqValue);
                }
              }}
              className={`min-h-[44px] rounded-full px-2 sm:px-3 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                broadcastMode === 'fm'
                  ? 'bg-emerald-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Radio className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>FM Radio</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBroadcastMode('tv');
                const firstTv = stations.find((s) => s.isTvAudio);
                if (!activeStation.isTvAudio && firstTv && !isPlaying) {
                  setActiveStation(firstTv);
                  setDialFreq(firstTv.freqValue);
                }
              }}
              className={`min-h-[44px] rounded-full px-2 sm:px-3 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                broadcastMode === 'tv'
                  ? 'bg-emerald-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Tv className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>TV Channel</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBroadcastMode('youtube');
                const firstYt = stations.find((s) => s.isYouTube);
                if (!activeStation.isYouTube && firstYt && !isPlaying) {
                  setActiveStation(firstYt);
                  setDialFreq(firstYt.freqValue);
                }
              }}
              className={`min-h-[44px] rounded-full px-2 sm:px-3 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                broadcastMode === 'youtube'
                  ? 'bg-emerald-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Youtube className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>YouTube</span>
            </button>
          </div>
        </div>

        {/* HOME TAB */}
        {activeTab === 'home' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            {/* Left / Top: Featured Hero Player Card */}
            <div className="lg:col-span-5 space-y-3">
              <FMDialTuner
                dialFreq={dialFreq}
                stations={stations}
                activeStation={activeStation}
                isPlaying={isPlaying}
                isBuffering={isBuffering}
                isStaticOnly={isStaticOnly}
                liveTitle={liveTitle}
                sleepMinutesLeft={sleepMinutesLeft}
                alarmEnabled={alarmEnabled}
                alarmTime={alarmTime}
                presets={presets}
                isFavorite={isActiveStationFav}
                isRecording={isRecording}
                recDurationLabel={formatTimer(recDurationSec)}
                volume={volume}
                isMuted={isMuted}
                loudnessBoost={loudnessBoost}
                onDialChange={handleDialChange}
                onSelectStation={(st) => handleSelectStation(st, true)}
                onStepStation={handleStepStation}
                onTogglePlay={handleTogglePlay}
                onToggleRecord={() => void handleToggleRecord()}
                onToggleFavorite={() => handleToggleFavorite(activeStation.id)}
                onVolumeChange={handleVolumeChange}
                onToggleMute={handleToggleMute}
                onToggleLoudnessBoost={handleToggleLoudnessBoost}
                onOpenCarMode={() => setIsCarModeOpen(true)}
                onOpenSettings={() => setIsSettingsOpen(true)}
                onAssignPreset={handleAssignPreset}
              />

              {recentStations.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0 pr-1">
                    Recent
                  </span>
                  {recentStations.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => handleSelectStation(st, true)}
                      className="min-h-[32px] px-2.5 rounded-full bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 hover:border-emerald-500/50 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                    >
                      {shortenTvLabel(st.name)}
                    </button>
                  ))}
                </div>
              )}

              {recNotice && !isRecording && (
                <div className="rounded-2xl bg-white dark:bg-[#0B1222] border border-emerald-500/40 px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-700 dark:text-slate-200 truncate">
                    {recNotice}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('favorites');
                      setFavoritesSubTab('recordings');
                    }}
                    className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
                  >
                    Recordings ({recordings.length})
                  </button>
                </div>
              )}

              {audioError && (
                <div className="rounded-2xl bg-white dark:bg-[#0B1222] border border-amber-500/40 px-4 py-2.5 flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-700 dark:text-slate-200">{audioError}</p>
                  <button
                    type="button"
                    onClick={() => handleStepStation(1)}
                    className="min-h-[36px] px-3 rounded-full bg-emerald-500 text-white text-xs font-semibold shrink-0"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>

            {/* Right / Bottom: FM Stations + TV Channel Audio + YouTube Radio Strip */}
            <div className="lg:col-span-7 space-y-6">
              {broadcastMode === 'tv' && (
                <ChannelSearchAddCard
                  existingStations={stations}
                  onAddAndPlay={handleAddTvStation}
                />
              )}

              {broadcastMode === 'youtube' && (
                <>
                  <YouTubeAddCard
                    existingStations={stations}
                    playlists={playlists}
                    onAddAndPlay={handleAddYouTubeStation}
                    onImportPlaylist={handleImportYouTubePlaylist}
                    onAddTrackToPlaylist={handleAddTrackToPlaylist}
                    onCreatePlaylistWithTrack={handleCreatePlaylistWithTrack}
                  />

                  <YouTubePlaylistDeck
                    playlists={playlists}
                    activePlaylistId={activePlaylistId}
                    activeStation={activeStation}
                    isPlaying={isPlaying}
                    onCreatePlaylist={handleCreatePlaylist}
                    onDeletePlaylist={handleDeletePlaylist}
                    onPlayPlaylistTrack={handlePlayPlaylistTrack}
                    onTogglePlay={handleTogglePlay}
                    onToggleShuffle={handleTogglePlaylistShuffle}
                    onCycleRepeat={handleCyclePlaylistRepeat}
                    onRemoveTrack={handleRemovePlaylistTrack}
                    onMoveTrack={handleMovePlaylistTrack}
                    onAddCurrentStationToPlaylist={(plId) =>
                      handleAddStationToPlaylist(activeStation, plId)
                    }
                  />

                  {playlistNotice && (
                    <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 px-1">
                      {playlistNotice}
                    </p>
                  )}
                </>
              )}

              {/* Primary List Section */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                    {broadcastMode === 'fm'
                      ? 'FM Stations'
                      : broadcastMode === 'tv'
                        ? 'TV Channels'
                        : 'YouTube Radio'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('explore')}
                    className="min-h-[36px] inline-flex items-center gap-0.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    <span>See all</span>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="space-y-2.5">
                  {homePrimaryPreview.map((station) => (
                    <StationRow
                      key={station.id}
                      station={station}
                      isActive={station.id === activeStation.id && !isStaticOnly}
                      isPlaying={isPlaying}
                      isFavorite={favorites.includes(station.id)}
                      onSelect={handleToggleStation}
                      onToggleFavorite={handleToggleFavorite}
                      onDelete={
                        station.isCustomYouTube || station.isCustomTv
                          ? handleDeleteCustomStation
                          : undefined
                      }
                      onAddToPlaylist={
                        station.isYouTube && station.youtubeVideoId
                          ? (st) => handleAddStationToPlaylist(st)
                          : undefined
                      }
                    />
                  ))}
                </div>
              </section>

              {/* Secondary Horizontal Audio Strip (TV Channel Audio / FM Radio) */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                    {broadcastMode === 'fm' ? 'TV Channel Audio' : 'FM Radio Stations'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setBroadcastMode(broadcastMode === 'fm' ? 'tv' : 'fm');
                      setActiveTab('explore');
                    }}
                    className="min-h-[36px] inline-flex items-center gap-0.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    <span>See all</span>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1 lg:grid lg:grid-cols-3 lg:overflow-visible">
                  {homeSecondaryStrip.map((station) => {
                    const isCurrent = station.id === activeStation.id && !isStaticOnly;
                    return (
                      <button
                        key={station.id}
                        type="button"
                        onClick={() => handleToggleStation(station)}
                        className={`min-h-[54px] shrink-0 lg:shrink px-3 py-2.5 rounded-2xl border flex items-center justify-between gap-2.5 transition-colors ${
                          isCurrent
                            ? 'bg-emerald-50 dark:bg-[#0D2322] border-emerald-500/70'
                            : 'bg-white dark:bg-[#0B1222] border-slate-200 dark:border-white/10 hover:border-emerald-500/40'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Headphones
                            className="w-4 h-4 text-emerald-500 shrink-0"
                            aria-hidden="true"
                          />
                          <span
                            className="w-px h-5 bg-slate-200 dark:bg-white/15 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="text-xs sm:text-sm font-medium text-slate-900 dark:text-white whitespace-nowrap truncate max-w-[96px] lg:max-w-[115px]">
                            {shortenTvLabel(station.name)}
                          </span>
                        </div>

                        <SpectrumVisualizer
                          isPlaying={isCurrent && isPlaying}
                          isBuffering={isCurrent && isBuffering}
                          compact
                        />
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* EXPLORE TAB: Full Searchable Channel Directory */}
        {activeTab === 'explore' && (
          <section className="space-y-4">
            {broadcastMode === 'tv' && (
              <ChannelSearchAddCard
                existingStations={stations}
                onAddAndPlay={handleAddTvStation}
              />
            )}

            {broadcastMode === 'youtube' && (
              <>
                <YouTubeAddCard
                  existingStations={stations}
                  playlists={playlists}
                  onAddAndPlay={handleAddYouTubeStation}
                  onImportPlaylist={handleImportYouTubePlaylist}
                  onAddTrackToPlaylist={handleAddTrackToPlaylist}
                  onCreatePlaylistWithTrack={handleCreatePlaylistWithTrack}
                />

                <YouTubePlaylistDeck
                  playlists={playlists}
                  activePlaylistId={activePlaylistId}
                  activeStation={activeStation}
                  isPlaying={isPlaying}
                  onCreatePlaylist={handleCreatePlaylist}
                  onDeletePlaylist={handleDeletePlaylist}
                  onPlayPlaylistTrack={handlePlayPlaylistTrack}
                  onTogglePlay={handleTogglePlay}
                  onToggleShuffle={handleTogglePlaylistShuffle}
                  onCycleRepeat={handleCyclePlaylistRepeat}
                  onRemoveTrack={handleRemovePlaylistTrack}
                  onMoveTrack={handleMovePlaylistTrack}
                  onAddCurrentStationToPlaylist={(plId) =>
                    handleAddStationToPlaylist(activeStation, plId)
                  }
                />

                {playlistNotice && (
                  <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 px-1">
                    {playlistNotice}
                  </p>
                )}
              </>
            )}

            <div className="space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1" ref={exploreWrapperRef}>
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onFocus={() => setExploreDropdownOpen(true)}
                    onKeyDown={(e: ReactKeyboardEvent<HTMLInputElement>) => {
                      const hasQ = searchQuery.trim().length > 0;
                      const listLen = hasQ ? exploreSuggestions.length : exploreRecents.length;
                      if (!exploreDropdownOpen || listLen === 0) {
                        if (e.key === 'ArrowDown' && listLen > 0) {
                          setExploreDropdownOpen(true);
                        }
                        return;
                      }
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setExploreActiveIdx((prev) => (prev < listLen - 1 ? prev + 1 : 0));
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setExploreActiveIdx((prev) => (prev > 0 ? prev - 1 : listLen - 1));
                      } else if (e.key === 'Enter' && exploreActiveIdx >= 0) {
                        e.preventDefault();
                        if (hasQ) {
                          const picked = exploreSuggestions[exploreActiveIdx];
                          if (picked) {
                            saveExploreRecent(picked.name);
                            setExploreDropdownOpen(false);
                            handleSelectStation(picked, true);
                          }
                        } else {
                          const term = exploreRecents[exploreActiveIdx];
                          if (term) {
                            setSearchQuery(term);
                            setExploreDropdownOpen(false);
                          }
                        }
                      } else if (e.key === 'Escape') {
                        setExploreDropdownOpen(false);
                        setExploreActiveIdx(-1);
                      }
                    }}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setExploreDropdownOpen(true);
                      setExploreActiveIdx(-1);
                    }}
                    placeholder="Search BD radio, Somoy TV, T Sports, YouTube, or MHz..."
                    aria-label="Search Bangladesh stations, TV channels, and YouTube"
                    autoComplete="off"
                    className="w-full min-h-[44px] pl-10 pr-10 rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setExploreActiveIdx(-1);
                      }}
                      aria-label="Clear directory search"
                      className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white absolute right-2 top-1/2 -translate-y-1/2"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}

                  {/* Explore Instant Suggestions Dropdown */}
                  {exploreDropdownOpen &&
                    ((searchQuery.trim() && exploreSuggestions.length > 0) ||
                      (!searchQuery.trim() && exploreRecents.length > 0)) && (
                      <div
                        role="listbox"
                        aria-label="Directory search suggestions"
                        className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/15 shadow-xl overflow-hidden"
                      >
                        <div className="px-3.5 py-1.5 border-b border-slate-100 dark:border-white/10 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          {searchQuery.trim() ? (
                            <>
                              <Sparkles className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                              <span>Instant Channel Matches</span>
                            </>
                          ) : (
                            <>
                              <Clock className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                              <span>Recent Searches</span>
                            </>
                          )}
                        </div>
                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100/70 dark:divide-white/5">
                          {searchQuery.trim()
                            ? exploreSuggestions.map((st, idx) => {
                                const highlighted = idx === exploreActiveIdx;
                                return (
                                  <button
                                    key={st.id}
                                    type="button"
                                    role="option"
                                    aria-selected={highlighted}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      saveExploreRecent(st.name);
                                      setExploreDropdownOpen(false);
                                      handleSelectStation(st, true);
                                    }}
                                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors ${
                                      highlighted
                                        ? 'bg-emerald-500/15'
                                        : 'hover:bg-slate-50 dark:hover:bg-white/5'
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-white truncate">
                                        {st.name}
                                      </p>
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {st.frequency} MHz · {st.region} · {st.city}
                                      </p>
                                    </div>
                                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                                      Tune
                                    </span>
                                  </button>
                                );
                              })
                            : exploreRecents.map((term, idx) => {
                                const highlighted = idx === exploreActiveIdx;
                                return (
                                  <button
                                    key={`${term}-${idx}`}
                                    type="button"
                                    role="option"
                                    aria-selected={highlighted}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setSearchQuery(term);
                                      setExploreDropdownOpen(false);
                                    }}
                                    className={`w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-xs sm:text-sm transition-colors ${
                                      highlighted
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5'
                                    }`}
                                  >
                                    <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                                    <span className="truncate flex-1">{term}</span>
                                  </button>
                                );
                              })}
                        </div>
                      </div>
                    )}
                </div>

                {broadcastMode !== 'youtube' && (
                  <button
                    type="button"
                    onClick={() => void handleFetchLiveDirectory()}
                    disabled={directoryLoading}
                    className="min-h-[44px] px-4 rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500/50 flex items-center justify-center gap-2 shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-4 h-4 text-emerald-500 ${directoryLoading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Load More BD Radio</span>
                  </button>
                )}
              </div>

              {/* Explore Quick Filter Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {EXPLORE_QUICK_CHIPS.map((chip) => {
                  const active = searchQuery.trim().toLowerCase() === chip.toLowerCase();
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        if (active) {
                          setSearchQuery('');
                        } else {
                          setSearchQuery(chip);
                          saveExploreRecent(chip);
                        }
                        setExploreDropdownOpen(false);
                      }}
                      className={`min-h-[30px] px-3 rounded-full text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                        active
                          ? 'bg-emerald-500 text-white border-emerald-500'
                          : 'bg-white dark:bg-[#0B1222] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-emerald-500/50'
                      }`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
            </div>

            {directoryNotice && (
              <p className="text-xs text-slate-500 dark:text-slate-400 px-1">{directoryNotice}</p>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {exploreStations.length === 0 ? (
                <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  No matching channels found.
                </div>
              ) : (
                exploreStations.map((station) => (
                  <StationRow
                    key={station.id}
                    station={station}
                    isActive={station.id === activeStation.id && !isStaticOnly}
                    isPlaying={isPlaying}
                    isFavorite={favorites.includes(station.id)}
                    onSelect={handleToggleStation}
                    onToggleFavorite={handleToggleFavorite}
                    onDelete={
                      station.isCustomYouTube || station.isCustomTv
                        ? handleDeleteCustomStation
                        : undefined
                    }
                    onAddToPlaylist={
                      station.isYouTube && station.youtubeVideoId
                        ? (st) => handleAddStationToPlaylist(st)
                        : undefined
                    }
                  />
                ))
              )}
            </div>
          </section>
        )}

        {/* FAVORITES & RECORDINGS TAB */}
        {activeTab === 'favorites' && (
          <section className="space-y-4">
            <div className="flex items-center gap-2 max-w-md">
              <button
                type="button"
                onClick={() => setFavoritesSubTab('channels')}
                className={`min-h-[40px] px-4 rounded-full text-xs sm:text-sm font-semibold transition-colors ${
                  favoritesSubTab === 'channels'
                    ? 'bg-emerald-500 text-white'
                    : 'bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                Saved Channels ({favoriteStations.length})
              </button>
              <button
                type="button"
                onClick={() => setFavoritesSubTab('recordings')}
                className={`min-h-[40px] px-4 rounded-full text-xs sm:text-sm font-semibold transition-colors ${
                  favoritesSubTab === 'recordings'
                    ? 'bg-emerald-500 text-white'
                    : 'bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                Recordings ({recordings.length})
              </button>
            </div>

            {favoritesSubTab === 'channels' ? (
              favoriteStations.length === 0 ? (
                <div className="rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 p-8 text-center space-y-2.5">
                  <Heart
                    className="w-7 h-7 text-slate-400 mx-auto"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    No favorite stations saved yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tap the heart icon on any radio or TV channel to save it here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                  {favoriteStations.map((station) => (
                    <StationRow
                      key={station.id}
                      station={station}
                      isActive={station.id === activeStation.id && !isStaticOnly}
                      isPlaying={isPlaying}
                      isFavorite
                      onSelect={handleToggleStation}
                      onToggleFavorite={handleToggleFavorite}
                      onDelete={
                        station.isCustomYouTube || station.isCustomTv
                          ? handleDeleteCustomStation
                          : undefined
                      }
                      onAddToPlaylist={
                        station.isYouTube && station.youtubeVideoId
                          ? (st) => handleAddStationToPlaylist(st)
                          : undefined
                      }
                    />
                  ))}
                </div>
              )
            ) : (
              <RecordingsView
                recordings={recordings}
                onDelete={(id) => void handleDeleteRecording(id)}
                onGoToTuner={() => setActiveTab('home')}
              />
            )}
          </section>
        )}
      </main>

      {/* Persistent Mini-Player Bar on Explore & Favorites */}
      {activeTab !== 'home' && (
        <MiniPlayerBar
          station={activeStation}
          isPlaying={isPlaying}
          isBuffering={isBuffering}
          onStepStation={handleStepStation}
          onTogglePlay={handleTogglePlay}
          onOpenPlayer={() => setActiveTab('home')}
        />
      )}

      {/* Mobile Bottom Navigation matching screenshot: Home | Explore | Favorites */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/95 dark:bg-[#050914]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/10"
        aria-label="Mobile navigation"
      >
        <div className="max-w-lg mx-auto h-full grid grid-cols-3">
          {(
            [
              { id: 'home', label: 'Home', Icon: Home },
              { id: 'explore', label: 'Explore', Icon: Compass },
              { id: 'favorites', label: 'Favorites', Icon: Heart },
            ] as const
          ).map(({ id, label, Icon }) => {
            const current = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className="relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors"
              >
                <Icon
                  className={`w-5 h-5 ${
                    current
                      ? 'text-emerald-500 fill-emerald-500/20'
                      : 'text-slate-500 dark:text-slate-300'
                  }`}
                  aria-hidden="true"
                />
                <span
                  className={`text-[11px] font-medium ${
                    current
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-300'
                  }`}
                >
                  {label}
                </span>
                {current && (
                  <span
                    className="w-12 h-0.5 rounded-full bg-emerald-500 absolute bottom-1"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Settings Sheet (Sleep Timer, Alarm, EQ, Auto-Skip, Sync, Version, Appearance) */}
      <SleepTimerModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        sleepMinutesLeft={sleepMinutesLeft}
        onSetSleepTimer={(mins) => setSleepMinutesLeft(mins)}
        alarmEnabled={alarmEnabled}
        alarmTime={alarmTime}
        onToggleAlarm={() => setAlarmEnabled((prev) => !prev)}
        onChangeAlarmTime={(time) => setAlarmTime(time)}
        autoSkipOffline={autoSkipOffline}
        onToggleAutoSkipOffline={handleToggleAutoSkipOffline}
        audioMode={audioPreference}
        onChangeAudioMode={handleChangeAudioMode}
        eqPreset={eqPreset}
        onChangeEqPreset={handleEqChange}
        loudnessBoost={loudnessBoost}
        onToggleLoudnessBoost={handleToggleLoudnessBoost}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onSyncRemoteChannels={handleSyncRemoteChannels}
      />

      {/* Full-Screen High-Contrast Car & Pocket Mode */}
      <CarModeModal
        isOpen={isCarModeOpen}
        onClose={() => setIsCarModeOpen(false)}
        station={activeStation}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        liveTitle={liveTitle}
        isMuted={isMuted}
        onTogglePlay={handleTogglePlay}
        onStepStation={handleStepStation}
        onToggleMute={handleToggleMute}
      />
      </div>
    </div>
  );
}
