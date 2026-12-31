package com.productoai.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;

import java.util.Calendar;

/**
 * Handles:
 * - Morning wakeup alarm -> AlarmActivity (I AM AWAKEN -> 100 steps -> voice plan prompt)
 * - Producto AI Calling triggers (Morning Plan, Bedtime Summary, Recall Reminders, Unplanned Gaps, Important Tasks)
 * - Standard task / powernap alarms
 * Uses Android 12+ canScheduleExactAlarms() safe fallback everywhere.
 */
public class AlarmReceiver extends BroadcastReceiver {

    public static final String PREFS_NAME = "producto_ai_prefs";
    private static MediaPlayer activeMediaPlayer;
    private static Ringtone activeRingtone;
    private static Vibrator activeVibrator;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String kind = intent.getStringExtra("kind");
        if ("wakeup".equals(kind)) {
            Intent alarmUi = new Intent(context, AlarmActivity.class);
            alarmUi.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            try { context.startActivity(alarmUi); } catch (Exception ignored) {}
            scheduleNextWakeupAlarm(context);
            return;
        }

        if ("call".equals(kind) || "bedtime_summary".equals(kind)) {
            String id = intent.getStringExtra("call_id");
            String title = intent.getStringExtra("call_title");
            String reason = intent.getStringExtra("call_reason");
            String type = intent.getStringExtra("call_type");
            if ("bedtime_summary".equals(kind)) {
                title = "Producto AI · Bedtime Summary";
                reason = "Time to review your day & preview tomorrow!";
                type = "bedtime_summary";
                scheduleBedtimeSummaryCall(context);
            }
            ProductoCallService.startCall(context, id, title, reason, type);
            return;
        }

