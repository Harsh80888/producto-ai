package com.productoai.app;

import android.annotation.SuppressLint;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Simple Jarvis-style Morning Alarm Flow:
 * 1. Ringing screen -> ONLY button: "I AM AWAKEN"
 * 2. In-place (no redirect to Health!) -> "START WALKING" -> live 0 / 100 steps counter
 * 3. Step 100 -> shows "DONE ✓" -> speaks "Ready to plan your day?" -> listens on mic!
 *    ("Plan now" opens Producto AI auto-connecting Gemini Live; "30 minutes later" / "at 7 AM" schedules callback!)
 */
public class AlarmActivity extends AppCompatActivity {

    private LinearLayout root;
    private TextView timeTv;
    private TextView statusTv;
    private TextView bigCounterTv;
    private ProgressBar progressBar;
    private Button actionBtn;
    private TextView hintTv;

    private TextToSpeech tts;
    private SpeechRecognizer speechRecognizer;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String stage = "ring"; // ring | walk_ready | walking | done

    private final BroadcastReceiver stepReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            int steps = intent.getIntExtra("steps", 0);
            int target = intent.getIntExtra("target", WakeupStepTrackerService.TARGET_STEPS);
            boolean done = intent.getBooleanExtra("done", false);
            runOnUiThread(() -> updateStepUi(steps, target, done));
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureWindow();
        buildUi();

        IntentFilter filter = new IntentFilter(WakeupStepTrackerService.ACTION_STEP_PROGRESS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(stepReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(stepReceiver, filter);
        }

        if ("walk".equals(getIntent().getStringExtra("mode"))) {
            int s = getIntent().getIntExtra("steps", 0);
            showWalkingStage(s);
        } else {
            AlarmReceiver.playAlarmSiren(this);
            showRingingStage();
        }
    }

