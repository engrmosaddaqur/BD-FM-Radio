package com.deshwave.fm;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.audiofx.Equalizer;
import android.media.audiofx.LoudnessEnhancer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.content.ContextCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.TransferListener;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import org.json.JSONArray;
import org.json.JSONObject;

public class RadioPlaybackService extends Service {

    public static final String ACTION_START_OR_UPDATE = "com.deshwave.fm.ACTION_START_OR_UPDATE";
    public static final String ACTION_PLAY_NATIVE = "com.deshwave.fm.ACTION_PLAY_NATIVE";
    public static final String ACTION_PLAY_YOUTUBE = "com.deshwave.fm.ACTION_PLAY_YOUTUBE";
    public static final String ACTION_PAUSE_NATIVE = "com.deshwave.fm.ACTION_PAUSE_NATIVE";
    public static final String ACTION_SET_QUEUE = "com.deshwave.fm.ACTION_SET_QUEUE";
    public static final String ACTION_SET_YT_PLAYLIST = "com.deshwave.fm.ACTION_SET_YT_PLAYLIST";
    public static final String ACTION_SET_AUDIO_PARAMS = "com.deshwave.fm.ACTION_SET_AUDIO_PARAMS";
    public static final String ACTION_STOP = "com.deshwave.fm.ACTION_STOP";
    public static final String ACTION_USER_STOP = "com.deshwave.fm.ACTION_USER_STOP";
    public static final String ACTION_TOGGLE = "com.deshwave.fm.ACTION_TOGGLE";
    public static final String ACTION_NEXT = "com.deshwave.fm.ACTION_NEXT";
    public static final String ACTION_PREV = "com.deshwave.fm.ACTION_PREV";

    public static final String EXTRA_STATION_ID = "stationId";
    public static final String EXTRA_STATION_NAME = "stationName";
    public static final String EXTRA_FREQUENCY = "frequency";
    public static final String EXTRA_SHOW_TITLE = "showTitle";
    public static final String EXTRA_STREAM_URL = "streamUrl";
    public static final String EXTRA_FALLBACK_URL = "fallbackStreamUrl";
    public static final String EXTRA_IS_TV_AUDIO = "isTvAudio";
    public static final String EXTRA_IS_YOUTUBE = "isYouTube";
    public static final String EXTRA_IN_PLAYLIST = "inPlaylist";
    public static final String EXTRA_YOUTUBE_VIDEO_ID = "youtubeVideoId";
    public static final String EXTRA_IS_PLAYING = "isPlaying";
    public static final String EXTRA_IS_BUFFERING = "isBuffering";
    public static final String EXTRA_QUEUE_JSON = "queueJson";
    public static final String EXTRA_PLAYLIST_JSON = "playlistJson";
    public static final String EXTRA_PLAYLIST_REPEAT = "playlistRepeat";
    public static final String EXTRA_VOLUME = "volume";
    public static final String EXTRA_IS_MUTED = "isMuted";
    public static final String EXTRA_EQ_PRESET = "eqPreset";
    public static final String EXTRA_LOUDNESS_BOOST = "loudnessBoost";
    public static final String EXTRA_AUTO_SKIP = "autoSkipOffline";

    private static final String CHANNEL_ID = "bd_fm_radio_playback";
    private static final int NOTIFICATION_ID = 1088;
    private static final String PREFS_NAME = "BDFMRadioPrefs";
    private static final String STREAM_USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

    public static class StationEntry {
        public String id;
        public String name;
        public String frequency;
        public String showTitle;
        public String streamUrl;
        public String fallbackStreamUrl;
        public boolean isTvAudio;
        public boolean isYouTube;
        public String youtubeVideoId;
    }

    public interface ServiceEventListener {
        void onMediaAction(String action);
        void onNativeStateChanged(
                String stationId,
                boolean isPlaying,
                boolean isBuffering,
                String liveTitle,
                String errorMessage,
                boolean fallbackToWebYouTube
        );
    }

    private static final class DualHttpDataSource implements DataSource {
        private final DataSource primary;
        private final DataSource fallback;
        private DataSource active;

        DualHttpDataSource(DataSource primary, DataSource fallback) {
            this.primary = primary;
            this.fallback = fallback;
        }

        @Override
        public void addTransferListener(TransferListener transferListener) {
            primary.addTransferListener(transferListener);
            fallback.addTransferListener(transferListener);
        }

        @Override
        public long open(DataSpec dataSpec) throws IOException {
            try {
                active = primary;
                return primary.open(dataSpec);
            } catch (IOException primaryError) {
                try {
                    primary.close();
                } catch (Exception ignored) {
                }
                String host = dataSpec.uri != null && dataSpec.uri.getHost() != null
                        ? dataSpec.uri.getHost().toLowerCase()
                        : "";
                if (host.endsWith("emonsa4.workers.dev") || host.contains("jagobd")) {
                    throw primaryError;
                }
                active = fallback;
                return fallback.open(dataSpec);
            }
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            if (active == null) {
                throw new IOException("DataSource not opened");
            }
            return active.read(buffer, offset, length);
        }

        @Override
        public Uri getUri() {
            return active != null ? active.getUri() : primary.getUri();
        }

        @Override
        public Map<String, List<String>> getResponseHeaders() {
            return active != null ? active.getResponseHeaders() : Collections.emptyMap();
        }

        @Override
        public void close() throws IOException {
            if (active != null) {
                try {
                    active.close();
                } finally {
                    active = null;
                }
            }
        }
    }

    private static volatile boolean sIsPlaying = false;
    private static volatile boolean sIsBuffering = false;
    private static volatile boolean sSessionActive = false;
    private static volatile String sCurrentStationId = "";
    private static volatile String sLiveTitle = "";
    private static volatile ServiceEventListener sEventListener = null;

    public static boolean isActivelyPlaying() {
        return sIsPlaying;
    }

    public static boolean isSessionActive() {
        return sSessionActive || sIsPlaying;
    }

    public static String getCurrentStationId() {
        return sCurrentStationId;
    }

    public static boolean isCurrentlyBuffering() {
        return sIsBuffering;
    }

    public static String getCurrentLiveTitle() {
        return sLiveTitle;
    }

