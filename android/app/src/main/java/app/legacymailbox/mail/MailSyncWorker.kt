package app.legacymailbox.mail

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters

/**
 * Periodic WorkManager worker performing lightweight POP3 UIDL checks when the user opts in.
 */
class MailSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

    override fun doWork(): Result {
        return try {
            CertificateTrustStore.init(applicationContext)
            MailPushScheduler.executeCheck(applicationContext, isManual = false)
            Result.success()
        } catch (_: Throwable) {
            // Do not hammer the mail server on transient outages; wait for next periodic slot
            Result.success()
        }
    }
}
