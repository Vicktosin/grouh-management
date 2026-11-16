package com.grouhacademy.management

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.annotation.Keep

/**
 * The Grouh Management app: the hosted website (WEB_APP_URL) in a WebView,
 * plus native urgent-task alerts set on the phone itself ([AlarmSync]): at a
 * task's alarm time the incoming-call screen rings, even if the app is closed.
 */
class MainActivity : Activity() {
    private lateinit var webView: WebView
    private val appUrl: Uri by lazy { Uri.parse(BuildConfig.WEB_APP_URL) }

    /** The page currently loaded, if it's our site (read by the JS bridge). */
    @Volatile private var trustedPageLoaded = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!validWebAppUrl()) {
            Toast.makeText(this, "Set WEB_APP_URL in android/local.properties", Toast.LENGTH_LONG).show()
            finish()
            return
        }

        webView = WebView(this)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.allowFileAccess = false
        webView.settings.allowContentAccess = false
        webView.addJavascriptInterface(AndroidBridge(this), "GrouhAndroid")
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (isTrustedUrl(request.url.toString())) return false
                // Anything else opens in the browser, never inside the app.
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                trustedPageLoaded = isTrustedUrl(url)
            }

            override fun onPageFinished(view: WebView, url: String) {
                trustedPageLoaded = isTrustedUrl(url)
            }
        }
        setContentView(webView)
        handleIntent(intent)
        explainAndRequestPermissions()
        SyncWorker.schedulePeriodic(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        inForeground = true
        if (::webView.isInitialized) SyncWorker.syncNow(this)
    }

    override fun onPause() {
        inForeground = false
        super.onPause()
    }

    private fun validWebAppUrl(): Boolean =
        appUrl.scheme == "https" && !appUrl.host.isNullOrBlank() && !appUrl.host!!.endsWith(".invalid") &&
            !appUrl.host!!.contains("REPLACE", ignoreCase = true)

    private fun handleIntent(intent: Intent?) {
        // "Answer" on the notification: stop its ringing.
        UrgentNotification.cancel(this, intent?.getIntExtra(EXTRA_CANCEL_NOTIFICATION, 0) ?: 0)
        val deepLink = intent?.data?.toString()
        webView.loadUrl(deepLink?.takeIf(::isTrustedUrl) ?: BuildConfig.WEB_APP_URL)
    }

    private fun isTrustedUrl(url: String): Boolean = runCatching {
        val uri = Uri.parse(url)
        uri.scheme == "https" && uri.host == appUrl.host
    }.getOrDefault(false)

    // ── Permissions, explained first ────────────────────────────────────────

    private fun explainAndRequestPermissions() {
        val prefs = getSharedPreferences(AlarmSync.PREFS, Context.MODE_PRIVATE)
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            if (prefs.getBoolean(ASKED_NOTIFICATIONS, false)) return
            prefs.edit().putBoolean(ASKED_NOTIFICATIONS, true).apply()
            AlertDialog.Builder(this)
                .setTitle("Allow urgent task alerts")
                .setMessage("When a task is marked urgent for you, Grouh rings this phone like an incoming call at the task's time, even when the app is closed. Android needs your permission to show these alerts.")
                .setPositiveButton("Continue") { _, _ -> requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFICATIONS) }
                .setNegativeButton("Not now", null)
                .show()
        } else explainFullScreen()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_NOTIFICATIONS && grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) explainFullScreen()
    }

    /** Android 14+: full-screen alerts need the user's permission. */
    private fun explainFullScreen(force: Boolean = false) {
        if (UrgentNotification.canUseFullScreen(this)) {
            if (force) Toast.makeText(this, "Full-screen urgent alerts are allowed", Toast.LENGTH_SHORT).show()
            return
        }
        val prefs = getSharedPreferences(AlarmSync.PREFS, Context.MODE_PRIVATE)
        if (!force && prefs.getBoolean(ASKED_FULL_SCREEN, false)) return
        prefs.edit().putBoolean(ASKED_FULL_SCREEN, true).apply()
        AlertDialog.Builder(this)
            .setTitle("Show urgent tasks full screen")
            .setMessage("To show urgent tasks like an incoming call, even on the lock screen, allow full-screen notifications for Grouh on the next screen. Without it you'll still get a ringing notification with Answer and Dismiss.")
            .setPositiveButton("Open settings") { _, _ -> openFullScreenSettings() }
            .setNegativeButton("Not now", null)
            .show()
    }

    private fun openFullScreenSettings() {
        val intent = if (Build.VERSION.SDK_INT >= 34)
            Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:$packageName"))
        else Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
        runCatching { startActivity(intent) }.onFailure {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    /** window.GrouhAndroid: only answers our own site's pages. */
    @Keep
    class AndroidBridge(private val activity: MainActivity) {
        /** Urgent tasks ring through this app's call screen (the page then stays quiet). */
        @JavascriptInterface
        fun nativeAlerts(): Boolean {
            if (!activity.trustedPageLoaded) return false
            return activity.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
        }

        /** The site saw a new urgent alert: fetch alarms now (rings if it's due). */
        @JavascriptInterface
        fun syncAlarms() {
            if (activity.trustedPageLoaded) SyncWorker.syncNow(activity)
        }

        @JavascriptInterface
        fun requestFullScreenIntentPermission() {
            if (!activity.trustedPageLoaded) return
            activity.runOnUiThread { activity.explainFullScreen(force = true) }
        }
    }

    companion object {
        /** Whether the app is on screen (alerts then open the call screen directly). */
        @Volatile @JvmStatic var inForeground = false
        const val EXTRA_CANCEL_NOTIFICATION = "cancelNotification"
        private const val REQUEST_NOTIFICATIONS = 41
        private const val ASKED_NOTIFICATIONS = "asked_notifications"
        private const val ASKED_FULL_SCREEN = "asked_full_screen"
    }
}
