package com.productoai.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.widget.RemoteViews;

public class ProductoWidgetProvider extends AppWidgetProvider {

    public static final String PREFS_WIDGET = "producto_ai_widget_prefs";
    public static final String KEY_NEXT_TASK = "widget_next_task";
    public static final String KEY_META = "widget_meta";
    public static final String KEY_HEALTH_STATUS = "widget_health_status";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateWidgetInstance(context, appWidgetManager, appWidgetId);
        }
    }

    public static void updateAllWidgets(Context context) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            ComponentName comp = new ComponentName(context, ProductoWidgetProvider.class);
            int[] ids = mgr.getAppWidgetIds(comp);
            if (ids != null) {
                for (int id : ids) updateWidgetInstance(context, mgr, id);
            }
        } catch (Exception ignored) {}
    }

    private static PendingIntent buildOpenIntent(Context context, boolean autoLive, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        if (autoLive) {
            intent.putExtra("openView", "live");
            intent.putExtra("auto_live", true);
        }
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(context, requestCode, intent, flags);
    }

    public static void updateWidgetInstance(Context context, AppWidgetManager mgr, int appWidgetId) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_WIDGET, Context.MODE_PRIVATE);
            String nextTask = prefs.getString(KEY_NEXT_TASK, "Plan your day with Producto AI");
            String meta = prefs.getString(KEY_META, "0 steps  ·  Tap below to talk");
            String healthStatus = prefs.getString(KEY_HEALTH_STATUS, "PENDING");

            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.producto_widget);
            views.setTextViewText(R.id.widget_next_task, nextTask);
            views.setTextViewText(R.id.widget_meta, meta);

            if ("DONE".equalsIgnoreCase(healthStatus)) {
                views.setTextViewText(R.id.widget_health_badge, "Health Done");
                views.setTextColor(R.id.widget_health_badge, Color.parseColor("#00E676"));
            } else if ("BREAK".equalsIgnoreCase(healthStatus)) {
                views.setTextViewText(R.id.widget_health_badge, "Break Day");
                views.setTextColor(R.id.widget_health_badge, Color.parseColor("#38BDF8"));
            } else {
                views.setTextViewText(R.id.widget_health_badge, "Health Pending");
                views.setTextColor(R.id.widget_health_badge, Color.parseColor("#FFB300"));
            }

            views.setOnClickPendingIntent(R.id.widget_root, buildOpenIntent(context, false, 9101));
            views.setOnClickPendingIntent(R.id.widget_btn_ai, buildOpenIntent(context, false, 9102));
            views.setOnClickPendingIntent(R.id.widget_btn_live, buildOpenIntent(context, true, 9103));
            mgr.updateAppWidget(appWidgetId, views);
        } catch (Exception ignored) {}
    }
}
