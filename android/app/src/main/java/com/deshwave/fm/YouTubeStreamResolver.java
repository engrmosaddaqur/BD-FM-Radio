package com.deshwave.fm;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import org.json.JSONArray;
import org.json.JSONObject;

public final class YouTubeStreamResolver {

    private static final MediaType JSON_TYPE = MediaType.get("application/json; charset=utf-8");

    public static class ResolvedAudio {
        public final String streamUrl;
        public final String title;

        public ResolvedAudio(String streamUrl, String title) {
            this.streamUrl = streamUrl;
            this.title = title;
        }
    }

    private YouTubeStreamResolver() {}

    public static ResolvedAudio resolveAudioStream(OkHttpClient client, String videoId) {
        if (client == null || videoId == null || videoId.trim().isEmpty()) {
            return null;
        }
        String cleanId = videoId.trim();

        // 1. ANDROID_VR provides direct ExoPlayer-compatible streams without signature ciphers
        ResolvedAudio vrResult = tryClient(
                client,
                cleanId,
                "ANDROID_VR",
                "1.61.48",
                "com.google.android.apps.youtube.vr.oculus/1.61.48 (Linux; U; Android 13; en_US) gzip",
                33
        );
        if (vrResult != null) return vrResult;

        // 2. IOS client often provides HLS audio manifests cleanly for live streams
        ResolvedAudio iosResult = tryClient(
                client,
                cleanId,
                "IOS",
                "19.45.4",
                "com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1 like Mac OS X;)",
                0
        );
        if (iosResult != null) return iosResult;

        // 3. Standard ANDROID Innertube client
        ResolvedAudio androidResult = tryClient(
                client,
                cleanId,
                "ANDROID",
                "19.45.36",
                "com.google.android.youtube/19.45.36 (Linux; U; Android 14) gzip",
                34
        );
        if (androidResult != null) return androidResult;

        // 4. Public Piped fallback for resilient mobile resolution
        return tryPiped(client, cleanId);
    }

    private static ResolvedAudio tryClient(
            OkHttpClient client,
            String videoId,
            String clientName,
            String clientVersion,
            String userAgent,
            int androidSdk
    ) {
        try {
            JSONObject clientObj = new JSONObject();
            clientObj.put("clientName", clientName);
            clientObj.put("clientVersion", clientVersion);
            clientObj.put("hl", "en");
            clientObj.put("gl", "BD");
            if (androidSdk > 0) {
                clientObj.put("androidSdkVersion", androidSdk);
            }

            JSONObject context = new JSONObject();
            context.put("client", clientObj);

            JSONObject payload = new JSONObject();
            payload.put("videoId", videoId);
            payload.put("context", context);

            Request request = new Request.Builder()
                    .url("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
                    .header("User-Agent", userAgent)
                    .header("Content-Type", "application/json")
                    .post(RequestBody.create(payload.toString(), JSON_TYPE))
                    .build();

            try (Response response = client.newCall(request).execute()) {
                if (!response.isSuccessful() || response.body() == null) {
                    return null;
                }
                String raw = response.body().string();
                JSONObject json = new JSONObject(raw);
                JSONObject playability = json.optJSONObject("playabilityStatus");
                if (playability != null && !"OK".equalsIgnoreCase(playability.optString("status", ""))) {
                    return null;
                }

                JSONObject details = json.optJSONObject("videoDetails");
                String title = details != null ? details.optString("title", "") : "";

                JSONObject streamingData = json.optJSONObject("streamingData");
                if (streamingData == null) return null;

                String hls = streamingData.optString("hlsManifestUrl", "");
                if (!hls.isEmpty()) {
                    return new ResolvedAudio(hls, title);
                }

                JSONArray adaptive = streamingData.optJSONArray("adaptiveFormats");
                if (adaptive != null) {
                    String bestUrl = null;
                    int bestBitrate = -1;
                    for (int i = 0; i < adaptive.length(); i++) {
                        JSONObject fmt = adaptive.optJSONObject(i);
                        if (fmt == null) continue;
                        String mime = fmt.optString("mimeType", "");
                        String url = fmt.optString("url", "");
                        if (!url.isEmpty() && mime.startsWith("audio/")) {
                            int bitrate = fmt.optInt("bitrate", 0);
                            int bonus = mime.contains("mp4a") ? 1000000 : 0;
                            if (bitrate + bonus > bestBitrate) {
                                bestBitrate = bitrate + bonus;
                                bestUrl = url;
                            }
                        }
                    }
                    if (bestUrl != null) {
                        return new ResolvedAudio(bestUrl, title);
                    }
                }

                JSONArray formats = streamingData.optJSONArray("formats");
                if (formats != null) {
                    for (int i = 0; i < formats.length(); i++) {
                        JSONObject fmt = formats.optJSONObject(i);
                        if (fmt == null) continue;
                        String url = fmt.optString("url", "");
                        if (!url.isEmpty()) {
                            return new ResolvedAudio(url, title);
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static ResolvedAudio tryPiped(OkHttpClient client, String videoId) {
        String[] hosts = {
                "https://pipedapi.kavin.rocks",
                "https://pipedapi.adminforge.de"
        };
        for (String host : hosts) {
            try {
                Request req = new Request.Builder()
                        .url(host + "/streams/" + videoId)
                        .header("User-Agent", "BDFMRadio/1.4")
                        .build();
                try (Response resp = client.newCall(req).execute()) {
                    if (!resp.isSuccessful() || resp.body() == null) continue;
                    JSONObject json = new JSONObject(resp.body().string());
                    String title = json.optString("title", "");
                    String hls = json.optString("hls", "");
                    if (!hls.isEmpty()) {
                        return new ResolvedAudio(hls, title);
                    }
                    JSONArray audioStreams = json.optJSONArray("audioStreams");
                    if (audioStreams == null) continue;

                    String bestUrl = null;
                    int bestScore = -1;
                    for (int i = 0; i < audioStreams.length(); i++) {
                        JSONObject stream = audioStreams.optJSONObject(i);
                        if (stream == null) continue;
                        String url = stream.optString("url", "");
                        if (url.isEmpty()) continue;
                        String mime = stream.optString("mimeType", "");
                        int bitrate = stream.optInt("bitrate", 0);
                        int bonus = mime.contains("mp4") || mime.contains("m4a") ? 1000000 : 0;
                        if (bitrate + bonus > bestScore) {
                            bestScore = bitrate + bonus;
                            bestUrl = url;
                        }
                    }
                    if (bestUrl != null) {
                        return new ResolvedAudio(bestUrl, title);
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return null;
    }
}
