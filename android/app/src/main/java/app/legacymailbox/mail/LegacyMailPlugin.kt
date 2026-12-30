package app.legacymailbox.mail

import android.Manifest
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

@CapacitorPlugin(
    name = "LegacyMail",
    permissions = [
        Permission(
            strings = [Manifest.permission.POST_NOTIFICATIONS],
            alias = "notifications"
        )
    ]
)
class LegacyMailPlugin : Plugin() {

    private lateinit var gateway: LegacyMailGateway
    private val executor: ExecutorService = Executors.newCachedThreadPool()
    private val prefetchExecutor: ExecutorService = Executors.newSingleThreadExecutor { r ->
        Thread(r, "legacymailbox-prefetch").apply {
            isDaemon = true
            priority = Thread.MIN_PRIORITY
        }
    }
    private lateinit var sessionStore: SecureSessionStore
    private lateinit var pushPrefs: MailPushPrefs

    override fun load() {
        super.load()
        val appCtx = context.applicationContext
        sessionStore = SecureSessionStore(appCtx)
        pushPrefs = MailPushPrefs(appCtx)
        gateway = LegacyMailGateway(
            diskCache = SecureMailDiskCache(appCtx),
            keepWarmConnection = true
        )
    }

    override fun handleOnStop() {
        super.handleOnStop()
        // Immediately release warm POP3 session when app goes to background
        if (::gateway.isInitialized) {
            executor.execute {
                gateway.closeAllWarmConnections()
            }
        }
    }

    override fun handleOnDestroy() {
        super.handleOnDestroy()
        if (::gateway.isInitialized) {
            gateway.closeAllWarmConnections()
        }
        prefetchExecutor.shutdownNow()
        executor.shutdownNow()
    }

    private fun runAsync(call: PluginCall, block: () -> JSONObject) {
        executor.execute {
            try {
                val json = block()
                call.resolve(JSObject(json.toString()))
            } catch (err: Throwable) {
                val msg = err.message?.takeIf { it.isNotBlank() } ?: err.javaClass.simpleName
                call.reject(msg)
            }
        }
    }

    @PluginMethod
    fun testConnection(call: PluginCall) {
        val data = JSONObject(call.data.toString())
        runAsync(call) { gateway.testConnections(data) }
    }

    private fun accountsJsonArray(): org.json.JSONArray {
        val arr = org.json.JSONArray()
        for (acc in sessionStore.listAccounts()) {
            arr.put(acc.toJson())
        }
        return arr
    }

    @PluginMethod
    fun login(call: PluginCall) {
        val data = JSONObject(call.data.toString())
        val remember = data.optBoolean("remember", true)
        runAsync(call) {
            val (res, creds) = gateway.login(data)
            if (remember) {
                sessionStore.save(creds)
            }
            res.put("accounts", accountsJsonArray())
            res
        }
    }

    @PluginMethod
    fun restoreSession(call: PluginCall) {
        runAsync(call) {
            val saved = sessionStore.load()
            if (saved == null) {
                JSONObject().put("restored", false).put("accounts", org.json.JSONArray())
            } else {
                val (token, creds) = gateway.registerRestoredCredentials(saved)
                JSONObject().apply {
                    put("restored", true)
                    put("token", token)
                    put("config", creds.toPublicConfigJson())
                    put("accounts", accountsJsonArray())
                }
            }
        }
    }

    @PluginMethod
    fun listSavedAccounts(call: PluginCall) {
        runAsync(call) {
            JSONObject().put("accounts", accountsJsonArray())
        }
    }

    @PluginMethod
    fun switchAccount(call: PluginCall) {
        val accountId = call.getString("accountId")?.trim().orEmpty()
        if (accountId.isBlank()) {
            call.reject("Missing accountId")
            return
        }
        runAsync(call) {
            val creds = sessionStore.switchTo(accountId)
                ?: throw IllegalStateException("找不到指定的已儲存帳號")
            val (token, registered) = gateway.registerRestoredCredentials(creds)
            JSONObject().apply {
                put("token", token)
                put("config", registered.toPublicConfigJson())
                put("accounts", accountsJsonArray())
            }
        }
    }

