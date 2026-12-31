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

    // --- Gemini Live WebSocket Bridge ---
    @JavascriptInterface
    public void startGeminiLive(String apiKey, String setupJson) {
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

    // --- Speech-to-Text ---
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
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(context);
                speechRecognizer.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle params) {}
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float rmsdB) {}
                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() {}
                    @Override public void onEvent(int eventType, Bundle params) {}
                    @Override public void onError(int error) { dispatchVoiceError("Didn't catch that — tap mic to retry."); }
                    @Override public void onResults(Bundle results) {
                        ArrayList<String> m = results != null ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
                        dispatchVoiceResult(m != null && !m.isEmpty() ? m.get(0) : "", true);
                    }
                    @Override public void onPartialResults(Bundle partialResults) {
                        ArrayList<String> m = partialResults != null ? partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
                        if (m != null && !m.isEmpty()) dispatchVoiceResult(m.get(0), false);
                    }
                });
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault());
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                speechRecognizer.startListening(intent);
            } catch (Exception e) {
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

    private void pickBestMaleVoice(TextToSpeech tts) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && tts.getVoices() != null) {
                Voice chosen = null;
                for (Voice v : tts.getVoices()) {
                    if (v == null || v.getLocale() == null) continue;
                    if (!"en".equalsIgnoreCase(v.getLocale().getLanguage())) continue;
                    String n = v.getName() != null ? v.getName().toLowerCase() : "";
                    boolean male = n.contains("male") || n.contains("-iom-") || n.contains("-iob-")
                            || n.contains("-tpd-") || n.contains("-sfg-") || n.contains("-rjs-")
                            || n.contains("en-us-x-iol") || n.contains("en-in-x-ene");
                    if (male && !v.isNetworkConnectionRequired()) { chosen = v; break; }
                    if (male && chosen == null) chosen = v;
                }
                if (chosen != null) tts.setVoice(chosen);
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
                                pickBestMaleVoice(textToSpeech);
                                textToSpeech.setPitch(0.88f);
                                textToSpeech.setSpeechRate(1.0f);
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
