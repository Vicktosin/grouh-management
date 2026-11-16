package com.grouhacademy.management

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * The full-screen incoming-task screen (over the lock screen when Android
 * allows): the task, Answer (opens it) and Dismiss. Opened by the urgent
 * notification's full-screen intent (the notification rings), or directly
 * while the app is on screen (then this screen rings: ringItself).
 */
class IncomingAlertActivity : Activity() {
    private var ringtone: Ringtone? = null
    private var vibrator: Vibrator? = null
    private val handler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(callScreen())
        if (intent.getBooleanExtra(EXTRA_RING_ITSELF, false)) startRinging()
        // Like a missed call: stop after a minute.
        handler.postDelayed({ dismissAlert() }, 60_000)
    }

    private fun callScreen(): LinearLayout {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(48, 64, 48, 64)
            setBackgroundColor(Color.rgb(12, 18, 36))
        }
        fun text(value: String, size: Float, color: Int, top: Int = 0) = TextView(this).apply {
            text = value
            textSize = size
            setTextColor(color)
            gravity = Gravity.CENTER
            setPadding(0, top, 0, 0)
        }
        root.addView(text("INCOMING URGENT TASK", 13f, Color.LTGRAY), wide())
        root.addView(text(intent.getStringExtra(EXTRA_TITLE) ?: "Urgent task", 28f, Color.WHITE, 24), wide())
        root.addView(text(intent.getStringExtra(EXTRA_BODY) ?: "You have an urgent task.", 18f, Color.LTGRAY, 16), wide())
        val buttons = LinearLayout(this).apply {
            gravity = Gravity.CENTER
            setPadding(0, 96, 0, 0)
        }
        buttons.addView(roundButton("Dismiss", Color.rgb(227, 75, 75)) { dismissAlert() }, LinearLayout.LayoutParams(0, 200, 1f).apply { marginEnd = 32 })
        buttons.addView(roundButton("Answer", Color.rgb(53, 184, 107)) { answerAlert() }, LinearLayout.LayoutParams(0, 200, 1f).apply { marginStart = 32 })
        root.addView(buttons, wide())
        return root
    }

    private fun roundButton(label: String, color: Int, onClick: () -> Unit) = Button(this).apply {
        text = label
        textSize = 18f
        setTextColor(Color.WHITE)
        contentDescription = "$label urgent task"
        background = GradientDrawable().apply {
            cornerRadius = 100f
            setColor(color)
        }
        setOnClickListener { onClick() }
    }

    private fun wide() = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)

    private fun startRinging() {
        ringtone = RingtoneManager.getRingtone(this, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))?.apply {
            audioAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            if (Build.VERSION.SDK_INT >= 28) isLooping = true
            play()
        }
        vibrator = if (Build.VERSION.SDK_INT >= 31) {
            (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        }
        vibrator?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 500, 180, 500, 180, 900, 600), 0))
    }

    /** Stops this screen's ringing and the notification's (and its vibration). */
    private fun stopAlert() {
        handler.removeCallbacksAndMessages(null)
        ringtone?.stop()
        ringtone = null
        vibrator?.cancel()
        vibrator = null
        UrgentNotification.cancel(this, intent.getIntExtra(EXTRA_NOTIFICATION_ID, 0))
    }

    private fun dismissAlert() {
        stopAlert()
        finish()
    }

    private fun answerAlert() {
        stopAlert()
        val taskId = intent.getStringExtra(EXTRA_TASK_ID).orEmpty()
        // Unlock first if needed, then open the task in the app.
        val open = {
            startActivity(Intent(this, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(UrgentNotification.taskUri(taskId))
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
            finish()
        }
        val keyguard = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
        if (Build.VERSION.SDK_INT >= 26 && keyguard.isKeyguardLocked) {
            keyguard.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
                override fun onDismissSucceeded() = open()
                override fun onDismissCancelled() = finish()
                override fun onDismissError() = open()
            })
        } else open()
    }

    override fun onDestroy() {
        stopAlert()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_TITLE = "title"
        const val EXTRA_BODY = "body"
        const val EXTRA_TASK_ID = "taskId"
        const val EXTRA_NOTIFICATION_ID = "notificationId"
        const val EXTRA_RING_ITSELF = "ringItself"

        fun intent(context: Context, title: String, body: String, taskId: String, ringItself: Boolean): Intent =
            Intent(context, IncomingAlertActivity::class.java)
                .putExtra(EXTRA_TITLE, title)
                .putExtra(EXTRA_BODY, body)
                .putExtra(EXTRA_TASK_ID, taskId)
                .putExtra(EXTRA_NOTIFICATION_ID, UrgentNotification.notificationId(taskId))
                .putExtra(EXTRA_RING_ITSELF, ringItself)
    }
}
