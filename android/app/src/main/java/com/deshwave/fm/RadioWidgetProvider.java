package com.deshwave.fm;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.widget.RemoteViews;

public class RadioWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_WIDGET_UPDATE = "com.deshwave.fm.ACTION_WIDGET_UPDATE";
    private static final String PREFS_NAME = "BDFMRadioPrefs";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String stationName = prefs.getString("stationName", "BD FM Radio");
        String frequency = prefs.getString("frequency", "88.0 MHz");
        boolean isPlaying = prefs.getBoolean("widgetIsPlaying", false);
        boolean isBuffering = prefs.getBoolean("widgetIsBuffering", false);

        for (int appWidgetId : appWidgetIds) {
            RemoteViews views = buildRemoteViews(context, stationName, frequency, isPlaying, isBuffering);
            appWidgetManager.updateAppWidget(appWidgetId, views);
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (ACTION_WIDGET_UPDATE.equals(intent.getAction())) {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            ComponentName component = new ComponentName(context, RadioWidgetProvider.class);
            int[] ids = manager.getAppWidgetIds(component);
            if (ids != null && ids.length > 0) {
                onUpdate(context, manager, ids);
            }
        }
    }

    public static void updateAllWidgets(
            Context context,
            String stationName,
            String frequency,
            boolean isPlaying,
            boolean isBuffering
    ) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .putString("stationName", stationName)
                .putString("frequency", frequency)
                .putBoolean("widgetIsPlaying", isPlaying)
                .putBoolean("widgetIsBuffering", isBuffering)
                .apply();

        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName component = new ComponentName(context, RadioWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(component);
        if (ids == null || ids.length == 0) return;

        for (int appWidgetId : ids) {
            RemoteViews views = buildRemoteViews(context, stationName, frequency, isPlaying, isBuffering);
            manager.updateAppWidget(appWidgetId, views);
        }
    }

    private static RemoteViews buildRemoteViews(
            Context context,
            String stationName,
            String frequency,
            boolean isPlaying,
            boolean isBuffering
    ) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.radio_widget);
        views.setTextViewText(R.id.widget_station_name, stationName);

        String statusLabel = isBuffering ? "Connecting" : (isPlaying ? "LIVE" : "Tap Play");
        views.setTextViewText(R.id.widget_station_meta, frequency + " · " + statusLabel);

        views.setImageViewResource(
                R.id.widget_btn_toggle,
                isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play
        );

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPending = PendingIntent.getActivity(context, 10, openIntent, piFlags);
        views.setOnClickPendingIntent(R.id.widget_info_container, openPending);
        views.setOnClickPendingIntent(R.id.widget_logo, openPending);

        views.setOnClickPendingIntent(
                R.id.widget_btn_prev,
                serviceActionIntent(context, 11, RadioPlaybackService.ACTION_PREV, piFlags)
        );
        views.setOnClickPendingIntent(
                R.id.widget_btn_toggle,
                serviceActionIntent(context, 12, RadioPlaybackService.ACTION_TOGGLE, piFlags)
        );
        views.setOnClickPendingIntent(
                R.id.widget_btn_next,
                serviceActionIntent(context, 13, RadioPlaybackService.ACTION_NEXT, piFlags)
        );

        return views;
    }

    private static PendingIntent serviceActionIntent(
            Context context,
            int requestCode,
            String action,
            int piFlags
    ) {
        Intent intent = new Intent(context, RadioPlaybackService.class).setAction(action);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(context, requestCode, intent, piFlags);
        }
        return PendingIntent.getService(context, requestCode, intent, piFlags);
    }
}
