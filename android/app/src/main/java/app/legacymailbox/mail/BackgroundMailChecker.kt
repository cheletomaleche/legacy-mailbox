package app.legacymailbox.mail

/**
 * Pure-JVM lightweight POP3 UIDL incremental diff checker for optional background notifications.
 * Uses only STAT + UIDL (plus TOP 10 solely for genuinely new messages), never RETR or DELE.
 */
object BackgroundMailChecker {

    data class NewMailAlert(
        val uid: String,
        val msgNum: Int,
        val from: String,
        val subject: String
    )

    data class PushCheckOutcome(
        val baselineInitialized: Boolean,
        val totalCount: Int,
        val allUids: List<String>,
        val newMessages: List<NewMailAlert>,
        val totalNewCount: Int
    )

    fun isWithinQuietHours(currentHour: Int, startHour: Int, endHour: Int): Boolean {
        val h = ((currentHour % 24) + 24) % 24
        val s = ((startHour % 24) + 24) % 24
        val e = ((endHour % 24) + 24) % 24
        if (s == e) return false
        return if (s < e) {
            h in s until e
        } else {
            // Wraps past midnight (e.g. 22:00 -> 08:00)
            h >= s || h < e
        }
    }

    fun checkNewMessages(
        creds: MailLoginPayload,
        knownUids: Set<String>,
        baselineAlreadyInitialized: Boolean,
        maxHeaders: Int = 5
    ): PushCheckOutcome {
        if (creds.incomingProtocol == IncomingProtocol.IMAP) {
            return checkImapNewMessages(creds, knownUids, baselineAlreadyInitialized, maxHeaders)
        }
        return checkPop3NewMessages(creds, knownUids, baselineAlreadyInitialized, maxHeaders)
    }

    private fun checkImapNewMessages(
        creds: MailLoginPayload,
        knownUids: Set<String>,
        baselineAlreadyInitialized: Boolean,
        maxHeaders: Int
    ): PushCheckOutcome {
        val client = ImapClient(
            host = creds.pop3Host,
            port = creds.pop3Port,
            security = creds.pop3Security,
            trustSelfSigned = creds.trustSelfSigned,
            allowLegacyTls = creds.allowLegacyTls,
            connectTimeoutMs = 15_000,
            commandTimeoutMs = 20_000
        )

        return client.use { imap ->
            imap.connect()
            imap.login(creds.username, creds.password, creds.pop3UseSpa)
            val sel = imap.selectFolder("INBOX", readOnly = true)
            if (sel.exists <= 0) {
                imap.logout()
                return@use PushCheckOutcome(
                    baselineInitialized = !baselineAlreadyInitialized,
                    totalCount = 0,
                    allUids = emptyList(),
                    newMessages = emptyList(),
                    totalNewCount = 0
                )
            }

            val allLongUids = imap.uidSearchAll()
            val allUids = allLongUids.map { it.toString() }

            if (!baselineAlreadyInitialized) {
                imap.logout()
                return@use PushCheckOutcome(
                    baselineInitialized = true,
                    totalCount = allLongUids.size,
                    allUids = allUids,
                    newMessages = emptyList(),
                    totalNewCount = 0
                )
            }

            val unseenLongUids = allLongUids
                .filter { it.toString() !in knownUids }
                .sortedDescending()

            if (unseenLongUids.isEmpty()) {
                imap.logout()
                return@use PushCheckOutcome(
                    baselineInitialized = false,
                    totalCount = allLongUids.size,
                    allUids = allUids,
                    newMessages = emptyList(),
                    totalNewCount = 0
                )
            }

            val topUids = unseenLongUids.take(maxHeaders.coerceAtLeast(1))
            val headersByUid = try {
                imap.uidFetchHeaders(topUids)
            } catch (_: Throwable) {
                emptyMap()
            }

            val alerts = mutableListOf<NewMailAlert>()
            for (uidLong in topUids) {
                val rawHeader = headersByUid[uidLong]
                if (rawHeader != null && rawHeader.isNotEmpty()) {
                    val parsed = MimeMailParser.parseSummaryOnly(rawHeader)
                    val senderLabel = parsed.from.name.ifBlank { parsed.from.address }
                    alerts.add(
                        NewMailAlert(
                            uid = uidLong.toString(),
                            msgNum = uidLong.toInt().coerceAtLeast(1),
                            from = senderLabel,
                            subject = parsed.subject
                        )
                    )
                } else {
                    alerts.add(
                        NewMailAlert(
                            uid = uidLong.toString(),
                            msgNum = uidLong.toInt().coerceAtLeast(1),
                            from = creds.pop3Host,
                            subject = "New Email #$uidLong"
                        )
                    )
                }
            }

            imap.logout()
            PushCheckOutcome(
                baselineInitialized = false,
                totalCount = allLongUids.size,
                allUids = allUids,
                newMessages = alerts,
                totalNewCount = unseenLongUids.size
            )
        }
    }

