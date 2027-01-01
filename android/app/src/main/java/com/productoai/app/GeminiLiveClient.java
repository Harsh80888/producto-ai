package com.productoai.app;

import android.annotation.SuppressLint;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.NoiseSuppressor;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * True full-duplex Gemini Live WebSocket client (BidiGenerateContent).
 * - Mic in:  16 kHz / 16-bit / mono PCM with hardware AcousticEchoCanceler + NoiseSuppressor
 * - Voice out: 24 kHz / 16-bit / mono PCM via AudioTrack
 * - Instant barge-in flush on serverContent.interrupted
 * - Live tool calling forwarded cleanly to WebView JS
 * - Real-time RMS metering for the Jarvis Arc-Reactor Orb
 */
public class GeminiLiveClient {

    private static final int MIC_SAMPLE_RATE = 16000;
    private static final int OUT_SAMPLE_RATE = 24000;
    private static final long SETUP_TIMEOUT_MS = 8000L;

    private static final OkHttpClient SHARED_CLIENT = new OkHttpClient.Builder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .writeTimeout(6, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .pingInterval(15, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build();

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private WebView webView;
    private WebSocket webSocket;

    private volatile boolean isRunning = false;
    private volatile boolean isMuted = false;
    private volatile boolean setupCompleted = false;
    private volatile boolean toolCallInFlight = false;
    private volatile boolean triedMinimalFallback = false;
    private String lastApiKey = "";
    private String lastMinimalSetupJson = "";

    private AudioRecord audioRecord;
    private AcousticEchoCanceler echoCanceler;
    private NoiseSuppressor noiseSuppressor;
    private AudioTrack audioTrack;
    private Thread micThread;

    private long lastLevelEmitMs = 0;

    private final Runnable setupWatchdog = () -> {
        if (isRunning && !setupCompleted) {
            emitError("Live timed out connecting — check network or API key.");
            stop();
        }
    };

    public void attachWebView(WebView wv) {
        this.webView = wv;
    }

    public boolean isRunning() {
        return isRunning;
    }

    public synchronized void start(String apiKey, String setupJsonStr) {
        triedMinimalFallback = false;
        lastApiKey = apiKey != null ? apiKey.trim() : "";
        lastMinimalSetupJson = "{\"setup\":{\"model\":\"models/gemini-live-1\",\"generationConfig\":{\"responseModalities\":[\"AUDIO\"],\"speechConfig\":{\"voiceConfig\":{\"prebuiltVoiceConfig\":{\"voiceName\":\"Charon\"}}}}}}";
        startInternal(lastApiKey, setupJsonStr);
    }

    private synchronized void startInternal(String apiKey, String setupJsonStr) {
        stop();
        if (apiKey == null || apiKey.trim().isEmpty()) {
            emitError("Missing Gemini API key. Add it in Settings.");
            return;
        }
        isRunning = true;
        isMuted = false;
        setupCompleted = false;
        toolCallInFlight = false;

        // Pre-warm audio output in parallel while WebSocket handshakes
        new Thread(this::initAudioPlayback, "GeminiLiveAudioWarm").start();

        String encodedKey = apiKey.trim();
        try {
            encodedKey = java.net.URLEncoder.encode(apiKey.trim(), "UTF-8");
        } catch (Exception ignored) {}
        String wsUrl = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=" + encodedKey;
        Request request = new Request.Builder()
                .url(wsUrl)
                .addHeader("x-goog-api-key", apiKey.trim())
                .build();

        emitState("connecting", triedMinimalFallback ? "Retrying Live (minimal)..." : "Connecting to Charon...");
        mainHandler.removeCallbacks(setupWatchdog);
        mainHandler.postDelayed(setupWatchdog, SETUP_TIMEOUT_MS);

        webSocket = SHARED_CLIENT.newWebSocket(request, new WebSocketListener() {
            @Override
            public void onOpen(WebSocket ws, Response response) {
                if (!isRunning) { ws.close(1000, "stopped"); return; }
                try {
                    ws.send(setupJsonStr);
                } catch (Exception e) {
                    emitError("Failed to send Live setup.");
                    stop();
                }
            }

            @Override
            public void onMessage(WebSocket ws, String text) {
                if (!isRunning) return;
                handleServerMessage(text);
            }

            // CRITICAL: Google BidiGenerateContent sends JSON frames as BINARY UTF-8 ByteStrings!
            @Override
            public void onMessage(WebSocket ws, ByteString bytes) {
                if (!isRunning || bytes == null) return;
                handleServerMessage(bytes.utf8());
            }

            @Override
            public void onClosing(WebSocket ws, int code, String reason) {
                ws.close(1000, null);
                handleCloseOrReject(code, reason);
            }

            @Override
            public void onClosed(WebSocket ws, int code, String reason) {
                handleCloseOrReject(code, reason);
            }

            @Override
            public void onFailure(WebSocket ws, Throwable t, Response response) {
                if (!isRunning) return;
                String detail = "";
                try {
                    if (response != null && response.body() != null) {
                        detail = " · " + response.body().string();
                    }
                } catch (Exception ignored) {}
                String msg = response != null
                        ? ("HTTP " + response.code() + detail)
                        : (t != null && t.getMessage() != null ? t.getMessage() : "Connection failed");
                emitError(msg.length() > 160 ? msg.substring(0, 160) : msg);
                stop();
            }
        });
    }

    private void handleCloseOrReject(int code, String reason) {
        if (!isRunning) return;
        if (!setupCompleted && !triedMinimalFallback && (code == 1007 || code == 1008)) {
            triedMinimalFallback = true;
            mainHandler.post(() -> startInternal(lastApiKey, lastMinimalSetupJson));
            return;
        }
        String msg = (reason != null && !reason.isEmpty())
                ? ("Closed (" + code + "): " + reason)
                : ("Closed (code " + code + ")");
        if (code != 1000 && !setupCompleted) {
            emitError(msg);
        } else {
            emitState("closed", msg);
        }
        stop();
    }

    private void handleServerMessage(String jsonText) {
        try {
            JSONObject msg = new JSONObject(jsonText);

            if (msg.has("error")) {
                JSONObject err = msg.optJSONObject("error");
                String em = err != null ? err.optString("message", err.toString()) : msg.optString("error");
                emitError("Server error: " + (em.length() > 130 ? em.substring(0, 130) : em));
                stop();
                return;
            }

            if (msg.has("setupComplete")) {
                setupCompleted = true;
                mainHandler.removeCallbacks(setupWatchdog);
                if (audioTrack == null) initAudioPlayback();
                startMicStreaming();
                emitState("connected", "Connected · Charon Live");
                return;
            }

            if (msg.has("toolCall")) {
                toolCallInFlight = true; // Pause mic chunks briefly to avoid known 1008 race condition
                JSONObject toolCall = msg.optJSONObject("toolCall");
                JSONArray calls = toolCall != null ? toolCall.optJSONArray("functionCalls") : null;
                if (calls != null) {
                    for (int i = 0; i < calls.length(); i++) {
                        JSONObject call = calls.optJSONObject(i);
                        if (call == null) continue;
                        String id = call.optString("id", "");
                        String name = call.optString("name", "");
                        JSONObject args = call.optJSONObject("args");
                        emitToolCall(id, name, args != null ? args.toString() : "{}");
                    }
                }
                return;
            }

            if (msg.has("serverContent")) {
                JSONObject sc = msg.optJSONObject("serverContent");
                if (sc == null) return;

                if (sc.optBoolean("interrupted", false)) {
                    flushPlayback();
                    emitState("listening", "Listening...");
                    return;
                }

                JSONObject modelTurn = sc.optJSONObject("modelTurn");
                if (modelTurn != null) {
                    JSONArray parts = modelTurn.optJSONArray("parts");
                    if (parts != null) {
                        for (int i = 0; i < parts.length(); i++) {
                            JSONObject part = parts.optJSONObject(i);
                            if (part == null) continue;
                            if (part.has("text")) {
                                emitCaption("ai", part.optString("text", ""));
                            }
                            JSONObject inlineData = part.optJSONObject("inlineData");
                            if (inlineData != null) {
                                String mime = inlineData.optString("mimeType", "");
                                String b64 = inlineData.optString("data", "");
                                if (mime.contains("audio") && !b64.isEmpty()) {
                                    playPcmChunk(b64);
                                }
                            }
                        }
                    }
                }

                JSONObject inTrans = sc.optJSONObject("inputTranscription");
                if (inTrans != null && inTrans.has("text")) {
                    emitCaption("user", inTrans.optString("text", ""));
                }
                JSONObject outTrans = sc.optJSONObject("outputTranscription");
                if (outTrans != null && outTrans.has("text")) {
                    emitCaption("ai", outTrans.optString("text", ""));
                }

                if (sc.optBoolean("turnComplete", false)) {
                    emitState("listening", "Listening...");
                }
            }
        } catch (Exception ignored) {}
    }

    private void initAudioPlayback() {
        try {
            int minBuf = AudioTrack.getMinBufferSize(
                    OUT_SAMPLE_RATE,
                    AudioFormat.CHANNEL_OUT_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
            );
            int bufSize = Math.max(minBuf * 2, OUT_SAMPLE_RATE / 2);
            audioTrack = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build())
                    .setAudioFormat(new AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(OUT_SAMPLE_RATE)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build())
                    .setBufferSizeInBytes(bufSize)
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .build();
            audioTrack.play();
        } catch (Exception e) {
            emitError("Could not start audio output.");
        }
    }

    private void playPcmChunk(String b64) {
        try {
            if (audioTrack == null) initAudioPlayback();
            byte[] pcm = Base64.decode(b64, Base64.DEFAULT);
            if (audioTrack != null && pcm.length > 0) {
                if (audioTrack.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) {
                    audioTrack.play();
                }
                audioTrack.write(pcm, 0, pcm.length);
                float rms = computeRms(pcm, pcm.length);
                emitAudioLevel(0f, rms, "speaking");
            }
        } catch (Exception ignored) {}
    }

    private void flushPlayback() {
        try {
            if (audioTrack != null) {
                audioTrack.pause();
                audioTrack.flush();
                audioTrack.play();
            }
        } catch (Exception ignored) {}
    }

    @SuppressLint("MissingPermission")
    private void startMicStreaming() {
        micThread = new Thread(() -> {
            try {
                int minBuf = AudioRecord.getMinBufferSize(
                        MIC_SAMPLE_RATE,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT
                );
                int bufSize = Math.max(minBuf * 2, 3200);
                audioRecord = new AudioRecord(
                        MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                        MIC_SAMPLE_RATE,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT,
                        bufSize
                );

                int sessionId = audioRecord.getAudioSessionId();
                if (AcousticEchoCanceler.isAvailable()) {
                    echoCanceler = AcousticEchoCanceler.create(sessionId);
                    if (echoCanceler != null) echoCanceler.setEnabled(true);
                }
                if (NoiseSuppressor.isAvailable()) {
                    noiseSuppressor = NoiseSuppressor.create(sessionId);
                    if (noiseSuppressor != null) noiseSuppressor.setEnabled(true);
                }

                audioRecord.startRecording();
                byte[] buffer = new byte[3200]; // ~100ms at 16 kHz mono 16-bit

                while (isRunning && audioRecord != null) {
                    int read = audioRecord.read(buffer, 0, buffer.length);
                    if (read <= 0 || isMuted || toolCallInFlight || webSocket == null) continue;

                    float rms = computeRms(buffer, read);
                    emitAudioLevel(rms, 0f, null);

                    String b64 = Base64.encodeToString(buffer, 0, read, Base64.NO_WRAP);
                    JSONObject chunk = new JSONObject();
                    JSONObject realtimeInput = new JSONObject();
                    JSONArray mediaChunks = new JSONArray();
                    JSONObject item = new JSONObject();
                    item.put("mimeType", "audio/pcm;rate=16000");
                    item.put("data", b64);
                    mediaChunks.put(item);
                    realtimeInput.put("mediaChunks", mediaChunks);
                    chunk.put("realtimeInput", realtimeInput);
                    webSocket.send(chunk.toString());
                }
            } catch (Exception e) {
                if (isRunning) emitError("Microphone streaming error.");
            }
        }, "GeminiLiveMicThread");
        micThread.start();
    }

    public void setMuted(boolean muted) {
        this.isMuted = muted;
        emitState(muted ? "muted" : "listening", muted ? "Microphone muted" : "Listening...");
    }

    public void sendTextPrompt(String text) {
        if (!isRunning || webSocket == null || text == null) return;
        try {
            JSONObject root = new JSONObject();
            JSONObject cc = new JSONObject();
            JSONArray turns = new JSONArray();
            JSONObject turn = new JSONObject();
            turn.put("role", "user");
            JSONArray parts = new JSONArray();
            parts.put(new JSONObject().put("text", text));
            turn.put("parts", parts);
            turns.put(turn);
            cc.put("turns", turns);
            cc.put("turnComplete", true);
            root.put("clientContent", cc);
            webSocket.send(root.toString());
        } catch (Exception ignored) {}
    }

    public void sendToolResponse(String callId, String name, String resultJsonStr) {
        if (!isRunning || webSocket == null) return;
        try {
            JSONObject responseObj;
            try {
                responseObj = new JSONObject(resultJsonStr);
            } catch (Exception e) {
                responseObj = new JSONObject().put("result", resultJsonStr);
            }
            JSONObject fnResp = new JSONObject();
            fnResp.put("id", callId);
            fnResp.put("name", name);
            fnResp.put("response", responseObj);

            JSONArray arr = new JSONArray();
            arr.put(fnResp);

            JSONObject root = new JSONObject();
            root.put("toolResponse", new JSONObject().put("functionResponses", arr));
            webSocket.send(root.toString());
        } catch (Exception ignored) {
        } finally {
            toolCallInFlight = false;
        }
    }

    public synchronized void stop() {
        isRunning = false;
        setupCompleted = false;
        mainHandler.removeCallbacks(setupWatchdog);
        if (webSocket != null) {
            try { webSocket.close(1000, "user_end"); } catch (Exception ignored) {}
            webSocket = null;
        }
        if (micThread != null) {
            try { micThread.interrupt(); } catch (Exception ignored) {}
            micThread = null;
        }
        if (echoCanceler != null) {
            try { echoCanceler.release(); } catch (Exception ignored) {}
            echoCanceler = null;
        }
        if (noiseSuppressor != null) {
            try { noiseSuppressor.release(); } catch (Exception ignored) {}
            noiseSuppressor = null;
        }
        if (audioRecord != null) {
            try { audioRecord.stop(); } catch (Exception ignored) {}
            try { audioRecord.release(); } catch (Exception ignored) {}
            audioRecord = null;
        }
        if (audioTrack != null) {
            try { audioTrack.stop(); } catch (Exception ignored) {}
            try { audioTrack.release(); } catch (Exception ignored) {}
            audioTrack = null;
        }
    }

    private float computeRms(byte[] pcm, int len) {
        long sum = 0;
        int samples = len / 2;
        if (samples <= 0) return 0f;
        for (int i = 0; i < len - 1; i += 2) {
            short s = (short) ((pcm[i] & 0xFF) | (pcm[i + 1] << 8));
            sum += (long) s * s;
        }
        double rms = Math.sqrt((double) sum / samples) / 32768.0;
        return (float) Math.min(1.0, rms * 4.5);
    }

    private void emitState(String state, String label) {
        eval("if(window.__onGeminiLiveState)window.__onGeminiLiveState(" + JSONObject.quote(state) + "," + JSONObject.quote(label) + ");");
    }

    private void emitError(String msg) {
        eval("if(window.__onGeminiLiveError)window.__onGeminiLiveError(" + JSONObject.quote(msg) + ");");
    }

    private void emitCaption(String role, String text) {
        if (text == null || text.trim().isEmpty()) return;
        eval("if(window.__onGeminiLiveCaption)window.__onGeminiLiveCaption(" + JSONObject.quote(role) + "," + JSONObject.quote(text) + ");");
    }

    private void emitToolCall(String id, String name, String argsJson) {
        eval("if(window.__onGeminiLiveToolCall)window.__onGeminiLiveToolCall(" + JSONObject.quote(id) + "," + JSONObject.quote(name) + "," + JSONObject.quote(argsJson) + ");");
    }

    private void emitAudioLevel(float micRms, float aiRms, String stateOverride) {
        long now = System.currentTimeMillis();
        if (stateOverride == null && now - lastLevelEmitMs < 60) return;
        lastLevelEmitMs = now;
        String ov = stateOverride != null ? JSONObject.quote(stateOverride) : "null";
        eval("if(window.__onGeminiLiveLevel)window.__onGeminiLiveLevel(" + micRms + "," + aiRms + "," + ov + ");");
    }

    private void eval(String js) {
        mainHandler.post(() -> {
            if (webView == null) return;
            try { webView.evaluateJavascript(js, null); } catch (Exception ignored) {}
        });
    }
}
