package com.productoai.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends AppCompatActivity implements SensorEventListener {

    public static final String CHANNEL_ID_ALARMS = "producto_ai_alarms_v1";
    public static final String CHANNEL_ID_CALLS = "producto_ai_calls_v1";
    public static final String CHANNEL_ID_GENERAL = "producto_ai_general_v1";
    private static final int PERMISSION_REQUEST_CODE = 300;

    public static volatile int liveStepCount = 0;
    private static int initialSensorSteps = -1;

    public static void resetSteps() {
        liveStepCount = 0;
        initialSensorSteps = -1;
    }

    private WebView webView;
    private WebAppInterface webAppInterface;
    private SensorManager sensorManager;
    private Sensor stepSensor;
    private Sensor stepDetectorSensor;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.parseColor("#030812"));
        window.setNavigationBarColor(Color.parseColor("#030812"));

        setContentView(R.layout.activity_main);

        createNotificationChannels();
        AlarmReceiver.scheduleNextWakeupAlarm(this);
        AlarmReceiver.scheduleBedtimeSummaryCall(this);
        requestEssentialPermissions();
        setupHardwareStepSensor();

        webView = findViewById(R.id.webView);
        configureWebView();

        webAppInterface = new WebAppInterface(this);
        webAppInterface.attachWebView(webView);
        webView.addJavascriptInterface(webAppInterface, "AndroidBridge");

        handleIntentTarget(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        AlarmReceiver.stopAlarm();
        ProductoCallService.stopCall(this);
        handleIntentTarget(intent);
    }

    private void handleIntentTarget(Intent intent) {
        String baseUrl = "file:///android_asset/index.html";
        if (intent != null) {
            boolean fromCall = intent.getBooleanExtra("from_call", false);
            if (fromCall) {
                ProductoCallService.stopCall(this);
            }
            boolean autoLive = intent.getBooleanExtra("auto_live", false);
            String openView = intent.getStringExtra("openView");
            String callReason = intent.getStringExtra("call_reason");
            String callType = intent.getStringExtra("call_type");

            if ("health".equalsIgnoreCase(openView)) {
                webView.loadUrl("file:///android_asset/Features/Health_Tracker/index.html");
                return;
            }
            if ("planner".equalsIgnoreCase(openView)) {
                webView.loadUrl("file:///android_asset/Features/Day%20Planner/planner-index.html");
                return;
            }

            List<String> params = new ArrayList<>();
            if (openView != null && !openView.isEmpty()) {
                params.add("openView=" + encodeParam(openView));
            }
            if (autoLive || "live".equalsIgnoreCase(openView)) {
                params.add("autoLive=1");
            }
            if (callReason != null && !callReason.isEmpty()) {
                params.add("callReason=" + encodeParam(callReason));
            }
            if (callType != null && !callType.isEmpty()) {
                params.add("callType=" + encodeParam(callType));
            }
            if (!params.isEmpty()) {
                StringBuilder sb = new StringBuilder(baseUrl).append("?");
                for (int i = 0; i < params.size(); i++) {
                    if (i > 0) sb.append("&");
                    sb.append(params.get(i));
                }
                webView.loadUrl(sb.toString());
                return;
            }
        }
        if (webView.getUrl() == null) {
            webView.loadUrl(baseUrl);
        }
    }

    private String encodeParam(String val) {
        try {
            return URLEncoder.encode(val, "UTF-8");
        } catch (Exception e) {
            return val;
        }
    }

    private void setupHardwareStepSensor() {
        try {
            sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
            if (sensorManager != null) {
                stepSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
                stepDetectorSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR);
                registerStepSensorListener();
            }
        } catch (Exception ignored) {}
    }

    private void registerStepSensorListener() {
        if (sensorManager == null) return;
        if (stepSensor != null) {
            sensorManager.registerListener(this, stepSensor, SensorManager.SENSOR_DELAY_UI);
        } else if (stepDetectorSensor != null) {
            sensorManager.registerListener(this, stepDetectorSensor, SensorManager.SENSOR_DELAY_UI);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUseWideViewPort(false);
        settings.setLoadWithOverviewMode(false);
        settings.setTextZoom(100);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setGeolocationEnabled(true);
        settings.setGeolocationDatabasePath(getFilesDir().getPath());
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);

        webView.setBackgroundColor(Color.parseColor("#030812"));
        webView.setScrollBarStyle(View.SCROLLBARS_INSIDE_OVERLAY);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith("file:///android_asset/")) return false;
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    startActivity(i);
                    return true;
                } catch (Exception e) {
                    return false;
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                callback.invoke(origin, true, false);
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                request.grant(request.getResources());
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                return super.onConsoleMessage(consoleMessage);
            }
        });
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        NotificationChannel alarmChannel = new NotificationChannel(
                CHANNEL_ID_ALARMS,
                "Producto AI Alarms",
                NotificationManager.IMPORTANCE_HIGH
        );
        alarmChannel.setDescription("Morning wakeup alarm and scheduled task alarms");
        alarmChannel.enableLights(true);
        alarmChannel.setLightColor(Color.CYAN);
        alarmChannel.enableVibration(true);
        alarmChannel.setVibrationPattern(new long[]{0, 600, 250, 600});
        Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (alarmUri == null) alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        alarmChannel.setSound(alarmUri, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
        manager.createNotificationChannel(alarmChannel);

        NotificationChannel callChannel = new NotificationChannel(
                CHANNEL_ID_CALLS,
                "Producto AI Calls",
                NotificationManager.IMPORTANCE_HIGH
        );
        callChannel.setDescription("Incoming proactive check-in and recall calls from Producto AI");
        callChannel.enableLights(true);
        callChannel.setLightColor(Color.CYAN);
        callChannel.enableVibration(false); // Vibration controlled directly by ProductoCallService (exact 10s)
        callChannel.setSound(null, null);    // Alarm controlled directly by ProductoCallService (after 10s)
        callChannel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(callChannel);

        NotificationChannel generalChannel = new NotificationChannel(
                CHANNEL_ID_GENERAL,
                "Producto AI Updates",
                NotificationManager.IMPORTANCE_DEFAULT
        );
        generalChannel.setDescription("Missed calls, confirmations, and status updates");
        generalChannel.enableLights(true);
        generalChannel.setLightColor(Color.CYAN);
        manager.createNotificationChannel(generalChannel);
    }

    private void requestEssentialPermissions() {
        List<String> needed = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.RECORD_AUDIO);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACTIVITY_RECOGNITION) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.ACTIVITY_RECOGNITION);
            }
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), PERMISSION_REQUEST_CODE);
        }
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event.sensor.getType() == Sensor.TYPE_STEP_COUNTER) {
            int totalSteps = (int) event.values[0];
            if (initialSensorSteps < 0) initialSensorSteps = totalSteps;
            liveStepCount = Math.max(0, totalSteps - initialSensorSteps);
        } else if (event.sensor.getType() == Sensor.TYPE_STEP_DETECTOR) {
            if (event.values[0] == 1.0f) liveStepCount++;
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.post(() -> {
                try {
                    webView.evaluateJavascript(
                            "try{window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('storage'));}catch(e){}",
                            null
                    );
                } catch (Throwable ignored) {}
            });
        }
        registerStepSensorListener();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webAppInterface != null) webAppInterface.stopSpeaking();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webAppInterface != null) webAppInterface.cleanupAll();
        if (sensorManager != null) sensorManager.unregisterListener(this);
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}