    private fun checkPop3NewMessages(
        creds: MailLoginPayload,
        knownUids: Set<String>,
        baselineAlreadyInitialized: Boolean,
        maxHeaders: Int
    ): PushCheckOutcome {
        val client = Pop3Client(
            host = creds.pop3Host,
            port = creds.pop3Port,
            security = creds.pop3Security,
            trustSelfSigned = creds.trustSelfSigned,
            allowLegacyTls = creds.allowLegacyTls,
            connectTimeoutMs = 15_000,
            commandTimeoutMs = 20_000
        )

        return client.use { pop ->
            pop.connect()
            pop.login(creds.username, creds.password, creds.pop3UseSpa)
            val (count, _) = pop.stat()
            if (count <= 0) {
                pop.quit()
                return@use PushCheckOutcome(
                    baselineInitialized = !baselineAlreadyInitialized,
                    totalCount = 0,
                    allUids = emptyList(),
                    newMessages = emptyList(),
                    totalNewCount = 0
                )
            }

            val uidlMap = pop.uidl()
            val orderedPairs: List<Pair<Int, String>> = if (uidlMap.isNotEmpty()) {
                uidlMap.entries.sortedBy { it.key }.map { it.key to it.value }
            } else {
                val sizeMap = pop.list()
                sizeMap.entries.sortedBy { it.key }.map { (num, size) -> num to "msg-$num-$size" }
            }

            val allUids = orderedPairs.map { it.second }

            // First activation only establishes a baseline snapshot so old emails never spam alerts
            if (!baselineAlreadyInitialized) {
                pop.quit()
                return@use PushCheckOutcome(
                    baselineInitialized = true,
                    totalCount = count,
                    allUids = allUids,
                    newMessages = emptyList(),
                    totalNewCount = 0
                )
            }

            val unseen = orderedPairs
                .filter { (_, uid) -> uid !in knownUids }
                .sortedByDescending { it.first }

            if (unseen.isEmpty()) {
                pop.quit()
                return@use PushCheckOutcome(
                    baselineInitialized = false,
                    totalCount = count,
                    allUids = allUids,
                    newMessages = emptyList(),
                    totalNewCount = 0
                )
            }

            val alerts = mutableListOf<NewMailAlert>()
            for ((msgNum, uid) in unseen.take(maxHeaders.coerceAtLeast(1))) {
                val rawHeaderBytes = try {
                    pop.top(msgNum, 10)
                } catch (_: Exception) {
                    ByteArray(0)
                }
                if (rawHeaderBytes.isNotEmpty()) {
                    val parsed = MimeMailParser.parse(rawHeaderBytes)
                    val senderLabel = parsed.from.name.ifBlank { parsed.from.address }
                    alerts.add(
                        NewMailAlert(
                            uid = uid,
                            msgNum = msgNum,
                            from = senderLabel,
                            subject = parsed.subject
                        )
                    )
                } else {
                    alerts.add(
                        NewMailAlert(
                            uid = uid,
                            msgNum = msgNum,
                            from = creds.pop3Host,
                            subject = "New Email #$msgNum"
                        )
                    )
                }
            }

            pop.quit()
            PushCheckOutcome(
                baselineInitialized = false,
                totalCount = count,
                allUids = allUids,
                newMessages = alerts,
                totalNewCount = unseen.size
            )
        }
    }
}
