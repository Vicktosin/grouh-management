package com.grouhacademy.management

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** An urgent task's time has come: show the incoming-call screen (once). */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_RING) return
        val taskId = intent.getStringExtra(EXTRA_TASK_ID) ?: return
        ring(context, taskId, intent.getStringExtra(EXTRA_TITLE) ?: "Urgent task", intent.getStringExtra(EXTRA_KEY) ?: taskId)
    }

    companion object {
        const val ACTION_RING = "com.grouhacademy.management.RING_URGENT_TASK"
        const val EXTRA_TASK_ID = "taskId"
        const val EXTRA_TITLE = "title"
        const val EXTRA_KEY = "key"

        fun ring(context: Context, taskId: String, title: String, key: String) {
            if (!AlarmSync.markFired(context, key)) return
            if (MainActivity.inForeground) {
                // App on screen: open the call screen directly; it rings itself.
                context.startActivity(
                    IncomingAlertActivity.intent(context, "Urgent task", title, taskId, ringItself = true)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            } else {
                // Full-screen over the lock screen where Android allows, else a ringing heads-up notification.
                UrgentNotification.show(context, "Urgent task", title, taskId)
            }
        }
    }
}