    private void configureWindow() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null) km.requestDismissKeyguard(this, null);
        } else {
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        window.setStatusBarColor(Color.parseColor("#030812"));
        window.setNavigationBarColor(Color.parseColor("#030812"));
    }

    @SuppressLint("SetTextI18n")
    private void buildUi() {
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#030812"));
        root.setPadding(dp(28), dp(40), dp(28), dp(40));

        TextView eyebrow = new TextView(this);
        eyebrow.setText("PRODUCTO AI · WAKE UP");
        eyebrow.setTextColor(Color.parseColor("#00E5FF"));
        eyebrow.setTextSize(12);
        eyebrow.setLetterSpacing(0.18f);
        eyebrow.setTypeface(Typeface.DEFAULT_BOLD);
        eyebrow.setGravity(Gravity.CENTER);
        root.addView(eyebrow);

        timeTv = new TextView(this);
        timeTv.setText(new SimpleDateFormat("hh:mm a", Locale.getDefault()).format(new Date()));
        timeTv.setTextColor(Color.parseColor("#E6F4FF"));
        timeTv.setTextSize(46);
        timeTv.setTypeface(Typeface.DEFAULT_BOLD);
        timeTv.setGravity(Gravity.CENTER);
        timeTv.setPadding(0, dp(10), 0, dp(8));
        root.addView(timeTv);

        statusTv = new TextView(this);
        statusTv.setTextColor(Color.parseColor("#7FA8C8"));
        statusTv.setTextSize(15);
        statusTv.setGravity(Gravity.CENTER);
        statusTv.setPadding(0, dp(6), 0, dp(22));
        root.addView(statusTv);

        bigCounterTv = new TextView(this);
        bigCounterTv.setTextColor(Color.parseColor("#00E5FF"));
        bigCounterTv.setTextSize(42);
        bigCounterTv.setTypeface(Typeface.DEFAULT_BOLD);
        bigCounterTv.setGravity(Gravity.CENTER);
        bigCounterTv.setVisibility(View.GONE);
        root.addView(bigCounterTv);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(WakeupStepTrackerService.TARGET_STEPS);
        progressBar.setProgress(0);
        progressBar.setVisibility(View.GONE);
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(12));
        pbLp.topMargin = dp(12);
        pbLp.bottomMargin = dp(24);
        root.addView(progressBar, pbLp);

        actionBtn = new Button(this);
        actionBtn.setAllCaps(false);
        actionBtn.setTextSize(17);
        actionBtn.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setColor(Color.parseColor("#00E5FF"));
        btnBg.setCornerRadius(dp(18));
        actionBtn.setBackground(btnBg);
        actionBtn.setTextColor(Color.parseColor("#030812"));
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(58));
        btnLp.topMargin = dp(12);
        root.addView(actionBtn, btnLp);

        hintTv = new TextView(this);
        hintTv.setTextColor(Color.parseColor("#7FA8C8"));
        hintTv.setTextSize(13);
        hintTv.setGravity(Gravity.CENTER);
        hintTv.setPadding(0, dp(18), 0, 0);
        root.addView(hintTv);

        setContentView(root);
    }

    @SuppressLint("SetTextI18n")
    private void showRingingStage() {
        stage = "ring";
        statusTv.setText("Good morning — tap when you're awake");
        bigCounterTv.setVisibility(View.GONE);
        progressBar.setVisibility(View.GONE);
        actionBtn.setVisibility(View.VISIBLE);
        actionBtn.setText("I AM AWAKEN");
        actionBtn.setOnClickListener(v -> {
            AlarmReceiver.stopAlarm();
            showWalkReadyStage();
        });
        hintTv.setText("");
    }

    @SuppressLint("SetTextI18n")
    private void showWalkReadyStage() {
        stage = "walk_ready";
        statusTv.setText("Walk 100 steps right here to finish wake-up");
        bigCounterTv.setVisibility(View.VISIBLE);
        bigCounterTv.setText("0 / 100");
        progressBar.setVisibility(View.VISIBLE);
        progressBar.setProgress(0);
        actionBtn.setVisibility(View.VISIBLE);
        actionBtn.setText("START WALKING");
        actionBtn.setOnClickListener(v -> {
            WakeupStepTrackerService.startTracking(this);
            showWalkingStage(0);
        });
        hintTv.setText("Steps count live on this screen — no redirect.");
    }

    @SuppressLint("SetTextI18n")
    private void showWalkingStage(int steps) {
        stage = "walking";
        statusTv.setText("Keep walking! Counting steps live...");
        bigCounterTv.setVisibility(View.VISIBLE);
        bigCounterTv.setText(steps + " / 100");
        progressBar.setVisibility(View.VISIBLE);
        progressBar.setProgress(steps);
        actionBtn.setVisibility(View.GONE);
        hintTv.setText("Hold phone naturally or put in pocket.");
    }

    @SuppressLint("SetTextI18n")
    private void updateStepUi(int steps, int target, boolean done) {
        if ("done".equals(stage)) return;
        bigCounterTv.setVisibility(View.VISIBLE);
        progressBar.setVisibility(View.VISIBLE);
        progressBar.setMax(target);
        progressBar.setProgress(steps);
        bigCounterTv.setText(done ? "DONE ✓" : (steps + " / " + target));
        if (done) {
            bigCounterTv.setTextColor(Color.parseColor("#00E676"));
            showDoneAndAskToPlan();
        }
    }

    @SuppressLint("SetTextI18n")
    private void showDoneAndAskToPlan() {
        stage = "done";
        WakeupStepTrackerService.stopTracking(this);
        statusTv.setText("100 steps complete! Ready to plan your day?");
        actionBtn.setVisibility(View.VISIBLE);
        actionBtn.setText("🎤 Reply by Voice");
        actionBtn.setOnClickListener(v -> startPlanningVoiceListen());
        hintTv.setText("Just say: \"Plan now\", \"30 minutes later\", or \"At 7 AM\"");

        speakPromptThenListen("100 steps done! Awesome start. Ready to plan your day now, or should I ask you later?");
    }

    private void speakPromptThenListen(String text) {
        try {
            tts = new TextToSpeech(this, status -> {
                if (status == TextToSpeech.SUCCESS) {
                    tts.setLanguage(Locale.US);
                    tts.setPitch(0.88f);
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String utteranceId) {}
                        @Override public void onDone(String utteranceId) { handler.post(() -> startPlanningVoiceListen()); }
                        @Override public void onError(String utteranceId) { handler.post(() -> startPlanningVoiceListen()); }
                    });
                    tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "morning_plan_prompt");
                } else {
                    startPlanningVoiceListen();
                }
            });
        } catch (Exception e) {
            startPlanningVoiceListen();
        }
    }

    private void startPlanningVoiceListen() {
        try {
            if (speechRecognizer != null) {
                speechRecognizer.cancel();
                speechRecognizer.destroy();
            }
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) { hintTv.setText("Listening... say 'Plan now' or '30 minutes later'"); }
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int eventType, Bundle params) {}
                @Override public void onError(int error) { hintTv.setText("Tap 'Reply by Voice' to answer."); }
                @Override public void onPartialResults(Bundle partialResults) {}
                @Override public void onResults(Bundle results) {
                    ArrayList<String> list = results != null ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
                    if (list != null && !list.isEmpty()) handleMorningVoiceReply(list.get(0));
                }
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault());
            speechRecognizer.startListening(intent);
        } catch (Exception ignored) {}
    }

    private void handleMorningVoiceReply(String raw) {
        String s = raw.toLowerCase(Locale.US);
        if (s.matches(".*\\b(yes|plan now|now|let'?s plan|connect live|start|okay|ok|sure)\\b.*") && !s.contains("later") && !s.contains("minute")) {
            Intent i = new Intent(this, MainActivity.class);
            i.putExtra("auto_live", true);
            i.putExtra("call_reason", "Morning Planning — Let's plan your entire day!");
            i.putExtra("call_type", "morning_plan");
            i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(i);
            finish();
            return;
        }

        Matcher mIn = Pattern.compile("(\\d+)\\s*(min|mins|minute|minutes|hr|hrs|hour|hours)").matcher(s);
        if (mIn.find()) {
            int val = Integer.parseInt(mIn.group(1));
            int mins = mIn.group(2).startsWith("h") ? val * 60 : val;
            long at = System.currentTimeMillis() + Math.max(1, mins) * 60_000L;
            AlarmReceiver.scheduleCall(this, "morning_plan_callback", "Producto AI · Morning Plan", "Time to plan your day!", "morning_plan", at);
            Toast.makeText(this, "Got it! I'll call you in " + mins + " minutes to plan your day.", Toast.LENGTH_LONG).show();
            finish();
            return;
        }

        Matcher mAt = Pattern.compile("at\\s+(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?").matcher(s);
        if (mAt.find()) {
            int h = Integer.parseInt(mAt.group(1));
            int min = mAt.group(2) != null ? Integer.parseInt(mAt.group(2)) : 0;
            String ap = mAt.group(3);
            if (ap != null) {
                if (ap.startsWith("p") && h < 12) h += 12;
                if (ap.startsWith("a") && h == 12) h = 0;
            }
            Calendar c = Calendar.getInstance();
            c.set(Calendar.HOUR_OF_DAY, h % 24);
            c.set(Calendar.MINUTE, min % 60);
            c.set(Calendar.SECOND, 0);
            if (c.getTimeInMillis() <= System.currentTimeMillis()) c.add(Calendar.DAY_OF_YEAR, 1);
            AlarmReceiver.scheduleCall(this, "morning_plan_callback", "Producto AI · Morning Plan", "Time to plan your day!", "morning_plan", c.getTimeInMillis());
            Toast.makeText(this, "Okay! I'll call you then to plan your day.", Toast.LENGTH_LONG).show();
            finish();
            return;
        }

        // Default friendly fallback: ask again in 30 minutes
        long at = System.currentTimeMillis() + 30 * 60_000L;
        AlarmReceiver.scheduleCall(this, "morning_plan_callback", "Producto AI · Morning Plan", "Time to plan your day!", "morning_plan", at);
        Toast.makeText(this, "No rush — I'll check back in 30 minutes!", Toast.LENGTH_LONG).show();
        finish();
    }

    private int dp(int val) {
        return Math.round(val * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onDestroy() {
        try { unregisterReceiver(stepReceiver); } catch (Exception ignored) {}
        try { if (speechRecognizer != null) { speechRecognizer.cancel(); speechRecognizer.destroy(); } } catch (Exception ignored) {}
        try { if (tts != null) { tts.stop(); tts.shutdown(); } } catch (Exception ignored) {}
        super.onDestroy();
    }
}
