package com.grouhacademy.management

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * The urgent-task alert when the app isn't on screen: a high-priority
 * "incoming call"-style notification that rings (default ringtone, looping)
 * and vibrates until answered, dismissed or 60 s pass. With full-screen
 * intent access it opens [IncomingAlertActivity] over the lock screen;
 * without it, Android shows it as a heads-up notification with Answer and
 * Dismiss buttons. Android decides what's allowed (Do Not Disturb, silent
 * mode, battery savers, full-screen access): nothing here is guaranteed.
 */
object UrgentNotification {
    // Channel settings are fixed once created; change the id to change them.
    const val CHANNEL_ID = "urgent_tasks_v1"
    private const val RING_MS = 60_000L
    private val VIBRATION = longArrayOf(0, 500, 180, 500, 180, 900, 600)

    fun notificationId(taskId: String) = taskId.hashCode()

    fun taskUri(taskId: String): Uri =
        Uri.parse("${BuildConfig.WEB_APP_URL.trimEnd('/')}/tasks?incomingTask=${Uri.encode(taskId)}")

    fun show(context: Context, title: String, body: String, taskId: String) {
        val manager = context.getSystemService(NotificationManager::class.java)
        createChannel(manager)
        val id = notificationId(taskId)

        val fullScreen = PendingIntent.getActivity(
            context, id,
            IncomingAlertActivity.intent(context, title, body, taskId, ringItself = false),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val answer = PendingIntent.getActivity(
            context, id + 1,
            Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(taskUri(taskId))
                .putExtra(MainActivity.EXTRA_CANCEL_NOTIFICATION, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val dismiss = PendingIntent.getBroadcast(
            context, id + 2,
            Intent(context, AlertActionReceiver::class.java).setAction(AlertActionReceiver.ACTION_DISMISS)
                .putExtra(AlertActionReceiver.EXTRA_NOTIFICATION_ID, id),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.sym_call_incoming)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            // An alarm (Play allows full-screen intents for alarms and calls).
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            // Pre-Android 8 (no channels): sound and vibration on the notification.
            .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
            .setVibrate(VIBRATION)
            .setOngoing(true)
            .setAutoCancel(true)
            .setTimeoutAfter(RING_MS)
            .setFullScreenIntent(fullScreen, true)
            .setContentIntent(fullScreen)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Dismiss", dismiss)
            .addAction(android.R.drawable.sym_action_call, "Answer", answer)
            .build()
        // Keep ringing and vibrating until handled (like a call).
        notification.flags = notification.flags or Notification.FLAG_INSISTENT
        manager.notify(id, notification)
    }

    fun cancel(context: Context, notificationId: Int) {
        if (notificationId != 0) context.getSystemService(NotificationManager::class.java).cancel(notificationId)
    }

    /** Whether Android lets this app show full-screen alerts (always before 14). */
    fun canUseFullScreen(context: Context): Boolean =
        Build.VERSION.SDK_INT < 34 || context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()

    private fun createChannel(manager: NotificationManager) {
        if (Build.VERSION.SDK_INT < 26 || manager.getNotificationChannel(CHANNEL_ID) != null) return
        val audio = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        val channel = NotificationChannel(CHANNEL_ID, "Urgent task alerts", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Rings like an incoming call when a task is marked urgent for you"
            setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), audio)
            enableVibration(true)
            vibrationPattern = VIBRATION
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        manager.createNotificationChannel(channel)
    }
}
