package com.deshwave.fm;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

public class RadioPlaybackService extends Service {

    public static final String ACTION_START_OR_UPDATE = "com.deshwave.fm.ACTION_START_OR_UPDATE";
    public static final String ACTION_STOP = "com.deshwave.fm.ACTION_STOP";
    public static final String ACTION_TOGGLE = "com.deshwave.fm.ACTION_TOGGLE";
    public static final String ACTION_NEXT = "com.deshwave.fm.ACTION_NEXT";
    public static final String ACTION_PREV = "com.deshwave.fm.ACTION_PREV";

    public static final String EXTRA_STATION_NAME = "stationName";
    public static final String EXTRA_FREQUENCY = "frequency";
    public static final String EXTRA_SHOW_TITLE = "showTitle";
    public static final String EXTRA_IS_PLAYING = "isPlaying";

    private static final String CHANNEL_ID = "bd_fm_radio_playback";
    private static final int NOTIFICATION_ID = 1088;

    public interface ActionListener {
        void onMediaAction(String action);
    }

    private static volatile boolean sIsPlaying = false;
    private static volatile ActionListener sActionListener = null;

    public static boolean isActivelyPlaying() {
        return sIsPlaying;
    }

    public static void setActionListener(ActionListener listener) {
        sActionListener = listener;
    }

    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private boolean pausedByTransientLoss = false;

    private String currentStationName = "BD FM Radio";
    private String currentFrequency = "88.0 MHz";
    private String currentShowTitle = "Live Bangladesh Broadcast";
    private boolean currentIsPlaying = false;

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            pausedByTransientLoss = false;
            dispatchAction("pause");
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
                || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            if (currentIsPlaying) {
                pausedByTransientLoss = true;
                dispatchAction("pause");
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            if (pausedByTransientLoss) {
                pausedByTransientLoss = false;
                dispatchAction("play");
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);

        PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BDFMRadio::PlaybackWakeLock");
            wakeLock.setReferenceCounted(false);
        }

        WifiManager wifiManager = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wifiManager != null) {
            int wifiMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wifiManager.createWifiLock(wifiMode, "BDFMRadio::PlaybackWifiLock");
            wifiLock.setReferenceCounted(false);
        }

        mediaSession = new MediaSession(this, "BDFMRadioSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                dispatchAction("play");
            }

            @Override
            public void onPause() {
                dispatchAction("pause");
            }

            @Override
            public void onSkipToNext() {
                dispatchAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                dispatchAction("prev");
            }

            @Override
            public void onStop() {
                dispatchAction("stop");
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START_OR_UPDATE;

        if (ACTION_STOP.equals(action)) {
            stopPlaybackAndService();
            return START_NOT_STICKY;
        }

        if (ACTION_TOGGLE.equals(action)) {
            dispatchAction(currentIsPlaying ? "pause" : "play");
            return START_STICKY;
        }

        if (ACTION_NEXT.equals(action)) {
            dispatchAction("next");
            return START_STICKY;
        }

        if (ACTION_PREV.equals(action)) {
            dispatchAction("prev");
            return START_STICKY;
        }

        if (intent != null) {
            String name = intent.getStringExtra(EXTRA_STATION_NAME);
            String freq = intent.getStringExtra(EXTRA_FREQUENCY);
            String show = intent.getStringExtra(EXTRA_SHOW_TITLE);
            if (name != null && !name.isEmpty()) currentStationName = name;
            if (freq != null && !freq.isEmpty()) currentFrequency = freq;
            if (show != null && !show.isEmpty()) currentShowTitle = show;
            currentIsPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, true);
        } else {
            currentIsPlaying = true;
        }

        sIsPlaying = currentIsPlaying;

        if (currentIsPlaying) {
            acquireLocksAndFocus();
        } else {
            releaseLocksOnly();
        }

        updateMediaSessionState();
        Notification notification = buildNotification();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        return START_STICKY;
    }

    private void dispatchAction(String action) {
        ActionListener listener = sActionListener;
        if (listener != null) {
            listener.onMediaAction(action);
        }
    }

    private void acquireLocksAndFocus() {
        if (wakeLock != null && !wakeLock.isHeld()) {
            try {
                wakeLock.acquire();
            } catch (Exception ignored) {
            }
        }
        if (wifiLock != null && !wifiLock.isHeld()) {
            try {
                wifiLock.acquire();
            } catch (Exception ignored) {
            }
        }
        if (audioManager != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (audioFocusRequest == null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build();
                    audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                            .setAudioAttributes(attrs)
                            .setOnAudioFocusChangeListener(focusChangeListener)
                            .build();
                }
                audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                audioManager.requestAudioFocus(
                        focusChangeListener,
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN
                );
            }
        }
    }

    private void releaseLocksOnly() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {
            }
        }
        if (wifiLock != null && wifiLock.isHeld()) {
            try {
                wifiLock.release();
            } catch (Exception ignored) {
            }
        }
    }

    private void abandonFocus() {
        if (audioManager != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            } else {
                audioManager.abandonAudioFocus(focusChangeListener);
            }
        }
    }

    private void updateMediaSessionState() {
        if (mediaSession == null) return;

        long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_STOP;

        int state = currentIsPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        PlaybackState playbackState = new PlaybackState.Builder()
                .setActions(actions)
                .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1.0f)
                .build();
        mediaSession.setPlaybackState(playbackState);

        MediaMetadata metadata = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, currentStationName + " (" + currentFrequency + ")")
                .putString(MediaMetadata.METADATA_KEY_ARTIST, currentShowTitle)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, "BD FM Radio")
                .build();
        mediaSession.setMetadata(metadata);
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        PendingIntent prevIntent = PendingIntent.getService(
                this,
                1,
                new Intent(this, RadioPlaybackService.class).setAction(ACTION_PREV),
                piFlags
        );
        PendingIntent toggleIntent = PendingIntent.getService(
                this,
                2,
                new Intent(this, RadioPlaybackService.class).setAction(ACTION_TOGGLE),
                piFlags
        );
        PendingIntent nextIntent = PendingIntent.getService(
                this,
                3,
                new Intent(this, RadioPlaybackService.class).setAction(ACTION_NEXT),
                piFlags
        );

        Notification.Action prevAction = new Notification.Action.Builder(
                android.R.drawable.ic_media_previous,
                "Previous",
                prevIntent
        ).build();

        Notification.Action playPauseAction = new Notification.Action.Builder(
                currentIsPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                currentIsPlaying ? "Pause" : "Play",
                toggleIntent
        ).build();

        Notification.Action nextAction = new Notification.Action.Builder(
                android.R.drawable.ic_media_next,
                "Next",
                nextIntent
        ).build();

        Notification.MediaStyle mediaStyle = new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);

        return builder
                .setSmallIcon(R.drawable.ic_radio_notif)
                .setContentTitle(currentStationName + " · " + currentFrequency)
                .setContentText(currentShowTitle)
                .setSubText("BD FM Radio")
                .setContentIntent(contentIntent)
                .setOngoing(currentIsPlaying)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(prevAction)
                .addAction(playPauseAction)
                .addAction(nextAction)
                .setStyle(mediaStyle)
                .build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "BD FM Radio Playback",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Lock screen and background live radio playback controls");
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void stopPlaybackAndService() {
        sIsPlaying = false;
        currentIsPlaying = false;
        releaseLocksOnly();
        abandonFocus();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopPlaybackAndService();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        sIsPlaying = false;
        releaseLocksOnly();
        abandonFocus();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
