package com.deshwave.fm;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final int REQ_POST_NOTIFICATIONS = 4011;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BackgroundAudioPlugin.class);
        super.onCreate(savedInstanceState);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                        this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_POST_NOTIFICATIONS
                );
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        mainHandler.removeCallbacksAndMessages(null);
        keepWebViewActiveForSession();
    }

    @Override
    public void onPause() {
        super.onPause();
        keepWebViewActiveForSession();
        mainHandler.postDelayed(this::keepWebViewActiveForSession, 120);
    }

    @Override
    public void onStop() {
        super.onStop();
        keepWebViewActiveForSession();
        mainHandler.postDelayed(this::keepWebViewActiveForSession, 150);
        mainHandler.postDelayed(this::keepWebViewActiveForSession, 500);
        mainHandler.postDelayed(this::keepWebViewActiveForSession, 1400);
        mainHandler.postDelayed(this::keepWebViewActiveForSession, 3200);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        keepWebViewActiveForSession();
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    private void keepWebViewActiveForSession() {
        if (RadioPlaybackService.isSessionActive()
                && getBridge() != null
                && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setNetworkAvailable(true);
            webView.onResume();
            webView.resumeTimers();
        }
    }
}
