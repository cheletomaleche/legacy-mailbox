package app.legacymailbox.mail

import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.EOFException
import java.io.InputStream
import java.io.OutputStream
import java.net.Socket
import java.nio.charset.StandardCharsets

/**
 * Strictly read-only RFC 1939 POP3 client supporting NONE / STARTTLS (STLS) / SSL
 * and NTLM (SPA) or USER/PASS authentication. Never sends DELE.
 */
class Pop3Client(
    private val host: String,
    private val port: Int,
    private val security: SecurityMode,
    private val trustSelfSigned: Boolean,
    private val allowLegacyTls: Boolean = false,
    private val connectTimeoutMs: Int = 15_000,
    private val commandTimeoutMs: Int = 30_000
) : Closeable {

    private var socket: Socket? = null
    private var rawInput: InputStream? = null
    private var output: OutputStream? = null

    // Unsynchronized 32 KB chunk buffer eliminates per-byte monitor locks & allocations
    private val readBuf = ByteArray(32 * 1024)
    private var bufPos = 0
    private var bufLen = 0
    private val reusableLineBuf = FastByteArrayBuffer(512)

    private class FastByteArrayBuffer(initialCapacity: Int) : ByteArrayOutputStream(initialCapacity) {
        fun rawBuffer(): ByteArray = buf
        fun length(): Int = count
    }

    data class Pop3Response(val statusLine: String, val payload: ByteArray)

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

        val greeting = readLineUtf8()
        if (!greeting.startsWith("+OK")) {
            throw IllegalStateException("POP3 伺服器握手失敗：$greeting")
        }

        if (security == SecurityMode.STARTTLS) {
            sendCommand("STLS", multiline = false)
            val upgraded = MailSocketFactory.upgradeToTls(
                rawSocket = sock,
                host = host,
                port = port,
                trustSelfSigned = trustSelfSigned,
                allowLegacyTls = allowLegacyTls,
                readTimeoutMs = commandTimeoutMs
            )
            attachSocket(upgraded)
        }
    }

    private fun attachSocket(sock: Socket) {
        socket = sock
        rawInput = sock.getInputStream()
        output = sock.getOutputStream()
        bufPos = 0
        bufLen = 0
    }

    private fun refillBuffer(): Boolean {
        val inp = rawInput ?: throw IllegalStateException("POP3 連線尚未建立")
        bufPos = 0
        val n = inp.read(readBuf, 0, readBuf.size)
        if (n <= 0) {
            bufLen = 0
            return false
        }
        bufLen = n
        return true
    }

    /**
     * Reads one line up to '\n' into [reusableLineBuf] (stripping trailing '\r') with bulk chunk copies.
     */
    private fun readLineIntoReusableBuffer(): Int {
        reusableLineBuf.reset()
        while (true) {
            if (bufPos >= bufLen) {
                if (!refillBuffer()) {
                    if (reusableLineBuf.length() == 0) {
                        throw EOFException("POP3 伺服器意外中斷連線")
                    }
                    break
                }
            }
            val start = bufPos
            var idx = start
            while (idx < bufLen && readBuf[idx] != LF_BYTE) {
                idx++
            }
            if (idx > start) {
                reusableLineBuf.write(readBuf, start, idx - start)
            }
            if (idx < bufLen && readBuf[idx] == LF_BYTE) {
                bufPos = idx + 1
                break
            } else {
                bufPos = bufLen
            }
        }
        var len = reusableLineBuf.length()
        if (len > 0 && reusableLineBuf.rawBuffer()[len - 1] == CR_BYTE) {
            len--
        }
        return len
    }

    private fun readLineUtf8(): String {
        val len = readLineIntoReusableBuffer()
        return String(reusableLineBuf.rawBuffer(), 0, len, StandardCharsets.UTF_8)
    }

    private fun sendCommand(cmd: String, multiline: Boolean = false, expectedCapacity: Int = 8192): Pop3Response {
        val out = output ?: throw IllegalStateException("POP3 連線尚未建立")
        out.write("$cmd\r\n".toByteArray(StandardCharsets.UTF_8))
        out.flush()

        val statusLine = readLineUtf8()
        if (statusLine.startsWith("-ERR", ignoreCase = true)) {
            val errMsg = statusLine.replace(ERR_PREFIX_REGEX, "").trim()
            throw IllegalStateException(errMsg.ifEmpty { "POP3 指令被伺服器拒絕" })
        }

        if (!multiline) {
            return Pop3Response(statusLine, ByteArray(0))
        }

        val payloadOut = ByteArrayOutputStream(expectedCapacity.coerceIn(4096, 512 * 1024))
        while (true) {
            val len = readLineIntoReusableBuffer()
            val raw = reusableLineBuf.rawBuffer()
            if (len == 1 && raw[0] == DOT_BYTE) {
                break
            }
            // RFC 1939 dot-unstuffing: leading ".." becomes "."
            if (len >= 2 && raw[0] == DOT_BYTE && raw[1] == DOT_BYTE) {
                payloadOut.write(raw, 1, len - 1)
            } else if (len > 0) {
                payloadOut.write(raw, 0, len)
            }
            payloadOut.write(CR_INT)
            payloadOut.write(LF_INT)
        }
        return Pop3Response(statusLine, payloadOut.toByteArray())
    }

    fun login(user: String, pass: String, useSpa: Boolean = false) {
        if (user.contains('\r') || user.contains('\n') || pass.contains('\r') || pass.contains('\n')) {
            throw IllegalArgumentException("帳號或密碼包含不合法的換行字元")
        }
        if (useSpa) {
            val step1 = sendCommand("AUTH NTLM", multiline = false)
            if (!step1.statusLine.startsWith("+")) {
                throw IllegalStateException("POP3 伺服器不支援安全密碼驗證（SPA / NTLM）：${step1.statusLine}")
            }
            val type1 = NtlmAuth.createType1Base64()
            val step2 = sendCommand(type1, multiline = false)
            if (!step2.statusLine.startsWith("+")) {
                throw IllegalStateException("POP3 NTLM 握手失敗：${step2.statusLine}")
            }
            val type2B64 = step2.statusLine.replace(PLUS_PREFIX_REGEX, "").trim()
            val type3 = NtlmAuth.createType3Base64(type2B64, user, pass)
            val step3 = sendCommand(type3, multiline = false)
            if (!step3.statusLine.startsWith("+OK")) {
                val msg = step3.statusLine.replace(ERR_PREFIX_REGEX, "").trim()
                throw IllegalStateException(msg.ifEmpty { "POP3 安全密碼驗證（SPA）失敗" })
            }
            return
        }

        sendCommand("USER $user", multiline = false)
        sendCommand("PASS $pass", multiline = false)
    }

    fun stat(): Pair<Int, Long> {
        val res = sendCommand("STAT", multiline = false)
        val parts = res.statusLine.trim().split(WHITESPACE_REGEX)
        val count = parts.getOrNull(1)?.toIntOrNull() ?: 0
        val totalSize = parts.getOrNull(2)?.toLongOrNull() ?: 0L
        return count to totalSize
    }

    fun list(): Map<Int, Long> {
        val res = sendCommand("LIST", multiline = true, expectedCapacity = 16 * 1024)
        val map = LinkedHashMap<Int, Long>(256)
        val text = String(res.payload, StandardCharsets.UTF_8)
        var start = 0
        val len = text.length
        while (start < len) {
            var end = text.indexOf('\n', start)
            if (end < 0) end = len
            var lineEnd = end
            if (lineEnd > start && text[lineEnd - 1] == '\r') lineEnd--
            var s = start
            while (s < lineEnd && text[s] <= ' ') s++
            if (s < lineEnd) {
                var sp = s
                while (sp < lineEnd && text[sp] > ' ') sp++
                if (sp > s && sp < lineEnd) {
                    val num = text.substring(s, sp).toIntOrNull()
                    if (num != null) {
                        var s2 = sp
                        while (s2 < lineEnd && text[s2] <= ' ') s2++
                        var e2 = s2
                        while (e2 < lineEnd && text[e2] > ' ') e2++
                        val size = if (e2 > s2) text.substring(s2, e2).toLongOrNull() ?: 0L else 0L
                        map[num] = size
                    }
                }
            }
            start = end + 1
        }
        return map
    }

    fun listSingle(msgNum: Int): Long? {
        return try {
            val res = sendCommand("LIST $msgNum", multiline = false)
            val parts = res.statusLine.trim().split(WHITESPACE_REGEX)
            parts.getOrNull(2)?.toLongOrNull()
        } catch (_: Exception) {
            null
        }
    }

    fun uidl(): Map<Int, String> {
        return try {
            val res = sendCommand("UIDL", multiline = true, expectedCapacity = 32 * 1024)
            val map = LinkedHashMap<Int, String>(256)
            val text = String(res.payload, StandardCharsets.UTF_8)
            var start = 0
            val len = text.length
            while (start < len) {
                var end = text.indexOf('\n', start)
                if (end < 0) end = len
                var lineEnd = end
                if (lineEnd > start && text[lineEnd - 1] == '\r') lineEnd--
                var s = start
                while (s < lineEnd && text[s] <= ' ') s++
                if (s < lineEnd) {
                    var sp = s
                    while (sp < lineEnd && text[sp] > ' ') sp++
                    if (sp > s && sp < lineEnd) {
                        val num = text.substring(s, sp).toIntOrNull()
                        if (num != null) {
                            var s2 = sp
                            while (s2 < lineEnd && text[s2] <= ' ') s2++
                            var e2 = lineEnd
                            while (e2 > s2 && text[e2 - 1] <= ' ') e2--
                            if (e2 > s2) {
                                map[num] = text.substring(s2, e2)
                            }
                        }
                    }
                }
                start = end + 1
            }
            map
        } catch (_: Exception) {
            emptyMap()
        }
    }

    fun uidlSingle(msgNum: Int): String? {
        return try {
            val res = sendCommand("UIDL $msgNum", multiline = false)
            val line = res.statusLine.trim()
            if (!line.startsWith("+OK", ignoreCase = true)) return null
            val parts = line.split(WHITESPACE_REGEX, limit = 3)
            parts.getOrNull(2)?.trim()?.takeIf { it.isNotEmpty() }
        } catch (_: Exception) {
            null
        }
    }

    fun top(msgNum: Int, lines: Int = 40): ByteArray {
        return sendCommand("TOP $msgNum $lines", multiline = true, expectedCapacity = 16 * 1024).payload
    }

    fun retr(msgNum: Int, expectedSizeHint: Int = 32 * 1024): ByteArray {
        return sendCommand("RETR $msgNum", multiline = true, expectedCapacity = expectedSizeHint).payload
    }

    fun isConnected(): Boolean {
        val sock = socket ?: return false
        return !sock.isClosed && sock.isConnected
    }

    fun quit() {
        val sock = socket ?: return
        if (sock.isClosed) return
        try {
            sendCommand("QUIT", multiline = false)
        } catch (_: Exception) {
            // Ignore quit errors on closing connections
        } finally {
            close()
        }
    }

    override fun close() {
        try {
            socket?.close()
        } catch (_: Exception) {
        }
        socket = null
        rawInput = null
        output = null
        bufPos = 0
        bufLen = 0
    }

    companion object {
        private const val CR_INT = '\r'.code
        private const val LF_INT = '\n'.code
        private const val CR_BYTE = '\r'.code.toByte()
        private const val LF_BYTE = '\n'.code.toByte()
        private const val DOT_BYTE = '.'.code.toByte()
        private val ERR_PREFIX_REGEX = Regex("^-ERR\\s*", RegexOption.IGNORE_CASE)
        private val PLUS_PREFIX_REGEX = Regex("^\\+\\s*")
        private val WHITESPACE_REGEX = Regex("\\s+")
    }
}