    public static void setEventListener(ServiceEventListener listener) {
        sEventListener = listener;
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService ytExecutor = Executors.newSingleThreadExecutor();
    private final List<StationEntry> queue = new ArrayList<>();
    private final List<StationEntry> ytPlaylistQueue = new ArrayList<>();
    private String ytPlaylistRepeat = "all";
    private boolean currentInPlaylist = false;

    private MediaSession mediaSession;
    private ExoPlayer exoPlayer;
    private OkHttpClient okHttpClient;
    private OkHttpClient streamOkHttpClient;
    private volatile String dynamicStreamUserAgent = STREAM_USER_AGENT;
    private LoudnessEnhancer loudnessEnhancer;
    private Equalizer equalizer;
    private int attachedAudioSessionId = C.AUDIO_SESSION_ID_UNSET;

    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private boolean hasAudioFocus = false;
    private boolean pausedByTransientFocus = false;

    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private boolean networkCallbackRegistered = false;
    private boolean waitingForNetwork = false;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private Bitmap largeIconBitmap;

    private String currentStationId = "radio-foorti-880";
    private String currentStationName = "BD FM Radio";
    private String currentFrequency = "88.0 MHz";
    private String currentShowTitle = "Live Bangladesh Broadcast";
    private String currentLiveIcyTitle = "";
    private String currentStreamUrl = "";
    private String currentFallbackUrl = "";
    private boolean currentIsTvAudio = false;
    private boolean currentIsYouTube = false;
    private String currentYoutubeVideoId = "";

    private boolean nativePlayerMode = false;
    private boolean isSwitchingStation = false;
    private boolean triedFallback = false;
    private int sameChannelRetryCount = 0;
    private int consecutiveErrorSkips = 0;
    private long activeLoadToken = 0L;
    private Runnable pendingRetryRunnable = null;

    private boolean isServiceInForeground = false;
    private boolean lastOngoingState = false;
    private String lastMetaKey = "";

    private boolean currentIsPlaying = false;
    private boolean currentIsBuffering = false;
    private float currentVolume = 0.95f;
    private boolean currentIsMuted = false;
    private String currentEqPreset = "flat";
    private boolean currentLoudnessBoost = true;
    private boolean currentAutoSkipOffline = true;

    private final BroadcastReceiver becomingNoisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                if (currentIsPlaying) {
                    handleRemotePause();
                }
            }
        }
    };

    private final AudioManager.OnAudioFocusChangeListener audioFocusChangeListener = focusChange -> {
        if (!nativePlayerMode) return;
        if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            hasAudioFocus = true;
            if (exoPlayer != null) {
                exoPlayer.setVolume(currentIsMuted ? 0f : currentVolume);
            }
            if (pausedByTransientFocus) {
                pausedByTransientFocus = false;
                if (currentStreamUrl != null && !currentStreamUrl.isEmpty()) {
                    currentIsPlaying = true;
                    currentIsBuffering = true;
                    sIsPlaying = true;
                    sIsBuffering = true;
                    acquireLocks();
                    if (exoPlayer != null && exoPlayer.getPlaybackState() == Player.STATE_READY) {
                        exoPlayer.setPlayWhenReady(true);
                        if (exoPlayer.isCurrentMediaItemLive()) {
                            exoPlayer.seekToDefaultPosition();
                        }
                        currentIsBuffering = false;
                        sIsBuffering = false;
                    } else {
                        startExoMediaItem(currentStreamUrl);
                    }
                    syncForegroundAndWidgets();
                    emitNativeState(null);
                }
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            if (exoPlayer != null && !currentIsMuted) {
                exoPlayer.setVolume(Math.max(0.12f, currentVolume * 0.25f));
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (currentIsPlaying) {
                pausedByTransientFocus = true;
                if (exoPlayer != null) {
                    exoPlayer.setPlayWhenReady(false);
                }
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            hasAudioFocus = false;
            pausedByTransientFocus = false;
            if (currentIsPlaying) {
                handleRemotePause();
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        restoreStateFromPrefs();

        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);

        try {
            largeIconBitmap = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
        } catch (Exception ignored) {
            largeIconBitmap = null;
        }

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

        ContextCompat.registerReceiver(
                this,
                becomingNoisyReceiver,
                new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                ContextCompat.RECEIVER_NOT_EXPORTED
        );

        registerNetworkMonitor();

        mediaSession = new MediaSession(this, "BDFMRadioSession");
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            mediaSession.setFlags(
                    MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
            );
        }
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                handleRemotePlay();
            }

            @Override
            public void onPause() {
                handleRemotePause();
            }

            @Override
            public void onSkipToNext() {
                handleRemoteStep(1);
            }

            @Override
            public void onSkipToPrevious() {
                handleRemoteStep(-1);
            }

            @Override
            public void onStop() {
                dispatchAction("stop");
                stopPlaybackAndService();
            }
        }, mainHandler);
        mediaSession.setActive(true);
    }

    private void registerNetworkMonitor() {
        try {
            connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    mainHandler.post(() -> {
                        if (nativePlayerMode
                                && waitingForNetwork
                                && currentIsPlaying
                                && !pausedByTransientFocus
                                && currentStreamUrl != null
                                && !currentStreamUrl.isEmpty()) {
                            waitingForNetwork = false;
                            sameChannelRetryCount = 0;
                            currentIsBuffering = true;
                            sIsBuffering = true;
                            syncForegroundAndWidgets();
                            emitNativeState(null);
                            startExoMediaItem(currentStreamUrl);
                        }
                    });
                }
            };
            NetworkRequest req = new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build();
            connectivityManager.registerNetworkCallback(req, networkCallback);
            networkCallbackRegistered = true;
        } catch (Exception ignored) {
            networkCallbackRegistered = false;
        }
    }

    private boolean isNetworkAvailable() {
        if (connectivityManager == null) return true;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network activeNet = connectivityManager.getActiveNetwork();
                if (activeNet == null) return false;
                NetworkCapabilities caps = connectivityManager.getNetworkCapabilities(activeNet);
                return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            }
            android.net.NetworkInfo info = connectivityManager.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Exception ignored) {
            return true;
        }
    }

    private boolean requestRadioAudioFocus() {
        if (hasAudioFocus) return true;
        if (audioManager == null) {
            audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        }
        if (audioManager == null) return true;

        int res;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                android.media.AudioAttributes attrs = new android.media.AudioAttributes.Builder()
                        .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                        .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setAcceptsDelayedFocusGain(true)
                        .setWillPauseWhenDucked(false)
                        .setOnAudioFocusChangeListener(audioFocusChangeListener, mainHandler)
                        .build();
            }
            res = audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            res = audioManager.requestAudioFocus(
                    audioFocusChangeListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
            );
        }
        hasAudioFocus = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
        return hasAudioFocus || res == AudioManager.AUDIOFOCUS_REQUEST_DELAYED;
    }

    private void abandonRadioAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            } else {
                audioManager.abandonAudioFocus(audioFocusChangeListener);
            }
        } catch (Exception ignored) {
        }
        hasAudioFocus = false;
        pausedByTransientFocus = false;
    }

    private OkHttpClient ensureOkHttpClient() {
        if (okHttpClient == null) {
            okHttpClient = new OkHttpClient.Builder()
                    .connectTimeout(12, TimeUnit.SECONDS)
                    .readTimeout(20, TimeUnit.SECONDS)
                    .followRedirects(true)
                    .followSslRedirects(true)
                    .retryOnConnectionFailure(true)
                    .build();
        }
        return okHttpClient;
    }

    private OkHttpClient ensureStreamOkHttpClient() {
        if (streamOkHttpClient == null) {
            ensureOkHttpClient();
            streamOkHttpClient = okHttpClient.newBuilder()
                    .addInterceptor(chain -> {
                        Request original = chain.request();
                        String host = original.url().host().toLowerCase();
                        Request.Builder b = original.newBuilder();
                        if ((host.endsWith("googlevideo.com") || host.contains("youtube.com"))
                                && dynamicStreamUserAgent != null
                                && !dynamicStreamUserAgent.isEmpty()) {
                            b.header("User-Agent", dynamicStreamUserAgent);
                        } else if (host.endsWith("emonsa4.workers.dev")) {
                            b.header("User-Agent", STREAM_USER_AGENT);
                            b.header("Referer", "https://obiramtvlive.pages.dev/");
                            b.header("Origin", "https://obiramtvlive.pages.dev");
                        } else if (host.endsWith("jagobd.com.bd") || host.contains("jagobd")) {
                            b.header("User-Agent", STREAM_USER_AGENT);
                            b.header("Referer", "https://www.jagobd.com/");
                        }
                        return chain.proceed(b.build());
                    })
                    .build();
        }
        return streamOkHttpClient;
    }

    private void ensureExoPlayer() {
        if (exoPlayer != null) return;

        ensureStreamOkHttpClient();

        final OkHttpDataSource.Factory okHttpFactory = new OkHttpDataSource.Factory(streamOkHttpClient)
                .setUserAgent(STREAM_USER_AGENT);
        final DefaultHttpDataSource.Factory legacyHttpFactory = new DefaultHttpDataSource.Factory()
                .setUserAgent(STREAM_USER_AGENT)
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(12000)
                .setReadTimeoutMs(20000);

        DataSource.Factory dualFactory = () -> new DualHttpDataSource(
                okHttpFactory.createDataSource(),
                legacyHttpFactory.createDataSource()
        );

        DefaultTrackSelector trackSelector = new DefaultTrackSelector(this);
        trackSelector.setParameters(
                trackSelector.buildUponParameters()
                        .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true)
                        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                        .build()
        );

        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(15000, 45000, 1500, 3000)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();

        exoPlayer = new ExoPlayer.Builder(this)
                .setTrackSelector(trackSelector)
                .setLoadControl(loadControl)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(dualFactory))
                .build();

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();
        // AudioFocus is managed explicitly across station switches so Next/Prev never flickers focus
        exoPlayer.setAudioAttributes(audioAttributes, false);
        exoPlayer.setWakeMode(C.WAKE_MODE_NETWORK);
        exoPlayer.setVolume(currentIsMuted ? 0f : currentVolume);

        exoPlayer.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (!nativePlayerMode) return;
                if (playbackState == Player.STATE_BUFFERING) {
                    if (currentIsPlaying && !currentIsBuffering) {
                        currentIsBuffering = true;
                        sIsBuffering = true;
                        syncForegroundAndWidgets();
                        emitNativeState(null);
                    }
                } else if (playbackState == Player.STATE_READY) {
                    isSwitchingStation = false;
                    consecutiveErrorSkips = 0;
                    sameChannelRetryCount = 0;
                    waitingForNetwork = false;
                    currentIsBuffering = false;
                    sIsBuffering = false;
                    if (!pausedByTransientFocus) {
                        currentIsPlaying = exoPlayer.getPlayWhenReady();
                        sIsPlaying = currentIsPlaying;
                    }
                    applyAudioEffects();
                    syncForegroundAndWidgets();
                    emitNativeState(null);
                } else if (playbackState == Player.STATE_ENDED) {
                    if (currentIsPlaying && !pausedByTransientFocus && !isSwitchingStation) {
                        if (currentIsYouTube && currentInPlaylist && !ytPlaylistQueue.isEmpty()) {
                            if ("one".equals(ytPlaylistRepeat) && currentStreamUrl != null && !currentStreamUrl.isEmpty()) {
                                startExoMediaItem(currentStreamUrl);
                            } else {
                                stepPlaylistNative(1, true);
                            }
                        } else if (currentIsYouTube && !queue.isEmpty()) {
                            stepQueueNative(1);
                        } else if (currentStreamUrl != null && !currentStreamUrl.isEmpty()) {
                            scheduleSameChannelRetry(activeLoadToken, 1000L);
                        }
                    }
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (!nativePlayerMode) return;
                if (!isPlaying) {
                    // Keep steady state during station switches, buffering, or transient phone call focus loss
                    if (isSwitchingStation
                            || pausedByTransientFocus
                            || waitingForNetwork
                            || exoPlayer.getPlaybackState() != Player.STATE_READY) {
                        return;
                    }
                    if (!exoPlayer.getPlayWhenReady() && currentIsPlaying) {
                        currentIsPlaying = false;
                        currentIsBuffering = false;
                        sIsPlaying = false;
                        sIsBuffering = false;
                        releaseLocks();
                        syncForegroundAndWidgets();
                        emitNativeState(null);
                    }
                    return;
                }
                isSwitchingStation = false;
                waitingForNetwork = false;
                currentIsPlaying = true;
                currentIsBuffering = false;
                sIsPlaying = true;
                sIsBuffering = false;
                acquireLocks();
                syncForegroundAndWidgets();
                emitNativeState(null);
            }

            @Override
            public void onMediaMetadataChanged(androidx.media3.common.MediaMetadata mediaMetadata) {
                if (!nativePlayerMode) return;
                CharSequence rawTitle = mediaMetadata.title;
                if (rawTitle != null) {
                    String nextTitle = rawTitle.toString().trim();
                    if (!nextTitle.isEmpty()
                            && !nextTitle.equalsIgnoreCase(currentStationName)
                            && !nextTitle.equals(currentLiveIcyTitle)) {
                        currentLiveIcyTitle = nextTitle;
                        sLiveTitle = nextTitle;
                        syncForegroundAndWidgets();
                        emitNativeState(null);
                    }
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                if (!nativePlayerMode || !currentIsPlaying) return;

                if (!isNetworkAvailable()) {
                    isSwitchingStation = false;
                    waitingForNetwork = true;
                    currentIsBuffering = true;
                    sIsBuffering = true;
                    syncForegroundAndWidgets();
                    emitNativeState("Waiting for internet connection...");
                    return;
                }

                if (currentIsYouTube) {
                    if (sameChannelRetryCount < 1 && !currentYoutubeVideoId.isEmpty()) {
                        sameChannelRetryCount++;
                        final long retryToken = activeLoadToken;
                        final String videoId = currentYoutubeVideoId;
                        final OkHttpClient client = ensureOkHttpClient();
                        currentIsBuffering = true;
                        sIsBuffering = true;
                        syncForegroundAndWidgets();
                        ytExecutor.execute(() -> {
                            YouTubeStreamResolver.ResolvedAudio reResolved =
                                    YouTubeStreamResolver.resolveAudioStream(client, videoId);
                            mainHandler.post(() -> {
                                if (retryToken != activeLoadToken || !currentIsPlaying) {
                                    return;
                                }
                                if (reResolved != null && reResolved.streamUrl != null && !reResolved.streamUrl.isEmpty()) {
                                    currentStreamUrl = reResolved.streamUrl;
                                    dynamicStreamUserAgent = (reResolved.userAgent != null && !reResolved.userAgent.isEmpty())
                                            ? reResolved.userAgent
                                            : STREAM_USER_AGENT;
                                    startExoMediaItem(reResolved.streamUrl);
                                } else {
                                    nativePlayerMode = false;
                                    isSwitchingStation = false;
                                    if (exoPlayer != null) {
                                        exoPlayer.setPlayWhenReady(false);
                                        exoPlayer.stop();
                                    }
                                    requestRadioAudioFocus();
                                    syncForegroundAndWidgets();
                                    emitNativeState(null, true);
                                }
                            });
                        });
                        return;
                    }
                    nativePlayerMode = false;
                    isSwitchingStation = false;
                    sameChannelRetryCount = 0;
                    if (exoPlayer != null) {
                        exoPlayer.setPlayWhenReady(false);
                        exoPlayer.stop();
                    }
                    requestRadioAudioFocus();
                    syncForegroundAndWidgets();
                    emitNativeState(null, true);
                    return;
                }

                boolean isTerminalHttpCode = false;
                Throwable cause = error.getCause();
                while (cause != null) {
                    if (cause instanceof HttpDataSource.InvalidResponseCodeException) {
                        int code = ((HttpDataSource.InvalidResponseCodeException) cause).responseCode;
                        if (code == 403 || code == 404 || code == 410) {
                            isTerminalHttpCode = true;
                        }
                        break;
                    }
                    cause = cause.getCause();
                }

                if (!isTerminalHttpCode && sameChannelRetryCount < 4) {
                    sameChannelRetryCount++;
                    long delayMs = sameChannelRetryCount * 1400L;
                    currentIsBuffering = true;
                    sIsBuffering = true;
                    syncForegroundAndWidgets();
                    scheduleSameChannelRetry(activeLoadToken, delayMs);
                    return;
                }

                if (!triedFallback
                        && currentFallbackUrl != null
                        && !currentFallbackUrl.isEmpty()
                        && !currentFallbackUrl.equals(currentStreamUrl)) {
                    triedFallback = true;
                    sameChannelRetryCount = 0;
                    currentIsBuffering = true;
                    sIsBuffering = true;
                    startExoMediaItem(currentFallbackUrl);
                    return;
                }

                if (currentAutoSkipOffline && queue.size() > 1 && consecutiveErrorSkips < 3) {
                    consecutiveErrorSkips++;
                    stepQueueNative(1);
                    return;
                }

                isSwitchingStation = false;
                consecutiveErrorSkips = 0;
                sameChannelRetryCount = 0;
                currentIsPlaying = false;
                currentIsBuffering = false;
                sIsPlaying = false;
                sIsBuffering = false;
                releaseLocks();
                abandonRadioAudioFocus();
                syncForegroundAndWidgets();
                emitNativeState("This channel stream is temporarily offline.");
            }
        });
    }

    private void cancelPendingRetry() {
        if (pendingRetryRunnable != null) {
            mainHandler.removeCallbacks(pendingRetryRunnable);
            pendingRetryRunnable = null;
        }
    }

    private void scheduleSameChannelRetry(final long token, long delayMs) {
        cancelPendingRetry();
        final String retryUrl = triedFallback && currentFallbackUrl != null && !currentFallbackUrl.isEmpty()
                ? currentFallbackUrl
                : currentStreamUrl;
        pendingRetryRunnable = () -> {
            pendingRetryRunnable = null;
            if (!nativePlayerMode || !currentIsPlaying || token != activeLoadToken || pausedByTransientFocus) {
                return;
            }
            if (retryUrl != null && !retryUrl.isEmpty()) {
                startExoMediaItem(retryUrl);
            }
        };
        mainHandler.postDelayed(pendingRetryRunnable, delayMs);
    }

    private void startExoMediaItem(String url) {
        if (url == null || url.isEmpty()) return;
        ensureExoPlayer();
        MediaItem.Builder builder = new MediaItem.Builder().setUri(url);
        if (url.toLowerCase().contains(".m3u8")) {
            builder.setMimeType(MimeTypes.APPLICATION_M3U8);
        }
        exoPlayer.setVolume(currentIsMuted ? 0f : currentVolume);
        exoPlayer.setMediaItem(builder.build());
        exoPlayer.prepare();
        exoPlayer.setPlayWhenReady(true);
    }

    private void applyAudioEffects() {
        if (exoPlayer == null) return;
        int sessionId = exoPlayer.getAudioSessionId();
        if (sessionId == C.AUDIO_SESSION_ID_UNSET || sessionId <= 0) return;

        if (sessionId != attachedAudioSessionId) {
            releaseAudioEffects();
            attachedAudioSessionId = sessionId;
        }

        try {
            if (loudnessEnhancer == null) {
                loudnessEnhancer = new LoudnessEnhancer(sessionId);
            }
            loudnessEnhancer.setTargetGain(currentLoudnessBoost ? 650 : 0);
            loudnessEnhancer.setEnabled(currentLoudnessBoost);
        } catch (Throwable ignored) {
            loudnessEnhancer = null;
        }

        try {
            if (equalizer == null) {
                equalizer = new Equalizer(0, sessionId);
            }
            short bands = equalizer.getNumberOfBands();
            short[] range = equalizer.getBandLevelRange();
            short minLvl = range[0];
            short maxLvl = range[1];
            for (short b = 0; b < bands; b++) {
                int centerHz = equalizer.getCenterFreq(b) / 1000;
                int mbGain = 0;
                if ("flat".equals(currentEqPreset)) {
                    mbGain = centerHz < 200 ? 150 : (centerHz > 3000 ? 200 : 120);
                } else if ("warm-bass".equals(currentEqPreset)) {
                    mbGain = centerHz < 250 ? 600 : (centerHz > 3500 ? 50 : -100);
                } else if ("vocal".equals(currentEqPreset)) {
                    mbGain = centerHz < 200 ? -200 : (centerHz <= 4000 ? 520 : 250);
                } else if ("late-night".equals(currentEqPreset)) {
                    mbGain = centerHz < 250 ? 250 : (centerHz > 3500 ? -400 : -100);
                }
                short clamped = (short) Math.max(minLvl, Math.min(maxLvl, mbGain));
                equalizer.setBandLevel(b, clamped);
            }
            equalizer.setEnabled(true);
        } catch (Throwable ignored) {
            equalizer = null;
        }
    }

    private void releaseAudioEffects() {
        attachedAudioSessionId = C.AUDIO_SESSION_ID_UNSET;
        if (loudnessEnhancer != null) {
            try {
                loudnessEnhancer.release();
            } catch (Throwable ignored) {
            }
            loudnessEnhancer = null;
        }
        if (equalizer != null) {
            try {
                equalizer.release();
            } catch (Throwable ignored) {
            }
            equalizer = null;
        }
    }

    private void handleRemotePlay() {
        if (currentIsYouTube && !currentYoutubeVideoId.isEmpty() && (!nativePlayerMode && sEventListener == null)) {
            StationEntry entry = new StationEntry();
            entry.id = currentStationId;
            entry.name = currentStationName;
            entry.frequency = currentFrequency;
            entry.showTitle = currentShowTitle;
            entry.streamUrl = currentStreamUrl;
            entry.isTvAudio = false;
            entry.isYouTube = true;
            entry.youtubeVideoId = currentYoutubeVideoId;
            playYouTubeStation(entry, currentInPlaylist);
            return;
        }
        if (nativePlayerMode || (!currentIsYouTube && !currentStreamUrl.isEmpty())) {
            cancelPendingRetry();
            activeLoadToken++;
            nativePlayerMode = true;
            isSwitchingStation = false;
            triedFallback = false;
            waitingForNetwork = false;
            pausedByTransientFocus = false;
            sameChannelRetryCount = 0;
            currentIsPlaying = true;
            sIsPlaying = true;
            sSessionActive = true;
            acquireLocks();
            requestRadioAudioFocus();
            if (currentIsYouTube
                    && exoPlayer != null
                    && exoPlayer.getPlaybackState() == Player.STATE_READY) {
                currentIsBuffering = false;
                sIsBuffering = false;
                exoPlayer.setVolume(currentIsMuted ? 0f : currentVolume);
                exoPlayer.setPlayWhenReady(true);
                exoPlayer.play();
                syncForegroundAndWidgets();
                emitNativeState(null);
                return;
            }
            currentIsBuffering = true;
            sIsBuffering = true;
            syncForegroundAndWidgets();
            emitNativeState(null);
            startExoMediaItem(currentStreamUrl);
            return;
        }
        currentIsPlaying = true;
        currentIsBuffering = true;
        sIsPlaying = true;
        sIsBuffering = true;
        sSessionActive = true;
        acquireLocks();
        requestRadioAudioFocus();
        syncForegroundAndWidgets();
        dispatchAction("play");
    }

    private void handleRemotePause() {
        cancelPendingRetry();
        activeLoadToken++;
        isSwitchingStation = false;
        waitingForNetwork = false;
        pausedByTransientFocus = false;
        currentIsPlaying = false;
        currentIsBuffering = false;
        sIsPlaying = false;
        sIsBuffering = false;
        sSessionActive = true;
        releaseLocks();
        abandonRadioAudioFocus();
        if (nativePlayerMode) {
            if (exoPlayer != null) {
                exoPlayer.setPlayWhenReady(false);
                exoPlayer.pause();
            }
            syncForegroundAndWidgets();
            emitNativeState(null);
            return;
        }
        syncForegroundAndWidgets();
        dispatchAction("pause");
    }

    private void handleRemoteStep(int direction) {
        if (currentIsYouTube && currentInPlaylist && !ytPlaylistQueue.isEmpty()) {
            consecutiveErrorSkips = 0;
            stepPlaylistNative(direction, false);
            return;
        }
        if (!queue.isEmpty() && (nativePlayerMode || !currentStreamUrl.isEmpty())) {
            consecutiveErrorSkips = 0;
            stepQueueNative(direction);
            return;
        }
        currentIsPlaying = true;
        currentIsBuffering = true;
        sIsPlaying = true;
        sIsBuffering = true;
        sSessionActive = true;
        acquireLocks();
        syncForegroundAndWidgets();
        dispatchAction(direction > 0 ? "next" : "prev");
    }

    private void stepPlaylistNative(int direction, boolean respectRepeatOff) {
        if (ytPlaylistQueue.isEmpty()) return;
        int idx = -1;
        for (int i = 0; i < ytPlaylistQueue.size(); i++) {
            if (ytPlaylistQueue.get(i).id.equals(currentStationId)) {
                idx = i;
                break;
            }
        }
        if (respectRepeatOff && "off".equals(ytPlaylistRepeat) && idx != -1 && idx + direction >= ytPlaylistQueue.size()) {
            handleRemotePause();
            return;
        }
        int nextIdx = idx == -1
                ? (direction > 0 ? 0 : ytPlaylistQueue.size() - 1)
                : (idx + direction + ytPlaylistQueue.size()) % ytPlaylistQueue.size();
        StationEntry next = ytPlaylistQueue.get(nextIdx);
        playYouTubeStation(next, true);
    }

    private void stepQueueNative(int direction) {
        if (queue.isEmpty()) return;
        List<StationEntry> modeList = new ArrayList<>();
        for (StationEntry item : queue) {
            if (item.isTvAudio == currentIsTvAudio && item.isYouTube == currentIsYouTube) {
                modeList.add(item);
            }
        }
        List<StationEntry> pool = modeList.isEmpty() ? queue : modeList;
        int idx = -1;
        for (int i = 0; i < pool.size(); i++) {
            if (pool.get(i).id.equals(currentStationId)) {
                idx = i;
                break;
            }
        }
        int nextIdx = idx == -1
                ? (direction > 0 ? 0 : pool.size() - 1)
                : (idx + direction + pool.size()) % pool.size();
        StationEntry next = pool.get(nextIdx);
        currentInPlaylist = false;
        playNativeStation(next);
    }

    private void playNativeStation(StationEntry entry) {
        if (entry.isYouTube && entry.youtubeVideoId != null && !entry.youtubeVideoId.isEmpty()) {
            playYouTubeStation(entry, false);
            return;
        }
        cancelPendingRetry();
        activeLoadToken++;
        nativePlayerMode = true;
        isSwitchingStation = true;
        triedFallback = false;
        waitingForNetwork = false;
        pausedByTransientFocus = false;
        sameChannelRetryCount = 0;
        currentInPlaylist = false;
        dynamicStreamUserAgent = STREAM_USER_AGENT;

        currentStationId = entry.id;
        currentStationName = entry.name;
        currentFrequency = entry.frequency.contains("MHz") ? entry.frequency : entry.frequency + " MHz";
        currentShowTitle = entry.showTitle != null && !entry.showTitle.isEmpty() ? entry.showTitle : "Live Broadcast";
        currentLiveIcyTitle = "";
        currentStreamUrl = entry.streamUrl;
        currentFallbackUrl = entry.fallbackStreamUrl != null ? entry.fallbackStreamUrl : "";
        currentIsTvAudio = entry.isTvAudio;
        currentIsYouTube = entry.isYouTube;
        currentYoutubeVideoId = entry.youtubeVideoId != null ? entry.youtubeVideoId : "";

        sCurrentStationId = currentStationId;
        sLiveTitle = "";
        currentIsPlaying = true;
        currentIsBuffering = true;
        sIsPlaying = true;
        sIsBuffering = true;
        sSessionActive = true;

        persistLastStation();
        acquireLocks();
        requestRadioAudioFocus();
        syncForegroundAndWidgets();
        emitNativeState(null);
        startExoMediaItem(currentStreamUrl);
    }

    private void playYouTubeStation(final StationEntry entry, final boolean inPlaylist) {
        cancelPendingRetry();
        final long token = ++activeLoadToken;
        nativePlayerMode = true;
        isSwitchingStation = true;
        triedFallback = false;
        waitingForNetwork = false;
        pausedByTransientFocus = false;
        sameChannelRetryCount = 0;
        currentInPlaylist = inPlaylist;
        if (inPlaylist && ytPlaylistQueue.isEmpty()) {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String savedRepeat = prefs.getString("ytPlaylistRepeat", "all");
            if (savedRepeat != null && !savedRepeat.isEmpty()) {
                ytPlaylistRepeat = savedRepeat;
            }
            String savedYtPlaylist = prefs.getString("ytPlaylistJson", "");
            if (savedYtPlaylist != null && !savedYtPlaylist.isEmpty()) {
                parseAndSetYouTubePlaylist(savedYtPlaylist);
            }
        }

        currentStationId = entry.id;
        currentStationName = entry.name;
        currentFrequency = entry.frequency.contains("MHz") ? entry.frequency : entry.frequency + " MHz";
        currentShowTitle = entry.showTitle != null && !entry.showTitle.isEmpty() ? entry.showTitle : "YouTube Radio";
        currentLiveIcyTitle = "";
        currentStreamUrl = entry.streamUrl != null ? entry.streamUrl : "";
        currentFallbackUrl = "";
        currentIsTvAudio = entry.isTvAudio;
        currentIsYouTube = true;
        currentYoutubeVideoId = entry.youtubeVideoId != null ? entry.youtubeVideoId : "";
        dynamicStreamUserAgent = STREAM_USER_AGENT;

        sCurrentStationId = currentStationId;
        sLiveTitle = "";
        currentIsPlaying = true;
        currentIsBuffering = true;
        sIsPlaying = true;
        sIsBuffering = true;
        sSessionActive = true;

        persistLastStation();
        acquireLocks();
        requestRadioAudioFocus();
        syncForegroundAndWidgets();
        emitNativeState(null);

        final OkHttpClient client = ensureOkHttpClient();
        final String videoId = currentYoutubeVideoId;
        ytExecutor.execute(() -> {
            YouTubeStreamResolver.ResolvedAudio resolved =
                    YouTubeStreamResolver.resolveAudioStream(client, videoId);
            mainHandler.post(() -> {
                if (token != activeLoadToken || !currentIsPlaying) {
                    return;
                }
                if (resolved != null && resolved.streamUrl != null && !resolved.streamUrl.isEmpty()) {
                    currentStreamUrl = resolved.streamUrl;
                    dynamicStreamUserAgent = (resolved.userAgent != null && !resolved.userAgent.isEmpty())
                            ? resolved.userAgent
                            : STREAM_USER_AGENT;
                    if (resolved.title != null && !resolved.title.isEmpty()) {
                        currentLiveIcyTitle = resolved.title;
                        sLiveTitle = resolved.title;
                    }
                    requestRadioAudioFocus();
                    syncForegroundAndWidgets();
                    startExoMediaItem(resolved.streamUrl);
                } else {
                    // Fallback cleanly to WebView YouTube IFrame audio while keeping Service, Focus & Notification active
                    nativePlayerMode = false;
                    isSwitchingStation = false;
                    if (exoPlayer != null) {
                        exoPlayer.setPlayWhenReady(false);
                        exoPlayer.stop();
                    }
                    requestRadioAudioFocus();
                    syncForegroundAndWidgets();
                    emitNativeState(null, true);
                }
            });
        });
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START_OR_UPDATE;

        if (ACTION_STOP.equals(action)) {
            stopPlaybackAndService();
            return START_NOT_STICKY;
        }

        if (ACTION_PAUSE_NATIVE.equals(action)) {
            cancelPendingRetry();
            activeLoadToken++;
            isSwitchingStation = false;
            waitingForNetwork = false;
            pausedByTransientFocus = false;
            currentIsPlaying = false;
            currentIsBuffering = false;
            sIsPlaying = false;
            sIsBuffering = false;
            sSessionActive = true;
            if (exoPlayer != null) {
                exoPlayer.setPlayWhenReady(false);
                exoPlayer.pause();
            }
            releaseLocks();
            abandonRadioAudioFocus();
            syncForegroundAndWidgets();
            return START_STICKY;
        }

        if (ACTION_USER_STOP.equals(action)) {
            dispatchAction("stop");
            stopPlaybackAndService();
            return START_NOT_STICKY;
        }

        if (ACTION_SET_QUEUE.equals(action) && intent != null) {
            String queueJson = intent.getStringExtra(EXTRA_QUEUE_JSON);
            if (queueJson != null && !queueJson.isEmpty()) {
                parseAndSaveQueue(queueJson);
            }
            return START_NOT_STICKY;
        }

        if (ACTION_SET_YT_PLAYLIST.equals(action) && intent != null) {
            String playlistJson = intent.getStringExtra(EXTRA_PLAYLIST_JSON);
            String repeat = intent.getStringExtra(EXTRA_PLAYLIST_REPEAT);
            if (repeat != null && !repeat.isEmpty()) {
                ytPlaylistRepeat = repeat;
            }
            parseAndSetYouTubePlaylist(playlistJson);
            return START_NOT_STICKY;
        }

        if (ACTION_SET_AUDIO_PARAMS.equals(action) && intent != null) {
            if (intent.hasExtra(EXTRA_VOLUME)) {
                currentVolume = intent.getFloatExtra(EXTRA_VOLUME, currentVolume);
            }
            if (intent.hasExtra(EXTRA_IS_MUTED)) {
                currentIsMuted = intent.getBooleanExtra(EXTRA_IS_MUTED, currentIsMuted);
            }
            if (intent.hasExtra(EXTRA_EQ_PRESET)) {
                String eq = intent.getStringExtra(EXTRA_EQ_PRESET);
                if (eq != null) currentEqPreset = eq;
            }
            if (intent.hasExtra(EXTRA_LOUDNESS_BOOST)) {
                currentLoudnessBoost = intent.getBooleanExtra(EXTRA_LOUDNESS_BOOST, currentLoudnessBoost);
            }
            if (intent.hasExtra(EXTRA_AUTO_SKIP)) {
                currentAutoSkipOffline = intent.getBooleanExtra(EXTRA_AUTO_SKIP, currentAutoSkipOffline);
            }
            if (exoPlayer != null) {
                exoPlayer.setVolume(currentIsMuted ? 0f : currentVolume);
                applyAudioEffects();
            }
            return START_NOT_STICKY;
        }

        if (ACTION_PLAY_YOUTUBE.equals(action) && intent != null) {
            if (intent.hasExtra(EXTRA_VOLUME)) {
                currentVolume = intent.getFloatExtra(EXTRA_VOLUME, currentVolume);
            }
            if (intent.hasExtra(EXTRA_IS_MUTED)) {
                currentIsMuted = intent.getBooleanExtra(EXTRA_IS_MUTED, currentIsMuted);
            }
            if (intent.hasExtra(EXTRA_EQ_PRESET)) {
                String eq = intent.getStringExtra(EXTRA_EQ_PRESET);
                if (eq != null) currentEqPreset = eq;
            }
            if (intent.hasExtra(EXTRA_LOUDNESS_BOOST)) {
                currentLoudnessBoost = intent.getBooleanExtra(EXTRA_LOUDNESS_BOOST, currentLoudnessBoost);
            }
            if (intent.hasExtra(EXTRA_AUTO_SKIP)) {
                currentAutoSkipOffline = intent.getBooleanExtra(EXTRA_AUTO_SKIP, currentAutoSkipOffline);
            }

            boolean inPlaylist = intent.getBooleanExtra(EXTRA_IN_PLAYLIST, false);
            StationEntry entry = new StationEntry();
            entry.id = nonEmpty(intent.getStringExtra(EXTRA_STATION_ID), currentStationId);
            entry.name = nonEmpty(intent.getStringExtra(EXTRA_STATION_NAME), currentStationName);
            entry.frequency = nonEmpty(intent.getStringExtra(EXTRA_FREQUENCY), currentFrequency);
            entry.showTitle = nonEmpty(intent.getStringExtra(EXTRA_SHOW_TITLE), currentShowTitle);
            entry.streamUrl = nonEmpty(intent.getStringExtra(EXTRA_STREAM_URL), currentStreamUrl);
            entry.isTvAudio = false;
            entry.isYouTube = true;
            entry.youtubeVideoId = nonEmpty(intent.getStringExtra(EXTRA_YOUTUBE_VIDEO_ID), "");
            consecutiveErrorSkips = 0;
            playYouTubeStation(entry, inPlaylist);
            return START_STICKY;
        }

        if (ACTION_PLAY_NATIVE.equals(action) && intent != null) {
            if (intent.hasExtra(EXTRA_VOLUME)) {
                currentVolume = intent.getFloatExtra(EXTRA_VOLUME, currentVolume);
            }
            if (intent.hasExtra(EXTRA_IS_MUTED)) {
                currentIsMuted = intent.getBooleanExtra(EXTRA_IS_MUTED, currentIsMuted);
            }
            if (intent.hasExtra(EXTRA_EQ_PRESET)) {
                String eq = intent.getStringExtra(EXTRA_EQ_PRESET);
                if (eq != null) currentEqPreset = eq;
            }
            if (intent.hasExtra(EXTRA_LOUDNESS_BOOST)) {
                currentLoudnessBoost = intent.getBooleanExtra(EXTRA_LOUDNESS_BOOST, currentLoudnessBoost);
            }
            if (intent.hasExtra(EXTRA_AUTO_SKIP)) {
                currentAutoSkipOffline = intent.getBooleanExtra(EXTRA_AUTO_SKIP, currentAutoSkipOffline);
            }

            StationEntry entry = new StationEntry();
            entry.id = nonEmpty(intent.getStringExtra(EXTRA_STATION_ID), currentStationId);
            entry.name = nonEmpty(intent.getStringExtra(EXTRA_STATION_NAME), currentStationName);
            entry.frequency = nonEmpty(intent.getStringExtra(EXTRA_FREQUENCY), currentFrequency);
            entry.showTitle = nonEmpty(intent.getStringExtra(EXTRA_SHOW_TITLE), currentShowTitle);
            entry.streamUrl = nonEmpty(intent.getStringExtra(EXTRA_STREAM_URL), currentStreamUrl);
            entry.fallbackStreamUrl = intent.getStringExtra(EXTRA_FALLBACK_URL);
            entry.isTvAudio = intent.getBooleanExtra(EXTRA_IS_TV_AUDIO, false);
            entry.isYouTube = false;
            entry.youtubeVideoId = "";
            consecutiveErrorSkips = 0;
            playNativeStation(entry);
            return START_STICKY;
        }

        if (ACTION_TOGGLE.equals(action)) {
            if (currentIsPlaying) {
                handleRemotePause();
            } else {
                handleRemotePlay();
            }
            return START_STICKY;
        }

        if (ACTION_NEXT.equals(action)) {
            handleRemoteStep(1);
            return START_STICKY;
        }

        if (ACTION_PREV.equals(action)) {
            handleRemoteStep(-1);
            return START_STICKY;
        }

        // ACTION_START_OR_UPDATE (used for Studio Ambient / WebView YouTube / paused metadata updates)
        if (intent != null) {
            cancelPendingRetry();
            nativePlayerMode = false;
            isSwitchingStation = false;
            waitingForNetwork = false;
            if (exoPlayer != null) {
                exoPlayer.setPlayWhenReady(false);
                exoPlayer.stop();
            }
            String id = intent.getStringExtra(EXTRA_STATION_ID);
            String name = intent.getStringExtra(EXTRA_STATION_NAME);
            String freq = intent.getStringExtra(EXTRA_FREQUENCY);
            String show = intent.getStringExtra(EXTRA_SHOW_TITLE);
            String stream = intent.getStringExtra(EXTRA_STREAM_URL);
            String fallback = intent.getStringExtra(EXTRA_FALLBACK_URL);
            String ytVid = intent.getStringExtra(EXTRA_YOUTUBE_VIDEO_ID);
            if (id != null && !id.isEmpty()) currentStationId = id;
            if (name != null && !name.isEmpty()) currentStationName = name;
            if (freq != null && !freq.isEmpty()) currentFrequency = freq;
            if (show != null && !show.isEmpty()) currentShowTitle = show;
            if (stream != null && !stream.isEmpty()) currentStreamUrl = stream;
            if (fallback != null) currentFallbackUrl = fallback;
            if (ytVid != null) currentYoutubeVideoId = ytVid;
            currentInPlaylist = intent.getBooleanExtra(EXTRA_IN_PLAYLIST, currentInPlaylist);
            currentIsTvAudio = intent.getBooleanExtra(EXTRA_IS_TV_AUDIO, currentIsTvAudio);
            currentIsYouTube = intent.getBooleanExtra(EXTRA_IS_YOUTUBE, false);
            currentIsPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, true);
            currentIsBuffering = intent.getBooleanExtra(EXTRA_IS_BUFFERING, false);
            currentLiveIcyTitle = "";
            persistLastStation();
            if (currentIsPlaying) {
                requestRadioAudioFocus();
            } else {
                abandonRadioAudioFocus();
            }
        } else {
            // Sticky restart after OS memory kill: resume last station seamlessly
            if (currentIsYouTube && !currentYoutubeVideoId.isEmpty()) {
                StationEntry restored = new StationEntry();
                restored.id = currentStationId;
                restored.name = currentStationName;
                restored.frequency = currentFrequency;
                restored.showTitle = currentShowTitle;
                restored.streamUrl = currentStreamUrl;
                restored.isTvAudio = false;
                restored.isYouTube = true;
                restored.youtubeVideoId = currentYoutubeVideoId;
                playYouTubeStation(restored, currentInPlaylist);
                return START_STICKY;
            }
            if (!currentStreamUrl.isEmpty()) {
                StationEntry restored = new StationEntry();
                restored.id = currentStationId;
                restored.name = currentStationName;
                restored.frequency = currentFrequency;
                restored.showTitle = currentShowTitle;
                restored.streamUrl = currentStreamUrl;
                restored.fallbackStreamUrl = currentFallbackUrl;
                restored.isTvAudio = currentIsTvAudio;
                playNativeStation(restored);
                return START_STICKY;
            }
            currentIsPlaying = true;
            currentIsBuffering = false;
        }

        sCurrentStationId = currentStationId;
        sLiveTitle = "";
        sIsPlaying = currentIsPlaying;
        sIsBuffering = currentIsBuffering;
        sSessionActive = true;

        if (currentIsPlaying) {
            acquireLocks();
        } else {
            releaseLocks();
        }

        syncForegroundAndWidgets();
        return START_STICKY;
    }

    private static String nonEmpty(String val, String fallback) {
        return (val != null && !val.isEmpty()) ? val : fallback;
    }

    private void parseAndSetYouTubePlaylist(String playlistJson) {
        ytPlaylistQueue.clear();
        if (playlistJson == null || playlistJson.isEmpty()) return;
        try {
            JSONArray arr = new JSONArray(playlistJson);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                StationEntry e = new StationEntry();
                e.id = obj.optString("id", "");
                e.name = obj.optString("name", "YouTube Track");
                e.frequency = obj.optString("frequency", "96.0 MHz");
                e.showTitle = obj.optString("showTitle", "YouTube Playlist");
                e.streamUrl = obj.optString("streamUrl", "");
                e.fallbackStreamUrl = "";
                e.isTvAudio = false;
                e.isYouTube = true;
                e.youtubeVideoId = obj.optString("youtubeVideoId", "");
                if (!e.id.isEmpty() && !e.youtubeVideoId.isEmpty()) {
                    ytPlaylistQueue.add(e);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void parseAndSaveQueue(String queueJson) {
        try {
            JSONArray arr = new JSONArray(queueJson);
            List<StationEntry> parsed = new ArrayList<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                StationEntry e = new StationEntry();
                e.id = obj.optString("id", "");
                e.name = obj.optString("name", "BD FM Radio");
                e.frequency = obj.optString("frequency", "88.0 MHz");
                e.showTitle = obj.optString("showTitle", "Live Broadcast");
                e.streamUrl = obj.optString("streamUrl", "");
                e.fallbackStreamUrl = obj.optString("fallbackStreamUrl", "");
                e.isTvAudio = obj.optBoolean("isTvAudio", false);
                e.isYouTube = obj.optBoolean("isYouTube", false);
                e.youtubeVideoId = obj.optString("youtubeVideoId", "");
                if (!e.id.isEmpty() && (!e.streamUrl.isEmpty() || !e.youtubeVideoId.isEmpty())) {
                    parsed.add(e);
                }
            }
            if (!parsed.isEmpty()) {
                queue.clear();
                queue.addAll(parsed);
                getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                        .edit()
                        .putString("queueJson", queueJson)
                        .apply();
                if (currentStreamUrl.isEmpty()) {
                    StationEntry first = parsed.get(0);
                    currentStationId = first.id;
                    currentStationName = first.name;
                    currentFrequency = first.frequency.contains("MHz") ? first.frequency : first.frequency + " MHz";
                    currentShowTitle = first.showTitle;
                    currentStreamUrl = first.streamUrl;
                    currentFallbackUrl = first.fallbackStreamUrl;
                    currentIsTvAudio = first.isTvAudio;
                    currentIsYouTube = first.isYouTube;
                    currentYoutubeVideoId = first.youtubeVideoId;
                    sCurrentStationId = currentStationId;
                    RadioWidgetProvider.updateAllWidgets(this, currentStationName, currentFrequency, currentIsPlaying, currentIsBuffering);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void persistLastStation() {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString("lastId", currentStationId)
                .putString("stationName", currentStationName)
                .putString("frequency", currentFrequency)
                .putString("showTitle", currentShowTitle)
                .putString("streamUrl", currentStreamUrl)
                .putString("fallbackUrl", currentFallbackUrl)
                .putBoolean("isTvAudio", currentIsTvAudio)
                .putBoolean("isYouTube", currentIsYouTube)
                .putString("youtubeVideoId", currentYoutubeVideoId)
                .apply();
    }

    private void restoreStateFromPrefs() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        currentStationId = prefs.getString("lastId", currentStationId);
        currentStationName = prefs.getString("stationName", currentStationName);
        currentFrequency = prefs.getString("frequency", currentFrequency);
        currentShowTitle = prefs.getString("showTitle", currentShowTitle);
        currentStreamUrl = prefs.getString("streamUrl", "");
        currentFallbackUrl = prefs.getString("fallbackUrl", "");
        currentIsTvAudio = prefs.getBoolean("isTvAudio", false);
        currentIsYouTube = prefs.getBoolean("isYouTube", false);
        currentYoutubeVideoId = prefs.getString("youtubeVideoId", "");
        sCurrentStationId = currentStationId;
        String savedQueue = prefs.getString("queueJson", "");
        if (!savedQueue.isEmpty()) {
            parseAndSaveQueue(savedQueue);
        }
        String savedRepeat = prefs.getString("ytPlaylistRepeat", "all");
        if (savedRepeat != null && !savedRepeat.isEmpty()) {
            ytPlaylistRepeat = savedRepeat;
        }
        String savedYtPlaylist = prefs.getString("ytPlaylistJson", "");
        if (!savedYtPlaylist.isEmpty()) {
            parseAndSetYouTubePlaylist(savedYtPlaylist);
        }
    }

    private void syncForegroundAndWidgets() {
        if (mediaSession != null && !mediaSession.isActive()) {
            mediaSession.setActive(true);
        }
        updateMediaSessionState();

        boolean wantOngoing = currentIsPlaying || currentIsBuffering || waitingForNetwork;
        Notification notification = buildNotification();

        if (!isServiceInForeground || wantOngoing != lastOngoingState) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            isServiceInForeground = true;
            lastOngoingState = wantOngoing;
        } else {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notification);
            }
        }

        RadioWidgetProvider.updateAllWidgets(
                this,
                currentStationName,
                currentFrequency,
                currentIsPlaying,
                currentIsBuffering
        );
    }

    private void dispatchAction(String action) {
        ServiceEventListener listener = sEventListener;
        if (listener != null) {
            listener.onMediaAction(action);
        }
    }

    private void emitNativeState(String errorMessage) {
        emitNativeState(errorMessage, false);
    }

    private void emitNativeState(String errorMessage, boolean fallbackToWebYouTube) {
        ServiceEventListener listener = sEventListener;
        if (listener != null) {
            listener.onNativeStateChanged(
                    currentStationId,
                    currentIsPlaying,
                    currentIsBuffering,
                    currentLiveIcyTitle,
                    errorMessage,
                    fallbackToWebYouTube
            );
        }
    }

    private void acquireLocks() {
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
    }

    private void releaseLocks() {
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

    private void updateMediaSessionState() {
        if (mediaSession == null) return;

        long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_STOP;

        int state = currentIsPlaying
                ? (currentIsBuffering ? PlaybackState.STATE_BUFFERING : PlaybackState.STATE_PLAYING)
                : PlaybackState.STATE_PAUSED;

        PlaybackState playbackState = new PlaybackState.Builder()
                .setActions(actions)
                .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, currentIsPlaying ? 1.0f : 0.0f)
                .build();
        mediaSession.setPlaybackState(playbackState);

        String subtitle = !currentLiveIcyTitle.isEmpty() ? currentLiveIcyTitle : currentShowTitle;
        String metaKey = currentStationId + "|" + currentStationName + "|" + currentFrequency + "|" + subtitle;
        if (!metaKey.equals(lastMetaKey)) {
            lastMetaKey = metaKey;
            MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, currentStationName + " (" + currentFrequency + ")")
                    .putString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE, currentStationName)
                    .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, currentFrequency + " · " + subtitle)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, "BD FM Radio")
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, -1L);

            if (largeIconBitmap != null) {
                metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, largeIconBitmap);
                metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, largeIconBitmap);
            }

            mediaSession.setMetadata(metaBuilder.build());
        }
    }

    private PendingIntent createServiceActionIntent(int requestCode, String action, int piFlags) {
        Intent intent = new Intent(this, RadioPlaybackService.class).setAction(action);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(this, requestCode, intent, piFlags);
        }
        return PendingIntent.getService(this, requestCode, intent, piFlags);
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        PendingIntent prevIntent = createServiceActionIntent(1, ACTION_PREV, piFlags);
        PendingIntent toggleIntent = createServiceActionIntent(2, ACTION_TOGGLE, piFlags);
        PendingIntent nextIntent = createServiceActionIntent(3, ACTION_NEXT, piFlags);
        PendingIntent userStopIntent = PendingIntent.getService(
                this,
                4,
                new Intent(this, RadioPlaybackService.class).setAction(ACTION_USER_STOP),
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

        Notification.Action stopAction = new Notification.Action.Builder(
                android.R.drawable.ic_menu_close_clear_cancel,
                "Stop",
                userStopIntent
        ).build();

        Notification.MediaStyle mediaStyle = new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);

        String subtitle = !currentLiveIcyTitle.isEmpty() ? currentLiveIcyTitle : currentShowTitle;
        String contentText;
        if (waitingForNetwork) {
            contentText = "Waiting for network · " + subtitle;
        } else if (!currentIsPlaying) {
            contentText = "Paused · " + subtitle;
        } else if (currentIsBuffering) {
            contentText = "Connecting · " + subtitle;
        } else {
            contentText = subtitle;
        }

        boolean ongoing = currentIsPlaying || currentIsBuffering || waitingForNetwork;
        builder
                .setSmallIcon(R.drawable.ic_radio_notif)
                .setContentTitle(currentStationName + " · " + currentFrequency)
                .setContentText(contentText)
                .setSubText("BD FM Radio")
                .setContentIntent(contentIntent)
                .setDeleteIntent(userStopIntent)
                .setOngoing(ongoing)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(prevAction)
                .addAction(playPauseAction)
                .addAction(nextAction)
                .addAction(stopAction)
                .setStyle(mediaStyle);

        if (largeIconBitmap != null) {
            builder.setLargeIcon(largeIconBitmap);
        }

        return builder.build();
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
        cancelPendingRetry();
        activeLoadToken++;
        nativePlayerMode = false;
        isSwitchingStation = false;
        waitingForNetwork = false;
        isServiceInForeground = false;
        lastOngoingState = false;
        sIsPlaying = false;
        sIsBuffering = false;
        sSessionActive = false;
        currentIsPlaying = false;
        currentIsBuffering = false;
        if (exoPlayer != null) {
            exoPlayer.setPlayWhenReady(false);
            exoPlayer.stop();
        }
        releaseLocks();
        abandonRadioAudioFocus();
        RadioWidgetProvider.updateAllWidgets(this, currentStationName, currentFrequency, false, false);
        if (mediaSession != null) {
            PlaybackState stoppedState = new PlaybackState.Builder()
                    .setState(PlaybackState.STATE_STOPPED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 0.0f)
                    .build();
            mediaSession.setPlaybackState(stoppedState);
            mediaSession.setActive(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Keep playing seamlessly in background if user swipes the app card away while listening
        if (!currentIsPlaying && !currentIsBuffering && !waitingForNetwork) {
            stopPlaybackAndService();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        cancelPendingRetry();
        try {
            unregisterReceiver(becomingNoisyReceiver);
        } catch (Exception ignored) {
        }
        if (networkCallbackRegistered && connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {
            }
            networkCallbackRegistered = false;
        }
        isServiceInForeground = false;
        lastOngoingState = false;
        sIsPlaying = false;
        sIsBuffering = false;
        sSessionActive = false;
        releaseLocks();
        abandonRadioAudioFocus();
        releaseAudioEffects();
        if (exoPlayer != null) {
            exoPlayer.release();
            exoPlayer = null;
        }
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        try {
            ytExecutor.shutdownNow();
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
