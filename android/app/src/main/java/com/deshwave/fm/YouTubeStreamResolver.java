package com.deshwave.fm;

import java.util.regex.Matcher;
import java.util.regex.Pattern;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import org.json.JSONArray;
import org.json.JSONObject;

public final class YouTubeStreamResolver {

    private static final MediaType JSON_TYPE = MediaType.get("application/json; charset=utf-8");
    private static final Pattern VISITOR_PATTERN = Pattern.compile("\"visitorData\"\\s*:\\s*\"([^\"]+)\"");

    public static class ResolvedAudio {
        public final String streamUrl;
        public final String title;
        public final String userAgent;

        public ResolvedAudio(String streamUrl, String title, String userAgent) {
            this.streamUrl = streamUrl;
            this.title = title;
            this.userAgent = userAgent;
        }
    }

    private YouTubeStreamResolver() {}

    public static ResolvedAudio resolveAudioStream(OkHttpClient client, String videoId) {
        if (client == null || videoId == null || videoId.trim().isEmpty()) {
            return null;
        }
        String cleanId = videoId.trim();

        // 1. ANDROID_VR provides direct ExoPlayer-compatible audio streams without cipher signatures
        ResolvedAudio vrDirect = tryClient(
                client,
                cleanId,
                "",
                "US",
                "ANDROID_VR",
                "1.62.27",
                "28",
                "com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12; en_US) gzip",
                "Oculus",
                "Quest 3",
                "Android",
                "12",
                32
        );
        if (vrDirect != null) return vrDirect;

        // 2. IOS client provides HLS audio manifests cleanly for live & VOD streams
        ResolvedAudio iosDirect = tryClient(
                client,
                cleanId,
                "",
                "US",
                "IOS",
                "20.10.4",
                "5",
                "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)",
                "Apple",
                "iPhone16,2",
                "iPhone",
                "18.3.22D63",
                0
        );
        if (iosDirect != null) return iosDirect;

        String visitorData = fetchVisitorData(client, cleanId);

        // 3. Retry ANDROID_VR & IOS with page visitorData + BD locale
        if (!visitorData.isEmpty()) {
            ResolvedAudio vrWithVisitor = tryClient(
                    client,
                    cleanId,
                    visitorData,
                    "BD",
                    "ANDROID_VR",
                    "1.62.27",
                    "28",
                    "com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12; en_US) gzip",
                    "Oculus",
                    "Quest 3",
                    "Android",
                    "12",
                    32
            );
            if (vrWithVisitor != null) return vrWithVisitor;

            ResolvedAudio iosWithVisitor = tryClient(
                    client,
                    cleanId,
                    visitorData,
                    "BD",
                    "IOS",
                    "20.10.4",
                    "5",
                    "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)",
                    "Apple",
                    "iPhone16,2",
                    "iPhone",
                    "18.3.22D63",
                    0
            );
            if (iosWithVisitor != null) return iosWithVisitor;
        }

        // 4. Standard ANDROID Innertube client
        ResolvedAudio androidResult = tryClient(
                client,
                cleanId,
                visitorData,
                "US",
                "ANDROID",
                "20.10.38",
                "3",
                "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
                "Google",
                "Pixel 8",
                "Android",
                "14",
                34
        );
        if (androidResult != null) return androidResult;

        // 5. ANDROID_MUSIC client for music videos & mixes
        ResolvedAudio musicResult = tryClient(
                client,
                cleanId,
                visitorData,
                "US",
                "ANDROID_MUSIC",
                "8.05.51",
                "21",
                "com.google.android.apps.youtube.music/8.05.51 (Linux; U; Android 14) gzip",
                "Google",
                "Pixel 8",
                "Android",
                "14",
                34
        );
        if (musicResult != null) return musicResult;

        // 6. Direct YouTube watch HTML ytInitialPlayerResponse (for live HLS streams on mobile IPs)
        ResolvedAudio watchResult = tryWatchPage(client, cleanId);
        if (watchResult != null) return watchResult;

        // 7. Public Invidious fallback
        return tryInvidious(client, cleanId);
    }