    @PluginMethod
    fun removeAccount(call: PluginCall) {
        val accountId = call.getString("accountId")?.trim().orEmpty()
        if (accountId.isBlank()) {
            call.reject("Missing accountId")
            return
        }
        runAsync(call) {
            val nextCreds = sessionStore.removeAccount(accountId)
            val result = JSONObject().apply {
                put("ok", true)
                put("accounts", accountsJsonArray())
            }
            if (nextCreds != null) {
                val (token, registered) = gateway.registerRestoredCredentials(nextCreds)
                result.put(
                    "nextSession",
                    JSONObject().apply {
                        put("token", token)
                        put("config", registered.toPublicConfigJson())
                    }
                )
            } else {
                MailPushScheduler.cancel(context.applicationContext)
                pushPrefs.clearAllOnLogout()
            }
            result
        }
    }

    @PluginMethod
    fun logout(call: PluginCall) {
        val token = call.getString("token")
        val accountId = call.getString("accountId")?.trim().orEmpty()
        runAsync(call) {
            gateway.logout(token)
            val nextCreds = if (accountId.isNotBlank()) {
                sessionStore.removeAccount(accountId)
            } else {
                val active = sessionStore.load()
                if (active != null) {
                    sessionStore.removeAccount(SecureSessionStore.accountIdFor(active))
                } else {
                    sessionStore.clear()
                    null
                }
            }
            val result = JSONObject().apply {
                put("ok", true)
                put("accounts", accountsJsonArray())
            }
            if (nextCreds != null) {
                val (nextToken, registered) = gateway.registerRestoredCredentials(nextCreds)
                result.put(
                    "nextSession",
                    JSONObject().apply {
                        put("token", nextToken)
                        put("config", registered.toPublicConfigJson())
                    }
                )
            } else {
                MailPushScheduler.cancel(context.applicationContext)
                pushPrefs.clearAllOnLogout()
            }
            result
        }
    }

    @PluginMethod
    fun updateSettings(call: PluginCall) {
        val token = call.getString("token")
        val data = JSONObject(call.data.toString())
        runAsync(call) {
            val (res, updatedCreds) = gateway.updateSettings(token, data)
            if (sessionStore.hasSaved()) {
                sessionStore.save(updatedCreds)
            }
            res.put("accounts", accountsJsonArray())
            res
        }
    }

    @PluginMethod
    fun fetchFolders(call: PluginCall) {
        val token = call.getString("token")
        runAsync(call) {
            gateway.fetchFolders(token = token)
        }
    }

    @PluginMethod
    fun fetchInbox(call: PluginCall) {
        val token = call.getString("token")
        val folder = call.getString("folder")
        val limit = call.getInt("limit")
        val beforeMsgNum = call.getInt("beforeMsgNum")
        val beforeUid = call.getString("beforeUid")
        val skipArr = call.getArray("skipUids")
        val skipUids = if (skipArr != null && skipArr.length() > 0) {
            HashSet<String>(skipArr.length()).apply {
                for (i in 0 until skipArr.length()) {
                    val v = skipArr.optString(i, "")
                    if (v.isNotEmpty()) add(v)
                }
            }
        } else {
            emptySet()
        }
        runAsync(call) {
            val res = gateway.fetchInbox(
                token = token,
                limitParam = limit,
                beforeMsgNum = beforeMsgNum,
                beforeUid = beforeUid,
                skipUids = skipUids,
                folder = folder
            )
            // Only prefetch newest emails on initial/refresh folder fetches (not older pagination)
            if (beforeUid.isNullOrBlank() && (beforeMsgNum == null || beforeMsgNum <= 0) && !token.isNullOrBlank()) {
                prefetchExecutor.execute {
                    try {
                        gateway.prefetchRecentMessages(token, 12, folder)
                    } catch (_: Throwable) {
                    }
                }
            }
            res
        }
    }

    @PluginMethod
    fun fetchMessageDetail(call: PluginCall) {
        val token = call.getString("token")
        val folder = call.getString("folder")
        val msgNum = call.getInt("msgNum") ?: -1
        val uid = call.getString("uid")
        runAsync(call) {
            gateway.fetchMessageDetail(token = token, msgNum = msgNum, expectedUid = uid, folder = folder)
        }
    }

    @PluginMethod
    fun getAttachment(call: PluginCall) {
        val token = call.getString("token")
        val folder = call.getString("folder")
        val msgNum = call.getInt("msgNum") ?: -1
        val uid = call.getString("uid")
        val index = call.getInt("index") ?: -1
        runAsync(call) {
            val att = gateway.getAttachment(
                token = token,
                msgNum = msgNum,
                expectedUid = uid,
                attIndex = index,
                folder = folder
            )
            JSONObject().apply {
                put("filename", att.filename)
                put("contentType", att.contentType)
                put("base64", Base64Codec.encode(att.content))
            }
        }
    }

