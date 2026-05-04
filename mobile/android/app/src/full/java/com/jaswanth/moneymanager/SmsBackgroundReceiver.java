package com.jaswanth.moneymanager;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Telephony;
import android.telephony.SmsMessage;

import androidx.core.app.NotificationCompat;

import java.util.regex.Pattern;

/**
 * Manifest-registered receiver that listens for incoming SMS even when the
 * app is closed. When a message looks like a bank transaction we post a
 * notification — tapping it opens the Money Manager app on the Import tab.
 *
 * Activation is gated by a SharedPreferences flag toggled from the JS layer
 * via SmsReaderPlugin.setBackgroundDetection({enabled}).
 */
public class SmsBackgroundReceiver extends BroadcastReceiver {

    public static final String PREFS = "mm_sms_prefs";
    public static final String KEY_ENABLED = "bg_enabled";
    public static final String CHANNEL_ID = "mm_sms_drafts";
    public static final String CHANNEL_NAME = "Transaction drafts";

    // Loose heuristic: any spend/transfer keyword + any rupee amount anywhere
    // in the body. We err on the side of false positives because the Import
    // tab lets the user dismiss them.
    private static final Pattern KEYWORD_PATTERN = Pattern.compile(
            "(?i)\\b(?:debited|credited|spent|charged|paid|withdrawn|received|sent|transferred|purchase[d]?|swiped?|txn|transaction|payment\\s+of)\\b");
    private static final Pattern AMOUNT_PATTERN = Pattern.compile(
            "(?i)(?:rs\\.?|inr|₹)\\s*[\\d,]+(?:\\.\\d{1,2})?");
    private static final Pattern SKIP_PATTERN = Pattern.compile(
            "(?i)\\botp\\b|one[- ]time password|verification code|salary credit|credited to (?:your|a/c)");

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ENABLED, false)) return;

        SmsMessage[] msgs = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (msgs == null || msgs.length == 0) return;

        StringBuilder bodyB = new StringBuilder();
        String address = null;
        for (SmsMessage m : msgs) {
            if (m == null) continue;
            if (address == null) address = m.getOriginatingAddress();
            String b = m.getMessageBody();
            if (b != null) bodyB.append(b);
        }
        String body = bodyB.toString();
        if (body.isEmpty()) return;
        if (SKIP_PATTERN.matcher(body).find()) return;
        if (!KEYWORD_PATTERN.matcher(body).find()) return;
        if (!AMOUNT_PATTERN.matcher(body).find()) return;

        showNotification(context, address, body);
    }

    private void showNotification(Context context, String sender, String body) {
        postNotification(context, sender, body);
    }

    /** Package-visible so the plugin can post a test notification. */
    static void postNotification(Context context, String sender, String body) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = nm.getNotificationChannel(CHANNEL_ID);
            if (channel == null) {
                channel = new NotificationChannel(
                        CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_DEFAULT);
                channel.setDescription("New transaction detected from SMS — tap to review.");
                nm.createNotificationChannel(channel);
            }
        }

        // Tap → open the app to the Import tab via a deep link.
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("moneymanager://import"));
        open.setPackage(context.getPackageName());
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        // Use a unique request code so multiple notifications can coexist.
        int reqCode = (int) (System.currentTimeMillis() & 0x7fffffff);
        PendingIntent pi = PendingIntent.getActivity(context, reqCode, open, piFlags);

        String title = "New transaction detected";
        String summary = sender != null ? "From " + sender : "Tap to review and save";
        // Show the SMS body trimmed in the expanded view.
        String expanded = body.length() > 240 ? body.substring(0, 237) + "…" : body;

        NotificationCompat.Builder b = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(title)
                .setContentText(summary)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(expanded))
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true)
                .setContentIntent(pi);

        try {
            nm.notify(reqCode, b.build());
        } catch (SecurityException ignored) {
            /* POST_NOTIFICATIONS not granted on Android 13+ — silent no-op */
        }
    }
}
