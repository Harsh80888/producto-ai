package com.productoai.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

/**
 * Producto AI Calling Service:
 * - Shows high-priority top-of-screen heads-up notification with reason + Mic + Answer Live
 * - 0-10s:  Vibrate continuously
 * - 10-20s: Alarm ring (+ vibrate) if still unanswered
 * - 20s+:   Stop automatically and leave quiet "Missed Call from Producto AI" notification
 * - Tapping Mic / Opening / Answering immediately cancels vibration + alarm + timer.
 */
public class ProductoCallService extends Service {

    public static final String ACTION_START_CALL = "com.productoai.START_CALL";
    public static final String ACTION_STOP_CALL = "com.productoai.STOP_CALL";
    public static final int NOTIF_ID_ACTIVE_CALL = 4101;
    public static final int NOTIF_ID_MISSED_CALL = 4102;

    private static final long VIBRATE_PHASE_MS = 10_000L;
    private static final long ALARM_PHASE_MS = 10_000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private Vibrator vibrator;
    private MediaPlayer mediaPlayer;
    private Ringtone ringtone;
    private PowerManager.WakeLock wakeLock;

    private String currentTitle = "Producto AI Calling";
    private String currentReason = "Checking in with you";
    private String currentType = "checkin";
    private String currentId = "call_default";

    private final Runnable escalateToAlarmRunnable = this::startAlarmPhase;
    private final Runnable endAsMissedRunnable = this::finishAsMissedCall;

