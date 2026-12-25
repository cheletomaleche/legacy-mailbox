package app.legacymailbox.mail

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * Persistence interface for encrypted raw RFC 5322 email caching (pure-JVM testable).
 */
interface RawMailDiskCache {
    fun contains(accountKey: String, uid: String): Boolean
    fun get(accountKey: String, uid: String): ByteArray?
    fun put(accountKey: String, uid: String, rawBytes: ByteArray)
    fun clearAccount(accountKey: String)
    fun clearAll()
}

/**
 * Pure-JVM stateful mail gateway orchestrator matching server/mailGateway.ts + server.ts routes.
 * Supports optional encrypted on-disk caching, short-lived warm POP3 session reuse (eliminating
 * repeated Exchange mailbox index rebuilds), and priority-yielding background prefetch.
 */
class LegacyMailGateway(
    private val diskCache: RawMailDiskCache? = null,
    private val keepWarmConnection: Boolean = false
) {

    class NativeMailSession(
        val token: String,
        @Volatile var credentials: MailLoginPayload
    ) {
        private val cacheLock = Any()
        val popLock = Any()
        val userDetailPending = AtomicInteger(0)

        @Volatile
        var closed: Boolean = false

        var warmClient: Pop3Client? = null
        var warmImapClient: ImapClient? = null
        var warmImapFolder: String? = null
        var warmImapUids: List<Long> = emptyList()
        var cachedImapFolders: List<ImapFolderInfo> = emptyList()
        var warmCreatedAtMs: Long = 0L
        var warmLastUsedAtMs: Long = 0L
        var warmUidlMap: Map<Int, String> = emptyMap()
        var warmUidToNum: Map<String, Int> = emptyMap()
        var warmSizeMap: MutableMap<Int, Long> = HashMap()
        var warmIdleTask: ScheduledFuture<*>? = null

        private val summaryCache = object : LinkedHashMap<String, MailSummary>(64, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, MailSummary>?): Boolean {
                return size > MAX_CACHED_SUMMARIES
            }
        }

        private val rawBytesCache = object : LinkedHashMap<String, RawCachedMail>(32, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, RawCachedMail>?): Boolean {
                return size > MAX_CACHED_RAW_MESSAGES
            }
        }

        private val detailCache = object : LinkedHashMap<String, CachedMessageEntry>(32, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, CachedMessageEntry>?): Boolean {
                return size > MAX_CACHED_DETAILS
            }
        }

        data class RawCachedMail(val rawBytes: ByteArray, val size: Long, val msgNum: Int)

        val accountKey: String
            get() = credentials.email.ifBlank { credentials.username }

        fun cacheKey(folder: String?, uid: String): String {
            return if (credentials.incomingProtocol == IncomingProtocol.IMAP) {
                "imap:${folder?.ifBlank { "INBOX" } ?: "INBOX"}:$uid"
            } else {
                uid
            }
        }

        fun getSummary(key: String): MailSummary? = synchronized(cacheLock) { summaryCache[key] }

        fun putSummary(key: String, summary: MailSummary) = synchronized(cacheLock) {
            summaryCache[key] = summary
        }

        fun getRawBytes(key: String): RawCachedMail? = synchronized(cacheLock) { rawBytesCache[key] }

        fun putRawBytes(key: String, entry: RawCachedMail) = synchronized(cacheLock) {
            rawBytesCache[key] = entry
        }

        fun removeRawBytes(key: String) = synchronized(cacheLock) {
            rawBytesCache.remove(key)
        }

        fun getDetail(key: String): CachedMessageEntry? = synchronized(cacheLock) { detailCache[key] }

        fun putDetail(key: String, entry: CachedMessageEntry) = synchronized(cacheLock) {
            detailCache[key] = entry
        }

        fun clearCache() = synchronized(cacheLock) {
            summaryCache.clear()
            rawBytesCache.clear()
            detailCache.clear()
        }

        fun closeWarmClientLocked() {
            warmIdleTask?.cancel(false)
            warmIdleTask = null
            val client = warmClient
            warmClient = null
            val imap = warmImapClient
            warmImapClient = null
            warmImapFolder = null
            warmImapUids = emptyList()
            warmCreatedAtMs = 0L
            warmLastUsedAtMs = 0L
            warmUidlMap = emptyMap()
            warmUidToNum = emptyMap()
            warmSizeMap = HashMap()
            if (client != null) {
                try {
                    client.quit()
                } catch (_: Throwable) {
                    try {
                        client.close()
                    } catch (_: Throwable) {
                    }
                }
            }
            if (imap != null) {
                try {
                    imap.logout()
                } catch (_: Throwable) {
                    try {
                        imap.close()
                    } catch (_: Throwable) {
                    }
                }
            }
        }

        fun closeWarmClient() {
            synchronized(popLock) {
                closeWarmClientLocked()
            }
        }
    }

    private val sessions = ConcurrentHashMap<String, NativeMailSession>()
    private val random = SecureRandom()
    private val idleCloser = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "legacymailbox-pop3-idle").apply { isDaemon = true }
    }

    private fun scheduleWarmIdleCloseLocked(session: NativeMailSession) {
        session.warmIdleTask?.cancel(false)
        session.warmLastUsedAtMs = System.currentTimeMillis()
        session.warmIdleTask = idleCloser.schedule({
            synchronized(session.popLock) {
                val pop = session.warmClient
                val imap = session.warmImapClient
                if (pop == null && imap == null) return@schedule
                val connected = (pop?.isConnected() == true) || (imap?.isConnected() == true)
                val idleMs = System.currentTimeMillis() - session.warmLastUsedAtMs
                val ageMs = System.currentTimeMillis() - session.warmCreatedAtMs
                if (!connected || idleMs >= WARM_IDLE_TTL_MS || ageMs >= WARM_MAX_AGE_MS) {
                    session.closeWarmClientLocked()
                } else {
                    scheduleWarmIdleCloseLocked(session)
                }
            }
        }, WARM_IDLE_TTL_MS, TimeUnit.MILLISECONDS)
    }

    private fun adoptWarmClientLocked(
        session: NativeMailSession,
        client: Pop3Client,
        uidlMap: Map<Int, String>,
        sizeMap: Map<Int, Long>
    ) {
        if (!keepWarmConnection || session.closed) {
            client.quit()
            return
        }
        val reverse = HashMap<String, Int>(uidlMap.size)
        for ((num, uid) in uidlMap) {
            reverse[uid] = num
        }
        session.warmClient = client
        session.warmCreatedAtMs = System.currentTimeMillis()
        session.warmUidlMap = uidlMap
        session.warmUidToNum = reverse
        session.warmSizeMap = HashMap(sizeMap)
        scheduleWarmIdleCloseLocked(session)
    }

    private fun adoptWarmImapClientLocked(
        session: NativeMailSession,
        client: ImapClient,
        folder: String,
        allUids: List<Long>
    ) {
        if (!keepWarmConnection || session.closed) {
            client.logout()
            return
        }
        if (session.warmImapClient !== client) {
            session.closeWarmClientLocked()
            session.warmImapClient = client
            session.warmCreatedAtMs = System.currentTimeMillis()
        }
        session.warmImapFolder = folder
        session.warmImapUids = allUids
        scheduleWarmIdleCloseLocked(session)
    }

    fun closeAllWarmConnections() {
        for (session in sessions.values) {
            session.closeWarmClient()
        }
    }

    private fun generateToken(): String {
        val bytes = ByteArray(32)
        random.nextBytes(bytes)
        val sb = StringBuilder(64)
        for (b in bytes) {
            sb.append(String.format("%02x", b.toInt() and 0xFF))
        }
        return sb.toString()
    }

    private fun requireSession(token: String?): NativeMailSession {
        if (token.isNullOrBlank()) {
            throw IllegalStateException("工作階段已失效，請重新登入。")
        }
        return sessions[token] ?: throw IllegalStateException("工作階段已失效，請重新登入。")
    }

    fun registerRestoredCredentials(creds: MailLoginPayload): Pair<String, MailLoginPayload> {
        val token = generateToken()
        sessions[token] = NativeMailSession(token, creds)
        return token to creds
    }

    fun getCredentialsForToken(token: String?): MailLoginPayload? {
        if (token.isNullOrBlank()) return null
        return sessions[token]?.credentials
    }

    fun testConnections(rawJson: JSONObject): JSONObject {
        val creds = MailValidation.validateLoginPayload(rawJson)

        val incomingResult = if (creds.incomingProtocol == IncomingProtocol.IMAP) {
            try {
                val client = ImapClient(
                    host = creds.pop3Host,
                    port = creds.pop3Port,
                    security = creds.pop3Security,
                    trustSelfSigned = creds.trustSelfSigned,
                    allowLegacyTls = creds.allowLegacyTls
                )
                client.use {
                    it.connect()
                    it.login(creds.username, creds.password, creds.pop3UseSpa)
                    val sel = it.selectFolder("INBOX", readOnly = true)
                    it.logout()
                    ProtocolCheckResult(
                        ok = true,
                        message = "IMAP 連線成功（${if (creds.pop3UseSpa) "SPA/NTLM" else "標準驗證"}${if (creds.imapReadOnly) " · 唯讀保護" else ""}），收件匣共有 ${sel.exists} 封郵件",
                        messageCount = sel.exists
                    )
                }
            } catch (err: Throwable) {
                val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "IMAP", creds.pop3Port)
                ProtocolCheckResult(ok = false, message = msg, hint = hint)
            }
        } else {
            try {
                val client = Pop3Client(
                    host = creds.pop3Host,
                    port = creds.pop3Port,
                    security = creds.pop3Security,
                    trustSelfSigned = creds.trustSelfSigned,
                    allowLegacyTls = creds.allowLegacyTls
                )
                client.use {
                    it.connect()
                    it.login(creds.username, creds.password, creds.pop3UseSpa)
                    val (count, _) = it.stat()
                    it.quit()
                    ProtocolCheckResult(
                        ok = true,
                        message = "連線成功（${if (creds.pop3UseSpa) "SPA/NTLM" else "標準驗證"}），收件匣共有 $count 封郵件",
                        messageCount = count
                    )
                }
            } catch (err: Throwable) {
                val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "POP3", creds.pop3Port)
                ProtocolCheckResult(ok = false, message = msg, hint = hint)
            }
        }

        val smtpResult = try {
            val client = SmtpClient(
                host = creds.smtpHost,
                port = creds.smtpPort,
                security = creds.smtpSecurity,
                trustSelfSigned = creds.trustSelfSigned,
                allowLegacyTls = creds.allowLegacyTls
            )
            client.use {
                it.verify(creds.username, creds.password, creds.smtpAuth, creds.smtpUseSpa)
            }
            ProtocolCheckResult(
                ok = true,
                message = "SMTP 驗證成功（${creds.smtpHost}:${creds.smtpPort}${if (creds.smtpUseSpa) " · SPA/NTLM" else ""}）"
            )
        } catch (err: Throwable) {
            val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "SMTP", creds.smtpPort)
            ProtocolCheckResult(ok = false, message = msg, hint = hint)
        }

        return ConnectionTestResult(pop3 = incomingResult, smtp = smtpResult).toJson()
    }

    fun verifyPop3Login(creds: MailLoginPayload): Int {
        if (creds.incomingProtocol == IncomingProtocol.IMAP) {
            val client = ImapClient(
                host = creds.pop3Host,
                port = creds.pop3Port,
                security = creds.pop3Security,
                trustSelfSigned = creds.trustSelfSigned,
                allowLegacyTls = creds.allowLegacyTls
            )
            return try {
                client.use {
                    it.connect()
                    it.login(creds.username, creds.password, creds.pop3UseSpa)
                    val sel = it.selectFolder("INBOX", readOnly = true)
                    it.logout()
                    sel.exists
                }
            } catch (err: Throwable) {
                val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "IMAP", creds.pop3Port)
                throw IllegalStateException(if (hint != null) "$msg $hint" else msg, err)
            }
        }
        val client = Pop3Client(
            host = creds.pop3Host,
            port = creds.pop3Port,
            security = creds.pop3Security,
            trustSelfSigned = creds.trustSelfSigned,
            allowLegacyTls = creds.allowLegacyTls
        )
        return try {
            client.use {
                it.connect()
                it.login(creds.username, creds.password, creds.pop3UseSpa)
                val (count, _) = it.stat()
                it.quit()
                count
            }
        } catch (err: Throwable) {
            val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "POP3", creds.pop3Port)
            throw IllegalStateException(if (hint != null) "$msg $hint" else msg, err)
        }
    }

    fun login(rawJson: JSONObject): Pair<JSONObject, MailLoginPayload> {
        val creds = MailValidation.validateLoginPayload(rawJson)
        val messageCount = verifyPop3Login(creds)
        val token = generateToken()
        sessions[token] = NativeMailSession(token, creds)

        val response = JSONObject().apply {
            put("token", token)
            put("config", creds.toPublicConfigJson())
            put("messageCount", messageCount)
        }
        return response to creds
    }

    fun logout(token: String?) {
        if (!token.isNullOrBlank()) {
            val removed = sessions.remove(token)
            if (removed != null) {
                removed.closed = true
                removed.closeWarmClient()
                diskCache?.clearAccount(removed.accountKey)
            }
        }
    }

    fun updateSettings(token: String?, rawJson: JSONObject): Pair<JSONObject, MailLoginPayload> {
        val session = requireSession(token)
        val mergedJson = session.credentials.toPublicConfigJson()
        val keys = rawJson.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            if (k != "token") {
                mergedJson.put(k, rawJson.get(k))
            }
        }

        val merged = MailValidation.validateLoginPayload(
            json = mergedJson,
            fallbackPassword = session.credentials.password
        )
        val messageCount = verifyPop3Login(merged)
        session.closeWarmClient()
        diskCache?.clearAccount(session.accountKey)
        session.credentials = merged
        session.cachedImapFolders = emptyList()
        session.clearCache()

        val response = JSONObject().apply {
            put("config", merged.toPublicConfigJson())
            put("messageCount", messageCount)
        }
        return response to merged
    }

    private fun obtainConnectedImapLocked(
        session: NativeMailSession,
        targetFolder: String?,
        readOnly: Boolean,
        forceNoopCheck: Boolean = false
    ): Pair<ImapClient, ImapClient.MailboxSelection?> {
        val creds = session.credentials
        val warm = session.warmImapClient
        val warmAge = System.currentTimeMillis() - session.warmCreatedAtMs
        if (warm != null && warm.isConnected() && warmAge < WARM_MAX_AGE_MS) {
            try {
                if (targetFolder == null) {
                    if (forceNoopCheck) warm.noop()
                    return warm to null
                }
                val needsReselect = !targetFolder.equals(warm.selectedMailbox, ignoreCase = false) ||
                    (warm.selectedReadOnly && !readOnly)
                val sel = if (needsReselect) {
                    warm.selectFolder(targetFolder, readOnly)
                } else {
                    if (forceNoopCheck) warm.noop()
                    null
                }
                return warm to sel
            } catch (_: Throwable) {
                session.closeWarmClientLocked()
            }
        } else if (warm != null) {
            session.closeWarmClientLocked()
        }

        val fresh = ImapClient(
            host = creds.pop3Host,
            port = creds.pop3Port,
            security = creds.pop3Security,
            trustSelfSigned = creds.trustSelfSigned,
            allowLegacyTls = creds.allowLegacyTls
        )
        try {
            fresh.connect()
            fresh.login(creds.username, creds.password, creds.pop3UseSpa)
            val sel = if (targetFolder != null) fresh.selectFolder(targetFolder, readOnly) else null
            return fresh to sel
        } catch (err: Throwable) {
            try {
                fresh.close()
            } catch (_: Throwable) {
            }
            throw err
        }
    }

    fun fetchFolders(token: String?): JSONObject {
        val session = requireSession(token)
        val creds = session.credentials
        if (creds.incomingProtocol != IncomingProtocol.IMAP) {
            return JSONObject().put("folders", JSONArray())
        }
        val folders = synchronized(session.popLock) {
            var imap: ImapClient? = null
            var adopted = false
            try {
                val (client, _) = obtainConnectedImapLocked(
                    session = session,
                    targetFolder = null,
                    readOnly = creds.imapReadOnly
                )
                imap = client
                val list = client.listFolders(includeStatusCounts = true)
                session.cachedImapFolders = list
                if (keepWarmConnection && !session.closed) {
                    adoptWarmImapClientLocked(session, client, client.selectedMailbox ?: "INBOX", session.warmImapUids)
                    adopted = true
                } else {
                    client.logout()
                    adopted = true
                }
                list
            } catch (err: Throwable) {
                if (!adopted && imap != null && imap !== session.warmImapClient) {
                    try {
                        imap.close()
                    } catch (_: Throwable) {
                    }
                }
                val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "IMAP", creds.pop3Port)
                throw IllegalStateException(if (hint != null) "$msg $hint" else msg, err)
            }
        }

        val arr = JSONArray()
        for (f in folders) {
            arr.put(f.toJson())
        }
        return JSONObject().put("folders", arr)
    }

    fun fetchInbox(
        token: String?,
        limitParam: Int?,
        beforeMsgNum: Int?,
        beforeUid: String?,
        skipUids: Set<String> = emptySet(),
        folder: String? = null
    ): JSONObject {
        val session = requireSession(token)
        val creds = session.credentials
        val limit = (limitParam ?: creds.fetchLimit).coerceIn(5, 50)

        if (creds.incomingProtocol == IncomingProtocol.IMAP) {
            return fetchImapFolder(
                session = session,
                folder = folder?.ifBlank { "INBOX" } ?: "INBOX",
                limit = limit,
                beforeUid = beforeUid,
                skipUids = skipUids
            )
        }

        val accountKey = session.accountKey
        val diskWrites = mutableListOf<Pair<String, ByteArray>>()

        val resultJson = synchronized(session.popLock) {
            // Always open a fresh POP3 session for sync so newly arrived messages appear
            session.closeWarmClientLocked()

            val pop = Pop3Client(
                host = creds.pop3Host,
                port = creds.pop3Port,
                security = creds.pop3Security,
                trustSelfSigned = creds.trustSelfSigned,
                allowLegacyTls = creds.allowLegacyTls
            )
            var adopted = false
            try {
                pop.connect()
                pop.login(creds.username, creds.password, creds.pop3UseSpa)
                val (count, _) = pop.stat()
                if (count == 0) {
                    pop.quit()
                    return@synchronized JSONObject().apply {
                        put("messages", JSONArray())
                        put("unchangedUids", JSONArray())
                        put("totalCount", 0)
                        put("hasMore", false)
                        put("remainingCount", 0)
                        put("fetchedAt", SmtpClient.isoNowUtc())
                    }
                }

                // Fetch UIDL first so we know which messages are already cached or known by client
                val uidlMap = pop.uidl()

                var endNum = count
                val hasBeforeCursor = !beforeUid.isNullOrBlank() || (beforeMsgNum != null && beforeMsgNum > 0)
                if (hasBeforeCursor) {
                    var anchorNum: Int? = null
                    if (!beforeUid.isNullOrBlank() && uidlMap.isNotEmpty()) {
                        for ((num, uid) in uidlMap) {
                            if (uid == beforeUid) {
                                anchorNum = num
                                break
                            }
                        }
                    }
                    if (anchorNum == null && beforeMsgNum != null && beforeMsgNum > 0) {
                        anchorNum = minOf(count + 1, beforeMsgNum)
                    }
                    endNum = if (anchorNum != null) minOf(count, anchorNum - 1) else 0
                }

                if (endNum < 1) {
                    pop.quit()
                    return@synchronized JSONObject().apply {
                        put("messages", JSONArray())
                        put("unchangedUids", JSONArray())
                        put("totalCount", count)
                        put("hasMore", false)
                        put("remainingCount", 0)
                        put("fetchedAt", SmtpClient.isoNowUtc())
                    }
                }

                val startNum = maxOf(1, endNum - limit + 1)

                // Classify target range into cached/skipped vs needs-download
                val missingNums = mutableListOf<Int>()
                for (msgNum in endNum downTo startNum) {
                    val uid = uidlMap[msgNum]
                    if (uid == null) {
                        missingNums.add(msgNum)
                    } else if (session.getSummary(uid) == null && uid !in skipUids) {
                        missingNums.add(msgNum)
                    }
                }

                // Only fetch sizes when we actually need to download at least one new message
                val sizeMap: Map<Int, Long> = when {
                    missingNums.isEmpty() -> emptyMap()
                    missingNums.size <= 5 && uidlMap.isNotEmpty() -> {
                        val m = HashMap<Int, Long>(missingNums.size)
                        for (num in missingNums) {
                            pop.listSingle(num)?.let { m[num] = it }
                        }
                        if (m.size < missingNums.size) pop.list() else m
                    }
                    else -> pop.list()
                }

                val summariesJson = JSONArray()
                val unchangedJson = JSONArray()

                for (msgNum in endNum downTo startNum) {
                    val uidFromServer = uidlMap[msgNum]

                    // 1) Fast hit in native session RAM summary cache (0 network, 0 parse)
                    if (uidFromServer != null) {
                        val cachedSummary = session.getSummary(uidFromServer)
                        if (cachedSummary != null) {
                            val updated = if (cachedSummary.msgNum != msgNum) {
                                cachedSummary.copy(msgNum = msgNum).also { session.putSummary(uidFromServer, it) }
                            } else {
                                cachedSummary
                            }
                            summariesJson.put(updated.toJson())
                            continue
                        }
                        // 2) Client already has this summary persisted locally (0 RETR/TOP!)
                        if (uidFromServer in skipUids) {
                            unchangedJson.put(
                                JSONObject().apply {
                                    put("uid", uidFromServer)
                                    put("msgNum", msgNum)
                                }
                            )
                            continue
                        }
                    }

                    // 3) Download only genuinely new/uncached message
                    val size = sizeMap[msgNum] ?: 0L
                    val uid = uidFromServer ?: "msg-$msgNum-$size"
                    val fetchFullNow = size > 0L && size <= INLINE_RETR_THRESHOLD_BYTES

                    var isPartial = false
                    val rawBytes = if (fetchFullNow) {
                        pop.retr(msgNum, size.toInt().coerceIn(8192, INLINE_RETR_THRESHOLD_BYTES.toInt() + 4096))
                    } else {
                        try {
                            isPartial = true
                            pop.top(msgNum, 30)
                        } catch (_: Exception) {
                            isPartial = false
                            pop.retr(msgNum)
                        }
                    }

                    // Lightweight summary parse (no Jsoup Cleaner / no Base64 CID encoding during inbox sync!)
                    val parsed = MimeMailParser.parseSummaryOnly(rawBytes)
                    val likelyHasAttachments = parsed.attachmentCount > 0 ||
                        (isPartial && (parsed.contentTypeHeader.contains("multipart/mixed") || size > INLINE_RETR_THRESHOLD_BYTES))

                    val summary = MailSummary(
                        uid = uid,
                        msgNum = msgNum,
                        from = parsed.from,
                        to = parsed.to,
                        cc = parsed.cc,
                        subject = parsed.subject,
                        dateIso = parsed.dateIso,
                        snippet = parsed.snippet,
                        size = size,
                        hasAttachments = likelyHasAttachments,
                        attachmentCount = parsed.attachmentCount,
                        isPartial = isPartial,
                        messageId = parsed.messageId
                    )
                    summariesJson.put(summary.toJson())
                    session.putSummary(uid, summary)

                    // Cache raw bytes in RAM + queue encrypted disk persistence for sub-50ms future opens
                    if (!isPartial && rawBytes.size <= INLINE_RETR_THRESHOLD_BYTES) {
                        session.putRawBytes(
                            uid,
                            NativeMailSession.RawCachedMail(
                                rawBytes = rawBytes,
                                size = size,
                                msgNum = msgNum
                            )
                        )
                        if (diskCache != null) {
                            diskWrites.add(uid to rawBytes)
                        }
                    }
                }

                // Hand live authenticated POP3 session to warm pool (eliminates 5-8s Exchange re-login on next tap!)
                adoptWarmClientLocked(session, pop, uidlMap, sizeMap)
                adopted = true

                val remainingCount = maxOf(0, startNum - 1)
                JSONObject().apply {
                    put("messages", summariesJson)
                    put("unchangedUids", unchangedJson)
                    put("totalCount", count)
                    put("hasMore", remainingCount > 0)
                    put("remainingCount", remainingCount)
                    put("fetchedAt", SmtpClient.isoNowUtc())
                }
            } catch (err: Throwable) {
                if (!adopted) {
                    try {
                        pop.close()
                    } catch (_: Throwable) {
                    }
                }
                val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "POP3", creds.pop3Port)
                throw IllegalStateException(if (hint != null) "$msg $hint" else msg, err)
            }
        }

        // Persist newly fetched raw emails to encrypted disk cache outside popLock
        if (diskCache != null && diskWrites.isNotEmpty()) {
            for ((uid, bytes) in diskWrites) {
                diskCache.put(accountKey, uid, bytes)
            }
        }

        return resultJson
    }

    private fun fetchImapFolder(
        session: NativeMailSession,
        folder: String,
        limit: Int,
        beforeUid: String?,
        skipUids: Set<String>
    ): JSONObject {
        val creds = session.credentials
        val accountKey = session.accountKey
        val diskWrites = mutableListOf<Pair<String, ByteArray>>()

        val resultJson = synchronized(session.popLock) {
            var imap: ImapClient? = null
            var adopted = false
            try {
                val (client, _) = obtainConnectedImapLocked(
                    session = session,
                    targetFolder = folder,
                    readOnly = creds.imapReadOnly,
                    forceNoopCheck = true
                )
                imap = client

                val allUids = client.uidSearchAll()
                val totalCount = allUids.size
                if (totalCount == 0) {
                    if (keepWarmConnection && !session.closed) {
                        adoptWarmImapClientLocked(session, client, folder, allUids)
                        adopted = true
                    } else {
                        client.logout()
                        adopted = true
                    }
                    return@synchronized JSONObject().apply {
                        put("messages", JSONArray())
                        put("unchangedUids", JSONArray())
                        put("syncedFlags", JSONArray())
                        put("folder", folder)
                        put("totalCount", 0)
                        put("hasMore", false)
                        put("remainingCount", 0)
                        put("fetchedAt", SmtpClient.isoNowUtc())
                    }
                }

                val beforeCursor = beforeUid?.toLongOrNull()
                val eligibleUids = if (beforeCursor != null && beforeCursor > 0L) {
                    allUids.filter { it < beforeCursor }
                } else {
                    allUids
                }

                if (eligibleUids.isEmpty()) {
                    if (keepWarmConnection && !session.closed) {
                        adoptWarmImapClientLocked(session, client, folder, allUids)
                        adopted = true
                    } else {
                        client.logout()
                        adopted = true
                    }
                    return@synchronized JSONObject().apply {
                        put("messages", JSONArray())
                        put("unchangedUids", JSONArray())
                        put("syncedFlags", JSONArray())
                        put("folder", folder)
                        put("totalCount", totalCount)
                        put("hasMore", false)
                        put("remainingCount", 0)
                        put("fetchedAt", SmtpClient.isoNowUtc())
                    }
                }

                val targetUidsAsc = eligibleUids.takeLast(limit)
                val targetUidsDesc = targetUidsAsc.asReversed()
                val remainingCount = maxOf(0, eligibleUids.size - targetUidsAsc.size)

                val knownUids = mutableListOf<Long>()
                val missingUids = mutableListOf<Long>()
                for (uidLong in targetUidsDesc) {
                    val uidStr = uidLong.toString()
                    val key = session.cacheKey(folder, uidStr)
                    if (session.getSummary(key) != null || uidStr in skipUids) {
                        knownUids.add(uidLong)
                    } else {
                        missingUids.add(uidLong)
                    }
                }

                // Lightweight FLAGS sync for already-known UIDs keeps read/starred in sync with server
                val refreshedFlags = if (knownUids.isNotEmpty()) {
                    try {
                        client.uidFetchFlags(knownUids)
                    } catch (_: Throwable) {
                        emptyMap()
                    }
                } else {
                    emptyMap()
                }

                val fetchedMap = if (missingUids.isNotEmpty()) {
                    client.uidFetchSummaries(missingUids, IMAP_PREVIEW_BYTES).associateBy { it.uid }
                } else {
                    emptyMap()
                }

                val summariesJson = JSONArray()
                val unchangedJson = JSONArray()
                val syncedFlagsJson = JSONArray()

                for ((idx, uidLong) in targetUidsDesc.withIndex()) {
                    val uidStr = uidLong.toString()
                    val key = session.cacheKey(folder, uidStr)
                    val syntheticNum = (eligibleUids.size - idx).coerceAtLeast(1)

                    val cachedSummary = session.getSummary(key)
                    if (cachedSummary != null) {
                        val flags = refreshedFlags[uidLong]
                        val updated = if (flags != null) {
                            val seen = flags.any { it.equals("\\Seen", ignoreCase = true) }
                            val flagged = flags.any { it.equals("\\Flagged", ignoreCase = true) }
                            cachedSummary.copy(
                                msgNum = syntheticNum,
                                folder = folder,
                                isSeen = seen,
                                isFlagged = flagged
                            ).also { session.putSummary(key, it) }
                        } else {
                            cachedSummary.copy(msgNum = syntheticNum, folder = folder)
                        }
                        summariesJson.put(updated.toJson())
                        if (updated.isSeen != null || updated.isFlagged != null) {
                            syncedFlagsJson.put(
                                JSONObject().apply {
                                    put("uid", uidStr)
                                    put("isSeen", updated.isSeen ?: false)
                                    put("isFlagged", updated.isFlagged ?: false)
                                }
                            )
                        }
                        continue
                    }

                    if (uidStr in skipUids) {
                        unchangedJson.put(
                            JSONObject().apply {
                                put("uid", uidStr)
                                put("msgNum", syntheticNum)
                            }
                        )
                        refreshedFlags[uidLong]?.let { flags ->
                            syncedFlagsJson.put(
                                JSONObject().apply {
                                    put("uid", uidStr)
                                    put("isSeen", flags.any { it.equals("\\Seen", ignoreCase = true) })
                                    put("isFlagged", flags.any { it.equals("\\Flagged", ignoreCase = true) })
                                }
                            )
                        }
                        continue
                    }

                    val fetched = fetchedMap[uidLong] ?: continue
                    val rawBytes = fetched.rawBytes
                    val isPartial = fetched.size > rawBytes.size.toLong()
                    val parsed = MimeMailParser.parseSummaryOnly(rawBytes)
                    val likelyHasAttachments = parsed.attachmentCount > 0 ||
                        (isPartial && (parsed.contentTypeHeader.contains("multipart/mixed") || fetched.size > INLINE_RETR_THRESHOLD_BYTES))

                    val summary = MailSummary(
                        uid = uidStr,
                        msgNum = fetched.seqNum.coerceAtLeast(syntheticNum),
                        from = parsed.from,
                        to = parsed.to,
                        cc = parsed.cc,
                        subject = parsed.subject,
                        dateIso = parsed.dateIso,
                        snippet = parsed.snippet,
                        size = fetched.size,
                        hasAttachments = likelyHasAttachments,
                        attachmentCount = parsed.attachmentCount,
                        isPartial = isPartial,
                        messageId = parsed.messageId,
                        folder = folder,
                        isSeen = fetched.isSeen,
                        isFlagged = fetched.isFlagged
                    )
                    summariesJson.put(summary.toJson())
                    session.putSummary(key, summary)
                    syncedFlagsJson.put(
                        JSONObject().apply {
                            put("uid", uidStr)
                            put("isSeen", fetched.isSeen)
                            put("isFlagged", fetched.isFlagged)
                        }
                    )

                    if (!isPartial && rawBytes.isNotEmpty() && rawBytes.size <= INLINE_RETR_THRESHOLD_BYTES) {
                        session.putRawBytes(
                            key,
                            NativeMailSession.RawCachedMail(
                                rawBytes = rawBytes,
                                size = fetched.size,
                                msgNum = summary.msgNum
                            )
                        )
                        if (diskCache != null) {
                            diskWrites.add(key to rawBytes)
                        }
                    }
                }

                if (keepWarmConnection && !session.closed) {
                    adoptWarmImapClientLocked(session, client, folder, allUids)
                    adopted = true
                } else {
                    client.logout()
                    adopted = true
                }

                JSONObject().apply {
                    put("messages", summariesJson)
                    put("unchangedUids", unchangedJson)
                    put("syncedFlags", syncedFlagsJson)
                    put("folder", folder)
                    put("totalCount", totalCount)
                    put("hasMore", remainingCount > 0)
                    put("remainingCount", remainingCount)
                    put("fetchedAt", SmtpClient.isoNowUtc())
                }
            } catch (err: Throwable) {
                if (!adopted && imap != null && imap !== session.warmImapClient) {
                    try {
                        imap.close()
                    } catch (_: Throwable) {
                    }
                }
                val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "IMAP", creds.pop3Port)
                throw IllegalStateException(if (hint != null) "$msg $hint" else msg, err)
            }
        }

        if (diskCache != null && diskWrites.isNotEmpty()) {
            for ((cacheKey, bytes) in diskWrites) {
                diskCache.put(accountKey, cacheKey, bytes)
            }
        }

        return resultJson
    }

    /**
     * Quietly prefetches the top [maxItems] newest emails (<= 600 KB) into encrypted disk + RAM cache
     * reusing the already-open warm POP3 or IMAP connection. Yields immediately whenever a user taps any email.
     */
    fun prefetchRecentMessages(
        token: String?,
        maxItems: Int = DEFAULT_PREFETCH_COUNT,
        folder: String? = null
    ): Int {
        val cache = diskCache ?: return 0
        if (!keepWarmConnection || token.isNullOrBlank()) return 0
        val session = sessions[token] ?: return 0
        if (session.closed || session.userDetailPending.get() > 0) return 0

        if (session.credentials.incomingProtocol == IncomingProtocol.IMAP) {
            return prefetchImapMessages(session, cache, maxItems, folder)
        }

        val accountKey = session.accountKey
        val candidates: List<Pair<Int, String>> = synchronized(session.popLock) {
            if (session.warmClient?.isConnected() != true || session.warmUidlMap.isEmpty()) {
                return 0
            }
            session.warmUidlMap.entries
                .sortedByDescending { it.key }
                .take(maxItems)
                .map { it.key to it.value }
        }

        var prefetched = 0
        for ((msgNum, uid) in candidates) {
            if (session.closed || session.userDetailPending.get() > 0) break
            if (session.getDetail(uid) != null || session.getRawBytes(uid) != null || cache.contains(accountKey, uid)) {
                continue
            }

            val fetched: Pair<ByteArray, Long>? = synchronized(session.popLock) {
                if (session.closed || session.userDetailPending.get() > 0) return@synchronized null
                val pop = session.warmClient ?: return@synchronized null
                if (!pop.isConnected()) return@synchronized null
                try {
                    val size = session.warmSizeMap[msgNum] ?: pop.listSingle(msgNum)?.also {
                        session.warmSizeMap[msgNum] = it
                    }
                    if (size != null && size > PREFETCH_MAX_SINGLE_BYTES) {
                        return@synchronized null
                    }
                    val hint = (size ?: 64_000L).toInt().coerceIn(8192, PREFETCH_MAX_SINGLE_BYTES.toInt() + 4096)
                    val bytes = pop.retr(msgNum, hint)
                    scheduleWarmIdleCloseLocked(session)
                    bytes to (size ?: bytes.size.toLong())
                } catch (_: Throwable) {
                    session.closeWarmClientLocked()
                    null
                }
            }

            if (fetched == null) {
                // Either yielded for user tap, skipped oversized email, or warm connection ended
                if (session.userDetailPending.get() > 0 || session.warmClient == null) break
                continue
            }

            val (rawBytes, size) = fetched
            session.putRawBytes(
                uid,
                NativeMailSession.RawCachedMail(
                    rawBytes = rawBytes,
                    size = size,
                    msgNum = msgNum
                )
            )
            cache.put(accountKey, uid, rawBytes)
            prefetched++
        }
        return prefetched
    }

    private fun prefetchImapMessages(
        session: NativeMailSession,
        cache: RawMailDiskCache,
        maxItems: Int,
        requestedFolder: String?
    ): Int {
        val accountKey = session.accountKey
        val (targetFolder, candidates) = synchronized(session.popLock) {
            val activeFolder = requestedFolder?.ifBlank { null } ?: session.warmImapFolder ?: return 0
            if (session.warmImapClient?.isConnected() != true ||
                session.warmImapFolder != activeFolder ||
                session.warmImapUids.isEmpty()
            ) {
                return 0
            }
            activeFolder to session.warmImapUids.takeLast(maxItems).asReversed()
        }

        var prefetched = 0
        for (uidLong in candidates) {
            if (session.closed || session.userDetailPending.get() > 0) break
            val uidStr = uidLong.toString()
            val key = session.cacheKey(targetFolder, uidStr)
            if (session.getDetail(key) != null || session.getRawBytes(key) != null || cache.contains(accountKey, key)) {
                continue
            }

            // Respect size ceiling if summary already recorded size
            val knownSize = session.getSummary(key)?.size
            if (knownSize != null && knownSize > PREFETCH_MAX_SINGLE_BYTES) {
                continue
            }

            val fetched: ImapClient.ImapFetchedMessage? = synchronized(session.popLock) {
                if (session.closed || session.userDetailPending.get() > 0) return@synchronized null
                val imap = session.warmImapClient ?: return@synchronized null
                if (!imap.isConnected() || session.warmImapFolder != targetFolder) return@synchronized null
                try {
                    val msg = imap.uidFetchFull(uidLong)
                    scheduleWarmIdleCloseLocked(session)
                    msg
                } catch (_: Throwable) {
                    session.closeWarmClientLocked()
                    null
                }
            }

            if (fetched == null || fetched.rawBytes.isEmpty()) {
                if (session.userDetailPending.get() > 0 || session.warmImapClient == null) break
                continue
            }
            if (fetched.rawBytes.size.toLong() <= PREFETCH_MAX_SINGLE_BYTES) {
                session.putRawBytes(
                    key,
                    NativeMailSession.RawCachedMail(
                        rawBytes = fetched.rawBytes,
                        size = fetched.size,
                        msgNum = fetched.seqNum.coerceAtLeast(1)
                    )
                )
                cache.put(accountKey, key, fetched.rawBytes)
                prefetched++
            }
        }
        return prefetched
    }

    fun fetchMessageDetail(
        token: String?,
        msgNum: Int,
        expectedUid: String?,
        folder: String? = null
    ): JSONObject {
        val session = requireSession(token)
        val entry = loadOrFetchMessageEntry(session, msgNum, expectedUid, folder)
        return JSONObject().apply {
            put("message", entry.detail.toJson())
        }
    }

    fun getAttachment(
        token: String?,
        msgNum: Int,
        expectedUid: String?,
        attIndex: Int,
        folder: String? = null
    ): CachedAttachment {
        val session = requireSession(token)
        if (attIndex < 0) {
            throw IllegalArgumentException("附件參數無效")
        }
        val entry = loadOrFetchMessageEntry(session, msgNum, expectedUid, folder)
        return entry.attachments.getOrNull(attIndex)
            ?: throw IllegalArgumentException("找不到指定的附件")
    }

    fun imapSetFlags(
        token: String?,
        folder: String,
        uids: List<String>,
        seen: Boolean?,
        flagged: Boolean?
    ): JSONObject {
        val session = requireSession(token)
        val creds = session.credentials
        if (creds.incomingProtocol != IncomingProtocol.IMAP || creds.imapReadOnly) {
            return JSONObject().put("ok", true).put("skippedReadOnly", true)
        }
        val uidLongs = uids.mapNotNull { it.toLongOrNull() }.filter { it > 0L }
        if (uidLongs.isEmpty()) {
            return JSONObject().put("ok", true)
        }

        val addFlags = mutableListOf<String>()
        val removeFlags = mutableListOf<String>()
        if (seen == true) addFlags.add("\\Seen")
        if (seen == false) removeFlags.add("\\Seen")
        if (flagged == true) addFlags.add("\\Flagged")
        if (flagged == false) removeFlags.add("\\Flagged")
        if (addFlags.isEmpty() && removeFlags.isEmpty()) {
            return JSONObject().put("ok", true)
        }

        val targetFolder = folder.ifBlank { "INBOX" }
        synchronized(session.popLock) {
            var imap: ImapClient? = null
            var adopted = false
            try {
                val (client, _) = obtainConnectedImapLocked(
                    session = session,
                    targetFolder = targetFolder,
                    readOnly = false
                )
                imap = client
                client.uidStoreFlags(uidLongs, addFlags = addFlags, removeFlags = removeFlags)
                if (keepWarmConnection && !session.closed) {
                    adoptWarmImapClientLocked(session, client, targetFolder, session.warmImapUids)
                    adopted = true
                } else {
                    client.logout()
                    adopted = true
                }
            } catch (err: Throwable) {
                if (!adopted && imap != null && imap !== session.warmImapClient) {
                    try {
                        imap.close()
                    } catch (_: Throwable) {
                    }
                }
                val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "IMAP", creds.pop3Port)
                throw IllegalStateException(if (hint != null) "$msg $hint" else msg, err)
            }
        }

        // Keep cached summaries consistent
        for (uidStr in uids) {
            val key = session.cacheKey(targetFolder, uidStr)
            session.getSummary(key)?.let { s ->
                session.putSummary(
                    key,
                    s.copy(
                        isSeen = seen ?: s.isSeen,
                        isFlagged = flagged ?: s.isFlagged
                    )
                )
            }
        }
        return JSONObject().put("ok", true)
    }

    fun imapMoveMessages(
        token: String?,
        sourceFolder: String,
        targetFolder: String,
        uids: List<String>
    ): JSONObject {
        val session = requireSession(token)
        val creds = session.credentials
        if (creds.incomingProtocol != IncomingProtocol.IMAP || creds.imapReadOnly) {
            return JSONObject().put("ok", true).put("skippedReadOnly", true)
        }
        val uidLongs = uids.mapNotNull { it.toLongOrNull() }.filter { it > 0L }
        if (uidLongs.isEmpty() || targetFolder.isBlank()) {
            return JSONObject().put("ok", true)
        }

        val src = sourceFolder.ifBlank { "INBOX" }
        synchronized(session.popLock) {
            var imap: ImapClient? = null
            var adopted = false
            try {
                val (client, _) = obtainConnectedImapLocked(
                    session = session,
                    targetFolder = src,
                    readOnly = false
                )
                imap = client
                client.uidMoveMessages(uidLongs, targetFolder)
                if (keepWarmConnection && !session.closed) {
                    adoptWarmImapClientLocked(session, client, src, session.warmImapUids.filterNot { it in uidLongs })
                    adopted = true
                } else {
                    client.logout()
                    adopted = true
                }
            } catch (err: Throwable) {
                if (!adopted && imap != null && imap !== session.warmImapClient) {
                    try {
                        imap.close()
                    } catch (_: Throwable) {
                    }
                }
                val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "IMAP", creds.pop3Port)
                throw IllegalStateException(if (hint != null) "$msg $hint" else msg, err)
            }
        }
        return JSONObject().put("ok", true)
    }

    fun imapDeleteMessages(
        token: String?,
        folder: String,
        uids: List<String>
    ): JSONObject {
        val session = requireSession(token)
        val creds = session.credentials
        if (creds.incomingProtocol != IncomingProtocol.IMAP || creds.imapReadOnly) {
            return JSONObject().put("ok", true).put("skippedReadOnly", true)
        }
        val uidLongs = uids.mapNotNull { it.toLongOrNull() }.filter { it > 0L }
        if (uidLongs.isEmpty()) {
            return JSONObject().put("ok", true)
        }

        val targetFolder = folder.ifBlank { "INBOX" }
        synchronized(session.popLock) {
            var imap: ImapClient? = null
            var adopted = false
            try {
                val (client, _) = obtainConnectedImapLocked(
                    session = session,
                    targetFolder = targetFolder,
                    readOnly = false
                )
                imap = client
                client.uidDeletePermanently(uidLongs)
                if (keepWarmConnection && !session.closed) {
                    adoptWarmImapClientLocked(session, client, targetFolder, session.warmImapUids.filterNot { it in uidLongs })
                    adopted = true
                } else {
                    client.logout()
                    adopted = true
                }
            } catch (err: Throwable) {
                if (!adopted && imap != null && imap !== session.warmImapClient) {
                    try {
                        imap.close()
                    } catch (_: Throwable) {
                    }
                }
                val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "IMAP", creds.pop3Port)
                throw IllegalStateException(if (hint != null) "$msg $hint" else msg, err)
            }
        }
        return JSONObject().put("ok", true)
    }

    private fun buildCachedEntry(
        uid: String,
        msgNum: Int,
        size: Long,
        rawBytes: ByteArray,
        folder: String? = null,
        isSeen: Boolean? = null,
        isFlagged: Boolean? = null
    ): CachedMessageEntry {
        val parsed = MimeMailParser.parse(rawBytes)
        val summary = MailSummary(
            uid = uid,
            msgNum = msgNum,
            from = parsed.from,
            to = parsed.to,
            cc = parsed.cc,
            subject = parsed.subject,
            dateIso = parsed.dateIso,
            snippet = parsed.snippet,
            size = size,
            hasAttachments = parsed.attachmentMetas.isNotEmpty(),
            attachmentCount = parsed.attachmentMetas.size,
            isPartial = false,
            messageId = parsed.messageId,
            folder = folder,
            isSeen = isSeen,
            isFlagged = isFlagged
        )
        val detail = MailDetail(
            summary = summary,
            textBody = parsed.textBody,
            sanitizedHtml = parsed.sanitizedHtml,
            attachments = parsed.attachmentMetas,
            replyTo = parsed.replyTo,
            references = parsed.references
        )
        return CachedMessageEntry(
            detail = detail,
            attachments = parsed.cachedAttachments,
            cachedAt = System.currentTimeMillis()
        )
    }

    private fun tryFastLocalCacheHit(
        session: NativeMailSession,
        msgNum: Int,
        expectedUid: String?,
        folder: String?
    ): CachedMessageEntry? {
        if (expectedUid.isNullOrBlank()) return null
        val key = session.cacheKey(folder, expectedUid)

        // Tier 1: RAM parsed detail (~0.5ms)
        session.getDetail(key)?.let { return it }

        // Tier 2: RAM raw bytes cached during inbox sync or prefetch (~15ms, 0 network)
        session.getRawBytes(key)?.let { rawEntry ->
            val prevSummary = session.getSummary(key)
            val entry = buildCachedEntry(
                uid = expectedUid,
                msgNum = rawEntry.msgNum,
                size = rawEntry.size,
                rawBytes = rawEntry.rawBytes,
                folder = folder ?: prevSummary?.folder,
                isSeen = prevSummary?.isSeen,
                isFlagged = prevSummary?.isFlagged
            )
            session.putDetail(key, entry)
            session.putSummary(key, entry.detail.summary)
            session.removeRawBytes(key)
            return entry
        }

        // Tier 3: Encrypted AES-256-GCM disk cache (~20ms, 0 network, survives app restarts!)
        val diskBytes = diskCache?.get(session.accountKey, key)
        if (diskBytes != null && diskBytes.isNotEmpty()) {
            val prevSummary = session.getSummary(key)
            val entry = buildCachedEntry(
                uid = expectedUid,
                msgNum = msgNum,
                size = diskBytes.size.toLong(),
                rawBytes = diskBytes,
                folder = folder ?: prevSummary?.folder,
                isSeen = prevSummary?.isSeen,
                isFlagged = prevSummary?.isFlagged
            )
            session.putDetail(key, entry)
            session.putSummary(key, entry.detail.summary)
            return entry
        }
        return null
    }

    private fun loadOrFetchMessageEntry(
        session: NativeMailSession,
        msgNum: Int,
        expectedUid: String?,
        folder: String? = null
    ): CachedMessageEntry {
        val creds = session.credentials
        val targetFolder = if (creds.incomingProtocol == IncomingProtocol.IMAP) {
            folder?.ifBlank { "INBOX" } ?: "INBOX"
        } else {
            null
        }

        if (creds.incomingProtocol == IncomingProtocol.POP3 && msgNum < 1) {
            throw IllegalArgumentException("郵件編號無效")
        }

        // Fast lock-free local cache lookup (RAM detail -> RAM raw -> encrypted disk)
        tryFastLocalCacheHit(session, msgNum, expectedUid, targetFolder)?.let { return it }

        val accountKey = session.accountKey

        if (creds.incomingProtocol == IncomingProtocol.IMAP) {
            val uidLong = expectedUid?.toLongOrNull()
                ?: throw IllegalArgumentException("IMAP 郵件 UID 無效")
            val activeFolder = targetFolder ?: "INBOX"
            val key = session.cacheKey(activeFolder, expectedUid)

            session.userDetailPending.incrementAndGet()
            val fetched = try {
                synchronized(session.popLock) {
                    tryFastLocalCacheHit(session, msgNum, expectedUid, activeFolder)?.let { return it }

                    var imap: ImapClient? = null
                    var adopted = false
                    try {
                        val (client, _) = obtainConnectedImapLocked(
                            session = session,
                            targetFolder = activeFolder,
                            readOnly = creds.imapReadOnly
                        )
                        imap = client
                        val msg = client.uidFetchFull(uidLong)
                            ?: throw IllegalStateException("在伺服器資料夾「$activeFolder」找不到該封郵件。")

                        if (!creds.imapReadOnly && !msg.isSeen) {
                            try {
                                client.uidStoreFlags(listOf(uidLong), addFlags = listOf("\\Seen"))
                            } catch (_: Throwable) {
                            }
                        }

                        if (keepWarmConnection && !session.closed) {
                            adoptWarmImapClientLocked(session, client, activeFolder, session.warmImapUids)
                            adopted = true
                        } else {
                            client.logout()
                            adopted = true
                        }
                        msg
                    } catch (err: Throwable) {
                        if (!adopted && imap != null && imap !== session.warmImapClient) {
                            try {
                                imap.close()
                            } catch (_: Throwable) {
                            }
                        }
                        val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "IMAP", creds.pop3Port)
                        throw IllegalStateException(if (hint != null) "$msg $hint" else msg, err)
                    }
                }
            } finally {
                session.userDetailPending.decrementAndGet()
            }

            diskCache?.put(accountKey, key, fetched.rawBytes)
            val entry = buildCachedEntry(
                uid = expectedUid,
                msgNum = fetched.seqNum.coerceAtLeast(msgNum.coerceAtLeast(1)),
                size = fetched.size,
                rawBytes = fetched.rawBytes,
                folder = activeFolder,
                isSeen = if (!creds.imapReadOnly) true else fetched.isSeen,
                isFlagged = fetched.isFlagged
            )
            session.putDetail(key, entry)
            session.putSummary(key, entry.detail.summary)
            return entry
        }

        // Signal any running background prefetch to yield immediately so this user tap goes next
        session.userDetailPending.incrementAndGet()
        val fetchedResult: Triple<String, Int, ByteArray> = try {
            synchronized(session.popLock) {
                // Re-check local caches in case prefetch just cached this exact email while waiting
                tryFastLocalCacheHit(session, msgNum, expectedUid, null)?.let { return it }

                // Tier 4: Reuse already-authenticated warm POP3 connection (skips 5-8s Exchange login!)
                if (keepWarmConnection) {
                    val warm = session.warmClient
                    val warmAge = System.currentTimeMillis() - session.warmCreatedAtMs
                    if (warm != null && warm.isConnected() && warmAge < WARM_MAX_AGE_MS) {
                        try {
                            var targetNum = msgNum
                            var resolvedUid: String? = null
                            if (!expectedUid.isNullOrBlank()) {
                                val mapped = session.warmUidToNum[expectedUid]
                                if (mapped != null) {
                                    targetNum = mapped
                                    resolvedUid = expectedUid
                                } else {
                                    val single = warm.uidlSingle(msgNum)
                                    if (single == expectedUid) {
                                        resolvedUid = single
                                    }
                                }
                            } else {
                                resolvedUid = session.warmUidlMap[msgNum] ?: warm.uidlSingle(msgNum)
                            }

                            if (expectedUid.isNullOrBlank() || resolvedUid == expectedUid) {
                                val sizeHint = (session.warmSizeMap[targetNum] ?: 64_000L)
                                    .toInt()
                                    .coerceIn(8192, 512 * 1024)
                                val rawBytes = warm.retr(targetNum, sizeHint)
                                scheduleWarmIdleCloseLocked(session)
                                val uid = resolvedUid ?: expectedUid ?: "msg-$targetNum-${rawBytes.size}"
                                return@synchronized Triple(uid, targetNum, rawBytes)
                            }
                        } catch (_: Throwable) {
                            // Warm socket expired or dropped; cleanly reconnect below
                            session.closeWarmClientLocked()
                        }
                    } else if (warm != null) {
                        session.closeWarmClientLocked()
                    }
                }

                // Tier 5: Fresh POP3 connection with O(1) UIDL <msgNum> fast path
                val pop = Pop3Client(
                    host = creds.pop3Host,
                    port = creds.pop3Port,
                    security = creds.pop3Security,
                    trustSelfSigned = creds.trustSelfSigned,
                    allowLegacyTls = creds.allowLegacyTls
                )
                var adopted = false
                try {
                    pop.connect()
                    pop.login(creds.username, creds.password, creds.pop3UseSpa)

                    var targetMsgNum = msgNum
                    var resolvedUid: String? = null
                    var loadedUidlMap: Map<Int, String> = emptyMap()

                    if (!expectedUid.isNullOrBlank()) {
                        val singleUid = pop.uidlSingle(msgNum)
                        if (singleUid == expectedUid) {
                            resolvedUid = singleUid
                        } else {
                            loadedUidlMap = pop.uidl()
                            if (loadedUidlMap.isNotEmpty()) {
                                if (loadedUidlMap[msgNum] == expectedUid) {
                                    resolvedUid = expectedUid
                                } else {
                                    for ((num, uid) in loadedUidlMap) {
                                        if (uid == expectedUid) {
                                            targetMsgNum = num
                                            resolvedUid = uid
                                            break
                                        }
                                    }
                                }
                            }
                        }
                    } else {
                        resolvedUid = pop.uidlSingle(targetMsgNum)
                    }

                    val rawBytes = pop.retr(targetMsgNum)
                    val uid = resolvedUid ?: expectedUid ?: "msg-$targetMsgNum-${rawBytes.size}"

                    if (keepWarmConnection && !session.closed) {
                        val mapForWarm = if (loadedUidlMap.isNotEmpty()) {
                            loadedUidlMap
                        } else {
                            mapOf(targetMsgNum to uid)
                        }
                        adoptWarmClientLocked(session, pop, mapForWarm, emptyMap())
                        adopted = true
                    } else {
                        pop.quit()
                    }
                    Triple(uid, targetMsgNum, rawBytes)
                } catch (err: Throwable) {
                    if (!adopted) {
                        try {
                            pop.close()
                        } catch (_: Throwable) {
                        }
                    }
                    val (msg, hint) = MailValidation.formatFriendlyNetworkError(err, "POP3", creds.pop3Port)
                    throw IllegalStateException(if (hint != null) "$msg $hint" else msg, err)
                }
            }
        } finally {
            session.userDetailPending.decrementAndGet()
        }

        val (uid, targetMsgNum, rawBytes) = fetchedResult
        diskCache?.put(accountKey, uid, rawBytes)
        val entry = buildCachedEntry(
            uid = uid,
            msgNum = targetMsgNum,
            size = rawBytes.size.toLong(),
            rawBytes = rawBytes
        )
        session.putDetail(uid, entry)
        session.putSummary(uid, entry.detail.summary)
        if (!expectedUid.isNullOrBlank() && expectedUid != uid) {
            session.putDetail(expectedUid, entry)
        }
        return entry
    }

    fun sendMail(token: String?, rawJson: JSONObject): JSONObject {
        val session = requireSession(token)
        val creds = session.credentials
        val payload = MailValidation.parseSendMailPayload(rawJson)

        val to = MailValidation.parseRecipientList(payload.to)
        val cc = MailValidation.parseRecipientList(payload.cc)
        val bcc = MailValidation.parseRecipientList(payload.bcc)

        if (to.isEmpty()) {
            throw IllegalArgumentException("請至少填寫一位收件者")
        }
        val allRecipients = to + cc + bcc
        for (addr in allRecipients) {
            if (!MailValidation.isValidEmailAddress(addr)) {
                throw IllegalArgumentException("電子郵件格式不正確：$addr")
            }
        }

        val subject = payload.subject.trim().ifEmpty { "（無主旨）" }
        val (messageId, rawMime) = SmtpClient.buildMimeMessage(
            fromEmail = creds.email,
            to = to,
            cc = cc,
            subject = subject,
            body = payload.body,
            inReplyTo = payload.inReplyTo,
            references = payload.references,
            attachments = payload.attachments
        )

        var lastErr: Throwable? = null
        val distinctRecipients = allRecipients.distinctBy { it.lowercase() }
        for (attempt in 1..2) {
            val client = SmtpClient(
                host = creds.smtpHost,
                port = creds.smtpPort,
                security = creds.smtpSecurity,
                trustSelfSigned = creds.trustSelfSigned,
                allowLegacyTls = creds.allowLegacyTls
            )
            try {
                client.use { smtp ->
                    smtp.connect()
                    if (creds.smtpAuth) {
                        smtp.authenticate(creds.username, creds.password, creds.smtpUseSpa)
                    }
                    smtp.sendRawMessage(
                        fromEmail = creds.email,
                        envelopeRecipients = distinctRecipients,
                        rawMimeBytes = rawMime
                    )
                    smtp.quit()
                }
                lastErr = null
                break
            } catch (err: Throwable) {
                lastErr = err
                val isTransientNetwork =
                    err is java.net.SocketTimeoutException ||
                        err is java.io.EOFException ||
                        err is java.net.SocketException
                if (attempt == 1 && !client.dataPhaseStarted && isTransientNetwork) {
                    try {
                        Thread.sleep(500)
                    } catch (_: InterruptedException) {
                        break
                    }
                    continue
                }
                break
            }
        }
        if (lastErr != null) {
            val (msg, hint) = MailValidation.formatFriendlyNetworkError(lastErr, "SMTP", creds.smtpPort)
            throw IllegalStateException(if (hint != null) "$msg $hint" else msg, lastErr)
        }

        // Best-effort IMAP APPEND into server Sent folder when in bidirectional IMAP mode
        if (creds.incomingProtocol == IncomingProtocol.IMAP && !creds.imapReadOnly) {
            try {
                synchronized(session.popLock) {
                    val sentFolder = session.cachedImapFolders.firstOrNull { it.role == "sent" }?.name
                    if (!sentFolder.isNullOrBlank()) {
                        val (imap, _) = obtainConnectedImapLocked(
                            session = session,
                            targetFolder = null,
                            readOnly = false
                        )
                        try {
                            imap.appendMessage(sentFolder, rawMime, listOf("\\Seen"))
                            if (keepWarmConnection && !session.closed) {
                                adoptWarmImapClientLocked(
                                    session,
                                    imap,
                                    imap.selectedMailbox ?: "INBOX",
                                    session.warmImapUids
                                )
                            } else {
                                imap.logout()
                            }
                        } catch (_: Throwable) {
                            if (imap !== session.warmImapClient) {
                                try {
                                    imap.close()
                                } catch (_: Throwable) {
                                }
                            }
                        }
                    }
                }
            } catch (_: Throwable) {
                // Never fail an already-sent SMTP email if Sent APPEND is unsupported
            }
        }

        return SendMailResult(
            messageId = messageId,
            sentAt = SmtpClient.isoNowUtc(),
            to = to,
            cc = cc,
            bcc = bcc
        ).toJson()
    }

    companion object {
        private const val INLINE_RETR_THRESHOLD_BYTES = 180L * 1024L
        private const val IMAP_PREVIEW_BYTES = 8 * 1024
        private const val PREFETCH_MAX_SINGLE_BYTES = 600L * 1024L
        private const val DEFAULT_PREFETCH_COUNT = 12
        private const val WARM_IDLE_TTL_MS = 25_000L
        private const val WARM_MAX_AGE_MS = 90_000L
        private const val MAX_CACHED_SUMMARIES = 400
        private const val MAX_CACHED_RAW_MESSAGES = 80
        private const val MAX_CACHED_DETAILS = 120
    }
}
