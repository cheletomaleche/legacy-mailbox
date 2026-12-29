package app.legacymailbox.mail

import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.EOFException
import java.io.OutputStream
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.Properties
import java.util.TimeZone
import java.util.UUID
import javax.activation.DataHandler
import javax.mail.Message
import javax.mail.Session
import javax.mail.internet.InternetAddress
import javax.mail.internet.MimeBodyPart
import javax.mail.internet.MimeMessage
import javax.mail.internet.MimeMultipart
import javax.mail.internet.MimeUtility
import javax.mail.util.ByteArrayDataSource

/**
 * Direct SMTP client supporting NONE / STARTTLS / SSL, NTLM (SPA), PLAIN, and LOGIN auth,
 * with RFC 5322 / MIME message construction via Jakarta Mail.
 */
class SmtpClient(
    private val host: String,
    private val port: Int,
    private val security: SecurityMode,
    private val trustSelfSigned: Boolean,
    private val allowLegacyTls: Boolean = false,
    private val connectTimeoutMs: Int = 12_000,
    private val commandTimeoutMs: Int = 35_000
) : Closeable {

    private var socket: Socket? = null
    private var input: BufferedInputStream? = null
    private var output: OutputStream? = null
    private var ehloLines: List<String> = emptyList()

    /** True once the MIME body transmission starts after `354`; used to prevent duplicate retries. */
    var dataPhaseStarted: Boolean = false
        private set

    data class SmtpReply(val code: Int, val lines: List<String>) {
        val text: String get() = lines.joinToString("\n")
        val firstMessage: String
            get() {
                val first = lines.firstOrNull() ?: return ""
                return if (first.length > 4) first.substring(4).trim() else ""
            }
    }

    private fun attachSocket(sock: Socket) {
        socket = sock
        input = BufferedInputStream(sock.getInputStream(), 16 * 1024)
        output = BufferedOutputStream(sock.getOutputStream(), 32 * 1024)
    }

    private fun readLineUtf8(): String {
        val inp = input ?: throw IllegalStateException("SMTP 連線尚未建立")
        val baos = ByteArrayOutputStream(128)
        var prev = -1
        while (true) {
            val b = inp.read()
            if (b == -1) {
                if (baos.size() == 0) {
                    throw EOFException("SMTP 伺服器意外中斷連線")
                }
                break
            }
            if (b == '\n'.code) {
                val arr = baos.toByteArray()
                val trimmed = if (prev == '\r'.code && arr.isNotEmpty()) arr.copyOf(arr.size - 1) else arr
                return String(trimmed, StandardCharsets.UTF_8)
            }
            baos.write(b)
            prev = b
        }
        return String(baos.toByteArray(), StandardCharsets.UTF_8)
    }

    private fun readReply(): SmtpReply {
        val lines = mutableListOf<String>()
        var code = -1
        while (true) {
            val line = readLineUtf8()
            lines.add(line)
            if (line.length >= 3) {
                code = line.substring(0, 3).toIntOrNull() ?: code
            }
            // Multiline SMTP responses have '-' at index 3; final line has ' ' or length == 3
            if (line.length < 4 || line[3] != '-') {
                break
            }
        }
        return SmtpReply(code, lines)
    }

    private fun sendCommand(cmd: String): SmtpReply {
        val out = output ?: throw IllegalStateException("SMTP 連線尚未建立")
        out.write("$cmd\r\n".toByteArray(StandardCharsets.UTF_8))
        out.flush()
        return readReply()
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

        val greeting = readReply()
        if (greeting.code != 220) {
            throw IllegalStateException("SMTP 伺服器握手失敗：${greeting.text}")
        }

        val ehlo1 = sendCommand("EHLO legacymailbox.local")
        if (ehlo1.code != 250) {
            val helo = sendCommand("HELO legacymailbox.local")
            if (helo.code != 250) {
                throw IllegalStateException("SMTP EHLO/HELO 失敗：${ehlo1.text}")
            }
            ehloLines = helo.lines
        } else {
            ehloLines = ehlo1.lines
        }

        if (security == SecurityMode.STARTTLS) {
            val startTlsReply = sendCommand("STARTTLS")
            if (startTlsReply.code != 220) {
                throw IllegalStateException("SMTP STARTTLS 失敗：${startTlsReply.text}")
            }
            val upgraded = MailSocketFactory.upgradeToTls(
                rawSocket = sock,
                host = host,
                port = port,
                trustSelfSigned = trustSelfSigned,
                allowLegacyTls = allowLegacyTls,
                readTimeoutMs = commandTimeoutMs
            )
            attachSocket(upgraded)

            val ehlo2 = sendCommand("EHLO legacymailbox.local")
            if (ehlo2.code != 250) {
                throw IllegalStateException("SMTP TLS 升級後 EHLO 失敗：${ehlo2.text}")
            }
            ehloLines = ehlo2.lines
        }
    }

    private fun advertisedAuthMechs(): Set<String> {
        val mechs = mutableSetOf<String>()
        for (line in ehloLines) {
            val upper = line.uppercase(Locale.ROOT)
            val idx = upper.indexOf("AUTH")
            if (idx >= 0) {
                val tail = upper.substring(idx + 4).trim().removePrefix("=").trim()
                for (token in tail.split(Regex("\\s+"))) {
                    if (token.isNotEmpty()) mechs.add(token)
                }
            }
        }
        return mechs
    }

    fun authenticate(user: String, pass: String, useSpa: Boolean) {
        if (user.contains('\r') || user.contains('\n') || pass.contains('\r') || pass.contains('\n')) {
            throw IllegalArgumentException("帳號或密碼包含不合法的換行字元")
        }

        if (useSpa) {
            authenticateNtlm(user, pass)
            return
        }

        val mechs = advertisedAuthMechs()
        if (mechs.contains("PLAIN") || (!mechs.contains("LOGIN") && mechs.isEmpty())) {
            val plainPayload = "\u0000$user\u0000$pass".toByteArray(StandardCharsets.UTF_8)
            val reply = sendCommand("AUTH PLAIN ${Base64Codec.encode(plainPayload)}")
            if (reply.code == 235) return
            // Fallback to AUTH LOGIN if PLAIN was rejected as unrecognized mechanism
            if (reply.code != 504 && reply.code != 500 && reply.code != 502) {
                throw IllegalStateException(reply.text.ifEmpty { "SMTP 帳號或密碼驗證失敗" })
            }
        }

        authenticateLogin(user, pass)
    }

    private fun authenticateNtlm(user: String, pass: String) {
        val type1 = NtlmAuth.createType1Base64()
        var challengeReply = sendCommand("AUTH NTLM $type1")

        // Fallback to 2-step AUTH NTLM if server requires separate Type 1 line
        if (challengeReply.code != 334 && (challengeReply.code == 501 || challengeReply.code == 504)) {
            val initReply = sendCommand("AUTH NTLM")
            if (initReply.code != 334) {
                throw IllegalStateException(initReply.text.ifEmpty { "SMTP 伺服器不支援 NTLM 驗證" })
            }
            challengeReply = sendCommand(type1)
        }

        if (challengeReply.code != 334) {
            throw IllegalStateException(challengeReply.text.ifEmpty { "SMTP 伺服器不支援 NTLM 驗證" })
        }

        val challengeB64 = challengeReply.firstMessage
        val type3 = NtlmAuth.createType3Base64(challengeB64, user, pass)
        val authReply = sendCommand(type3)
        if (authReply.code != 235) {
            throw IllegalStateException(authReply.text.ifEmpty { "SMTP NTLM 帳號或密碼驗證失敗" })
        }
    }

    private fun authenticateLogin(user: String, pass: String) {
        val r1 = sendCommand("AUTH LOGIN")
        if (r1.code != 334) {
            throw IllegalStateException(r1.text.ifEmpty { "SMTP 不支援 LOGIN 驗證" })
        }
        val r2 = sendCommand(Base64Codec.encode(user.toByteArray(StandardCharsets.UTF_8)))
        if (r2.code != 334) {
            throw IllegalStateException(r2.text.ifEmpty { "SMTP 帳號驗證失敗" })
        }
        val r3 = sendCommand(Base64Codec.encode(pass.toByteArray(StandardCharsets.UTF_8)))
        if (r3.code != 235) {
            throw IllegalStateException(r3.text.ifEmpty { "SMTP 帳號或密碼驗證失敗" })
        }
    }

    fun verify(user: String, pass: String, useAuth: Boolean, useSpa: Boolean) {
        connect()
        if (useAuth) {
            authenticate(user, pass, useSpa)
        }
        quit()
    }

    fun sendRawMessage(
        fromEmail: String,
        envelopeRecipients: List<String>,
        rawMimeBytes: ByteArray
    ) {
        val mailFrom = sendCommand("MAIL FROM:<$fromEmail>")
        if (mailFrom.code !in 200..299) {
            throw IllegalStateException("SMTP MAIL FROM 失敗：${mailFrom.text}")
        }

        for (rcpt in envelopeRecipients) {
            val r = sendCommand("RCPT TO:<$rcpt>")
            if (r.code !in 200..299) {
                throw IllegalStateException("SMTP 收件者 $rcpt 被拒絕：${r.text}")
            }
        }

        val dataStart = sendCommand("DATA")
        if (dataStart.code != 354) {
            throw IllegalStateException("SMTP DATA 指令失敗：${dataStart.text}")
        }

        val out = output ?: throw IllegalStateException("SMTP 連線尚未建立")
        val stuffed = dotStuffToCrlf(rawMimeBytes)
        if (stuffed.size > 2 * 1024 * 1024) {
            try {
                socket?.soTimeout = maxOf(commandTimeoutMs, 120_000)
            } catch (_: Exception) {
            }
        }
        dataPhaseStarted = true
        out.write(stuffed)
        if (!endsWithCrlf(stuffed)) {
            out.write("\r\n".toByteArray(StandardCharsets.US_ASCII))
        }
        out.write(".\r\n".toByteArray(StandardCharsets.US_ASCII))
        out.flush()

        val dataEnd = readReply()
        if (dataEnd.code !in 200..299) {
            throw IllegalStateException("SMTP 寄送失敗：${dataEnd.text}")
        }
    }

    fun quit() {
        val sock = socket ?: return
        if (sock.isClosed) return
        try {
            // Cap QUIT reply wait so a slow server never stalls after 250 OK already accepted the mail
            sock.soTimeout = 2_000
            sendCommand("QUIT")
        } catch (_: Exception) {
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
        input = null
        output = null
    }

    companion object {
        private const val MAX_TOTAL_ATTACHMENT_BYTES = 25 * 1024 * 1024

        private fun endsWithCrlf(data: ByteArray): Boolean {
            return data.size >= 2 &&
                data[data.size - 2] == '\r'.code.toByte() &&
                data[data.size - 1] == '\n'.code.toByte()
        }

        internal fun dotStuffToCrlf(raw: ByteArray): ByteArray {
            val out = ByteArrayOutputStream(raw.size + 64)
            var atLineStart = true
            var i = 0
            while (i < raw.size) {
                val b = raw[i]
                if (atLineStart && b == '.'.code.toByte()) {
                    out.write('.'.code)
                }
                if (b == '\r'.code.toByte()) {
                    out.write('\r'.code)
                    if (i + 1 < raw.size && raw[i + 1] == '\n'.code.toByte()) {
                        out.write('\n'.code)
                        i++
                    } else {
                        out.write('\n'.code)
                    }
                    atLineStart = true
                } else if (b == '\n'.code.toByte()) {
                    out.write('\r'.code)
                    out.write('\n'.code)
                    atLineStart = true
                } else {
                    out.write(b.toInt())
                    atLineStart = false
                }
                i++
            }
            return out.toByteArray()
        }

        fun buildMimeMessage(
            fromEmail: String,
            to: List<String>,
            cc: List<String>,
            subject: String,
            body: String,
            inReplyTo: String?,
            references: List<String>?,
            attachments: List<ComposeAttachmentPayload>
        ): Pair<String, ByteArray> {
            val domain = fromEmail.substringAfter("@", "example.com").ifBlank { "example.com" }
            val generatedMsgId = "<${UUID.randomUUID()}@$domain>"

            val session = Session.getInstance(Properties())
            val msg = object : MimeMessage(session) {
                override fun updateMessageID() {
                    setHeader("Message-ID", generatedMsgId)
                }
            }

            msg.setFrom(InternetAddress(fromEmail))
            msg.setRecipients(Message.RecipientType.TO, to.map { InternetAddress(it) }.toTypedArray())
            if (cc.isNotEmpty()) {
                msg.setRecipients(Message.RecipientType.CC, cc.map { InternetAddress(it) }.toTypedArray())
            }
            // Note: BCC is intentionally omitted from MIME headers and passed only in SMTP RCPT TO envelope.
            msg.setSubject(subject, "UTF-8")
            msg.sentDate = Date()
            if (!inReplyTo.isNullOrBlank()) {
                msg.setHeader("In-Reply-To", inReplyTo.trim())
            }
            if (!references.isNullOrEmpty()) {
                msg.setHeader("References", references.joinToString(" "))
            }

            if (attachments.isEmpty()) {
                msg.setText(body, "UTF-8", "plain")
            } else {
                var totalBytes = 0
                val multipart = MimeMultipart("mixed")

                val textPart = MimeBodyPart()
                textPart.setText(body, "UTF-8", "plain")
                multipart.addBodyPart(textPart)

                for (att in attachments) {
                    val bytes = Base64Codec.decode(att.base64Content)
                    totalBytes += bytes.size
                    if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
                        throw IllegalArgumentException("附件總大小不可超過 25 MB")
                    }
                    val safeName = MailValidation.sanitizeDownloadFilename(att.filename)
                    val contentType = att.contentType.ifBlank { "application/octet-stream" }
                    val attPart = MimeBodyPart()
                    attPart.dataHandler = DataHandler(ByteArrayDataSource(bytes, contentType))
                    attPart.fileName = MimeUtility.encodeText(safeName, "UTF-8", "B")
                    attPart.disposition = MimeBodyPart.ATTACHMENT
                    multipart.addBodyPart(attPart)
                }

                msg.setContent(multipart)
            }

            msg.saveChanges()
            val baos = ByteArrayOutputStream(4096)
            msg.writeTo(baos)
            return generatedMsgId to baos.toByteArray()
        }

        fun isoNowUtc(): String {
            val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            fmt.timeZone = TimeZone.getTimeZone("UTC")
            return fmt.format(Date())
        }
    }
}
