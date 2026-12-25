package app.legacymailbox.mail

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.EOFException
import java.io.OutputStream
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.util.Locale

/**
 * RFC 3501 Section 5.1.3 Modified UTF-7 codec for international IMAP mailbox names
 * (e.g., Traditional/Simplified Chinese, Japanese, Spanish accents).
 */
object ImapUtf7 {
    private const val B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+,"
    private val B64_DECODE = IntArray(128) { -1 }.apply {
        for (i in B64_CHARS.indices) {
            this[B64_CHARS[i].code] = i
        }
    }

    fun decode(encoded: String): String {
        if (!encoded.contains('&')) return encoded
        val out = StringBuilder(encoded.length)
        var i = 0
        val n = encoded.length
        while (i < n) {
            val c = encoded[i]
            if (c != '&') {
                out.append(c)
                i++
                continue
            }
            val dash = encoded.indexOf('-', i + 1)
            if (dash < 0) {
                out.append(encoded.substring(i))
                break
            }
            if (dash == i + 1) {
                out.append('&')
                i = dash + 1
                continue
            }
            val b64 = encoded.substring(i + 1, dash)
            val decodedBytes = decodeModifiedBase64(b64)
            if (decodedBytes != null && decodedBytes.size >= 2) {
                val pairLen = (decodedBytes.size / 2) * 2
                out.append(String(decodedBytes, 0, pairLen, StandardCharsets.UTF_16BE))
            } else {
                // Malformed segment: preserve literal text rather than throwing
                out.append(encoded, i, dash + 1)
            }
            i = dash + 1
        }
        return out.toString()
    }

    fun encode(plain: String): String {
        val out = StringBuilder(plain.length)
        val nonAscii = StringBuilder()

        fun flushNonAscii() {
            if (nonAscii.isEmpty()) return
            val utf16be = nonAscii.toString().toByteArray(StandardCharsets.UTF_16BE)
            out.append('&')
            out.append(encodeModifiedBase64(utf16be))
            out.append('-')
            nonAscii.setLength(0)
        }

        for (ch in plain) {
            val code = ch.code
            if (code in 0x20..0x7E) {
                flushNonAscii()
                if (ch == '&') out.append("&-") else out.append(ch)
            } else {
                nonAscii.append(ch)
            }
        }
        flushNonAscii()
        return out.toString()
    }

    private fun decodeModifiedBase64(s: String): ByteArray? {
        val baos = ByteArrayOutputStream((s.length * 3) / 4 + 2)
        var bitBuf = 0
        var bitCount = 0
        for (ch in s) {
            val code = ch.code
            if (code >= 128) return null
            val v = B64_DECODE[code]
            if (v < 0) return null
            bitBuf = (bitBuf shl 6) or v
            bitCount += 6
            if (bitCount >= 8) {
                bitCount -= 8
                baos.write((bitBuf ushr bitCount) and 0xFF)
            }
        }
        return baos.toByteArray()
    }

    private fun encodeModifiedBase64(bytes: ByteArray): String {
        val sb = StringBuilder((bytes.size * 4) / 3 + 4)
        var i = 0
        while (i < bytes.size) {
            val b0 = bytes[i].toInt() and 0xFF
            val has1 = i + 1 < bytes.size
            val has2 = i + 2 < bytes.size
            val b1 = if (has1) bytes[i + 1].toInt() and 0xFF else 0
            val b2 = if (has2) bytes[i + 2].toInt() and 0xFF else 0

            sb.append(B64_CHARS[(b0 ushr 2) and 0x3F])
            sb.append(B64_CHARS[((b0 and 0x03) shl 4) or ((b1 ushr 4) and 0x0F)])
            if (has1) {
                sb.append(B64_CHARS[((b1 and 0x0F) shl 2) or ((b2 ushr 6) and 0x03)])
            }
            if (has2) {
                sb.append(B64_CHARS[b2 and 0x3F])
            }
            i += 3
        }
        return sb.toString()
    }
}

/**
 * Pure-Kotlin binary-safe RFC 3501 / RFC 6154 / RFC 6851 IMAP4rev1 client supporting:
 * - NONE / STARTTLS / SSL with optional legacy TLS 1.0/1.1 & self-signed certificates
 * - NTLM (SPA) authentication (Exchange 2007/2010/2013+), LOGIN, and AUTHENTICATE PLAIN
 * - Modified UTF-7 international folder names & SPECIAL-USE role classification
 * - Bidirectional sync (FLAGS, MOVE/COPY+EXPUNGE, APPEND) OR strict read-only EXAMINE mode
 */
