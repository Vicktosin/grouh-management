package com.grouhacademy.management

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.webkit.CookieManager
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant

/**
 * Urgent task alarms set on the phone itself (no push service): fetches the
 * signed-in person's upcoming alarms from the website (/api/tasks/alarms,
 * with the app's own sign-in cookies) and sets an exact Android alarm for
 * each. At that time [AlarmReceiver] shows the incoming-call screen, even
 * if the app is closed. Runs when the app opens, every ~15 min in the
 * background ([SyncWorker]), when the site sees a new alert, and after reboot.
 */
object AlarmSync {
    const val PREFS = "grouh_alarms"
    private const val SCHEDULED = "scheduled" // JSON: key -> {id,title,at}
    private const val FIRED = "fired"         // JSON array of keys already rung
    private const val CATCH_UP_MS = 30 * 60 * 1000L

    data class Alarm(val id: String, val title: String, val at: Long) {
        /** One ring per task per alarm time (a rescheduled task rings again). */
        val key get() = "$id@$at"
    }

    /** Fetches and (re)schedules. Network: call off the main thread. */
    fun sync(context: Context): Boolean {
        val alarms = fetch(context) ?: return false
        apply(context, alarms)
        return true
    }

    private fun fetch(context: Context): List<Alarm>? {
        val base = BuildConfig.WEB_APP_URL.trimEnd('/')
        if (!base.startsWith("https://")) return null
        val url = "$base/api/tasks/alarms"
        val cookies = CookieManager.getInstance().getCookie(url) ?: return null
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 15_000
            instanceFollowRedirects = false // a redirect means signed out
            setRequestProperty("Cookie", cookies)
            setRequestProperty("Accept", "application/json")
        }
        return try {
            // Keep any refreshed sign-in cookies.
            connection.headerFields["Set-Cookie"]?.forEach { CookieManager.getInstance().setCookie(base, it) }
            if (connection.responseCode != 200) return null
            val json = JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
            val list = json.optJSONArray("alarms") ?: JSONArray()
            (0 until list.length()).mapNotNull { i ->
                val item = list.getJSONObject(i)
                runCatching {
                    Alarm(item.getString("id"), item.optString("title", "Urgent task"), Instant.parse(item.getString("alarmAt")).toEpochMilli())
                }.getOrNull()
            }
        } catch (_: Exception) {
            null
        } finally {
            CookieManager.getInstance().flush()
            connection.disconnect()
        }
    }

    private fun apply(context: Context, alarms: List<Alarm>) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val fired = firedKeys(context)
        val now = System.currentTimeMillis()
        val wanted = alarms.filter { it.key !in fired && it.at > now - CATCH_UP_MS }.associateBy { it.key }

        // Cancel alarms that were removed, completed or rescheduled.
        val previous = scheduled(context)
        previous.keys.filter { it !in wanted }.forEach { cancel(context, it) }

        val stored = JSONObject()
        for (alarm in wanted.values) {
            if (alarm.at <= now) {
                // Due already (an immediate alert, or one missed while offline): ring now.
                AlarmReceiver.ring(context, alarm.id, alarm.title, alarm.key)
            } else {
                schedule(context, alarm)
                stored.put(alarm.key, JSONObject().put("id", alarm.id).put("title", alarm.title).put("at", alarm.at))
            }
        }
        prefs.edit().putString(SCHEDULED, stored.toString()).apply()
    }

    /** After a reboot: Android drops alarms, so set them again from storage. */
    fun reschedule(context: Context) {
        val now = System.currentTimeMillis()
        scheduled(context).values.forEach { alarm ->
            if (alarm.at > now) schedule(context, alarm)
            else if (alarm.at > now - CATCH_UP_MS) AlarmReceiver.ring(context, alarm.id, alarm.title, alarm.key)
        }
    }

    private fun schedule(context: Context, alarm: Alarm) {
        val manager = context.getSystemService(AlarmManager::class.java)
        val operation = pendingIntent(context, alarm.key, alarm)
        // An "alarm clock" alarm: exact, fires in Doze, shown in the status bar.
        val show = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        if (Build.VERSION.SDK_INT >= 31 && !manager.canScheduleExactAlarms()) {
            // No exact-alarm permission: closest Android allows (may be a little late).
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, alarm.at, operation)
        } else {
            manager.setAlarmClock(AlarmManager.AlarmClockInfo(alarm.at, show), operation)
        }
    }

    private fun cancel(context: Context, key: String) {
        context.getSystemService(AlarmManager::class.java).cancel(pendingIntent(context, key, null))
    }

    private fun pendingIntent(context: Context, key: String, alarm: Alarm?): PendingIntent {
        val intent = Intent(context, AlarmReceiver::class.java).setAction(AlarmReceiver.ACTION_RING)
            .setData(android.net.Uri.parse("grouh-alarm://$key")) // unique per alarm
        if (alarm != null) intent.putExtra(AlarmReceiver.EXTRA_TASK_ID, alarm.id)
            .putExtra(AlarmReceiver.EXTRA_TITLE, alarm.title).putExtra(AlarmReceiver.EXTRA_KEY, alarm.key)
        return PendingIntent.getBroadcast(context, key.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun scheduled(context: Context): Map<String, Alarm> {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(SCHEDULED, null) ?: return emptyMap()
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return emptyMap()
        return json.keys().asSequence().mapNotNull { key ->
            val item = json.optJSONObject(key) ?: return@mapNotNull null
            key to Alarm(item.getString("id"), item.optString("title", "Urgent task"), item.getLong("at"))
        }.toMap()
    }

    private fun firedKeys(context: Context): Set<String> {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(FIRED, "[]")
        val array = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        return (0 until array.length()).map { array.getString(it) }.toSet()
    }

    /** Remembers an alarm has rung (keeps the last 200). */
    @Synchronized
    fun markFired(context: Context, key: String): Boolean {
        val keys = firedKeys(context)
        if (key in keys) return false
        val updated = (keys.toList() + key).takeLast(200)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(FIRED, JSONArray(updated).toString()).apply()
        return true
    }
}
