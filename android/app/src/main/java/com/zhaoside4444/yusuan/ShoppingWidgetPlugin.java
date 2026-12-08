package com.zhaoside4444.yusuan;

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ShoppingWidget")
public class ShoppingWidgetPlugin extends Plugin {

    private static final String PREF_PENDING = "yusuan_widget_pending";
    private static final String KEY_OPEN_PAGE = "open_page";

    @Override
    public void load() {
        super.load();
    }

    @PluginMethod
    public void updateShoppingWidget(PluginCall call) {
        String data = call.getString("data", "{}");
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(ShoppingListWidgetProvider.PREFS, Context.MODE_PRIVATE);
            prefs.edit().putString(ShoppingListWidgetProvider.KEY_DATA, data).apply();
            ShoppingListWidgetProvider.updateAll(getContext());
            call.resolve();
        } catch (Exception e) {
            call.reject("Impossible de mettre à jour le widget", e);
        }
    }

    @PluginMethod
    public void consumeOpenPage(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREF_PENDING, Context.MODE_PRIVATE);
        String page = prefs.getString(KEY_OPEN_PAGE, null);
        if (page != null) {
            prefs.edit().remove(KEY_OPEN_PAGE).apply();
        }
        JSObject ret = new JSObject();
        ret.put("page", page);
        call.resolve(ret);
    }

}
