package com.productoai.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.Gravity;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Compact top-anchored translucent popup for quick 1-shot voice replies to Producto AI calls.
 * Immediately stops vibration & alarm on open. Zero SYSTEM_ALERT_WINDOW permission needed!
 */
public class CallReplyActivity extends AppCompatActivity {

    public static final String PREFS_APP = "producto_ai_prefs";
    public static final String KEY_GEMINI_API = "gemini_api_key";

    private SpeechRecognizer speechRecognizer;
    private TextView statusText;
    private TextView transcriptText;
    private String callReason = "Checking in with you";
    private String callType = "checkin";
    private String callId = "call_reply";

    @SuppressLint("SetTextI18n")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Immediately stop vibration & alarm!
        ProductoCallService.stopCall(this);
        AlarmReceiver.stopAlarm();

        if (getIntent() != null) {
            String r = getIntent().getStringExtra("call_reason");
            String t = getIntent().getStringExtra("call_type");
            String id = getIntent().getStringExtra("call_id");
            if (r != null && !r.isEmpty()) callReason = r;
            if (t != null && !t.isEmpty()) callType = t;
            if (id != null && !id.isEmpty()) callId = id;
        }

        Window w = getWindow();
        w.setGravity(Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        w.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT);
        w.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);

        buildUi();
        startListening();
    }

    @SuppressLint("SetTextI18n")
    private void buildUi() {
        LinearLayout outer = new LinearLayout(this);
        outer.setOrientation(LinearLayout.VERTICAL);
        outer.setPadding(dp(12), dp(18), dp(12), dp(12));

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(18), dp(16), dp(18), dp(16));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#F2061120"));
        bg.setCornerRadius(dp(20));
        bg.setStroke(dp(1), Color.parseColor("#8000E5FF"));
        card.setBackground(bg);

        TextView eyebrow = new TextView(this);
        eyebrow.setText("PRODUCTO AI · CALLING");
        eyebrow.setTextColor(Color.parseColor("#00E5FF"));
        eyebrow.setTextSize(11);
        eyebrow.setLetterSpacing(0.14f);
        eyebrow.setTypeface(Typeface.DEFAULT_BOLD);
        card.addView(eyebrow);

        TextView reasonTv = new TextView(this);
        reasonTv.setText(callReason);
        reasonTv.setTextColor(Color.parseColor("#E6F4FF"));
        reasonTv.setTextSize(17);
        reasonTv.setTypeface(Typeface.DEFAULT_BOLD);
        reasonTv.setPadding(0, dp(6), 0, dp(8));
        card.addView(reasonTv);

        statusText = new TextView(this);
        statusText.setText("Listening... say \"done\", \"15 min baad\", \"skip\", or \"live\"");
        statusText.setTextColor(Color.parseColor("#7FA8C8"));
        statusText.setTextSize(12);
        card.addView(statusText);

        transcriptText = new TextView(this);
        transcriptText.setText("");
        transcriptText.setTextColor(Color.parseColor("#00E5FF"));
        transcriptText.setTextSize(14);
        transcriptText.setPadding(0, dp(6), 0, dp(8));
        card.addView(transcriptText);

        // Quick 1-tap snooze & status row
        LinearLayout quickRow = new LinearLayout(this);
        quickRow.setOrientation(LinearLayout.HORIZONTAL);
        Button sn15 = makeBtn("+15m", "#1A6366F1", "#C4B5FD");
        sn15.setOnClickListener(v -> rescheduleInMinutes(15));
        Button sn30 = makeBtn("+30m", "#1A6366F1", "#C4B5FD");
        sn30.setOnClickListener(v -> rescheduleInMinutes(30));
        Button doneBtn = makeBtn("Done ✓", "#2600E5FF", "#7DD3FC");
        doneBtn.setOnClickListener(v -> queueActionAndFinish("done", 0, "Marked done!"));
        Button skipBtn = makeBtn("Skip", "#1AF472B6", "#F9A8D4");
        skipBtn.setOnClickListener(v -> queueActionAndFinish("skip", 0, "Skipped."));
        LinearLayout.LayoutParams qlp = new LinearLayout.LayoutParams(0, dp(34), 1f);
        qlp.setMargins(dp(3), 0, dp(3), dp(8));
        quickRow.addView(sn15, qlp);
        quickRow.addView(sn30, qlp);
        quickRow.addView(doneBtn, qlp);
        quickRow.addView(skipBtn, qlp);
        card.addView(quickRow);

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);

        Button micBtn = makeBtn("🎤 Retry Mic", "#2600E5FF", "#00E5FF");
        micBtn.setOnClickListener(v -> startListening());

        Button liveBtn = makeBtn("Answer Live", "#00E5FF", "#030812");
        liveBtn.setOnClickListener(v -> openLive());

        Button closeBtn = makeBtn("Close", "#1AFFFFFF", "#A3C2DB");
        closeBtn.setOnClickListener(v -> finish());

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(40), 1f);
        lp.setMargins(dp(4), 0, dp(4), 0);
        row.addView(micBtn, lp);
        row.addView(liveBtn, lp);
        row.addView(closeBtn, lp);
        card.addView(row);

        outer.addView(card);
        setContentView(outer);
    }

    private Button makeBtn(String label, String bgHex, String fgHex) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(12);
        b.setTextColor(Color.parseColor(fgHex));
        b.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable d = new GradientDrawable();
        d.setColor(Color.parseColor(bgHex));
        d.setCornerRadius(dp(12));
        d.setStroke(dp(1), Color.parseColor("#4400E5FF"));
        b.setBackground(d);
        return b;
    }

    private void startListening() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            statusText.setText("Microphone permission needed. Tap Answer Live.");
            return;
        }
        try {
            if (speechRecognizer != null) {
                speechRecognizer.cancel();
                speechRecognizer.destroy();
            }
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) { statusText.setText("Listening..."); }
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() { statusText.setText("Understanding..."); }
                @Override public void onEvent(int eventType, Bundle params) {}
                @Override public void onError(int error) { statusText.setText("Didn't catch that — tap Retry Mic or Answer Live."); }
                @Override public void onPartialResults(Bundle pr) {
                    ArrayList<String> m = pr != null ? pr.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
                    if (m != null && !m.isEmpty()) transcriptText.setText("\"" + m.get(0) + "\"");
                }
                @Override public void onResults(Bundle results) {
                    ArrayList<String> m = results != null ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
                    if (m != null && !m.isEmpty()) {
                        String spoken = m.get(0);
                        transcriptText.setText("\"" + spoken + "\"");
                        handleQuickReply(spoken);
                    }
                }
            });
            String lang = getSharedPreferences(PREFS_APP, MODE_PRIVATE).getString("voice_lang", "en-IN");
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            speechRecognizer.startListening(intent);
        } catch (Exception e) {
            statusText.setText("Tap Answer Live to continue.");
        }
    }

    private void handleQuickReply(String raw) {
        String s = raw.toLowerCase(Locale.US).trim();

        // 1. Live conversation request (English + Hindi/Hinglish)
        if (s.matches(".*\\b(connect live|go live|talk live|answer|plan now|let'?s plan|yes|okay plan|start planning|live chalu|live shuru|haan)\\b.*")) {
            openLive();
            return;
        }

        // 2. Done / completed (0 ms offline -> syncs back to main app!)
        if (s.matches(".*\\b(done|completed|finished|ho gaya|hogaya|kar liya|karliya|khatam)\\b.*")) {
            queueActionAndFinish("done", 0, "Awesome — marked done!");
            return;
        }

        // 3. Active / acknowledged (0 ms offline)
        if (s.matches(".*\\b(i'?m active|i am active|active|on it|i'?m on it|doing it|started|got it|understood|ok thanks|okay thanks|theek hai|thik hai)\\b.*")) {
            queueActionAndFinish("ack", 0, "Got it! Keeping it quiet for now.");
            return;
        }

        // 4. Relative snooze FIRST (handles "busy hoon, 15 min baad call karo"!)
        if (s.contains("half an hour") || s.contains("half hour") || s.contains("aadhe ghante") || s.contains("aadha ghanta")) {
            rescheduleInMinutes(30);
            return;
        }
        Matcher mIn = Pattern.compile("(?:in|after)?\\s*(\\d+)\\s*(min|mins|minute|minutes|hr|hrs|hour|hours|ghante|ghanta)(?:\\s*baad)?").matcher(s);
        if (mIn.find()) {
            int val = Integer.parseInt(mIn.group(1));
            String unit = mIn.group(2);
            int mins = (unit.startsWith("h") || unit.startsWith("g")) ? val * 60 : val;
            rescheduleInMinutes(Math.max(1, Math.min(720, mins)));
            return;
        }

        // 5. Skip / busy (0 ms offline -> syncs back to main app!)
        if (s.matches(".*\\b(skip|busy|not now|leave it|cancel|dismiss|don'?t call|chhod do|rehne do|nahi)\\b.*")) {
            queueActionAndFinish("skip", 0, "No problem, skipped.");
            return;
        }

        // 6. Absolute clock time ("at 7 am", "at 4:30 pm", "7 baje")
        Matcher mAt = Pattern.compile("(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.|baje)").matcher(s);
        if (mAt.find()) {
            int h = Integer.parseInt(mAt.group(1));
            int min = mAt.group(2) != null ? Integer.parseInt(mAt.group(2)) : 0;
            String ap = mAt.group(3);
            if (ap != null) {
                if (ap.startsWith("p") && h < 12) h += 12;
                if (ap.startsWith("a") && h == 12) h = 0;
            }
            rescheduleAtClock(h % 24, min % 60);
            return;
        }

        // 7. Natural sentence -> tiny 1-shot Gemini REST call (does NOT burn a Live session!)
        statusText.setText("Asking cloud to understand your reply...");
        new Thread(() -> resolveWithGeminiRest(raw)).start();
    }

    private void resolveWithGeminiRest(String spoken) {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_APP, MODE_PRIVATE);
            String apiKey = prefs.getString(KEY_GEMINI_API, "");
            if (apiKey == null || apiKey.trim().isEmpty()) {
                runOnUiThread(() -> {
                    Toast.makeText(this, "Not sure — add Gemini key or try 'call in 15 min'.", Toast.LENGTH_LONG).show();
                    statusText.setText("Try: 'done', '15 min baad', 'skip', or 'Answer Live'");
                });
                return;
            }

            Calendar now = Calendar.getInstance();
            String prompt = "Current time is " + now.get(Calendar.HOUR_OF_DAY) + ":" + String.format(Locale.US, "%02d", now.get(Calendar.MINUTE)) +
                    ". User replied (may be English, Hindi, or Hinglish) to a quick AI check-in call (reason: " + callReason + ") with: \"" + spoken + "\". " +
                    "Return ONLY valid JSON: {\"action\":\"ack\"|\"done\"|\"skip\"|\"snooze_mins\"|\"snooze_time\"|\"open_live\",\"minutes\":number,\"hour\":0-23,\"minute\":0-59,\"reply\":short_text}.";

            JSONObject body = new JSONObject();
            JSONArray contents = new JSONArray();
            contents.put(new JSONObject().put("parts", new JSONArray().put(new JSONObject().put("text", prompt))));
            body.put("contents", contents);

            OkHttpClient client = new OkHttpClient();
            String enc = java.net.URLEncoder.encode(apiKey.trim(), "UTF-8");
            String url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" + enc;
            Request req = new Request.Builder()
                    .url(url)
                    .addHeader("x-goog-api-key", apiKey.trim())
                    .post(RequestBody.create(body.toString(), MediaType.parse("application/json")))
                    .build();

            try (Response resp = client.newCall(req).execute()) {
                if (!resp.isSuccessful() || resp.body() == null) throw new Exception("HTTP " + resp.code());
                JSONObject json = new JSONObject(resp.body().string());
                String txt = json.getJSONArray("candidates").getJSONObject(0)
                        .getJSONObject("content").getJSONArray("parts").getJSONObject(0).getString("text");
                txt = txt.replaceAll("```json|```", "").trim();
                JSONObject parsed = new JSONObject(txt);
                String action = parsed.optString("action", "ack");
                String replyMsg = parsed.optString("reply", "Got it!");
                runOnUiThread(() -> {
                    if ("open_live".equals(action)) {
                        openLive();
                    } else if ("snooze_mins".equals(action)) {
                        rescheduleInMinutes(Math.max(1, parsed.optInt("minutes", 15)));
                    } else if ("snooze_time".equals(action)) {
                        rescheduleAtClock(parsed.optInt("hour", 9), parsed.optInt("minute", 0));
                    } else if ("done".equals(action) || "skip".equals(action)) {
                        queueActionAndFinish(action, 0, replyMsg);
                    } else {
                        queueActionAndFinish("ack", 0, replyMsg);
                    }
                });
            }
        } catch (Exception e) {
            runOnUiThread(() -> {
                Toast.makeText(this, "Got it — call dismissed.", Toast.LENGTH_SHORT).show();
                finish();
            });
        }
    }

    private void queueCallAction(String action, int minutes, String note) {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_APP, MODE_PRIVATE);
            String raw = prefs.getString("pending_call_actions", "[]");
            JSONArray arr = new JSONArray(raw);
            JSONObject obj = new JSONObject();
            obj.put("action", action);
            obj.put("minutes", minutes);
            obj.put("reason", callReason);
            obj.put("note", note != null ? note : "");
            obj.put("ts", System.currentTimeMillis());
            arr.put(obj);
            prefs.edit().putString("pending_call_actions", arr.toString()).apply();
        } catch (Exception ignored) {}
    }

    private void queueActionAndFinish(String action, int minutes, String toastMsg) {
        queueCallAction(action, minutes, toastMsg);
        Toast.makeText(this, toastMsg, Toast.LENGTH_SHORT).show();
        finish();
    }

    private void rescheduleInMinutes(int mins) {
        long target = System.currentTimeMillis() + mins * 60_000L;
        AlarmReceiver.scheduleCall(this, callId + "_snooze", "Producto AI Calling", callReason, callType, target);
        queueCallAction("snooze", mins, "Snoozed " + mins + "m");
        Toast.makeText(this, "Okay! I'll call you in " + mins + " min.", Toast.LENGTH_SHORT).show();
        finish();
    }

    private void rescheduleAtClock(int hour, int minute) {
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, hour);
        cal.set(Calendar.MINUTE, minute);
        cal.set(Calendar.SECOND, 0);
        if (cal.getTimeInMillis() <= System.currentTimeMillis()) cal.add(Calendar.DAY_OF_YEAR, 1);
        AlarmReceiver.scheduleCall(this, callId + "_at", "Producto AI Calling", callReason, callType, cal.getTimeInMillis());
        int h12 = hour % 12 == 0 ? 12 : hour % 12;
        String ap = hour >= 12 ? "PM" : "AM";
        String lbl = String.format(Locale.US, "%d:%02d %s", h12, minute, ap);
        queueCallAction("snooze_at", hour * 60 + minute, "Rescheduled to " + lbl);
        Toast.makeText(this, "Got it! Calling at " + lbl + ".", Toast.LENGTH_SHORT).show();
        finish();
    }

    private void openLive() {
        Intent i = new Intent(this, MainActivity.class);
        i.putExtra("from_call", true);
        i.putExtra("auto_live", true);
        i.putExtra("call_reason", callReason);
        i.putExtra("call_type", callType);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(i);
        finish();
    }

    private int dp(int val) {
        return Math.round(val * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onDestroy() {
        try {
            if (speechRecognizer != null) {
                speechRecognizer.cancel();
                speechRecognizer.destroy();
            }
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}
