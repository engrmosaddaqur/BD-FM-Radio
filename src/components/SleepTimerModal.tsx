import { useEffect, useState } from 'react';
import {
  AlarmClock,
  BatteryCharging,
  Check,
  Moon,
  RefreshCw,
  SkipForward,
  Smartphone,
  Sun,
  Timer,
  X,
  Zap,
} from 'lucide-react';
import { APP_VERSION, fmEngine } from '../audio/fmEngine';
import { checkLatestApkRelease, UpdateCheckResult } from '../services/channelSync';
import { AudioSourceMode, EqPreset } from '../types/radio';

interface SleepTimerModalProps {
  isOpen: boolean;
  onClose: () => void;
  sleepMinutesLeft: number | null;
  onSetSleepTimer: (minutes: number | null) => void;
  alarmEnabled: boolean;
  alarmTime: string;
  onToggleAlarm: () => void;
  onChangeAlarmTime: (time: string) => void;
  autoSkipOffline: boolean;
  onToggleAutoSkipOffline: () => void;
  audioMode: AudioSourceMode;
  onChangeAudioMode: (mode: AudioSourceMode) => void;
  eqPreset: EqPreset;
  onChangeEqPreset: (preset: EqPreset) => void;
  loudnessBoost: boolean;
  onToggleLoudnessBoost: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onSyncRemoteChannels: () => Promise<string>;
}

const TIMER_PRESETS = [
  { label: 'Off', value: null },
  { label: '15m', value: 15 },
  { label: '30m', value: 30 },
  { label: '45m', value: 45 },
  { label: '60m', value: 60 },
] as const;

