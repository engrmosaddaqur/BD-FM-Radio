import { useEffect, useMemo, useRef, useState } from 'react';
import { Disc, Download, Pause, Play, Trash2 } from 'lucide-react';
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

  const handleDownload = (rec: RecordingItem) => {
    const url = objectUrls.get(rec.id);
    if (!url) return;
    const ext = rec.mimeType.includes('webm')
      ? 'webm'
      : rec.mimeType.includes('aac')
        ? 'aac'
        : 'mp3';
    const dateStamp = new Date(rec.createdAt).toISOString().slice(0, 10);
    const safeName = rec.stationName.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}-${rec.frequency}MHz-${dateStamp}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (recordings.length === 0) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#17171A] border border-neutral-200 dark:border-white/5 p-8 text-center space-y-3">
        <div className="w-11 h-11 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mx-auto">
          <Disc className="w-5 h-5" aria-hidden="true" />
        </div>
        <p className="text-sm font-medium text-neutral-900 dark:text-white">
          No recordings yet
        </p>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-xs mx-auto">
          Tap the red record button on the radio card while listening to save broadcasts.
        </p>
        <button
          type="button"
          onClick={onGoToTuner}
          className="min-h-[40px] px-4 py-2 rounded-full bg-blue-600 text-white text-xs font-semibold"
        >
          Back to Stations
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-3xl bg-white dark:bg-[#17171A] border border-neutral-200 dark:border-white/5 divide-y divide-neutral-200 dark:divide-white/10 overflow-hidden">
      {recordings.map((rec) => {
        const isCurrent = playingId === rec.id;
        const progressPct =
          isCurrent && duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

        return (
          <div key={rec.id} className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => togglePlayRecording(rec)}
                  aria-label={isCurrent ? `Pause ${rec.stationName}` : `Play ${rec.stationName}`}
                  className="min-h-[44px] min-w-[44px] rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 hover:bg-blue-700 transition-colors"
                >
                  {isCurrent ? (
                    <Pause className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />
                  )}
                </button>

                <div className="min-w-0">
                  <p className="text-sm font-medium text-neutral-900 dark:text-white truncate">
                    {rec.frequency} MHz · {rec.stationName}
                  </p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums truncate">
                    {formatDuration(rec.durationSec)} · {formatBytes(rec.sizeBytes)} ·{' '}
                    {new Date(rec.createdAt).toLocaleDateString()}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownload(rec)}
                  aria-label={`Download recording from ${rec.stationName}`}
                  className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/5 transition-colors"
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
                  className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-neutral-500 dark:text-neutral-400 hover:text-red-500 hover:bg-neutral-100 dark:hover:bg-white/5 transition-colors"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {isCurrent && (
              <div className="flex items-center gap-2.5 pt-1">
                <span className="font-mono text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
                  {formatDuration(Math.floor(currentTime))}
                </span>
                <div className="flex-1 h-1 rounded-full bg-neutral-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span className="font-mono text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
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