    @PluginMethod
    fun downloadAttachment(call: PluginCall) {
        val token = call.getString("token")
        val folder = call.getString("folder")
        val msgNum = call.getInt("msgNum") ?: -1
        val uid = call.getString("uid")
        val index = call.getInt("index") ?: -1
        val requestedName = call.getString("filename")

        runAsync(call) {
            val att = gateway.getAttachment(
                token = token,
                msgNum = msgNum,
                expectedUid = uid,
                attIndex = index,
                folder = folder
            )
            val safeName = MailValidation.sanitizeDownloadFilename(
                requestedName?.takeIf { it.isNotBlank() } ?: att.filename
            )
            val mime = att.contentType.ifBlank { "application/octet-stream" }
            val location = saveBytesToDownloads(safeName, mime, att.content)
            JSONObject().apply {
                put("ok", true)
                put("filename", safeName)
                put("location", location)
            }
        }
    }

    @PluginMethod
    fun imapSetFlags(call: PluginCall) {
        val token = call.getString("token")
        val folder = call.getString("folder") ?: "INBOX"
        val uidsArr = call.getArray("uids")
        val uids = ArrayList<String>().apply {
            if (uidsArr != null) {
                for (i in 0 until uidsArr.length()) {
                    val v = uidsArr.optString(i, "")
                    if (v.isNotEmpty()) add(v)
                }
            }
        }
        val seen = if (call.data.has("seen") && !call.data.isNull("seen")) call.getBoolean("seen") else null
        val flagged = if (call.data.has("flagged") && !call.data.isNull("flagged")) call.getBoolean("flagged") else null
        runAsync(call) {
            gateway.imapSetFlags(token = token, folder = folder, uids = uids, seen = seen, flagged = flagged)
        }
    }

    @PluginMethod
    fun imapMoveMessages(call: PluginCall) {
        val token = call.getString("token")
        val sourceFolder = call.getString("sourceFolder") ?: "INBOX"
        val targetFolder = call.getString("targetFolder") ?: ""
        val uidsArr = call.getArray("uids")
        val uids = ArrayList<String>().apply {
            if (uidsArr != null) {
                for (i in 0 until uidsArr.length()) {
                    val v = uidsArr.optString(i, "")
                    if (v.isNotEmpty()) add(v)
                }
            }
        }
        runAsync(call) {
            gateway.imapMoveMessages(
                token = token,
                sourceFolder = sourceFolder,
                targetFolder = targetFolder,
                uids = uids
            )
        }
    }

    @PluginMethod
    fun imapDeleteMessages(call: PluginCall) {
        val token = call.getString("token")
        val folder = call.getString("folder") ?: "INBOX"
        val uidsArr = call.getArray("uids")
        val uids = ArrayList<String>().apply {
            if (uidsArr != null) {
                for (i in 0 until uidsArr.length()) {
                    val v = uidsArr.optString(i, "")
                    if (v.isNotEmpty()) add(v)
                }
            }
        }
        runAsync(call) {
            gateway.imapDeleteMessages(token = token, folder = folder, uids = uids)
        }
    }

    @PluginMethod
    fun sendMail(call: PluginCall) {
        val token = call.getString("token")
        val data = JSONObject(call.data.toString())
        runAsync(call) {
            gateway.sendMail(token = token, rawJson = data)
        }
    }

    @PluginMethod
    fun getPushConfig(call: PluginCall) {
        runAsync(call) {
            val cfg = pushPrefs.load()
            val hasPerm = MailPushScheduler.hasNotificationPermission(context.applicationContext)
            cfg.toJson(hasPermission = hasPerm, hasSavedCredentials = sessionStore.hasSaved())
        }
    }

    @PluginMethod
    fun setPushConfig(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: false
        if (enabled && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            getPermissionState("notifications") != PermissionState.GRANTED
        ) {
            requestPermissionForAlias("notifications", call, "onNotificationPermissionResult")
            return
        }
        applyPushConfig(call)
    }

    @PermissionCallback
    private fun onNotificationPermissionResult(call: PluginCall) {
        if (getPermissionState("notifications") != PermissionState.GRANTED) {
            val cfg = pushPrefs.load()
            val res = cfg.toJson(hasPermission = false, hasSavedCredentials = sessionStore.hasSaved())
            res.put("permissionDenied", true)
            call.resolve(JSObject(res.toString()))
            return
        }
        applyPushConfig(call)
    }

