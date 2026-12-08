package com.zhaoside4444.yusuan;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

public class ShoppingListWidgetProvider extends android.appwidget.AppWidgetProvider {

    static final String PREFS = "yusuan_widget";
    static final String KEY_DATA = "shopping_widget_data";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
    }

    static void updateAll(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        ComponentName cn = new ComponentName(context, ShoppingListWidgetProvider.class);
        int[] ids = mgr.getAppWidgetIds(cn);
        if (ids != null && ids.length > 0) {
            for (int id : ids) {
                updateAppWidget(context, mgr, id);
            }
        }
    }

    static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_shopping_list);

        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction("com.zhaoside4444.yusuan.OPEN_COURSES");
        intent.putExtra("openPage", "courses");
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                appWidgetId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_root, pendingIntent);
        views.setOnClickPendingIntent(R.id.widget_title, pendingIntent);
        views.setOnClickPendingIntent(R.id.widget_items, pendingIntent);

        String title = "Liste de courses";
        String subtitle = "Ouvre Yusuan pour synchroniser";
        views.removeAllViews(R.id.widget_items);

        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_DATA, null);
            if (raw != null && !raw.isEmpty()) {
                JSONObject data = new JSONObject(raw);
                title = data.optString("title", title);
                subtitle = data.optString("subtitle", subtitle);
                JSONArray items = data.optJSONArray("items");
                if (items != null && items.length() > 0) {
                    int max = Math.min(items.length(), 12);
                    for (int i = 0; i < max; i++) {
                        JSONObject item = items.optJSONObject(i);
                        if (item == null) continue;
                        String name = item.optString("name", "").trim();
                        if (name.isEmpty()) continue;
                        boolean checked = item.optBoolean("checked", false);
                        boolean unavailable = item.optBoolean("unavailable", false);
                        String qty = item.optString("qty", "").trim();
                        RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_shopping_item);
                        String prefix = unavailable ? "✕ " : (checked ? "☑ " : "☐ ");
                        String text = prefix + name + (qty.isEmpty() ? "" : " (" + qty + ")");
                        row.setTextViewText(R.id.widget_item_text, text);
                        int color = checked || unavailable ? 0xFF8A827D : 0xFF2B2420;
                        row.setTextColor(R.id.widget_item_text, color);
                        views.addView(R.id.widget_items, row);
                    }
                    if (items.length() > max) {
                        RemoteViews more = new RemoteViews(context.getPackageName(), R.layout.widget_shopping_item);
                        more.setTextViewText(R.id.widget_item_text, "… +" + (items.length() - max) + " autre(s)");
                        more.setTextColor(R.id.widget_item_text, 0xFF8A827D);
                        views.addView(R.id.widget_items, more);
                    }
                } else {
                    RemoteViews empty = new RemoteViews(context.getPackageName(), R.layout.widget_shopping_item);
                    empty.setTextViewText(R.id.widget_item_text, "Aucun article. Ouvre Yusuan pour ajouter.");
                    empty.setTextColor(R.id.widget_item_text, 0xFF8A827D);
                    views.addView(R.id.widget_items, empty);
                }
            } else {
                RemoteViews empty = new RemoteViews(context.getPackageName(), R.layout.widget_shopping_item);
                empty.setTextViewText(R.id.widget_item_text, "Ouvre Yusuan pour afficher ta liste.");
                empty.setTextColor(R.id.widget_item_text, 0xFF8A827D);
                views.addView(R.id.widget_items, empty);
            }
        } catch (Exception e) {
            RemoteViews empty = new RemoteViews(context.getPackageName(), R.layout.widget_shopping_item);
            empty.setTextViewText(R.id.widget_item_text, "Impossible de lire la liste.");
            empty.setTextColor(R.id.widget_item_text, 0xFF8A827D);
            views.addView(R.id.widget_items, empty);
        }

        views.setTextViewText(R.id.widget_title, title);
        views.setTextViewText(R.id.widget_subtitle, subtitle);
        appWidgetManager.updateAppWidget(appWidgetId, views);
    }
}
