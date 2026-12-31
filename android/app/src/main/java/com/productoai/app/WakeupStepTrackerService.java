package com.productoai.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

/**
 * Dual-sensor 100-step wakeup tracker.
 * Broadcasts ACTION_STEP_PROGRESS live to AlarmActivity so steps display right on screen
 * without redirecting to the Health section.
 */
public class WakeupStepTrackerService extends Service implements SensorEventListener {

    public static final String CHANNEL_ID = "producto_ai_step_mission";
    public static final int NOTIFICATION_ID = 3103;
    public static final String ACTION_START = "com.productoai.START_100_STEPS";
    public static final String ACTION_STOP = "com.productoai.STOP_100_STEPS";
    public static final String ACTION_STEP_PROGRESS = "com.productoai.STEP_PROGRESS";
    public static final int TARGET_STEPS = 100;

    private static final double ACCEL_HIGH = 11.4;
    private static final double ACCEL_LOW = 8.6;
    private static final long MIN_STEP_GAP_MS = 230;

    private PowerManager.WakeLock wakeLock;
    private SensorManager sensorManager;
    private Sensor stepDetector;
    private Sensor stepCounter;
    private Sensor accelerometer;
    private Vibrator vibrator;

    private int currentSteps = 0;
    private int baseCounterSteps = -1;
    private boolean abovePeak = false;
    private long lastStepMs = 0;
    private long lastHwStepMs = 0;
    private boolean done = false;

    public static void startTracking(Context context) {
        try {
            Intent intent = new Intent(context, WakeupStepTrackerService.class);
            intent.setAction(ACTION_START);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Exception ignored) {}
    }

    public static void stopTracking(Context context) {
        try {
            Intent intent = new Intent(context, WakeupStepTrackerService.class);
            intent.setAction(ACTION_STOP);
            context.startService(intent);
        } catch (Exception ignored) {}
    }

    @Override
    public void onCreate() {
        super.onCreate();
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ProductoAI:StepTracker");
                wakeLock.acquire(20 * 60 * 1000L);
            }
        } catch (Exception ignored) {}
        ensureChannel();
        registerSensors();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            cleanup();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        startForeground(NOTIFICATION_ID, buildNotification(currentSteps));
        broadcastProgress();
        return START_NOT_STICKY;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Morning Step Counter", NotificationManager.IMPORTANCE_LOW);
                ch.enableVibration(false);
                ch.setSound(null, null);
                nm.createNotificationChannel(ch);
            }
        }
    }

    private void registerSensors() {
        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager == null) return;
        stepDetector = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR);
        if (stepDetector != null) sensorManager.registerListener(this, stepDetector, SensorManager.SENSOR_DELAY_FASTEST);
        accelerometer = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        if (accelerometer != null) sensorManager.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_GAME);
        stepCounter = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        if (stepCounter != null) sensorManager.registerListener(this, stepCounter, SensorManager.SENSOR_DELAY_UI);
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (done) return;
        long now = System.currentTimeMillis();

        if (event.sensor.getType() == Sensor.TYPE_STEP_DETECTOR && event.values[0] == 1.0f) {
            lastHwStepMs = now;
            recordStep();
        } else if (event.sensor.getType() == Sensor.TYPE_STEP_COUNTER) {
            int val = (int) event.values[0];
            if (baseCounterSteps < 0) baseCounterSteps = val;
            int delta = val - baseCounterSteps;
            if (delta > currentSteps) {
                lastHwStepMs = now;
                currentSteps = Math.min(TARGET_STEPS, delta);
                onStepUpdated();
            }
        } else if (event.sensor.getType() == Sensor.TYPE_ACCELEROMETER) {
            // Only use accelerometer peak fallback when hardware step detector hasn't fired recently
            if (now - lastHwStepMs < 1500) return;
            double x = event.values[0], y = event.values[1], z = event.values[2];
            double mag = Math.sqrt(x * x + y * y + z * z);
            if (!abovePeak && mag >= ACCEL_HIGH) {
                abovePeak = true;
            } else if (abovePeak && mag <= ACCEL_LOW) {
                abovePeak = false;
                if (now - lastStepMs >= MIN_STEP_GAP_MS) {
                    lastStepMs = now;
                    recordStep();
                }
            }
        }
    }

    private void recordStep() {
        if (done) return;
        currentSteps = Math.min(TARGET_STEPS, currentSteps + 1);
        onStepUpdated();
    }

    private void onStepUpdated() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(NOTIFICATION_ID, buildNotification(currentSteps));
        broadcastProgress();

        if (currentSteps >= TARGET_STEPS && !done) {
            done = true;
            try {
                if (vibrator != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(VibrationEffect.createWaveform(new long[]{0, 180, 100, 260}, -1));
                    } else {
                        vibrator.vibrate(300);
                    }
                }
            } catch (Exception ignored) {}
            broadcastProgress();
            // Keep service alive briefly so AlarmActivity receives final done broadcast cleanly
            cleanup();
            stopForeground(true);
            stopSelf();
        }
    }

    private void broadcastProgress() {
        Intent i = new Intent(ACTION_STEP_PROGRESS);
        i.setPackage(getPackageName());
        i.putExtra("steps", currentSteps);
        i.putExtra("target", TARGET_STEPS);
        i.putExtra("done", currentSteps >= TARGET_STEPS);
        sendBroadcast(i);
    }

    private Notification buildNotification(int steps) {
        Intent open = new Intent(this, AlarmActivity.class);
        open.putExtra("mode", "walk");
        open.putExtra("steps", steps);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(this, 3104, open, flags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher_round)
                .setContentTitle("Producto AI · Morning Walk")
                .setContentText(steps >= TARGET_STEPS ? "DONE! 100 / 100 steps complete" : steps + " / " + TARGET_STEPS + " steps — keep walking")
                .setProgress(TARGET_STEPS, steps, false)
                .setOngoing(steps < TARGET_STEPS)
                .setContentIntent(pi)
                .build();
    }

    private void cleanup() {
        try {
            if (sensorManager != null) sensorManager.unregisterListener(this);
        } catch (Exception ignored) {}
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {}
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
    @Override public void onDestroy() { cleanup(); super.onDestroy(); }
    @Nullable @Override public IBinder onBind(Intent intent) { return null; }
}
