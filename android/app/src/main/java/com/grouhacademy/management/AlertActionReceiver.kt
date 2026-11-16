package com.grouhacademy.management

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** "Dismiss" on the urgent-task notification: stops the ringing and vibration. */
class AlertActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_DISMISS) return
        UrgentNotification.cancel(context, intent.getIntExtra(EXTRA_NOTIFICATION_ID, 0))
    }

    companion object {
        const val ACTION_DISMISS = "com.grouhacademy.management.DISMISS_URGENT_ALERT"
        const val EXTRA_NOTIFICATION_ID = "notificationId"
    }
}