    private static String fetchVisitorData(OkHttpClient client, String videoId) {
        String[] urls = {
                "https://www.youtube.com/embed/" + videoId,
                "https://www.youtube.com/watch?v=" + videoId
        };
        for (String targetUrl : urls) {
            try {
                Request req = new Request.Builder()
                        .url(targetUrl)
                        .header("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36")
                        .build();
                try (Response resp = client.newCall(req).execute()) {
                    if (resp.isSuccessful() && resp.body() != null) {
                        String html = resp.body().string();
                        Matcher m = VISITOR_PATTERN.matcher(html);
                        if (m.find()) {
                            return m.group(1);
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return "";
    }

    private static ResolvedAudio extractFromPlayerJson(JSONObject json, String userAgent) {
        if (json == null) return null;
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
            return new ResolvedAudio(hls, title, userAgent);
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
                return new ResolvedAudio(bestUrl, title, userAgent);
            }
        }

        JSONArray formats = streamingData.optJSONArray("formats");
        if (formats != null) {
            for (int i = 0; i < formats.length(); i++) {
                JSONObject fmt = formats.optJSONObject(i);
                if (fmt == null) continue;
                String url = fmt.optString("url", "");
                if (!url.isEmpty()) {
                    return new ResolvedAudio(url, title, userAgent);
                }
            }
        }
        return null;
    }

    private static ResolvedAudio tryClient(
            OkHttpClient client,
            String videoId,
            String visitorData,
            String gl,
            String clientName,
            String clientVersion,
            String clientIdHeader,
            String userAgent,
            String deviceMake,
            String deviceModel,
            String osName,
            String osVersion,
            int androidSdk
    ) {
        try {
            JSONObject clientObj = new JSONObject();
            clientObj.put("clientName", clientName);
            clientObj.put("clientVersion", clientVersion);
            clientObj.put("hl", "en");
            clientObj.put("gl", gl != null && !gl.isEmpty() ? gl : "US");
            if (deviceMake != null && !deviceMake.isEmpty()) {
                clientObj.put("deviceMake", deviceMake);
            }
            if (deviceModel != null && !deviceModel.isEmpty()) {
                clientObj.put("deviceModel", deviceModel);
            }
            if (osName != null && !osName.isEmpty()) {
                clientObj.put("osName", osName);
            }
            if (osVersion != null && !osVersion.isEmpty()) {
                clientObj.put("osVersion", osVersion);
            }
            if (androidSdk > 0) {
                clientObj.put("androidSdkVersion", androidSdk);
            }
            if (visitorData != null && !visitorData.isEmpty()) {
                clientObj.put("visitorData", visitorData);
            }

            JSONObject context = new JSONObject();
            context.put("client", clientObj);

            JSONObject payload = new JSONObject();
            payload.put("videoId", videoId);
            payload.put("contentCheckOk", true);
            payload.put("racyCheckOk", true);
            payload.put("context", context);

            Request.Builder reqBuilder = new Request.Builder()
                    .url("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
                    .header("User-Agent", userAgent)
                    .header("Content-Type", "application/json")
                    .header("X-YouTube-Client-Name", clientIdHeader)
                    .header("X-YouTube-Client-Version", clientVersion);
            if (visitorData != null && !visitorData.isEmpty()) {
                reqBuilder.header("X-Goog-Visitor-Id", visitorData);
            }

            Request request = reqBuilder
                    .post(RequestBody.create(payload.toString(), JSON_TYPE))
                    .build();

            try (Response response = client.newCall(request).execute()) {
                if (!response.isSuccessful() || response.body() == null) {
                    return null;
                }
                String raw = response.body().string();
                JSONObject json = new JSONObject(raw);
                return extractFromPlayerJson(json, userAgent);
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static ResolvedAudio tryWatchPage(OkHttpClient client, String videoId) {
        String webUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
        try {
            Request req = new Request.Builder()
                    .url("https://www.youtube.com/watch?v=" + videoId + "&bpctr=9999999999&has_verified=1")
                    .header("User-Agent", webUa)
                    .header("Accept-Language", "en-US,en;q=0.9")
                    .build();
            try (Response resp = client.newCall(req).execute()) {
                if (!resp.isSuccessful() || resp.body() == null) return null;
                String html = resp.body().string();
                String marker = "ytInitialPlayerResponse = ";
                int startIdx = html.indexOf(marker);
                if (startIdx < 0) return null;
                int jsonStart = html.indexOf('{', startIdx + marker.length());
                if (jsonStart < 0) return null;

                int depth = 0;
                boolean inString = false;
                boolean escaped = false;
                int jsonEnd = -1;
                for (int i = jsonStart; i < html.length(); i++) {
                    char c = html.charAt(i);
                    if (escaped) {
                        escaped = false;
                        continue;
                    }
                    if (c == '\\' && inString) {
                        escaped = true;
                        continue;
                    }
                    if (c == '"') {
                        inString = !inString;
                        continue;
                    }
                    if (!inString) {
                        if (c == '{') {
                            depth++;
                        } else if (c == '}') {
                            depth--;
                            if (depth == 0) {
                                jsonEnd = i + 1;
                                break;
                            }
                        }
                    }
                }
                if (jsonEnd > jsonStart) {
                    JSONObject json = new JSONObject(html.substring(jsonStart, jsonEnd));
                    return extractFromPlayerJson(json, webUa);
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static ResolvedAudio tryInvidious(OkHttpClient client, String videoId) {
        String[] hosts = {
                "https://inv.nadeko.net",
                "https://yewtu.be",
                "https://invidious.nerdvpn.de",
                "https://invidious.protokolla.fi"
        };
        for (String host : hosts) {
            try {
                Request req = new Request.Builder()
                        .url(host + "/api/v1/videos/" + videoId)
                        .header("User-Agent", "BDFMRadio/1.4")
                        .build();
                try (Response resp = client.newCall(req).execute()) {
                    if (!resp.isSuccessful() || resp.body() == null) continue;
                    JSONObject json = new JSONObject(resp.body().string());
                    String title = json.optString("title", "");
                    String hls = json.optString("hlsUrl", "");
                    if (!hls.isEmpty()) {
                        return new ResolvedAudio(hls, title, null);
                    }
                    JSONArray adaptiveFormats = json.optJSONArray("adaptiveFormats");
                    if (adaptiveFormats == null) continue;

                    String bestUrl = null;
                    int bestScore = -1;
                    for (int i = 0; i < adaptiveFormats.length(); i++) {
                        JSONObject stream = adaptiveFormats.optJSONObject(i);
                        if (stream == null) continue;
                        String url = stream.optString("url", "");
                        String type = stream.optString("type", "");
                        if (url.isEmpty() || !type.startsWith("audio/")) continue;
                        int bitrate = stream.optInt("bitrate", 0);
                        int bonus = (type.contains("mp4a") || type.contains("m4a")) ? 1000000 : 0;
                        if (bitrate + bonus > bestScore) {
                            bestScore = bitrate + bonus;
                            bestUrl = url;
                        }
                    }
                    if (bestUrl != null) {
                        return new ResolvedAudio(bestUrl, title, null);
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return null;
    }
}