class ImapClient(
    private val host: String,
    private val port: Int,
    private val security: SecurityMode,
    private val trustSelfSigned: Boolean,
    private val allowLegacyTls: Boolean = false,
    private val connectTimeoutMs: Int = 15_000,
    private val commandTimeoutMs: Int = 30_000
) : Closeable {

    private var socket: Socket? = null
    private var input: BufferedInputStream? = null
    private var output: OutputStream? = null
    private var tagCounter = 0

    var capabilities: Set<String> = emptySet()
        private set
    var selectedMailbox: String? = null
        private set
    var selectedReadOnly: Boolean = true
        private set

    data class ImapLogicalLine(
        val text: String,
        val literals: List<ByteArray>
    )

    data class ImapCommandResult(
        val status: String,
        val statusText: String,
        val untagged: List<ImapLogicalLine>
    )

    data class MailboxSelection(
        val mailbox: String,
        val readOnly: Boolean,
        val exists: Int,
        val uidValidity: Long?,
        val uidNext: Long?
    )

    data class ImapFetchedMessage(
        val seqNum: Int,
        val uid: Long,
        val flags: Set<String>,
        val size: Long,
        val rawBytes: ByteArray
    ) {
        val isSeen: Boolean get() = flags.any { it.equals("\\Seen", ignoreCase = true) }
        val isFlagged: Boolean get() = flags.any { it.equals("\\Flagged", ignoreCase = true) }
    }

    private fun nextTag(): String {
        tagCounter++
        return String.format(Locale.ROOT, "A%04d", tagCounter)
    }

    private fun attachSocket(sock: Socket) {
        socket = sock
        input = BufferedInputStream(sock.getInputStream(), 32 * 1024)
        output = sock.getOutputStream()
    }

    fun isConnected(): Boolean {
        val sock = socket ?: return false
        return sock.isConnected && !sock.isClosed && !sock.isInputShutdown && !sock.isOutputShutdown
    }

    private fun readRawLineBytes(): ByteArray {
        val inp = input ?: throw IllegalStateException("IMAP 連線尚未建立")
        val baos = ByteArrayOutputStream(256)
        while (true) {
            val b = inp.read()
            if (b == -1) {
                if (baos.size() == 0) {
                    throw EOFException("IMAP 伺服器意外中斷連線")
                }
                break
            }
            if (b == '\n'.code) {
                break
            }
            baos.write(b)
        }
        val arr = baos.toByteArray()
        return if (arr.isNotEmpty() && arr[arr.size - 1] == '\r'.code.toByte()) {
            arr.copyOf(arr.size - 1)
        } else {
            arr
        }
    }

    private fun readExactBytes(count: Int): ByteArray {
        val inp = input ?: throw IllegalStateException("IMAP 連線尚未建立")
        val buf = ByteArray(count)
        var offset = 0
        while (offset < count) {
            val n = inp.read(buf, offset, count - offset)
            if (n < 0) {
                throw EOFException("IMAP 資料讀取未完成（預期 $count 位元組，僅收到 $offset）")
            }
            offset += n
        }
        return buf
    }

    /**
     * Reads one complete logical IMAP line, absorbing any `{N}\r\n<N raw bytes>` literals
     * into [ImapLogicalLine.literals] and replacing each literal marker with `\u0000LIT<idx>\u0000`.
     */
    private fun readLogicalLine(): ImapLogicalLine {
        val sb = StringBuilder(256)
        val literals = mutableListOf<ByteArray>()
        while (true) {
            val chunk = String(readRawLineBytes(), StandardCharsets.ISO_8859_1)
            val match = TRAILING_LITERAL_REGEX.find(chunk)
            if (match != null) {
                val litSize = match.groupValues[1].toIntOrNull() ?: 0
                if (litSize < 0 || litSize > MAX_LITERAL_BYTES) {
                    throw IllegalStateException("IMAP 回應大小超過安全上限：$litSize")
                }
                sb.append(chunk, 0, match.range.first)
                val litIdx = literals.size
                literals.add(readExactBytes(litSize))
                sb.append("$LIT_PREFIX$litIdx$LIT_SUFFIX")
            } else {
                sb.append(chunk)
                break
            }
        }
        return ImapLogicalLine(sb.toString(), literals)
    }

    private fun writeLine(line: String) {
        val out = output ?: throw IllegalStateException("IMAP 連線尚未建立")
        out.write("$line\r\n".toByteArray(StandardCharsets.UTF_8))
        out.flush()
    }

    private fun executeCommand(command: String): ImapCommandResult {
        val tag = nextTag()
        writeLine("$tag $command")
        return readTaggedResponse(tag)
    }

    private fun readTaggedResponse(tag: String): ImapCommandResult {
        val untagged = mutableListOf<ImapLogicalLine>()
        val tagPrefix = "$tag "
        while (true) {
            val line = readLogicalLine()
            val text = line.text
            if (text.startsWith(tagPrefix)) {
                val rest = text.substring(tagPrefix.length).trim()
                val sp = rest.indexOf(' ')
                val status = (if (sp > 0) rest.substring(0, sp) else rest).uppercase(Locale.ROOT)
                val statusText = if (sp > 0) rest.substring(sp + 1).trim() else ""
                parseCapabilitiesFromBracket(statusText)
                if (status != "OK") {
                    throw IllegalStateException(statusText.ifBlank { "IMAP 指令失敗 ($status)" })
                }
                return ImapCommandResult(status, statusText, untagged)
            }
            if (text.startsWith("* CAPABILITY ", ignoreCase = true)) {
                parseCapabilityTokens(text.substring("* CAPABILITY ".length))
            }
            untagged.add(line)
        }
    }

    private fun parseCapabilitiesFromBracket(text: String) {
        val m = CAPABILITY_BRACKET_REGEX.find(text) ?: return
        parseCapabilityTokens(m.groupValues[1])
    }

    private fun parseCapabilityTokens(raw: String) {
        val tokens = raw.trim().split(Regex("\\s+"))
            .map { it.trim().uppercase(Locale.ROOT) }
            .filter { it.isNotEmpty() }
            .toSet()
        if (tokens.isNotEmpty()) {
            capabilities = capabilities + tokens
        }
    }

    fun connect() {
        val sock = MailSocketFactory.openSocket(
            host = host,
            port = port,
            security = security,
            trustSelfSigned = trustSelfSigned,
            allowLegacyTls = allowLegacyTls,
            connectTimeoutMs = connectTimeoutMs,
            readTimeoutMs = commandTimeoutMs
        )
        attachSocket(sock)

        val greeting = readLogicalLine().text
        if (!greeting.startsWith("* OK", ignoreCase = true) &&
            !greeting.startsWith("* PREAUTH", ignoreCase = true)
        ) {
            throw IllegalStateException("IMAP 伺服器握手失敗：$greeting")
        }
        parseCapabilitiesFromBracket(greeting)

        refreshCapabilities()

        if (security == SecurityMode.STARTTLS) {
            executeCommand("STARTTLS")
            val upgraded = MailSocketFactory.upgradeToTls(
                rawSocket = sock,
                host = host,
                port = port,
                trustSelfSigned = trustSelfSigned,
                allowLegacyTls = allowLegacyTls,
                readTimeoutMs = commandTimeoutMs
            )
            attachSocket(upgraded)
            capabilities = emptySet()
            refreshCapabilities()
        }
    }

    private fun refreshCapabilities() {
        try {
            val res = executeCommand("CAPABILITY")
            for (line in res.untagged) {
                if (line.text.startsWith("* CAPABILITY ", ignoreCase = true)) {
                    parseCapabilityTokens(line.text.substring("* CAPABILITY ".length))
                }
            }
        } catch (_: Throwable) {
        }
    }

    fun login(user: String, pass: String, useSpa: Boolean) {
        if (user.contains('\r') || user.contains('\n') || pass.contains('\r') || pass.contains('\n')) {
            throw IllegalArgumentException("帳號或密碼包含不合法的換行字元")
        }

        if (useSpa) {
            authenticateNtlm(user, pass)
            capabilities = emptySet()
            refreshCapabilities()
            return
        }

        val loginDisabled = "LOGINDISABLED" in capabilities
        if (!loginDisabled) {
            try {
                sendLoginCommand(user, pass)
                capabilities = emptySet()
                refreshCapabilities()
                return
            } catch (err: Throwable) {
                // If server rejected LOGIN because it requires AUTHENTICATE PLAIN, fall through
                if ("AUTH=PLAIN" !in capabilities) {
                    throw err
                }
            }
        }

        authenticatePlain(user, pass)
        capabilities = emptySet()
        refreshCapabilities()
    }

    private fun sendLoginCommand(user: String, pass: String) {
        val tag = nextTag()
        val uSafe = isSafeQuotedAscii(user)
        val pSafe = isSafeQuotedAscii(pass)
        if (uSafe && pSafe) {
            writeLine("$tag LOGIN ${quoteImapString(user)} ${quoteImapString(pass)}")
            readTaggedResponse(tag)
            return
        }
        // Use RFC 3501 synchronizing string literals for non-ASCII credentials
        val uBytes = user.toByteArray(StandardCharsets.UTF_8)
        val pBytes = pass.toByteArray(StandardCharsets.UTF_8)
        val out = output ?: throw IllegalStateException("IMAP 連線尚未建立")
        out.write("$tag LOGIN {${uBytes.size}}\r\n".toByteArray(StandardCharsets.US_ASCII))
        out.flush()
        waitForContinuation()
        out.write(uBytes)
        out.write(" {${pBytes.size}}\r\n".toByteArray(StandardCharsets.US_ASCII))
        out.flush()
        waitForContinuation()
        out.write(pBytes)
        out.write("\r\n".toByteArray(StandardCharsets.US_ASCII))
        out.flush()
        readTaggedResponse(tag)
    }

    private fun authenticatePlain(user: String, pass: String) {
        val tag = nextTag()
        val payload = Base64Codec.encode("\u0000$user\u0000$pass".toByteArray(StandardCharsets.UTF_8))
        if ("SASL-IR" in capabilities) {
            writeLine("$tag AUTHENTICATE PLAIN $payload")
        } else {
            writeLine("$tag AUTHENTICATE PLAIN")
            waitForContinuation()
            writeLine(payload)
        }
        readTaggedResponse(tag)
    }

    private fun authenticateNtlm(user: String, pass: String) {
        val tag = nextTag()
        val type1 = NtlmAuth.createType1Base64()
        writeLine("$tag AUTHENTICATE NTLM")
        val c1 = waitForContinuation()
        // If server immediately returned a challenge on the first continuation (rare), use it;
        // otherwise send Type 1 and read Type 2 challenge.
        val challengeB64 = if (c1.length > 20) {
            c1
        } else {
            writeLine(type1)
            waitForContinuation()
        }
        val type3 = NtlmAuth.createType3Base64(challengeB64, user, pass)
        writeLine(type3)
        readTaggedResponse(tag)
    }

    private fun waitForContinuation(): String {
        while (true) {
            val line = readLogicalLine().text
            if (line.startsWith("+")) {
                return line.removePrefix("+").trim()
            }
            if (line.startsWith("* ")) {
                continue
            }
            throw IllegalStateException("IMAP 驗證交握失敗：$line")
        }
    }

    fun listFolders(includeStatusCounts: Boolean = true): List<ImapFolderInfo> {
        val res = executeCommand("LIST \"\" \"*\"")
        val parsed = mutableListOf<ImapFolderInfo>()
        val seenNames = HashSet<String>()

        for (line in res.untagged) {
            val info = parseListLine(line) ?: continue
            if (!info.selectable) continue
            val key = info.name.lowercase(Locale.ROOT)
            if (!seenNames.add(key)) continue
            parsed.add(info)
        }

        if (parsed.none { it.role == "inbox" }) {
            parsed.add(
                0,
                ImapFolderInfo(
                    name = "INBOX",
                    displayName = "INBOX",
                    delimiter = "/",
                    role = "inbox",
                    selectable = true
                )
            )
        }

        // Optionally enrich primary folders with STATUS (MESSAGES UNSEEN)
        val enriched = if (includeStatusCounts) {
            parsed.mapIndexed { idx, folder ->
                val shouldQueryStatus = folder.role in setOf("inbox", "sent", "trash", "drafts", "junk") || idx < 12
                if (!shouldQueryStatus) {
                    folder
                } else {
                    val status = tryStatus(folder.name)
                    if (status != null) {
                        folder.copy(totalCount = status.first, unreadCount = status.second)
                    } else {
                        folder
                    }
                }
            }
        } else {
            parsed
        }

        // Order: inbox, sent, drafts, trash, junk, archive, custom (sorted alphabetically)
        val roleRank = mapOf(
            "inbox" to 0,
            "sent" to 1,
            "drafts" to 2,
            "trash" to 3,
            "junk" to 4,
            "archive" to 5,
            "all" to 6,
            "custom" to 7
        )
        return enriched.sortedWith(
            compareBy<ImapFolderInfo> { roleRank[it.role] ?: 8 }
                .thenBy { it.displayName.lowercase(Locale.ROOT) }
        )
    }

    private fun tryStatus(mailbox: String): Pair<Int, Int>? {
        return try {
            val res = executeCommandWithMailbox("STATUS", mailbox, "(MESSAGES UNSEEN)")
            var total: Int? = null
            var unseen: Int? = null
            for (line in res.untagged) {
                if (line.text.startsWith("* STATUS ", ignoreCase = true)) {
                    STATUS_MESSAGES_REGEX.find(line.text)?.groupValues?.get(1)?.toIntOrNull()?.let { total = it }
                    STATUS_UNSEEN_REGEX.find(line.text)?.groupValues?.get(1)?.toIntOrNull()?.let { unseen = it }
                }
            }
            if (total != null || unseen != null) {
                (total ?: 0) to (unseen ?: 0)
            } else {
                null
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun parseListLine(line: ImapLogicalLine): ImapFolderInfo? {
        val text = line.text
        if (!text.startsWith("* LIST ", ignoreCase = true) &&
            !text.startsWith("* XLIST ", ignoreCase = true)
        ) {
            return null
        }
        val openParen = text.indexOf('(')
        val closeParen = text.indexOf(')', startIndex = openParen + 1)
        if (openParen < 0 || closeParen < 0) return null

        val attrsRaw = text.substring(openParen + 1, closeParen).trim()
        val attrs = attrsRaw.split(Regex("\\s+"))
            .map { it.trim().lowercase(Locale.ROOT) }
            .filter { it.isNotEmpty() }
            .toSet()

        if ("\\noselect" in attrs || "\\nonexistent" in attrs) {
            return null
        }

        var cursor = closeParen + 1
        while (cursor < text.length && text[cursor] == ' ') cursor++

        // Parse hierarchy delimiter ("/" or "." or NIL)
        val delimiter: String
        if (cursor < text.length && text[cursor] == '"') {
            val endDelim = findClosingQuote(text, cursor)
            if (endDelim < 0) return null
            delimiter = unescapeImapQuoted(text.substring(cursor + 1, endDelim))
            cursor = endDelim + 1
        } else if (text.regionMatches(cursor, "NIL", 0, 3, ignoreCase = true)) {
            delimiter = "/"
            cursor += 3
        } else {
            return null
        }

        while (cursor < text.length && text[cursor] == ' ') cursor++
        if (cursor >= text.length) return null

        val rawNamePart = text.substring(cursor).trim()
        val rawMailboxName = extractImapStringValue(rawNamePart, line.literals) ?: return null
        if (rawMailboxName.isBlank()) return null

        val decodedFull = ImapUtf7.decode(rawMailboxName)
        val role = classifyFolderRole(attrs, rawMailboxName, decodedFull, delimiter)
        val displayLeaf = if (delimiter.isNotEmpty() && decodedFull.contains(delimiter)) {
            decodedFull.substringAfterLast(delimiter).ifBlank { decodedFull }
        } else {
            decodedFull
        }

        return ImapFolderInfo(
            name = rawMailboxName,
            displayName = if (role == "inbox") "INBOX" else displayLeaf,
            delimiter = delimiter,
            role = role,
            selectable = true
        )
    }

    private fun classifyFolderRole(
        attrs: Set<String>,
        rawName: String,
        decodedName: String,
        delimiter: String
    ): String {
        if (rawName.equals("INBOX", ignoreCase = true)) return "inbox"
        if ("\\sent" in attrs) return "sent"
        if ("\\drafts" in attrs) return "drafts"
        if ("\\trash" in attrs) return "trash"
        if ("\\junk" in attrs) return "junk"
        if ("\\archive" in attrs) return "archive"
        if ("\\all" in attrs) return "all"

        val leaf = if (delimiter.isNotEmpty() && decodedName.contains(delimiter)) {
            decodedName.substringAfterLast(delimiter)
        } else {
            decodedName
        }.trim().lowercase(Locale.ROOT)

        return when (leaf) {
            "inbox", "收件匣", "收件箱", "bandeja de entrada" -> "inbox"
            "sent", "sent items", "sent messages", "sent mail", "寄件備份", "已寄出", "已傳送", "已发送", "elementos enviados", "enviados" -> "sent"
            "drafts", "draft", "草稿", "草稿匣", "borradores" -> "drafts"
            "trash", "deleted", "deleted items", "deleted messages", "bin", "垃圾桶", "已刪除郵件", "已刪除的項目", "已删除邮件", "elementos eliminados", "papelera" -> "trash"
            "junk", "junk e-mail", "junk email", "spam", "bulk mail", "垃圾郵件", "垃圾邮件", "correo no deseado" -> "junk"
            "archive", "archives", "封存", "归档", "archivo" -> "archive"
            "all mail", "所有郵件", "所有邮件", "todos" -> "all"
            else -> "custom"
        }
    }

    fun selectFolder(mailbox: String, readOnly: Boolean): MailboxSelection {
        val cmd = if (readOnly) "EXAMINE" else "SELECT"
        val res = executeCommandWithMailbox(cmd, mailbox, null)
        var exists = 0
        var uidValidity: Long? = null
        var uidNext: Long? = null

        for (line in res.untagged) {
            val t = line.text
            EXISTS_REGEX.find(t)?.groupValues?.get(1)?.toIntOrNull()?.let { exists = it }
            UIDVALIDITY_REGEX.find(t)?.groupValues?.get(1)?.toLongOrNull()?.let { uidValidity = it }
            UIDNEXT_REGEX.find(t)?.groupValues?.get(1)?.toLongOrNull()?.let { uidNext = it }
        }

        selectedMailbox = mailbox
        selectedReadOnly = readOnly
        return MailboxSelection(
            mailbox = mailbox,
            readOnly = readOnly,
            exists = exists,
            uidValidity = uidValidity,
            uidNext = uidNext
        )
    }

    fun uidSearchAll(): List<Long> {
        val res = executeCommand("UID SEARCH ALL")
        val uids = ArrayList<Long>(256)
        for (line in res.untagged) {
            if (line.text.startsWith("* SEARCH", ignoreCase = true)) {
                val tail = line.text.substring("* SEARCH".length).trim()
                if (tail.isNotEmpty()) {
                    for (tok in tail.split(Regex("\\s+"))) {
                        tok.toLongOrNull()?.let { if (it > 0L) uids.add(it) }
                    }
                }
            }
        }
        uids.sort()
        return uids
    }

    fun uidFetchFlags(uids: List<Long>): Map<Long, Set<String>> {
        if (uids.isEmpty()) return emptyMap()
        val result = HashMap<Long, Set<String>>(uids.size)
        for (chunk in uids.chunked(200)) {
            val setStr = compressUidSet(chunk)
            val res = executeCommand("UID FETCH $setStr (UID FLAGS)")
            for (line in res.untagged) {
                val parsed = parseFetchLine(line) ?: continue
                if (parsed.uid > 0L) {
                    result[parsed.uid] = parsed.flags
                }
            }
        }
        return result
    }

    /**
     * Fetches UID, FLAGS, RFC822.SIZE, and the leading [previewBytes] of each raw RFC 5322 email
     * using BODY.PEEK[]<0.previewBytes> so server \Seen flags are never mutated during inbox sync.
     */
    fun uidFetchSummaries(uids: List<Long>, previewBytes: Int = 8192): List<ImapFetchedMessage> {
        if (uids.isEmpty()) return emptyList()
        val items = ArrayList<ImapFetchedMessage>(uids.size)
        for (chunk in uids.chunked(25)) {
            val setStr = compressUidSet(chunk)
            val res = executeCommand("UID FETCH $setStr (UID FLAGS RFC822.SIZE BODY.PEEK[]<0.$previewBytes>)")
            for (line in res.untagged) {
                val parsed = parseFetchLine(line) ?: continue
                if (parsed.uid > 0L) {
                    items.add(parsed)
                }
            }
        }
        return items
    }

    /**
     * Fetches the complete raw RFC 5322 email bytes for a single UID without mutating \Seen.
     */
    fun uidFetchFull(uid: Long): ImapFetchedMessage? {
        val res = executeCommand("UID FETCH $uid (UID FLAGS RFC822.SIZE BODY.PEEK[])")
        for (line in res.untagged) {
            val parsed = parseFetchLine(line) ?: continue
            if (parsed.uid == uid || parsed.rawBytes.isNotEmpty()) {
                return if (parsed.uid <= 0L) parsed.copy(uid = uid) else parsed
            }
        }
        return null
    }

    /**
     * Fetches raw RFC 5322 header bytes only (used by background new-mail check).
     */
    fun uidFetchHeaders(uids: List<Long>): Map<Long, ByteArray> {
        if (uids.isEmpty()) return emptyMap()
        val map = HashMap<Long, ByteArray>(uids.size)
        for (chunk in uids.chunked(20)) {
            val setStr = compressUidSet(chunk)
            val res = executeCommand("UID FETCH $setStr (UID BODY.PEEK[HEADER])")
            for (line in res.untagged) {
                val parsed = parseFetchLine(line) ?: continue
                if (parsed.uid > 0L && parsed.rawBytes.isNotEmpty()) {
                    map[parsed.uid] = parsed.rawBytes
                }
            }
        }
        return map
    }

    fun uidStoreFlags(uids: List<Long>, addFlags: List<String> = emptyList(), removeFlags: List<String> = emptyList()) {
        if (uids.isEmpty()) return
        if (selectedReadOnly) {
            throw IllegalStateException("IMAP 唯讀模式已啟用，已阻擋伺服器旗標寫入。")
        }
        val setStr = compressUidSet(uids)
        if (addFlags.isNotEmpty()) {
            executeCommand("UID STORE $setStr +FLAGS.SILENT (${addFlags.joinToString(" ")})")
        }
        if (removeFlags.isNotEmpty()) {
            executeCommand("UID STORE $setStr -FLAGS.SILENT (${removeFlags.joinToString(" ")})")
        }
    }

    fun uidMoveMessages(uids: List<Long>, targetMailbox: String) {
        if (uids.isEmpty()) return
        if (selectedReadOnly) {
            throw IllegalStateException("IMAP 唯讀模式已啟用，已阻擋伺服器搬移操作。")
        }
        val setStr = compressUidSet(uids)
        if ("MOVE" in capabilities) {
            try {
                executeCommandWithMailbox("UID MOVE $setStr", targetMailbox, null)
                return
            } catch (_: Throwable) {
                // Fall back to classic COPY + \Deleted + EXPUNGE
            }
        }
        executeCommandWithMailbox("UID COPY $setStr", targetMailbox, null)
        executeCommand("UID STORE $setStr +FLAGS.SILENT (\\Deleted)")
        expungeUids(setStr)
    }

    fun uidDeletePermanently(uids: List<Long>) {
        if (uids.isEmpty()) return
        if (selectedReadOnly) {
            throw IllegalStateException("IMAP 唯讀模式已啟用，已阻擋伺服器永久刪除操作。")
        }
        val setStr = compressUidSet(uids)
        executeCommand("UID STORE $setStr +FLAGS.SILENT (\\Deleted)")
        expungeUids(setStr)
    }

    private fun expungeUids(uidSet: String) {
        if ("UIDPLUS" in capabilities) {
            try {
                executeCommand("UID EXPUNGE $uidSet")
                return
            } catch (_: Throwable) {
            }
        }
        executeCommand("EXPUNGE")
    }

    fun appendMessage(mailbox: String, rawMimeBytes: ByteArray, flags: List<String> = listOf("\\Seen")) {
        val tag = nextTag()
        val out = output ?: throw IllegalStateException("IMAP 連線尚未建立")
        val flagStr = flags.joinToString(" ")
        if (isSafeQuotedAscii(mailbox)) {
            out.write(
                "$tag APPEND ${quoteImapString(mailbox)} ($flagStr) {${rawMimeBytes.size}}\r\n"
                    .toByteArray(StandardCharsets.US_ASCII)
            )
            out.flush()
            waitForContinuation()
        } else {
            val mbBytes = mailbox.toByteArray(StandardCharsets.UTF_8)
            out.write("$tag APPEND {${mbBytes.size}}\r\n".toByteArray(StandardCharsets.US_ASCII))
            out.flush()
            waitForContinuation()
            out.write(mbBytes)
            out.write(" ($flagStr) {${rawMimeBytes.size}}\r\n".toByteArray(StandardCharsets.US_ASCII))
            out.flush()
            waitForContinuation()
        }
        out.write(rawMimeBytes)
        out.write("\r\n".toByteArray(StandardCharsets.US_ASCII))
        out.flush()
        readTaggedResponse(tag)
    }

    fun noop() {
        executeCommand("NOOP")
    }

    fun logout() {
        try {
            if (isConnected()) {
                executeCommand("LOGOUT")
            }
        } catch (_: Throwable) {
        } finally {
            close()
        }
    }

    override fun close() {
        selectedMailbox = null
        try {
            socket?.close()
        } catch (_: Throwable) {
        }
        socket = null
        input = null
        output = null
    }

    private fun executeCommandWithMailbox(prefix: String, mailbox: String, suffix: String?): ImapCommandResult {
        val tag = nextTag()
        val tail = if (suffix.isNullOrBlank()) "" else " $suffix"
        if (isSafeQuotedAscii(mailbox)) {
            writeLine("$tag $prefix ${quoteImapString(mailbox)}$tail")
            return readTaggedResponse(tag)
        }
        val mbBytes = mailbox.toByteArray(StandardCharsets.UTF_8)
        val out = output ?: throw IllegalStateException("IMAP 連線尚未建立")
        out.write("$tag $prefix {${mbBytes.size}}\r\n".toByteArray(StandardCharsets.US_ASCII))
        out.flush()
        waitForContinuation()
        out.write(mbBytes)
        out.write("$tail\r\n".toByteArray(StandardCharsets.UTF_8))
        out.flush()
        return readTaggedResponse(tag)
    }

    private fun parseFetchLine(line: ImapLogicalLine): ImapFetchedMessage? {
        val m = FETCH_HEAD_REGEX.find(line.text) ?: return null
        val seqNum = m.groupValues[1].toIntOrNull() ?: 0
        val body = line.text.substring(m.range.last + 1)

        val uid = FETCH_UID_REGEX.find(body)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        val size = FETCH_SIZE_REGEX.find(body)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        val flagsMatch = FETCH_FLAGS_REGEX.find(body)
        val flags = if (flagsMatch != null) {
            flagsMatch.groupValues[1].trim()
                .split(Regex("\\s+"))
                .filter { it.isNotEmpty() }
                .toSet()
        } else {
            emptySet()
        }
        val rawBytes = line.literals.firstOrNull() ?: ByteArray(0)
        return ImapFetchedMessage(
            seqNum = seqNum,
            uid = uid,
            flags = flags,
            size = if (size > 0L) size else rawBytes.size.toLong(),
            rawBytes = rawBytes
        )
    }

    private fun extractImapStringValue(token: String, literals: List<ByteArray>): String? {
        if (token.startsWith(LIT_PREFIX) && token.endsWith(LIT_SUFFIX)) {
            val idx = token.removePrefix(LIT_PREFIX).removeSuffix(LIT_SUFFIX).toIntOrNull() ?: return null
            val bytes = literals.getOrNull(idx) ?: return null
            return String(bytes, StandardCharsets.UTF_8)
        }
        if (token.startsWith("\"") && token.endsWith("\"") && token.length >= 2) {
            return unescapeImapQuoted(token.substring(1, token.length - 1))
        }
        return token
    }

    private fun findClosingQuote(s: String, openIdx: Int): Int {
        var i = openIdx + 1
        while (i < s.length) {
            val ch = s[i]
            if (ch == '\\') {
                i += 2
                continue
            }
            if (ch == '"') return i
            i++
        }
        return -1
    }

    private fun unescapeImapQuoted(s: String): String {
        if (!s.contains('\\')) return s
        val sb = StringBuilder(s.length)
        var i = 0
        while (i < s.length) {
            if (s[i] == '\\' && i + 1 < s.length) {
                sb.append(s[i + 1])
                i += 2
            } else {
                sb.append(s[i])
                i++
            }
        }
        return sb.toString()
    }

    private fun isSafeQuotedAscii(s: String): Boolean {
        for (ch in s) {
            val code = ch.code
            if (code < 0x20 || code > 0x7E) return false
        }
        return true
    }

    private fun quoteImapString(s: String): String {
        val escaped = s.replace("\\", "\\\\").replace("\"", "\\\"")
        return "\"$escaped\""
    }

    companion object {
        private const val LIT_PREFIX = "\u0000LIT"
        private const val LIT_SUFFIX = "\u0000"
        private const val MAX_LITERAL_BYTES = 25 * 1024 * 1024

        private val TRAILING_LITERAL_REGEX = Regex("\\{(\\d+)\\+?\\}$")
        private val CAPABILITY_BRACKET_REGEX = Regex("\\[CAPABILITY\\s+([^\\]]+)\\]", RegexOption.IGNORE_CASE)
        private val EXISTS_REGEX = Regex("^\\*\\s+(\\d+)\\s+EXISTS\\b", RegexOption.IGNORE_CASE)
        private val UIDVALIDITY_REGEX = Regex("\\[UIDVALIDITY\\s+(\\d+)\\]", RegexOption.IGNORE_CASE)
        private val UIDNEXT_REGEX = Regex("\\[UIDNEXT\\s+(\\d+)\\]", RegexOption.IGNORE_CASE)
        private val STATUS_MESSAGES_REGEX = Regex("\\bMESSAGES\\s+(\\d+)", RegexOption.IGNORE_CASE)
        private val STATUS_UNSEEN_REGEX = Regex("\\bUNSEEN\\s+(\\d+)", RegexOption.IGNORE_CASE)
        private val FETCH_HEAD_REGEX = Regex("^\\*\\s+(\\d+)\\s+FETCH\\s*\\(", RegexOption.IGNORE_CASE)
        private val FETCH_UID_REGEX = Regex("\\bUID\\s+(\\d+)", RegexOption.IGNORE_CASE)
        private val FETCH_SIZE_REGEX = Regex("\\bRFC822\\.SIZE\\s+(\\d+)", RegexOption.IGNORE_CASE)
        private val FETCH_FLAGS_REGEX = Regex("\\bFLAGS\\s*\\(([^)]*)\\)", RegexOption.IGNORE_CASE)

        fun compressUidSet(uids: List<Long>): String {
            val sorted = uids.filter { it > 0L }.distinct().sorted()
            if (sorted.isEmpty()) return ""
            val parts = ArrayList<String>()
            var rangeStart = sorted[0]
            var rangeEnd = sorted[0]
            for (i in 1 until sorted.size) {
                val cur = sorted[i]
                if (cur == rangeEnd + 1L) {
                    rangeEnd = cur
                } else {
                    parts.add(if (rangeStart == rangeEnd) "$rangeStart" else "$rangeStart:$rangeEnd")
                    rangeStart = cur
                    rangeEnd = cur
                }
            }
            parts.add(if (rangeStart == rangeEnd) "$rangeStart" else "$rangeStart:$rangeEnd")
            return parts.joinToString(",")
        }
    }
}
