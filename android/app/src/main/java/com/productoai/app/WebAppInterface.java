package com.productoai.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Locale;

public class WebAppInterface {

    private final Context context;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final GeminiLiveClient liveClient = new GeminiLiveClient();
    private WebView attachedWebView;
    private SpeechRecognizer speechRecognizer;
    private TextToSpeech textToSpeech;
    private boolean ttsReady = false;
    private String pendingTtsText = null;

    public WebAppInterface(Context context) {
        this.context = context.getApplicationContext();
    }

    public void attachWebView(WebView wv) {
        this.attachedWebView = wv;
        liveClient.attachWebView(wv);
    }

    @JavascriptInterface public boolean isNativeApp() { return true; }

    @JavascriptInterface
    public void vibrate(long ms) {
        try {
            Vibrator v = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null && v.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    v.vibrate(ms);
                }
            }
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void showToast(String message) {
        mainHandler.post(() -> {
            try { Toast.makeText(context, message, Toast.LENGTH_SHORT).show(); } catch (Exception ignored) {}
        });
    }

    // --- Steps ---
    @JavascriptInterface public int getStepCount() { return MainActivity.liveStepCount; }
    @JavascriptInterface public void resetStepCount() { MainActivity.resetSteps(); }

    // --- Private API key sync for CallReplyActivity 1-shot cloud replies ---
    @JavascriptInterface
    public void saveGeminiKeyNative(String key) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(CallReplyActivity.PREFS_APP, Context.MODE_PRIVATE);
            prefs.edit().putString(CallReplyActivity.KEY_GEMINI_API, key != null ? key.trim() : "").apply();
        } catch (Exception ignored) {}
    }

    // --- Drain actions queued by CallReplyActivity (done / skip / snooze) so Call Reply stays synced with main AI ---
    @JavascriptInterface
    public String drainPendingCallActions() {
        try {
            SharedPreferences prefs = context.getSharedPreferences(CallReplyActivity.PREFS_APP, Context.MODE_PRIVATE);
            String raw = prefs.getString("pending_call_actions", "[]");
            prefs.edit().putString("pending_call_actions", "[]").apply();
            return raw != null ? raw : "[]";
        } catch (Exception e) {
            return "[]";
        }
    }

    // --- Native OkHttp POST bridge (bypasses Android WebView CORS for AQ. / AIza keys) ---
    @JavascriptInterface
    public void httpPostJson(final String reqId, final String url, final String jsonBody, final String apiKey) {
        new Thread(() -> {
            int code = 0;
            String respBody = "";
            String err = "";
            try {
                okhttp3.OkHttpClient client = new okhttp3.OkHttpClient.Builder()
                        .connectTimeout(15, java.util.concurrent.TimeUnit.SECONDS)
                        .readTimeout(30, java.util.concurrent.TimeUnit.SECONDS)
                        .build();
                okhttp3.Request.Builder rb = new okhttp3.Request.Builder()
                        .url(url)
                        .post(okhttp3.RequestBody.create(jsonBody != null ? jsonBody : "{}", okhttp3.MediaType.parse("application/json")));
                if (apiKey != null && !apiKey.trim().isEmpty()) {
                    rb.addHeader("x-goog-api-key", apiKey.trim());
                }
                try (okhttp3.Response resp = client.newCall(rb.build()).execute()) {
                    code = resp.code();
                    respBody = resp.body() != null ? resp.body().string() : "";
                }
            } catch (Exception e) {
                err = e.getMessage() != null ? e.getMessage() : "Network error";
            }
            final int fc = code;
            final String fb = respBody;
            final String fe = err;
            mainHandler.post(() -> {
                if (attachedWebView == null) return;
                try {
                    attachedWebView.evaluateJavascript(
                            "if(window.__onNativeHttpRes)window.__onNativeHttpRes(" + JSONObject.quote(reqId) + "," + fc + "," + JSONObject.quote(fb) + "," + JSONObject.quote(fe) + ");",
                            null
                    );
                } catch (Exception ignored) {}
            });
        }, "NativeHttpPost").start();
    }

    // --- Gemini Live WebSocket Bridge (stops SpeechRecognizer first to avoid mic conflict!) ---
    @JavascriptInterface
    public void startGeminiLive(String apiKey, String setupJson) {
        stopVoiceListening();
        stopSpeaking();
        liveClient.start(apiKey, setupJson);
    }

    @JavascriptInterface
    public void stopGeminiLive() {
        liveClient.stop();
    }

    @JavascriptInterface
    public void setLiveMuted(boolean muted) {
        liveClient.setMuted(muted);
    }

    @JavascriptInterface
    public void sendLiveTextPrompt(String text) {
        liveClient.sendTextPrompt(text);
    }

    @JavascriptInterface
    public void sendLiveToolResponse(String callId, String name, String resultJson) {
        liveClient.sendToolResponse(callId, name, resultJson);
    }

    // --- Alarms, Wakeup, Bedtime Summary & Producto AI Calling ---
    @JavascriptInterface
    public void scheduleAlarm(String taskId, String title, String timeStr, long epochMillis) {
        AlarmReceiver.scheduleTaskAlarm(context, taskId, title, timeStr, epochMillis);
    }

    @JavascriptInterface
    public void cancelAlarm(String taskId) {
        AlarmReceiver.cancelById(context, taskId);
    }

    @JavascriptInterface
    public void stopAlarm() {
        AlarmReceiver.stopAlarm();
    }

    @JavascriptInterface
    public void triggerCallNow(String callId, String title, String reason, String callType) {
        ProductoCallService.startCall(context, callId, title, reason, callType);
    }

    @JavascriptInterface
    public void scheduleProductoCall(String callId, String title, String reason, String callType, long epochMillis) {
        AlarmReceiver.scheduleCall(context, callId, title, reason, callType, epochMillis);
    }

    @JavascriptInterface
    public void stopProductoCall() {
        ProductoCallService.stopCall(context);
    }

    @JavascriptInterface
    public void setWakeupSchedule(boolean enabled, int hour, int minute) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(AlarmReceiver.PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putBoolean("wakeup_enabled", enabled)
                    .putInt("wakeup_hour", hour)
                    .putInt("wakeup_minute", minute)
                    .apply();
            AlarmReceiver.scheduleNextWakeupAlarm(context);
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void setBedtimeSchedule(boolean enabled, String startStr, String endStr) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(AlarmReceiver.PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences.Editor ed = prefs.edit().putBoolean("bedtime_enabled", enabled);
            if (startStr != null && startStr.contains(":")) {
                String[] sp = startStr.split(":");
                ed.putInt("bedtime_hour", Integer.parseInt(sp[0].trim()));
                ed.putInt("bedtime_minute", Integer.parseInt(sp[1].trim()));
            }
            if (endStr != null && endStr.contains(":")) {
                String[] ep = endStr.split(":");
                ed.putInt("wakeup_hour", Integer.parseInt(ep[0].trim()));
                ed.putInt("wakeup_minute", Integer.parseInt(ep[1].trim()));
            }
            ed.apply();
            AlarmReceiver.scheduleBedtimeSummaryCall(context);
            AlarmReceiver.scheduleNextWakeupAlarm(context);
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void openMorningAlarmTest() {
        Intent i = new Intent(context, AlarmActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(i);
    }

    // --- Home Screen Widget ---
    @JavascriptInterface
    public void updateWidgetData(String nextTask, String meta, String healthStatus) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(ProductoWidgetProvider.PREFS_WIDGET, Context.MODE_PRIVATE);
            prefs.edit()
                    .putString(ProductoWidgetProvider.KEY_NEXT_TASK, nextTask != null && !nextTask.isEmpty() ? nextTask : "Plan your day with Producto AI")
                    .putString(ProductoWidgetProvider.KEY_META, meta != null ? meta : "0 steps  ·  Tap below to talk")
                    .putString(ProductoWidgetProvider.KEY_HEALTH_STATUS, healthStatus != null ? healthStatus : "PENDING")
                    .apply();
            ProductoWidgetProvider.updateAllWidgets(context);
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void setVoiceLanguage(String langTag) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(CallReplyActivity.PREFS_APP, Context.MODE_PRIVATE);
            prefs.edit().putString("voice_lang", langTag != null && !langTag.trim().isEmpty() ? langTag.trim() : "en-IN").apply();
        } catch (Exception ignored) {}
    }

    private String getVoiceLanguage() {
        try {
            SharedPreferences prefs = context.getSharedPreferences(CallReplyActivity.PREFS_APP, Context.MODE_PRIVATE);
            return prefs.getString("voice_lang", "en-IN");
        } catch (Exception e) {
            return "en-IN";
        }
    }

    private void setMicBeepMuted(boolean mute) {
        try {
            android.media.AudioManager am = (android.media.AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                int dir = mute ? android.media.AudioManager.ADJUST_MUTE : android.media.AudioManager.ADJUST_UNMUTE;
                am.adjustStreamVolume(android.media.AudioManager.STREAM_NOTIFICATION, dir, 0);
                am.adjustStreamVolume(android.media.AudioManager.STREAM_SYSTEM, dir, 0);
            }
        } catch (Exception ignored) {}
    }

    // --- Speech-to-Text (Silent — mutes Android mic beep!) ---
    @JavascriptInterface
    public boolean startVoiceListening() {
        if (ContextCompat.checkSelfPermission(context, android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            dispatchVoiceError("Microphone permission required.");
            return false;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(context)) {
            dispatchVoiceError("Speech recognition unavailable.");
            return false;
        }
        mainHandler.post(() -> {
            try {
                if (speechRecognizer != null) {
                    speechRecognizer.cancel();
                    speechRecognizer.destroy();
                    speechRecognizer = null;
                }
                setMicBeepMuted(true);
                mainHandler.postDelayed(() -> setMicBeepMuted(false), 900);
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(context);
                speechRecognizer.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle params) { setMicBeepMuted(false); }
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float rmsdB) {}
                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() {}
                    @Override public void onEvent(int eventType, Bundle params) {}
                    @Override public void onError(int error) { setMicBeepMuted(false); dispatchVoiceError("no_speech"); }
                    @Override public void onResults(Bundle results) {
                        setMicBeepMuted(false);
                        ArrayList<String> m = results != null ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
                        dispatchVoiceResult(m != null && !m.isEmpty() ? m.get(0) : "", true);
                    }
                    @Override public void onPartialResults(Bundle partialResults) {
                        ArrayList<String> m = partialResults != null ? partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
                        if (m != null && !m.isEmpty()) dispatchVoiceResult(m.get(0), false);
                    }
                });
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                String lang = getVoiceLanguage();
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                speechRecognizer.startListening(intent);
            } catch (Exception e) {
                setMicBeepMuted(false);
                dispatchVoiceError("Could not start voice listener.");
            }
        });
        return true;
    }

    @JavascriptInterface
    public void stopVoiceListening() {
        mainHandler.post(() -> {
            try {
                if (speechRecognizer != null) {
                    speechRecognizer.stopListening();
                    speechRecognizer.cancel();
                }
            } catch (Exception ignored) {}
        });
    }

    @JavascriptInterface
    public String listEnglishVoices() {
        org.json.JSONArray arr = new org.json.JSONArray();
        try {
            if (textToSpeech != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && textToSpeech.getVoices() != null) {
                for (Voice v : textToSpeech.getVoices()) {
                    if (v == null || v.getLocale() == null) continue;
                    if (!"en".equalsIgnoreCase(v.getLocale().getLanguage())) continue;
                    org.json.JSONObject o = new org.json.JSONObject();
                    o.put("name", v.getName());
                    o.put("locale", v.getLocale().toLanguageTag());
                    o.put("offline", !v.isNetworkConnectionRequired());
                    arr.put(o);
                }
            }
        } catch (Exception ignored) {}
        return arr.toString();
    }

    @JavascriptInterface
    public void setPreferredVoice(String voiceName, float pitch) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(CallReplyActivity.PREFS_APP, Context.MODE_PRIVATE);
            prefs.edit()
                    .putString("tts_voice_name", voiceName != null ? voiceName.trim() : "")
                    .putFloat("tts_pitch", Math.max(0.65f, Math.min(1.2f, pitch)))
                    .apply();
            mainHandler.post(() -> {
                if (textToSpeech != null && ttsReady) {
                    applyPreferredMaleVoice(textToSpeech);
                }
            });
        } catch (Exception ignored) {}
    }

    private void applyPreferredMaleVoice(TextToSpeech tts) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(CallReplyActivity.PREFS_APP, Context.MODE_PRIVATE);
            String savedName = prefs.getString("tts_voice_name", "");
            float pitch = prefs.getFloat("tts_pitch", 0.84f);
            tts.setPitch(pitch);
            tts.setSpeechRate(1.0f);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && tts.getVoices() != null) {
                if (savedName != null && !savedName.isEmpty()) {
                    for (Voice v : tts.getVoices()) {
                        if (v != null && savedName.equals(v.getName())) {
                            tts.setVoice(v);
                            return;
                        }
                    }
                }
                // Smart male heuristic (prefers explicit male tags, skips known female tags)
                Voice best = null;
                int bestScore = -999;
                for (Voice v : tts.getVoices()) {
                    if (v == null || v.getLocale() == null) continue;
                    if (!"en".equalsIgnoreCase(v.getLocale().getLanguage())) continue;
                    String n = (v.getName() != null ? v.getName() : "").toLowerCase(Locale.US);
                    int score = 0;
                    if (n.contains("#male") || n.contains("-male") || n.contains("_male")) score += 80;
                    if (n.contains("-iom-") || n.contains("-iob-") || n.contains("-tpd-") || n.contains("-iol-") || n.contains("-rjs-") || n.contains("-enc-") || n.contains("-ena-") || n.contains("-end-")) score += 45;
                    if (n.contains("david") || n.contains("mark") || n.contains("daniel") || n.contains("george") || n.contains("james") || n.contains("rishi") || n.contains("guy")) score += 50;
                    if (n.contains("#female") || n.contains("-female") || n.contains("_female") || n.contains("-sfg-") || n.contains("-tpf-") || n.contains("samantha") || n.contains("aria") || n.contains("jenny") || n.contains("zira") || n.contains("neerja")) score -= 80;
                    if (!v.isNetworkConnectionRequired()) score += 10;
                    if (score > bestScore) {
                        bestScore = score;
                        best = v;
                    }
                }
                if (best != null && bestScore > 0) {
                    tts.setVoice(best);
                } else {
                    // No clearly tagged male voice installed -> drop pitch slightly for deeper masculine tone
                    tts.setPitch(Math.min(pitch, 0.78f));
                }
            }
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void speakText(final String text) {
        if (text == null || text.trim().isEmpty()) { dispatchTtsDone(); return; }
        mainHandler.post(() -> {
            try {
                if (textToSpeech == null) {
                    pendingTtsText = text;
                    textToSpeech = new TextToSpeech(context, status -> {
                        if (status == TextToSpeech.SUCCESS) {
                            ttsReady = true;
                            try {
                                textToSpeech.setLanguage(Locale.US);
                                applyPreferredMaleVoice(textToSpeech);
                                textToSpeech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                                    @Override public void onStart(String utteranceId) {}
                                    @Override public void onDone(String utteranceId) { dispatchTtsDone(); }
                                    @Override public void onError(String utteranceId) { dispatchTtsDone(); }
                                });
                            } catch (Exception ignored) {}
                            if (pendingTtsText != null) {
                                String s = pendingTtsText;
                                pendingTtsText = null;
                                textToSpeech.speak(s, TextToSpeech.QUEUE_FLUSH, null, "producto_tts");
                            }
                        } else dispatchTtsDone();
                    });
                } else if (ttsReady) {
                    applyPreferredMaleVoice(textToSpeech);
                    textToSpeech.speak(text, TextToSpeech.QUEUE_FLUSH, null, "producto_tts");
                } else {
                    pendingTtsText = text;
                }
            } catch (Exception e) {
                dispatchTtsDone();
            }
        });
    }

    @JavascriptInterface
    public void stopSpeaking() {
        mainHandler.post(() -> {
            pendingTtsText = null;
            try { if (textToSpeech != null) textToSpeech.stop(); } catch (Exception ignored) {}
        });
    }

    private void dispatchVoiceResult(String text, boolean isFinal) {
        mainHandler.post(() -> {
            if (attachedWebView == null) return;
            try {
                attachedWebView.evaluateJavascript(
                        "if(window.__onProductoVoiceResult)window.__onProductoVoiceResult(" + JSONObject.quote(text) + "," + isFinal + ");",
                        null
                );
            } catch (Exception ignored) {}
        });
    }

    private void dispatchVoiceError(String msg) {
        mainHandler.post(() -> {
            if (attachedWebView == null) return;
            try {
                attachedWebView.evaluateJavascript(
                        "if(window.__onProductoVoiceError)window.__onProductoVoiceError(" + JSONObject.quote(msg) + ");",
                        null
                );
            } catch (Exception ignored) {}
        });
    }

    private void dispatchTtsDone() {
        mainHandler.post(() -> {
            if (attachedWebView == null) return;
            try {
                attachedWebView.evaluateJavascript("if(window.__onProductoTtsDone)window.__onProductoTtsDone();", null);
            } catch (Exception ignored) {}
        });
    }

    public void cleanupAll() {
        liveClient.stop();
        mainHandler.post(() -> {
            try {
                if (speechRecognizer != null) { speechRecognizer.cancel(); speechRecognizer.destroy(); speechRecognizer = null; }
                if (textToSpeech != null) { textToSpeech.stop(); textToSpeech.shutdown(); textToSpeech = null; }
                ttsReady = false;
                attachedWebView = null;
            } catch (Exception ignored) {}
        });
    }
}
