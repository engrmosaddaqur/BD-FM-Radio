package com.deshwave.fm;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "BackgroundAudio")
public class BackgroundAudioPlugin extends Plugin {

    private void runOnBridgeUi(Runnable task) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(task);
        } else {
            task.run();
        }
    }

    private void wakeWebView() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.onResume();
            webView.resumeTimers();
        }
    }

    @Override
    public void load() {
        RadioPlaybackService.setEventListener(new RadioPlaybackService.ServiceEventListener() {
            @Override
            public void onMediaAction(String action) {
                runOnBridgeUi(() -> {
                    wakeWebView();
                    JSObject payload = new JSObject();
                    payload.put("action", action);
                    notifyListeners("mediaAction", payload);
                });
            }

            @Override
            public void onNativeStateChanged(
                    String stationId,
                    boolean isPlaying,
                    boolean isBuffering,
                    String liveTitle,
                    String errorMessage,
                    boolean fallbackToWebYouTube
            ) {
                runOnBridgeUi(() -> {
                    wakeWebView();
                    JSObject payload = new JSObject();
                    payload.put("stationId", stationId);
                    payload.put("isPlaying", isPlaying);
                    payload.put("isBuffering", isBuffering);
                    payload.put("liveTitle", liveTitle != null ? liveTitle : "");
                    payload.put("fallbackToWebYouTube", fallbackToWebYouTube);
                    if (errorMessage != null) {
                        payload.put("errorMessage", errorMessage);
                    }
                    notifyListeners("nativePlaybackState", payload);
                });
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        RadioPlaybackService.setEventListener(null);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void playNative(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(context, RadioPlaybackService.class);
        intent.setAction(RadioPlaybackService.ACTION_PLAY_NATIVE);
        intent.putExtra(RadioPlaybackService.EXTRA_STATION_ID, call.getString("stationId", ""));
        intent.putExtra(RadioPlaybackService.EXTRA_STATION_NAME, call.getString("stationName", "BD FM Radio"));
        intent.putExtra(RadioPlaybackService.EXTRA_FREQUENCY, call.getString("frequency", "88.0 MHz"));
        intent.putExtra(RadioPlaybackService.EXTRA_SHOW_TITLE, call.getString("showTitle", "Live Broadcast"));
        intent.putExtra(RadioPlaybackService.EXTRA_STREAM_URL, call.getString("streamUrl", ""));
        intent.putExtra(RadioPlaybackService.EXTRA_FALLBACK_URL, call.getString("fallbackStreamUrl", ""));
        intent.putExtra(RadioPlaybackService.EXTRA_IS_TV_AUDIO, Boolean.TRUE.equals(call.getBoolean("isTvAudio", false)));

        Double vol = call.getDouble("volume", 0.95);
        intent.putExtra(RadioPlaybackService.EXTRA_VOLUME, vol != null ? vol.floatValue() : 0.95f);
        intent.putExtra(RadioPlaybackService.EXTRA_IS_MUTED, Boolean.TRUE.equals(call.getBoolean("isMuted", false)));
        intent.putExtra(RadioPlaybackService.EXTRA_EQ_PRESET, call.getString("eqPreset", "flat"));
        intent.putExtra(RadioPlaybackService.EXTRA_LOUDNESS_BOOST, Boolean.TRUE.equals(call.getBoolean("loudnessBoost", true)));
        intent.putExtra(RadioPlaybackService.EXTRA_AUTO_SKIP, Boolean.TRUE.equals(call.getBoolean("autoSkipOffline", true)));

        ContextCompat.startForegroundService(context, intent);
        call.resolve();
    }

    @PluginMethod
    public void playYouTubeNative(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(context, RadioPlaybackService.class);
        intent.setAction(RadioPlaybackService.ACTION_PLAY_YOUTUBE);
        intent.putExtra(RadioPlaybackService.EXTRA_STATION_ID, call.getString("stationId", ""));
        intent.putExtra(RadioPlaybackService.EXTRA_STATION_NAME, call.getString("stationName", "BD FM Radio"));
        intent.putExtra(RadioPlaybackService.EXTRA_FREQUENCY, call.getString("frequency", "88.0 MHz"));
        intent.putExtra(RadioPlaybackService.EXTRA_SHOW_TITLE, call.getString("showTitle", "YouTube Radio"));
        intent.putExtra(RadioPlaybackService.EXTRA_STREAM_URL, call.getString("streamUrl", ""));
        intent.putExtra(RadioPlaybackService.EXTRA_YOUTUBE_VIDEO_ID, call.getString("youtubeVideoId", ""));
        intent.putExtra(RadioPlaybackService.EXTRA_IN_PLAYLIST, Boolean.TRUE.equals(call.getBoolean("inPlaylist", false)));

        Double vol = call.getDouble("volume", 0.95);
        intent.putExtra(RadioPlaybackService.EXTRA_VOLUME, vol != null ? vol.floatValue() : 0.95f);
        intent.putExtra(RadioPlaybackService.EXTRA_IS_MUTED, Boolean.TRUE.equals(call.getBoolean("isMuted", false)));
        intent.putExtra(RadioPlaybackService.EXTRA_EQ_PRESET, call.getString("eqPreset", "flat"));
        intent.putExtra(RadioPlaybackService.EXTRA_LOUDNESS_BOOST, Boolean.TRUE.equals(call.getBoolean("loudnessBoost", true)));
        intent.putExtra(RadioPlaybackService.EXTRA_AUTO_SKIP, Boolean.TRUE.equals(call.getBoolean("autoSkipOffline", true)));

        ContextCompat.startForegroundService(context, intent);
        call.resolve();
    }

    @PluginMethod
    public void setYouTubePlaylist(PluginCall call) {
        Context context = getContext();
        String playlistJson = call.getString("playlistJson", "[]");
        String repeat = call.getString("repeat", "all");
        context.getSharedPreferences("BDFMRadioPrefs", Context.MODE_PRIVATE)
                .edit()
                .putString("ytPlaylistJson", playlistJson)
                .putString("ytPlaylistRepeat", repeat)
                .apply();
        if (RadioPlaybackService.isSessionActive()) {
            Intent intent = new Intent(context, RadioPlaybackService.class);
            intent.setAction(RadioPlaybackService.ACTION_SET_YT_PLAYLIST);
            intent.putExtra(RadioPlaybackService.EXTRA_PLAYLIST_JSON, playlistJson);
            intent.putExtra(RadioPlaybackService.EXTRA_PLAYLIST_REPEAT, repeat);
            try {
                context.startService(intent);
            } catch (Exception ignored) {
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void pauseNative(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(context, RadioPlaybackService.class);
        intent.setAction(RadioPlaybackService.ACTION_PAUSE_NATIVE);
        try {
            context.startService(intent);
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        Context context = getContext();
        String queueJson = call.getString("queueJson", "[]");
        context.getSharedPreferences("BDFMRadioPrefs", Context.MODE_PRIVATE)
                .edit()
                .putString("queueJson", queueJson)
                .apply();
        if (RadioPlaybackService.isSessionActive()) {
            Intent intent = new Intent(context, RadioPlaybackService.class);
            intent.setAction(RadioPlaybackService.ACTION_SET_QUEUE);
            intent.putExtra(RadioPlaybackService.EXTRA_QUEUE_JSON, queueJson);
            try {
                context.startService(intent);
            } catch (Exception ignored) {
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void setAudioParams(PluginCall call) {
        if (!RadioPlaybackService.isSessionActive()) {
            call.resolve();
            return;
        }
        Context context = getContext();
        Intent intent = new Intent(context, RadioPlaybackService.class);
        intent.setAction(RadioPlaybackService.ACTION_SET_AUDIO_PARAMS);
        if (call.hasOption("volume")) {
            Double vol = call.getDouble("volume", 0.95);
            intent.putExtra(RadioPlaybackService.EXTRA_VOLUME, vol != null ? vol.floatValue() : 0.95f);
        }
        if (call.hasOption("isMuted")) {
            intent.putExtra(RadioPlaybackService.EXTRA_IS_MUTED, Boolean.TRUE.equals(call.getBoolean("isMuted", false)));
        }
        if (call.hasOption("eqPreset")) {
            intent.putExtra(RadioPlaybackService.EXTRA_EQ_PRESET, call.getString("eqPreset", "flat"));
        }
        if (call.hasOption("loudnessBoost")) {
            intent.putExtra(RadioPlaybackService.EXTRA_LOUDNESS_BOOST, Boolean.TRUE.equals(call.getBoolean("loudnessBoost", true)));
        }
        if (call.hasOption("autoSkipOffline")) {
            intent.putExtra(RadioPlaybackService.EXTRA_AUTO_SKIP, Boolean.TRUE.equals(call.getBoolean("autoSkipOffline", true)));
        }
        try {
            context.startService(intent);
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void updateState(PluginCall call) {
        Context context = getContext();
        String stationName = call.getString("stationName", "BD FM Radio");
        String frequency = call.getString("frequency", "88.0 MHz");
        String showTitle = call.getString("showTitle", "Live Broadcast");
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", true));
        boolean isBuffering = Boolean.TRUE.equals(call.getBoolean("isBuffering", false));

        Intent intent = new Intent(context, RadioPlaybackService.class);
        intent.setAction(RadioPlaybackService.ACTION_START_OR_UPDATE);
        intent.putExtra(RadioPlaybackService.EXTRA_STATION_ID, call.getString("stationId", ""));
        intent.putExtra(RadioPlaybackService.EXTRA_STATION_NAME, stationName);
        intent.putExtra(RadioPlaybackService.EXTRA_FREQUENCY, frequency);
        intent.putExtra(RadioPlaybackService.EXTRA_SHOW_TITLE, showTitle);
        intent.putExtra(RadioPlaybackService.EXTRA_STREAM_URL, call.getString("streamUrl", ""));
        intent.putExtra(RadioPlaybackService.EXTRA_FALLBACK_URL, call.getString("fallbackStreamUrl", ""));
        intent.putExtra(RadioPlaybackService.EXTRA_IS_TV_AUDIO, Boolean.TRUE.equals(call.getBoolean("isTvAudio", false)));
        intent.putExtra(RadioPlaybackService.EXTRA_IS_YOUTUBE, Boolean.TRUE.equals(call.getBoolean("isYouTube", false)));
        intent.putExtra(RadioPlaybackService.EXTRA_YOUTUBE_VIDEO_ID, call.getString("youtubeVideoId", ""));
        intent.putExtra(RadioPlaybackService.EXTRA_IN_PLAYLIST, Boolean.TRUE.equals(call.getBoolean("inPlaylist", false)));
        intent.putExtra(RadioPlaybackService.EXTRA_IS_PLAYING, isPlaying);
        intent.putExtra(RadioPlaybackService.EXTRA_IS_BUFFERING, isBuffering);

        ContextCompat.startForegroundService(context, intent);
        call.resolve();
    }

    @PluginMethod
    public void getPlaybackStatus(PluginCall call) {
        JSObject res = new JSObject();
        res.put("stationId", RadioPlaybackService.getCurrentStationId());
        res.put("isPlaying", RadioPlaybackService.isActivelyPlaying());
        res.put("isBuffering", RadioPlaybackService.isCurrentlyBuffering());
        res.put("liveTitle", RadioPlaybackService.getCurrentLiveTitle());
        call.resolve(res);
    }

    @PluginMethod
    public void getBackgroundStatus(PluginCall call) {
        boolean ignoring = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Context context = getContext();
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            ignoring = pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        }
        JSObject res = new JSObject();
        res.put("ignoringBatteryOptimizations", ignoring);
        call.resolve(res);
    }

    @PluginMethod
    public void requestUnrestrictedBattery(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                call.resolve();
                return;
            } catch (Exception ignored) {
            }
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
                call.resolve();
                return;
            } catch (Exception ignored) {
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context context = getContext();
        context.stopService(new Intent(context, RadioPlaybackService.class));
        call.resolve();
    }

    @PluginMethod
    public void saveRecording(PluginCall call) {
        String base64Data = call.getString("base64Data");
        String fileName = call.getString("fileName", "bd-fm-recording.mp3");
        String mimeType = call.getString("mimeType", "audio/mpeg");
        if (base64Data == null || base64Data.isEmpty()) {
            call.reject("Empty audio recording payload");
            return;
        }
        try {
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            Context context = getContext();
            String savedLocation;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Audio.Media.DISPLAY_NAME, fileName);
                values.put(MediaStore.Audio.Media.MIME_TYPE, mimeType);
                values.put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/BD FM Radio");
                values.put(MediaStore.Audio.Media.IS_PENDING, 1);

                ContentResolver resolver = context.getContentResolver();
                Uri uri = resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    call.reject("Could not create MediaStore audio entry");
                    return;
                }
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) {
                        call.reject("Could not open audio output stream");
                        return;
                    }
                    out.write(bytes);
                }
                values.clear();
                values.put(MediaStore.Audio.Media.IS_PENDING, 0);
                resolver.update(uri, values, null, null);
                savedLocation = "Music/BD FM Radio/" + fileName;
            } else {
                File dir = new File(
                        context.getExternalFilesDir(Environment.DIRECTORY_MUSIC),
                        "BD FM Radio"
                );
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, fileName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
                savedLocation = outFile.getAbsolutePath();
            }
            JSObject result = new JSObject();
            result.put("savedPath", savedLocation);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Failed to save recording: " + e.getMessage());
        }
    }

    @PluginMethod
    public void shareRecording(PluginCall call) {
        String base64Data = call.getString("base64Data");
        String fileName = call.getString("fileName", "bd-fm-recording.mp3");
        String mimeType = call.getString("mimeType", "audio/mpeg");
        if (base64Data == null || base64Data.isEmpty()) {
            call.reject("Empty audio recording payload");
            return;
        }
        try {
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            Context context = getContext();
            File shareDir = new File(context.getCacheDir(), "recordings");
            if (!shareDir.exists()) shareDir.mkdirs();
            File outFile = new File(shareDir, fileName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
            }
            Uri uri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    outFile
            );
            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mimeType);
            shareIntent.putExtra(Intent.EXTRA_STREAM, uri);
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(shareIntent, "Share BD FM Radio Recording");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to share recording: " + e.getMessage());
        }
    }
}