    private fun applyPushConfig(call: PluginCall) {
        val token = call.getString("token")
        val enabled = call.getBoolean("enabled") ?: false
        val intervalMinutes = call.getInt("intervalMinutes") ?: 15
        val quietHoursEnabled = call.getBoolean("quietHoursEnabled") ?: false
        val quietStartHour = call.getInt("quietStartHour") ?: 22
        val quietEndHour = call.getInt("quietEndHour") ?: 8
        val locale = call.getString("locale")

        runAsync(call) {
            // Ensure background worker has encrypted credentials when user opts into notifications
            if (enabled && !sessionStore.hasSaved()) {
                val activeCreds = gateway.getCredentialsForToken(token)
                if (activeCreds != null) {
                    sessionStore.save(activeCreds)
                }
            }

            val savedCfg = pushPrefs.saveSettings(
                enabled = enabled,
                intervalMinutes = intervalMinutes,
                quietHoursEnabled = quietHoursEnabled,
                quietStartHour = quietStartHour,
                quietEndHour = quietEndHour,
                locale = locale
            )
            MailPushScheduler.syncSchedule(context.applicationContext, savedCfg)

            // Initialize UIDL baseline immediately on first opt-in so old emails don't trigger alerts
            if (enabled) {
                val creds = gateway.getCredentialsForToken(token) ?: sessionStore.load()
                if (creds != null) {
                    val accountKey = creds.email.ifBlank { creds.username }
                    if (!pushPrefs.isBaselineInitialized(accountKey)) {
                        try {
                            MailPushScheduler.executeCheck(
                                context = context.applicationContext,
                                credsOverride = creds,
                                isManual = true
                            )
                        } catch (_: Throwable) {
                            // Baseline will retry on first periodic slot
                        }
                    }
                }
            }

            val latestCfg = pushPrefs.load()
            latestCfg.toJson(
                hasPermission = MailPushScheduler.hasNotificationPermission(context.applicationContext),
                hasSavedCredentials = sessionStore.hasSaved()
            )
        }
    }

    @PluginMethod
    fun checkPushNow(call: PluginCall) {
        val token = call.getString("token")
        val locale = call.getString("locale")
        if (!locale.isNullOrBlank()) {
            pushPrefs.updateLocale(locale)
        }
        runAsync(call) {
            val activeCreds = gateway.getCredentialsForToken(token)
            MailPushScheduler.executeCheck(
                context = context.applicationContext,
                credsOverride = activeCreds,
                isManual = true
            )
        }
    }

    @PluginMethod
    fun openBatteryOptimizationSettings(call: PluginCall) {
        activity?.runOnUiThread {
            try {
                val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                activity?.startActivity(intent)
            } catch (_: Throwable) {
                try {
                    val fallback = Intent(Settings.ACTION_SETTINGS)
                    activity?.startActivity(fallback)
                } catch (_: Throwable) {
                }
            }
        }
        call.resolve()
    }

    @PluginMethod
    fun setSystemBarStyle(call: PluginCall) {
        val isDark = call.getBoolean("isDark") ?: false
        (activity as? MainActivity)?.applySystemBarStyle(isDark)
        call.resolve()
    }

    @PluginMethod
    fun consumePendingShortcut(call: PluginCall) {
        val action = (activity as? MainActivity)?.consumePendingShortcut()
        val res = JSObject()
        if (action != null) {
            res.put("action", action)
        } else {
            res.put("action", JSONObject.NULL)
        }
        call.resolve(res)
    }

    @PluginMethod
    fun canPinHomeShortcuts(call: PluginCall) {
        val supported = try {
            ShortcutManagerCompat.isRequestPinShortcutSupported(context.applicationContext)
        } catch (_: Throwable) {
            false
        }
        call.resolve(JSObject().put("supported", supported))
    }