        // Standard task / powernap alarm -> routes through Producto AI Calling popup so user can reply with Mic!
        String title = intent.getStringExtra("task_title");
        String timeStr = intent.getStringExtra("task_time");
        String id = intent.getStringExtra("task_id");
        String reason = (title != null ? title : "Scheduled Task") + (timeStr != null && !timeStr.isEmpty() ? " (" + timeStr + ")" : "");
        ProductoCallService.startCall(context, id, "Producto AI Reminder", reason, "task_alarm");
    }

    public static void scheduleExactSafe(AlarmManager am, long triggerMillis, PendingIntent pi) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (am.canScheduleExactAlarms()) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMillis, pi);
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMillis, pi);
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMillis, pi);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerMillis, pi);
            }
        } catch (SecurityException e) {
            try { am.set(AlarmManager.RTC_WAKEUP, triggerMillis, pi); } catch (Exception ignored) {}
        }
    }

    public static void scheduleCall(Context context, String callId, String title, String reason, String callType, long epochMillis) {
        try {
            if (epochMillis <= System.currentTimeMillis()) return;
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(context, AlarmReceiver.class);
            intent.putExtra("kind", "call");
            intent.putExtra("call_id", callId);
            intent.putExtra("call_title", title);
            intent.putExtra("call_reason", reason);
            intent.putExtra("call_type", callType);
            int req = (callId != null ? callId.hashCode() : (int) (epochMillis & 0x7FFFFFFF));
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(context, req, intent, flags);
            scheduleExactSafe(am, epochMillis, pi);
        } catch (Exception ignored) {}
    }

    public static void scheduleTaskAlarm(Context context, String taskId, String title, String timeStr, long epochMillis) {
        try {
            if (epochMillis <= System.currentTimeMillis()) return;
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(context, AlarmReceiver.class);
            intent.putExtra("kind", "task");
            intent.putExtra("task_id", taskId);
            intent.putExtra("task_title", title);
            intent.putExtra("task_time", timeStr);
            int req = (taskId != null ? taskId.hashCode() : 1001);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(context, req, intent, flags);
            scheduleExactSafe(am, epochMillis, pi);
        } catch (Exception ignored) {}
    }

    public static void cancelById(Context context, String id) {
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null || id == null) return;
            Intent intent = new Intent(context, AlarmReceiver.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(context, id.hashCode(), intent, flags);
            am.cancel(pi);
        } catch (Exception ignored) {}
    }

    public static void scheduleNextWakeupAlarm(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            boolean enabled = prefs.getBoolean("wakeup_enabled", true);
            if (!enabled) return;
            int hour = prefs.getInt("wakeup_hour", 6);
            int minute = prefs.getInt("wakeup_minute", 30);

            Calendar target = Calendar.getInstance();
            target.set(Calendar.HOUR_OF_DAY, hour);
            target.set(Calendar.MINUTE, minute);
            target.set(Calendar.SECOND, 0);
            target.set(Calendar.MILLISECOND, 0);
            if (target.getTimeInMillis() <= System.currentTimeMillis()) target.add(Calendar.DAY_OF_YEAR, 1);

            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(context, AlarmReceiver.class);
            intent.putExtra("kind", "wakeup");
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(context, 7001, intent, flags);

            Intent show = new Intent(context, AlarmActivity.class);
            PendingIntent showPi = PendingIntent.getActivity(context, 7002, show, flags);
            try {
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(target.getTimeInMillis(), showPi), pi);
            } catch (Throwable t) {
                scheduleExactSafe(am, target.getTimeInMillis(), pi);
            }
        } catch (Exception ignored) {}
    }

    public static void scheduleBedtimeSummaryCall(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            boolean enabled = prefs.getBoolean("bedtime_enabled", true);
            if (!enabled) return;
            int hour = prefs.getInt("bedtime_hour", 22);
            int minute = prefs.getInt("bedtime_minute", 30);

            Calendar target = Calendar.getInstance();
            target.set(Calendar.HOUR_OF_DAY, hour);
            target.set(Calendar.MINUTE, minute);
            target.set(Calendar.SECOND, 0);
            target.set(Calendar.MILLISECOND, 0);
            if (target.getTimeInMillis() <= System.currentTimeMillis()) target.add(Calendar.DAY_OF_YEAR, 1);

            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(context, AlarmReceiver.class);
            intent.putExtra("kind", "bedtime_summary");
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(context, 8001, intent, flags);
            scheduleExactSafe(am, target.getTimeInMillis(), pi);
        } catch (Exception ignored) {}
    }

    public static synchronized void playAlarmSiren(Context context) {
        stopAlarm();
        Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

        try {
            AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (am != null) am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0);
        } catch (Exception ignored) {}

        try {
            activeMediaPlayer = new MediaPlayer();
            activeMediaPlayer.setDataSource(context, uri);
            activeMediaPlayer.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            activeMediaPlayer.setLooping(true);
            activeMediaPlayer.prepare();
            activeMediaPlayer.start();
        } catch (Exception e) {
            try {
                activeRingtone = RingtoneManager.getRingtone(context, uri);
                if (activeRingtone != null) activeRingtone.play();
            } catch (Exception ignored) {}
        }

        try {
            activeVibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            if (activeVibrator != null && activeVibrator.hasVibrator()) {
                long[] pat = {0, 700, 300, 700};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    activeVibrator.vibrate(VibrationEffect.createWaveform(pat, 0));
                } else {
                    activeVibrator.vibrate(pat, 0);
                }
            }
        } catch (Exception ignored) {}
    }

    public static synchronized void stopAlarm() {
        if (activeMediaPlayer != null) {
            try { if (activeMediaPlayer.isPlaying()) activeMediaPlayer.stop(); } catch (Exception ignored) {}
            try { activeMediaPlayer.release(); } catch (Exception ignored) {}
            activeMediaPlayer = null;
        }
        if (activeRingtone != null) {
            try { activeRingtone.stop(); } catch (Exception ignored) {}
            activeRingtone = null;
        }
        if (activeVibrator != null) {
            try { activeVibrator.cancel(); } catch (Exception ignored) {}
            activeVibrator = null;
        }
    }
}
