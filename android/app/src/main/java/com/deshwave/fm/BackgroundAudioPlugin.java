package com.deshwave.fm;

import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BackgroundAudio")
public class BackgroundAudioPlugin extends Plugin {

    @Override
    public void load() {
        RadioPlaybackService.setActionListener(action -> {
            JSObject payload = new JSObject();
            payload.put("action", action);
            notifyListeners("mediaAction", payload);
        });
    }

    @Override
    protected void handleOnDestroy() {
        RadioPlaybackService.setActionListener(null);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void updateState(PluginCall call) {
        Context context = getContext();
        String stationName = call.getString("stationName", "BD FM Radio");
        String frequency = call.getString("frequency", "88.0 MHz");
        String showTitle = call.getString("showTitle", "Live Broadcast");
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", true));

        Intent intent = new Intent(context, RadioPlaybackService.class);
        intent.setAction(RadioPlaybackService.ACTION_START_OR_UPDATE);
        intent.putExtra(RadioPlaybackService.EXTRA_STATION_NAME, stationName);
        intent.putExtra(RadioPlaybackService.EXTRA_FREQUENCY, frequency);
        intent.putExtra(RadioPlaybackService.EXTRA_SHOW_TITLE, showTitle);
        intent.putExtra(RadioPlaybackService.EXTRA_IS_PLAYING, isPlaying);

        ContextCompat.startForegroundService(context, intent);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(context, RadioPlaybackService.class);
        intent.setAction(RadioPlaybackService.ACTION_STOP);
        context.startService(intent);
        call.resolve();
    }
}