    @PluginMethod
    fun pinHomeShortcut(call: PluginCall) {
        val action = (call.getString("action") ?: "compose").trim().lowercase()
        val labelOverride = call.getString("label")?.trim()
        val appCtx = context.applicationContext

        val (shortcutId, defaultLabel, iconRes) = when (action) {
            "inbox" -> Triple("pin_inbox", appCtx.getString(R.string.shortcut_inbox_short), R.drawable.ic_shortcut_inbox)
            "starred" -> Triple("pin_starred", appCtx.getString(R.string.shortcut_starred_short), R.drawable.ic_shortcut_starred)
            "search" -> Triple("pin_search", appCtx.getString(R.string.shortcut_search_short), R.drawable.ic_shortcut_search)
            else -> Triple("pin_compose", appCtx.getString(R.string.shortcut_compose_short), R.drawable.ic_shortcut_compose)
        }
        val shortLabel = labelOverride?.takeIf { it.isNotBlank() } ?: defaultLabel
        val resolvedAction = if (action in setOf("inbox", "starred", "search")) action else "compose"

        activity?.runOnUiThread {
            try {
                if (!ShortcutManagerCompat.isRequestPinShortcutSupported(appCtx)) {
                    call.resolve(JSObject().put("ok", false).put("supported", false))
                    return@runOnUiThread
                }
                val launchIntent = Intent(appCtx, MainActivity::class.java).apply {
                    this.action = Intent.ACTION_VIEW
                    data = Uri.parse("legacymailbox://shortcut/$resolvedAction")
                    putExtra(MainActivity.EXTRA_SHORTCUT_ACTION, resolvedAction)
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                val info = ShortcutInfoCompat.Builder(appCtx, shortcutId)
                    .setShortLabel(shortLabel)
                    .setLongLabel("OTO MAIL · $shortLabel")
                    .setIcon(IconCompat.createWithResource(appCtx, iconRes))
                    .setIntent(launchIntent)
                    .build()
                val requested = ShortcutManagerCompat.requestPinShortcut(appCtx, info, null)
                call.resolve(JSObject().put("ok", requested).put("supported", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "無法建立桌面捷徑")
            }
        } ?: call.resolve(JSObject().put("ok", false).put("supported", false))
    }

    @PluginMethod
    fun getAppInfo(call: PluginCall) {
        try {
            val ctx = context.applicationContext
            val pkgInfo = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
            val vCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                pkgInfo.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                pkgInfo.versionCode.toLong()
            }
            call.resolve(
                JSObject().apply {
                    put("versionName", pkgInfo.versionName ?: "")
                    put("versionCode", vCode)
                    put("packageName", ctx.packageName)
                }
            )
        } catch (err: Throwable) {
            call.resolve(JSObject().put("versionName", "").put("versionCode", 0).put("packageName", ""))
        }
    }

    @PluginMethod
    fun minimizeApp(call: PluginCall) {
        activity?.runOnUiThread {
            activity?.moveTaskToBack(true)
        }
        call.resolve()
    }

    @PluginMethod
    fun openExternalUrl(call: PluginCall) {
        val raw = call.getString("url")?.trim().orEmpty()
        if (raw.isBlank()) {
            call.reject("Missing URL")
            return
        }
        val uri = try {
            Uri.parse(raw)
        } catch (_: Throwable) {
            call.reject("Invalid URL")
            return
        }
        val scheme = uri.scheme?.lowercase().orEmpty()
        if (scheme != "http" && scheme != "https" && scheme != "mailto" && scheme != "tel") {
            call.reject("Unsupported URL scheme: $scheme")
            return
        }
        activity?.runOnUiThread {
            try {
                val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
                call.resolve(JSObject().put("ok", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "Unable to open external link")
            }
        } ?: call.reject("Activity unavailable")
    }

    private fun saveBytesToDownloads(filename: String, mimeType: String, bytes: ByteArray): String {
        val ctx = context.applicationContext
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = ctx.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, filename)
                put(MediaStore.Downloads.MIME_TYPE, mimeType)
                put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Legacy-MailBox")
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("無法建立下載檔案")
            try {
                resolver.openOutputStream(uri)?.use { out ->
                    out.write(bytes)
                    out.flush()
                } ?: throw IllegalStateException("無法寫入下載檔案")

                val done = ContentValues().apply {
                    put(MediaStore.Downloads.IS_PENDING, 0)
                }
                resolver.update(uri, done, null, null)
            } catch (err: Throwable) {
                try {
                    resolver.delete(uri, null, null)
                } catch (_: Exception) {
                }
                throw err
            }
            return "Download/Legacy-MailBox/$filename"
        }

        val dir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: ctx.filesDir
        val outDir = File(dir, "Legacy-MailBox").apply { mkdirs() }
        val target = resolveUniqueFile(outDir, filename)
        target.writeBytes(bytes)
        return target.absolutePath
    }

    private fun resolveUniqueFile(dir: File, filename: String): File {
        var candidate = File(dir, filename)
        if (!candidate.exists()) return candidate
        val dot = filename.lastIndexOf('.')
        val base = if (dot > 0) filename.substring(0, dot) else filename
        val ext = if (dot > 0) filename.substring(dot) else ""
        var counter = 1
        while (candidate.exists() && counter < 999) {
            candidate = File(dir, "$base ($counter)$ext")
            counter++
        }
        return candidate
    }
}