export function SleepTimerModal({
  isOpen,
  onClose,
  sleepMinutesLeft,
  onSetSleepTimer,
  alarmEnabled,
  alarmTime,
  onToggleAlarm,
  onChangeAlarmTime,
  autoSkipOffline,
  onToggleAutoSkipOffline,
  audioMode,
  onChangeAudioMode,
  eqPreset,
  onChangeEqPreset,
  loudnessBoost,
  onToggleLoudnessBoost,
  theme,
  onToggleTheme,
  onSyncRemoteChannels,
}: SleepTimerModalProps) {
  const [syncingChannels, setSyncingChannels] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [isNativeAndroid] = useState(() => fmEngine.isNativeAndroidApp());
  const [batteryUnrestricted, setBatteryUnrestricted] = useState(true);

  useEffect(() => {
    if (!isOpen || !isNativeAndroid) return;
    void fmEngine.getBatteryOptimizationStatus().then(setBatteryUnrestricted);
  }, [isOpen, isNativeAndroid]);

  if (!isOpen) return null;

  const handleSyncChannels = async () => {
    setSyncingChannels(true);
    setSyncNote(null);
    try {
      const msg = await onSyncRemoteChannels();
      setSyncNote(msg);
    } finally {
      setSyncingChannels(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const res = await checkLatestApkRelease();
      setUpdateInfo(res);
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="radio-options-title"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#0B1222] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden max-h-[88vh] flex flex-col">
        <div className="sm:hidden pt-3 pb-1">
          <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <Timer className="w-5 h-5 text-emerald-500" aria-hidden="true" />
            <h2
              id="radio-options-title"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              BD FM Radio Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Sleep Timer */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-sm font-medium text-slate-900 dark:text-white">
                Sleep Timer
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {sleepMinutesLeft !== null ? `${sleepMinutesLeft} min left` : 'Off'}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {TIMER_PRESETS.map((preset) => {
                const isSelected =
                  (preset.value === null && sleepMinutesLeft === null) ||
                  (preset.value !== null && sleepMinutesLeft === preset.value);
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onSetSleepTimer(preset.value)}
                    className={`min-h-[44px] rounded-2xl border text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : 'bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Wake-Up FM Alarm */}
          <div className="pt-4 border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-sm font-medium text-slate-900 dark:text-white block">
                Wake-Up Radio Alarm
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Auto-start active channel at set time
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                type="time"
                value={alarmTime}
                onChange={(e) => onChangeAlarmTime(e.target.value)}
                aria-label="Wake-up radio alarm time"
                className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 text-xs font-mono text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={onToggleAlarm}
                aria-pressed={alarmEnabled}
                className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  alarmEnabled
                    ? 'bg-emerald-500 border-emerald-500 text-white'
                    : 'bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                }`}
              >
                <AlarmClock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{alarmEnabled ? 'On' : 'Off'}</span>
              </button>
            </div>
          </div>

          {/* Sound Quality & Loudness Boost */}
          <div className="pt-4 border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <span className="text-sm font-medium text-slate-900 dark:text-white block">
                Loudness Boost
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                HD mastering with safe peak limiter
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleLoudnessBoost}
              aria-pressed={loudnessBoost}
              className={`min-h-[44px] px-4 py-2 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors whitespace-nowrap ${
                loudnessBoost
                  ? 'bg-emerald-500 border-emerald-500 text-white'
                  : 'bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{loudnessBoost ? 'HD Boost On' : 'Standard'}</span>
            </button>
          </div>

          {/* Auto-Skip Offline Stations */}
          <div className="pt-4 border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <span className="text-sm font-medium text-slate-900 dark:text-white block">
                Auto-Skip Offline Channels
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Jump to next live channel if a feed drops
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleAutoSkipOffline}
              aria-pressed={autoSkipOffline}
              className={`min-h-[40px] px-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
                autoSkipOffline
                  ? 'bg-emerald-500 border-emerald-500 text-white'
                  : 'bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
              }`}
            >
              <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{autoSkipOffline ? 'On' : 'Off'}</span>
            </button>
          </div>

          {/* Sound Equalizer */}
          <div className="pt-4 border-t border-slate-200 dark:border-white/10">
            <span className="text-sm font-medium text-slate-900 dark:text-white block mb-2.5">
              Equalizer
            </span>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { id: 'flat', label: 'Flat' },
                  { id: 'warm-bass', label: 'Bass' },
                  { id: 'vocal', label: 'Vocal' },
                  { id: 'late-night', label: 'Night' },
                ] as const
              ).map((eq) => (
                <button
                  key={eq.id}
                  type="button"
                  onClick={() => onChangeEqPreset(eq.id)}
                  className={`min-h-[42px] rounded-2xl border text-xs font-medium transition-colors ${
                    eqPreset === eq.id
                      ? 'bg-emerald-500 border-emerald-500 text-white'
                      : 'bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {eq.label}
                </button>
              ))}
            </div>
          </div>

          {/* Audio Signal Source */}
          <div className="pt-4 border-t border-slate-200 dark:border-white/10">
            <span className="text-sm font-medium text-slate-900 dark:text-white block mb-2.5">
              Signal Source
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeAudioMode('auto')}
                className={`min-h-[44px] px-3 py-2 rounded-2xl text-xs font-medium flex items-center justify-center gap-1.5 border transition-colors ${
                  audioMode === 'auto'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                }`}
              >
                {audioMode === 'auto' && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>Live BD Streams</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeAudioMode('studio-synth')}
                className={`min-h-[44px] px-3 py-2 rounded-2xl text-xs font-medium flex items-center justify-center gap-1.5 border transition-colors ${
                  audioMode === 'studio-synth'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400'
                }`}
              >
                {audioMode === 'studio-synth' && (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Offline Ambient</span>
              </button>
            </div>
          </div>

          {/* Theme */}
          <div className="pt-4 border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-4">
            <span className="text-sm font-medium text-slate-900 dark:text-white">
              Appearance
            </span>
            <button
              type="button"
              onClick={onToggleTheme}
              className="min-h-[44px] px-4 py-2 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-2 shrink-0"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>Light Mode</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                  <span>Dark Mode</span>
                </>
              )}
            </button>
          </div>

          {/* Background Battery Optimization (Android APK) */}
          {isNativeAndroid && (
            <div className="pt-4 border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-sm font-medium text-slate-900 dark:text-white block">
                  Background Battery Mode
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {batteryUnrestricted
                    ? 'Unrestricted — steady screen-off playback'
                    : 'Allow unrestricted battery for uninterrupted lock-screen play'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  void fmEngine.requestUnrestrictedBattery().then(() => {
                    window.setTimeout(() => {
                      void fmEngine.getBatteryOptimizationStatus().then(setBatteryUnrestricted);
                    }, 1200);
                  });
                }}
                className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
                  batteryUnrestricted
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 dark:text-emerald-400'
                    : 'bg-emerald-500 border-emerald-500 text-white'
                }`}
              >
                <BatteryCharging className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{batteryUnrestricted ? 'Unrestricted' : 'Allow'}</span>
              </button>
            </div>
          )}

          {/* Channel Manifest Sync & App Version Check */}
          <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-sm font-medium text-slate-900 dark:text-white block">
                  Channel List Sync
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {syncNote || 'Update stream URLs without reinstalling'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleSyncChannels()}
                disabled={syncingChannels}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-emerald-500 ${syncingChannels ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Sync</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                <Smartphone className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  BD FM Radio v{APP_VERSION}
                  {updateInfo
                    ? updateInfo.status === 'update-available'
                      ? ` · v${updateInfo.latestVersion} ready`
                      : updateInfo.status === 'up-to-date'
                        ? ' · Up to date'
                        : ' · Release check offline'
                    : ''}
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleCheckUpdate()}
                disabled={checkingUpdate}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0 disabled:opacity-50"
              >
                {checkingUpdate ? 'Checking...' : 'Check Version'}
              </button>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-white/10 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
