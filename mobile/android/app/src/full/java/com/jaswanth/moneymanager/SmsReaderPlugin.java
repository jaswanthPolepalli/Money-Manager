package com.jaswanth.moneymanager;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.Telephony;
import android.telephony.SmsMessage;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
        name = "SmsReader",
        permissions = {
                @Permission(alias = "sms", strings = {Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS}),
                @Permission(alias = "notifications", strings = {"android.permission.POST_NOTIFICATIONS"})
        })
public class SmsReaderPlugin extends Plugin {

    private BroadcastReceiver receiver;

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("sms", call, "permissionCallback");
    }

    @PermissionCallback
    private void permissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("sms") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void readHistory(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("permission_denied");
            return;
        }
        long sinceMs = call.getLong("sinceMs", 0L);
        JSArray messages = new JSArray();
        Context ctx = getContext();
        Uri uri = Telephony.Sms.Inbox.CONTENT_URI;
        String[] projection = new String[]{
                Telephony.Sms.ADDRESS,
                Telephony.Sms.BODY,
                Telephony.Sms.DATE
        };
        String selection = sinceMs > 0 ? Telephony.Sms.DATE + " >= ?" : null;
        String[] args = sinceMs > 0 ? new String[]{String.valueOf(sinceMs)} : null;
        Cursor c = null;
        try {
            c = ctx.getContentResolver().query(uri, projection, selection, args,
                    Telephony.Sms.DATE + " DESC");
            if (c != null) {
                int iAddr = c.getColumnIndex(Telephony.Sms.ADDRESS);
                int iBody = c.getColumnIndex(Telephony.Sms.BODY);
                int iDate = c.getColumnIndex(Telephony.Sms.DATE);
                while (c.moveToNext()) {
                    JSObject m = new JSObject();
                    m.put("address", iAddr >= 0 ? c.getString(iAddr) : null);
                    m.put("body", iBody >= 0 ? c.getString(iBody) : null);
                    m.put("date", iDate >= 0 ? c.getLong(iDate) : 0L);
                    messages.put(m);
                }
            }
        } catch (Exception e) {
            call.reject("query_failed", e);
            return;
        } finally {
            if (c != null) c.close();
        }
        JSObject result = new JSObject();
        result.put("messages", messages);
        call.resolve(result);
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("permission_denied");
            return;
        }
        if (receiver != null) {
            call.resolve();
            return;
        }
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) {
                    return;
                }
                SmsMessage[] msgs = Telephony.Sms.Intents.getMessagesFromIntent(intent);
                if (msgs == null) return;
                StringBuilder body = new StringBuilder();
                String address = null;
                long date = 0L;
                for (SmsMessage m : msgs) {
                    if (m == null) continue;
                    if (address == null) address = m.getOriginatingAddress();
                    if (date == 0L) date = m.getTimestampMillis();
                    String b = m.getMessageBody();
                    if (b != null) body.append(b);
                }
                JSObject ev = new JSObject();
                ev.put("address", address);
                ev.put("body", body.toString());
                ev.put("date", date);
                notifyListeners("smsReceived", ev);
            }
        };
        IntentFilter filter = new IntentFilter(Telephony.Sms.Intents.SMS_RECEIVED_ACTION);
        // High priority so we receive before other ordered receivers
        filter.setPriority(IntentFilter.SYSTEM_HIGH_PRIORITY);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getContext().registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            getContext().registerReceiver(receiver, filter);
        }
        call.resolve();
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        if (receiver != null) {
            try {
                getContext().unregisterReceiver(receiver);
            } catch (IllegalArgumentException ignored) {
                /* not registered */
            }
            receiver = null;
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (receiver != null) {
            try {
                getContext().unregisterReceiver(receiver);
            } catch (IllegalArgumentException ignored) {
                /* not registered */
            }
            receiver = null;
        }
        super.handleOnDestroy();
    }

    // ---- Background detection (manifest receiver gated by SharedPreferences) ----

    @PluginMethod
    public void getBackgroundDetection(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(
                SmsBackgroundReceiver.PREFS, Context.MODE_PRIVATE);
        JSObject ret = new JSObject();
        ret.put("enabled", prefs.getBoolean(SmsBackgroundReceiver.KEY_ENABLED, false));
        call.resolve(ret);
    }

    @PluginMethod
    public void setBackgroundDetection(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled", false);
        SharedPreferences prefs = getContext().getSharedPreferences(
                SmsBackgroundReceiver.PREFS, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(SmsBackgroundReceiver.KEY_ENABLED, enabled != null && enabled).apply();
        JSObject ret = new JSObject();
        ret.put("enabled", enabled != null && enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        // POST_NOTIFICATIONS only exists on Android 13+. On older versions it's
        // implicitly granted.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsCallback");
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    /**
     * Posts a fake "transaction detected" notification using the same channel
     * the background receiver uses. Helps users verify that background
     * detection notifications will actually appear (channel created,
     * notification permission granted, no system blocking).
     */
    @PluginMethod
    public void testNotification(PluginCall call) {
        Context ctx = getContext();
        String fakeBody = "Sent Rs.1.00 From HDFC Bank A/C *0000 To TEST MERCHANT On "
                + new java.text.SimpleDateFormat("dd/MM/yy", java.util.Locale.US).format(new java.util.Date())
                + " Ref 000000000000";
        // Reuse the receiver's notification helper.
        SmsBackgroundReceiver.postNotification(ctx, "TEST", fakeBody);
        JSObject ret = new JSObject();
        ret.put("posted", true);
        call.resolve(ret);
    }
}
