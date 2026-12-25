package app.legacymailbox.mail

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Stores user-selected optional background push preferences and per-account known UID baseline.
 * Background checks are OFF by default until the user explicitly enables them.
 */
class MailPushPrefs(context: Context) {

    data class PushConfig(
        val enabled: Boolean,
        val intervalMinutes: Int,
        val quietHoursEnabled: Boolean,
        val quietStartHour: Int,
        val quietEndHour: Int,
        val locale: String,
        val lastCheckAt: Long,
        val lastError: String
    ) {
        fun toJson(hasPermission: Boolean, hasSavedCredentials: Boolean): JSONObject = JSONObject().apply {
            put("enabled", enabled)
            put("intervalMinutes", intervalMinutes)
            put("quietHoursEnabled", quietHoursEnabled)
            put("quietStartHour", quietStartHour)
            put("quietEndHour", quietEndHour)
            put("locale", locale)
            put("lastCheckAt", lastCheckAt)
            put("lastError", lastError)
            put("hasPermission", hasPermission)
            put("hasSavedCredentials", hasSavedCredentials)
        }
    }

    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun load(): PushConfig = PushConfig(
        enabled = prefs.getBoolean(KEY_ENABLED, false),
        intervalMinutes = normalizeInterval(prefs.getInt(KEY_INTERVAL, 15)),
        quietHoursEnabled = prefs.getBoolean(KEY_QUIET_ENABLED, false),
        quietStartHour = prefs.getInt(KEY_QUIET_START, 22).coerceIn(0, 23),
        quietEndHour = prefs.getInt(KEY_QUIET_END, 8).coerceIn(0, 23),
        locale = prefs.getString(KEY_LOCALE, "zh-TW") ?: "zh-TW",
        lastCheckAt = prefs.getLong(KEY_LAST_CHECK, 0L),
        lastError = prefs.getString(KEY_LAST_ERROR, "") ?: ""
    )

    fun saveSettings(
        enabled: Boolean,
        intervalMinutes: Int,
        quietHoursEnabled: Boolean,
        quietStartHour: Int,
        quietEndHour: Int,
        locale: String?
    ): PushConfig {
        val editor = prefs.edit()
            .putBoolean(KEY_ENABLED, enabled)
            .putInt(KEY_INTERVAL, normalizeInterval(intervalMinutes))
            .putBoolean(KEY_QUIET_ENABLED, quietHoursEnabled)
            .putInt(KEY_QUIET_START, quietStartHour.coerceIn(0, 23))
            .putInt(KEY_QUIET_END, quietEndHour.coerceIn(0, 23))
        if (!locale.isNullOrBlank()) {
            editor.putString(KEY_LOCALE, locale)
        }
        if (!enabled) {
            editor.putString(KEY_LAST_ERROR, "")
        }
        editor.apply()
        return load()
    }

    fun updateLocale(locale: String) {
        if (locale.isNotBlank()) {
            prefs.edit().putString(KEY_LOCALE, locale).apply()
        }
    }

    fun recordCheckSuccess(nowMs: Long = System.currentTimeMillis()) {
        prefs.edit()
            .putLong(KEY_LAST_CHECK, nowMs)
            .putString(KEY_LAST_ERROR, "")
            .apply()
    }

    fun recordCheckError(error: String, nowMs: Long = System.currentTimeMillis()) {
        prefs.edit()
            .putLong(KEY_LAST_CHECK, nowMs)
            .putString(KEY_LAST_ERROR, error.take(240))
            .apply()
    }

    private fun accountTag(accountKey: String): String =
        accountKey.trim().lowercase().replace(Regex("[^a-z0-9@._-]"), "_")

    fun isBaselineInitialized(accountKey: String): Boolean =
        prefs.getBoolean("${KEY_BASELINE_PREFIX}${accountTag(accountKey)}", false)

    fun loadKnownUids(accountKey: String): Set<String> {
        val raw = prefs.getString("${KEY_UIDS_PREFIX}${accountTag(accountKey)}", null) ?: return emptySet()
        return try {
            val arr = JSONArray(raw)
            val set = LinkedHashSet<String>(arr.length())
            for (i in 0 until arr.length()) {
                val s = arr.optString(i, "")
                if (s.isNotEmpty()) set.add(s)
            }
            set
        } catch (_: Exception) {
            emptySet()
        }
    }

    fun saveKnownUids(accountKey: String, uids: List<String>) {
        val bounded = if (uids.size > MAX_STORED_UIDS) uids.takeLast(MAX_STORED_UIDS) else uids
        val arr = JSONArray()
        for (uid in bounded) arr.put(uid)
        val tag = accountTag(accountKey)
        prefs.edit()
            .putBoolean("${KEY_BASELINE_PREFIX}$tag", true)
            .putString("${KEY_UIDS_PREFIX}$tag", arr.toString())
            .apply()
    }

    fun clearAllOnLogout() {
        prefs.edit()
            .putBoolean(KEY_ENABLED, false)
            .putString(KEY_LAST_ERROR, "")
            .apply()
        // Remove all per-account baseline keys while preserving interval/quiet preferences
        val editor = prefs.edit()
        for (key in prefs.all.keys) {
            if (key.startsWith(KEY_BASELINE_PREFIX) || key.startsWith(KEY_UIDS_PREFIX)) {
                editor.remove(key)
            }
        }
        editor.apply()
    }

    companion object {
        private const val PREFS_NAME = "legacymailbox_push_prefs_v1"
        private const val KEY_ENABLED = "enabled"
        private const val KEY_INTERVAL = "interval_minutes"
        private const val KEY_QUIET_ENABLED = "quiet_enabled"
        private const val KEY_QUIET_START = "quiet_start_hour"
        private const val KEY_QUIET_END = "quiet_end_hour"
        private const val KEY_LOCALE = "locale"
        private const val KEY_LAST_CHECK = "last_check_at"
        private const val KEY_LAST_ERROR = "last_error"
        private const val KEY_BASELINE_PREFIX = "baseline_"
        private const val KEY_UIDS_PREFIX = "known_uids_"
        private const val MAX_STORED_UIDS = 2000

        fun normalizeInterval(raw: Int): Int = when {
            raw <= 15 -> 15
            raw <= 30 -> 30
            else -> 60
        }
    }
}
