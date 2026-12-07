import { useEffect, useMemo, useRef, useState } from 'react';
import { Disc, Download, Pause, Play, Share2, Trash2 } from 'lucide-react';
import { fmEngine } from '../audio/fmEngine';
import { RecordingItem } from '../types/radio';

interface RecordingsViewProps {
  recordings: RecordingItem[];
  onDelete: (id: string) => void;
  onGoToTuner: () => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function RecordingsView({ recordings, onDelete, onGoToTuner }: RecordingsViewProps) {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const objectUrls = useMemo(() => {
    const map = new Map<string, string>();
    recordings.forEach((rec) => {
      map.set(rec.id, URL.createObjectURL(rec.blob));
    });
    return map;
  }, [recordings]);

  useEffect(() => {
    return () => {
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [objectUrls]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  const togglePlayRecording = (rec: RecordingItem) => {
    const url = objectUrls.get(rec.id);
    if (!url) return;

    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.addEventListener('timeupdate', () => {
        if (audioRef.current) {
          setCurrentTime(audioRef.current.currentTime);
        }
      });
      audioRef.current.addEventListener('loadedmetadata', () => {
        if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
          setDuration(audioRef.current.duration);
        }
      });
      audioRef.current.addEventListener('ended', () => {
        setPlayingId(null);
        setCurrentTime(0);
      });
    }

    if (playingId === rec.id) {
      audioRef.current.pause();
      setPlayingId(null);
      return;
    }

    audioRef.current.src = url;
    audioRef.current.load();
    void audioRef.current.play();
    setPlayingId(rec.id);
    setCurrentTime(0);
    setDuration(rec.durationSec);
  };

  const handleSaveToDevice = async (rec: RecordingItem) => {
    setExportNotice(null);
    try {
      const savedPath = await fmEngine.saveRecordingToDevice(rec);
      if (savedPath) {
        setExportNotice(`Saved to ${savedPath}`);
      }
    } catch {
      setExportNotice('Could not export recording.');
    }
  };

  const handleShare = async (rec: RecordingItem) => {
    setExportNotice(null);
    try {
      const shared = await fmEngine.shareRecordingItem(rec);
      if (!shared) {
        await handleSaveToDevice(rec);
      }
    } catch {
      // User dismissed share sheet or share failed
    }
  };

  if (recordings.length === 0) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 p-8 text-center space-y-3">
        <div className="w-11 h-11 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto">
          <Disc className="w-5 h-5" aria-hidden="true" />
        </div>
        <p className="text-sm font-medium text-slate-900 dark:text-white">
          No recordings saved yet
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
          Tap the record button on the player card while listening to save any live broadcast.
        </p>
        <button
          type="button"
          onClick={onGoToTuner}
          className="min-h-[40px] px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold transition-colors"
        >
          Back to Home
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {exportNotice && (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/35 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {exportNotice}
        </div>
      )}

      {recordings.map((rec) => {
        const isCurrent = playingId === rec.id;
        const progressPct =
          isCurrent && duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

        return (
          <div
            key={rec.id}
            className="rounded-2xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => togglePlayRecording(rec)}
                  aria-label={isCurrent ? `Pause ${rec.stationName}` : `Play ${rec.stationName}`}
                  className="min-h-[44px] min-w-[44px] rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 hover:bg-emerald-600 transition-colors"
                >
                  {isCurrent ? (
                    <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                  )}
                </button>

                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {rec.frequency} MHz · {rec.stationName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                    {formatDuration(rec.durationSec)} · {formatBytes(rec.sizeBytes)} ·{' '}
                    {new Date(rec.createdAt).toLocaleDateString()}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleShare(rec)}
                  aria-label={`Share recording from ${rec.stationName}`}
                  className="min-h-[44px] min-w-[40px] rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                >
                  <Share2 className="w-4 h-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => void handleSaveToDevice(rec)}
                  aria-label={`Save recording from ${rec.stationName} to device`}
                  className="min-h-[44px] min-w-[40px] rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (isCurrent && audioRef.current) {
                      audioRef.current.pause();
                      setPlayingId(null);
                    }
                    onDelete(rec.id);
                  }}
                  aria-label={`Delete recording from ${rec.stationName}`}
                  className="min-h-[44px] min-w-[40px] rounded-full flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {isCurrent && (
              <div className="flex items-center gap-2.5 pt-1">
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {formatDuration(Math.floor(currentTime))}
                </span>
                <div className="flex-1 h-1 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {formatDuration(Math.floor(duration || rec.durationSec))}
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