    public static void startCall(Context context, String callId, String title, String reason, String callType) {
        try {
            Intent i = new Intent(context, ProductoCallService.class);
            i.setAction(ACTION_START_CALL);
            i.putExtra("call_id", callId != null ? callId : ("call_" + System.currentTimeMillis()));
            i.putExtra("call_title", title != null ? title : "Producto AI Calling");
            i.putExtra("call_reason", reason != null ? reason : "Checking in with you");
            i.putExtra("call_type", callType != null ? callType : "checkin");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(i);
            } else {
                context.startService(i);
            }
        } catch (Exception ignored) {}
    }

    public static void stopCall(Context context) {
        try {
            Intent i = new Intent(context, ProductoCallService.class);
            i.setAction(ACTION_STOP_CALL);
            context.startService(i);
        } catch (Exception ignored) {}
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIF_ID_ACTIVE_CALL);
        } catch (Exception ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP_CALL.equals(intent.getAction())) {
            silenceAll();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        silenceAll();
        currentId = intent.getStringExtra("call_id");
        if (currentId == null) currentId = "call_" + System.currentTimeMillis();
        currentTitle = intent.getStringExtra("call_title");
        if (currentTitle == null || currentTitle.isEmpty()) currentTitle = "Producto AI Calling";
        currentReason = intent.getStringExtra("call_reason");
        if (currentReason == null || currentReason.isEmpty()) currentReason = "Checking in with you";
        currentType = intent.getStringExtra("call_type");
        if (currentType == null || currentType.isEmpty()) currentType = "checkin";

        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                        "ProductoAI:IncomingCall"
                );
                wakeLock.acquire(25_000L);
            }
        } catch (Exception ignored) {}

        startForeground(NOTIF_ID_ACTIVE_CALL, buildCallingNotification(false));
        startVibratePhase();

        // Escalate after 10 seconds of vibration -> 10 seconds of alarm -> missed call
        handler.postDelayed(escalateToAlarmRunnable, VIBRATE_PHASE_MS);
        handler.postDelayed(endAsMissedRunnable, VIBRATE_PHASE_MS + ALARM_PHASE_MS);

        return START_NOT_STICKY;
    }

    private void startVibratePhase() {
        try {
            vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = {0, 600, 300, 600, 300, 600};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                } else {
                    vibrator.vibrate(pattern, 0);
                }
            }
        } catch (Exception ignored) {}
    }

    private void startAlarmPhase() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID_ACTIVE_CALL, buildCallingNotification(true));
        } catch (Exception ignored) {}

        Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                int max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM);
                int vol = Math.max(1, (int) Math.round(max * 0.85));
                am.setStreamVolume(AudioManager.STREAM_ALARM, vol, 0);
            }
        } catch (Exception ignored) {}

        try {
            mediaPlayer = new MediaPlayer();
            mediaPlayer.setDataSource(this, uri);
            mediaPlayer.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            mediaPlayer.setLooping(true);
            mediaPlayer.prepare();
            mediaPlayer.start();
        } catch (Exception e) {
            try {
                ringtone = RingtoneManager.getRingtone(this, uri);
                if (ringtone != null) ringtone.play();
            } catch (Exception ignored) {}
        }
    }

    private void finishAsMissedCall() {
        silenceAll();
        try {
            Intent micIntent = new Intent(this, CallReplyActivity.class);
            micIntent.putExtra("call_id", currentId);
            micIntent.putExtra("call_reason", currentReason);
            micIntent.putExtra("call_type", currentType);
            micIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent micPi = PendingIntent.getActivity(this, 4201, micIntent, flags);

            Intent answerIntent = new Intent(this, MainActivity.class);
            answerIntent.putExtra("from_call", true);
            answerIntent.putExtra("auto_live", true);
            answerIntent.putExtra("call_reason", currentReason);
            answerIntent.putExtra("call_type", currentType);
            answerIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent answerPi = PendingIntent.getActivity(this, 4202, answerIntent, flags);

            Notification missed = new NotificationCompat.Builder(this, MainActivity.CHANNEL_ID_GENERAL)
                    .setSmallIcon(R.mipmap.ic_launcher_round)
                    .setContentTitle("Missed Call · Producto AI")
                    .setContentText(currentReason)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText("Reason: " + currentReason))
                    .setAutoCancel(true)
                    .setContentIntent(answerPi)
                    .addAction(android.R.drawable.ic_btn_speak_now, "Quick Mic", micPi)
                    .addAction(android.R.drawable.sym_action_call, "Call Back Live", answerPi)
                    .build();

            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID_MISSED_CALL, missed);
        } catch (Exception ignored) {}

        stopForeground(true);
        stopSelf();
    }

    private Notification buildCallingNotification(boolean alarmPhase) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent micIntent = new Intent(this, CallReplyActivity.class);
        micIntent.putExtra("call_id", currentId);
        micIntent.putExtra("call_reason", currentReason);
        micIntent.putExtra("call_type", currentType);
        micIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent micPi = PendingIntent.getActivity(this, 4111, micIntent, flags);

        Intent answerIntent = new Intent(this, MainActivity.class);
        answerIntent.putExtra("from_call", true);
        answerIntent.putExtra("auto_live", true);
        answerIntent.putExtra("call_reason", currentReason);
        answerIntent.putExtra("call_type", currentType);
        answerIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent answerPi = PendingIntent.getActivity(this, 4112, answerIntent, flags);

        Intent dismissIntent = new Intent(this, ProductoCallService.class);
        dismissIntent.setAction(ACTION_STOP_CALL);
        PendingIntent dismissPi = PendingIntent.getService(this, 4113, dismissIntent, flags);

        String sub = alarmPhase ? "Ring active · Tap Mic or Open to answer" : "Vibrating · Tap Mic to reply fast";

        return new NotificationCompat.Builder(this, MainActivity.CHANNEL_ID_CALLS)
                .setSmallIcon(R.mipmap.ic_launcher_round)
                .setContentTitle(currentTitle)
                .setContentText(currentReason)
                .setSubText(sub)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(currentReason + "\n" + sub))
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setContentIntent(answerPi)
                .setFullScreenIntent(micPi, true)
                .addAction(android.R.drawable.ic_btn_speak_now, "Mic", micPi)
                .addAction(android.R.drawable.sym_action_call, "Answer Live", answerPi)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Dismiss", dismissPi)
                .build();
    }

    private void silenceAll() {
        handler.removeCallbacks(escalateToAlarmRunnable);
        handler.removeCallbacks(endAsMissedRunnable);
        try { if (vibrator != null) vibrator.cancel(); } catch (Exception ignored) {}
        if (mediaPlayer != null) {
            try { if (mediaPlayer.isPlaying()) mediaPlayer.stop(); } catch (Exception ignored) {}
            try { mediaPlayer.release(); } catch (Exception ignored) {}
            mediaPlayer = null;
        }
        if (ringtone != null) {
            try { ringtone.stop(); } catch (Exception ignored) {}
            ringtone = null;
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            try { wakeLock.release(); } catch (Exception ignored) {}
            wakeLock = null;
        }
    }

    @Override public void onDestroy() { silenceAll(); super.onDestroy(); }
    @Nullable @Override public IBinder onBind(Intent intent) { return null; }
}
