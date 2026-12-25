package app.legacymailbox.mail

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import org.json.JSONObject
import java.util.Calendar
import java.util.concurrent.TimeUnit

object MailPushScheduler {
    const val UNIQUE_WORK_NAME = "legacy_mailbox_periodic_sync"
    const val CHANNEL_ID = "legacy_mailbox_new_messages"
    const val NOTIFICATION_ID = 4101
    const val EXTRA_OPEN_INBOX = "oto_open_inbox"

    fun hasNotificationPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun syncSchedule(context: Context, config: MailPushPrefs.PushConfig) {
        val wm = WorkManager.getInstance(context.applicationContext)
        if (!config.enabled) {
            wm.cancelUniqueWork(UNIQUE_WORK_NAME)
            return
        }

        ensureNotificationChannel(context.applicationContext, config.locale)

        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val interval = MailPushPrefs.normalizeInterval(config.intervalMinutes).toLong()
        val request = PeriodicWorkRequestBuilder<MailSyncWorker>(interval, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()

        wm.enqueueUniquePeriodicWork(
            UNIQUE_WORK_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            request
        )
    }

    fun cancel(context: Context) {
        WorkManager.getInstance(context.applicationContext).cancelUniqueWork(UNIQUE_WORK_NAME)
    }

    fun ensureNotificationChannel(context: Context, locale: String) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

        val (name, desc) = when (locale) {
            "en" -> "New Email Alerts" to "Optional periodic background checks for new POP3 emails"
            "es" -> "Avisos de correo nuevo" to "Revisión periódica opcional de correos nuevos POP3"
            else -> "新郵件通知" to "選配背景定時檢查 POP3 新信推播通知"
        }

        val channel = NotificationChannel(CHANNEL_ID, name, NotificationManager.IMPORTANCE_HIGH).apply {
            description = desc
            enableVibration(true)
        }
        nm.createNotificationChannel(channel)
    }

    fun executeCheck(
        context: Context,
        credsOverride: MailLoginPayload? = null,
        isManual: Boolean = false
    ): JSONObject {
        val appCtx = context.applicationContext
        val pushPrefs = MailPushPrefs(appCtx)
        val cfg = pushPrefs.load()

        if (!isManual) {
            if (!cfg.enabled) {
                return JSONObject().put("skipped", true).put("reason", "disabled")
            }
            if (cfg.quietHoursEnabled) {
                val nowHour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
                if (BackgroundMailChecker.isWithinQuietHours(nowHour, cfg.quietStartHour, cfg.quietEndHour)) {
                    return JSONObject().put("skipped", true).put("reason", "quiet_hours")
                }
            }
        }

        val creds = credsOverride ?: SecureSessionStore(appCtx).load()
        if (creds == null) {
            return JSONObject().put("skipped", true).put("reason", "no_credentials")
        }

        val accountKey = creds.email.ifBlank { creds.username }
        val knownUids = pushPrefs.loadKnownUids(accountKey)
        val baselineDone = pushPrefs.isBaselineInitialized(accountKey)

        return try {
            val outcome = BackgroundMailChecker.checkNewMessages(
                creds = creds,
                knownUids = knownUids,
                baselineAlreadyInitialized = baselineDone,
                maxHeaders = 5
            )
            val nowMs = System.currentTimeMillis()
            pushPrefs.saveKnownUids(accountKey, outcome.allUids)
            pushPrefs.recordCheckSuccess(nowMs)

            if (!outcome.baselineInitialized && outcome.newMessages.isNotEmpty()) {
                postNewMailNotification(appCtx, outcome, cfg.locale)
            }

            JSONObject().apply {
                put("ok", true)
                put("baselineInitialized", outcome.baselineInitialized)
                put("newCount", outcome.totalNewCount)
                put("totalCount", outcome.totalCount)
                put("checkedAt", nowMs)
            }
        } catch (err: Throwable) {
            val (msg, _) = MailValidation.formatFriendlyNetworkError(err, "POP3", creds.pop3Port)
            pushPrefs.recordCheckError(msg)
            throw IllegalStateException(msg, err)
        }
    }

    fun postNewMailNotification(
        context: Context,
        outcome: BackgroundMailChecker.PushCheckOutcome,
        locale: String
    ) {
        if (!hasNotificationPermission(context)) return
        ensureNotificationChannel(context, locale)

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_OPEN_INBOX, true)
        }
        val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val pendingIntent = PendingIntent.getActivity(context, 0, openIntent, piFlags)

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_EMAIL)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        if (outcome.totalNewCount == 1 && outcome.newMessages.size == 1) {
            val item = outcome.newMessages[0]
            builder
                .setContentTitle(item.from.ifBlank { "Legacy MailBox" })
                .setContentText(item.subject)
                .setStyle(NotificationCompat.BigTextStyle().bigText(item.subject))
        } else {
            val title = when (locale) {
                "en" -> "${outcome.totalNewCount} new emails"
                "es" -> "${outcome.totalNewCount} correos nuevos"
                else -> "收到 ${outcome.totalNewCount} 封新郵件"
            }
            val inboxStyle = NotificationCompat.InboxStyle().setBigContentTitle(title)
            for (item in outcome.newMessages) {
                inboxStyle.addLine("${item.from} · ${item.subject}")
            }
            val summary = when (locale) {
                "en" -> "Tap to open Legacy MailBox"
                "es" -> "Toca para abrir Legacy MailBox"
                else -> "點擊開啟 Legacy MailBox 閱讀"
            }
            inboxStyle.setSummaryText(summary)
            builder
                .setContentTitle(title)
                .setContentText(outcome.newMessages.firstOrNull()?.let { "${it.from}: ${it.subject}" } ?: summary)
                .setStyle(inboxStyle)
                .setNumber(outcome.totalNewCount)
        }

        try {
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, builder.build())
        } catch (_: SecurityException) {
            // Ignored if permission was revoked concurrently
        }
    }
}
