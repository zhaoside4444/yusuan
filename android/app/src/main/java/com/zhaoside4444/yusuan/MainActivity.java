package com.zhaoside4444.yusuan;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String PREF_PENDING = "yusuan_widget_pending";
    private static final String KEY_OPEN_PAGE = "open_page";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ShoppingWidgetPlugin.class);
        super.onCreate(savedInstanceState);
        handleWidgetIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleWidgetIntent(intent);
    }

    private void handleWidgetIntent(Intent intent) {
        if (intent == null) return;
        String page = intent.getStringExtra("openPage");
        String action = intent.getAction();
        if ("courses".equals(page) || "com.zhaoside4444.yusuan.OPEN_COURSES".equals(action)) {
            SharedPreferences prefs = getSharedPreferences(PREF_PENDING, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_OPEN_PAGE, "courses").apply();
        }
    }
}
