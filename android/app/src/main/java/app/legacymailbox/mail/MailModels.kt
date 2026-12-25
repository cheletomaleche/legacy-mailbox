package app.legacymailbox.mail

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

enum class SecurityMode {
    NONE,
    STARTTLS,
    SSL;

    companion object {
        fun fromString(raw: String?): SecurityMode = when (raw?.trim()?.uppercase(Locale.ROOT)) {
            "STARTTLS" -> STARTTLS
            "SSL" -> SSL
            else -> NONE
        }
    }
}

enum class IncomingProtocol {
    POP3,
    IMAP;

    companion object {
        fun fromString(raw: String?): IncomingProtocol = when (raw?.trim()?.uppercase(Locale.ROOT)) {
            "IMAP" -> IMAP
            else -> POP3
        }
    }
}

data class MailLoginPayload(
    val username: String,
    val email: String,
    val password: String,
    val pop3Host: String,
    val pop3Port: Int,
    val pop3Security: SecurityMode,
    val pop3UseSpa: Boolean,
    val smtpHost: String,
    val smtpPort: Int,
    val smtpSecurity: SecurityMode,
    val smtpAuth: Boolean,
    val smtpUseSpa: Boolean,
    val trustSelfSigned: Boolean,
    val fetchLimit: Int,
    val incomingProtocol: IncomingProtocol = IncomingProtocol.POP3,
    val allowLegacyTls: Boolean = false,
    val imapReadOnly: Boolean = false
) {
    fun toPublicConfigJson(): JSONObject = JSONObject().apply {
        put("username", username)
        put("email", email)
        put("incomingProtocol", incomingProtocol.name)
        put("pop3Host", pop3Host)
        put("pop3Port", pop3Port)
        put("pop3Security", pop3Security.name)
        put("pop3UseSpa", pop3UseSpa)
        put("smtpHost", smtpHost)
        put("smtpPort", smtpPort)
        put("smtpSecurity", smtpSecurity.name)
        put("smtpAuth", smtpAuth)
        put("smtpUseSpa", smtpUseSpa)
        put("trustSelfSigned", trustSelfSigned)
        put("allowLegacyTls", allowLegacyTls)
        put("imapReadOnly", imapReadOnly)
        put("fetchLimit", fetchLimit)
    }

    fun toFullJson(): JSONObject = toPublicConfigJson().apply {
        put("password", password)
    }
}

data class ImapFolderInfo(
    val name: String,
    val displayName: String,
    val delimiter: String,
    val role: String,
    val selectable: Boolean,
    val totalCount: Int? = null,
    val unreadCount: Int? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("name", name)
        put("displayName", displayName)
        put("delimiter", delimiter)
        put("role", role)
        put("selectable", selectable)
        if (totalCount != null) put("totalCount", totalCount)
        if (unreadCount != null) put("unreadCount", unreadCount)
    }
}

data class MailAddress(
    val name: String,
    val address: String
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("name", name)
        put("address", address)
    }
}

data class MailAttachmentMeta(
    val index: Int,
    val filename: String,
    val contentType: String,
    val size: Int,
    val isInline: Boolean
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("index", index)
        put("filename", filename)
        put("contentType", contentType)
        put("size", size)
        put("isInline", isInline)
    }
}

data class CachedAttachment(
    val filename: String,
    val contentType: String,
    val content: ByteArray
)

data class MailSummary(
    val uid: String,
    val msgNum: Int,
    val from: MailAddress,
    val to: List<MailAddress>,
    val cc: List<MailAddress>,
    val subject: String,
    val dateIso: String,
    val snippet: String,
    val size: Long,
    val hasAttachments: Boolean,
    val attachmentCount: Int,
    val isPartial: Boolean,
    val messageId: String?,
    val folder: String? = null,
    val isSeen: Boolean? = null,
    val isFlagged: Boolean? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("uid", uid)
        put("msgNum", msgNum)
        put("from", from.toJson())
        put("to", JSONArray().apply { to.forEach { put(it.toJson()) } })
        put("cc", JSONArray().apply { cc.forEach { put(it.toJson()) } })
        put("subject", subject)
        put("dateIso", dateIso)
        put("snippet", snippet)
        put("size", size)
        put("hasAttachments", hasAttachments)
        put("attachmentCount", attachmentCount)
        put("isPartial", isPartial)
        if (!messageId.isNullOrBlank()) put("messageId", messageId)
        if (!folder.isNullOrBlank()) put("folder", folder)
        if (isSeen != null) put("isSeen", isSeen)
        if (isFlagged != null) put("isFlagged", isFlagged)
    }
}

data class MailDetail(
    val summary: MailSummary,
    val textBody: String,
    val sanitizedHtml: String?,
    val attachments: List<MailAttachmentMeta>,
    val replyTo: MailAddress?,
    val references: List<String>?
) {
    fun toJson(): JSONObject = summary.toJson().apply {
        put("textBody", textBody)
        put("sanitizedHtml", sanitizedHtml ?: JSONObject.NULL)
        put("attachments", JSONArray().apply { attachments.forEach { put(it.toJson()) } })
        if (replyTo != null) put("replyTo", replyTo.toJson())
        if (!references.isNullOrEmpty()) {
            put("references", JSONArray().apply { references.forEach { put(it) } })
        }
    }
}

data class CachedMessageEntry(
    val detail: MailDetail,
    val attachments: List<CachedAttachment>,
    val cachedAt: Long
)

data class ProtocolCheckResult(
    val ok: Boolean,
    val message: String,
    val messageCount: Int? = null,
    val hint: String? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("ok", ok)
        put("message", message)
        if (messageCount != null) put("messageCount", messageCount)
        if (!hint.isNullOrBlank()) put("hint", hint)
    }
}

data class ConnectionTestResult(
    val pop3: ProtocolCheckResult,
    val smtp: ProtocolCheckResult
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("pop3", pop3.toJson())
        put("smtp", smtp.toJson())
    }
}

data class ComposeAttachmentPayload(
    val filename: String,
    val contentType: String,
    val base64Content: String,
    val size: Int
)

data class SendMailPayload(
    val to: String,
    val cc: String?,
    val bcc: String?,
    val subject: String,
    val body: String,
    val inReplyTo: String?,
    val references: List<String>?,
    val attachments: List<ComposeAttachmentPayload>
)

data class SendMailResult(
    val messageId: String,
    val sentAt: String,
    val to: List<String>,
    val cc: List<String>,
    val bcc: List<String>
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("ok", true)
        put("messageId", messageId)
        put("sentAt", sentAt)
        put("to", JSONArray(to))
        put("cc", JSONArray(cc))
        put("bcc", JSONArray(bcc))
    }
}

object MailValidation {
    private val EMAIL_SIMPLE_REGEX = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")
    private val ALLOWED_WELL_KNOWN_PORTS = setOf(25, 110, 143, 465, 587, 993, 995)

    fun assertValidMailHost(rawHost: String): String {
        val host = rawHost.trim()
        if (host.isEmpty() || host.length > 253) {
            throw IllegalArgumentException("請輸入有效的郵件伺服器主機名稱")
        }
        if (host.contains("://") || host.contains("/") || host.any { it.isWhitespace() } ||
            host.contains('\r') || host.contains('\n')
        ) {
            throw IllegalArgumentException("主機名稱格式不正確：$host")
        }
        return host
    }

    fun assertSafeMailPort(rawPort: Int, label: String): Int {
        if (rawPort < 1 || rawPort > 65535) {
            throw IllegalArgumentException("${label}連接埠無效")
        }
        if (rawPort < 1024 && rawPort !in ALLOWED_WELL_KNOWN_PORTS) {
            throw IllegalArgumentException("${label}僅支援標準郵件連接埠（25/110/143/465/587/993/995）或 1024 以上連接埠")
        }
        return rawPort
    }

    fun validateLoginPayload(json: JSONObject, fallbackPassword: String? = null): MailLoginPayload {
        val rawUsername = json.optString("username", "").trim()
        val rawEmail = json.optString("email", "").trim()
        val suppliedPassword = json.optString("password", "")
        val password = suppliedPassword.ifEmpty { fallbackPassword ?: "" }

        val incomingProtocol = IncomingProtocol.fromString(json.optString("incomingProtocol", "POP3"))
        val pop3Host = assertValidMailHost(json.optString("pop3Host", "").ifBlank { "example.com" })
        val smtpHost = assertValidMailHost(json.optString("smtpHost", "").ifBlank { "example.com" })

        var username = rawUsername
        var email = rawEmail

        if (username.isEmpty() && email.isNotEmpty()) {
            username = if (email.contains("@")) email.substringBefore("@") else email
        }
        if (username.isEmpty()) {
            throw IllegalArgumentException("請輸入您的登入帳號")
        }
        if (username.contains('\r') || username.contains('\n')) {
            throw IllegalArgumentException("帳號包含不合法字元")
        }
        if (password.isEmpty()) {
            throw IllegalArgumentException("請輸入信箱密碼")
        }

        if (email.isEmpty()) {
            if (username.contains("@")) {
                email = username
                val localPart = username.substringBefore("@")
                val domainPart = username.substringAfter("@")
                if (domainPart.equals(pop3Host, ignoreCase = true)) {
                    username = localPart
                }
            } else {
                val bareUser = if (username.contains("\\")) username.substringAfter("\\") else username
                val domainHost = pop3Host.replace(Regex("^(pop|pop3|imap|mail)\\.", RegexOption.IGNORE_CASE), "")
                email = "$bareUser@${domainHost.ifBlank { pop3Host }}"
            }
        } else if (!EMAIL_SIMPLE_REGEX.matches(email)) {
            throw IllegalArgumentException("寄件電子郵件格式不正確")
        }

        val defaultIncomingPort = if (incomingProtocol == IncomingProtocol.IMAP) 993 else 110
        val incomingLabel = if (incomingProtocol == IncomingProtocol.IMAP) "IMAP " else "POP3 "
        val pop3Port = assertSafeMailPort(json.optInt("pop3Port", defaultIncomingPort), incomingLabel)
        val smtpPort = assertSafeMailPort(json.optInt("smtpPort", 587), "SMTP ")
        val pop3Security = SecurityMode.fromString(json.optString("pop3Security", "NONE"))
        val smtpSecurity = SecurityMode.fromString(json.optString("smtpSecurity", "NONE"))
        val pop3UseSpa = json.optBoolean("pop3UseSpa", true)
        val smtpAuth = json.optBoolean("smtpAuth", true)
        val smtpUseSpa = json.optBoolean("smtpUseSpa", true)
        val trustSelfSigned = json.optBoolean("trustSelfSigned", true)
        val allowLegacyTls = json.optBoolean("allowLegacyTls", false)
        val imapReadOnly = json.optBoolean("imapReadOnly", false)
        val fetchLimit = json.optInt("fetchLimit", 30).coerceIn(5, 50)

        return MailLoginPayload(
            username = username,
            email = email,
            password = password,
            pop3Host = pop3Host,
            pop3Port = pop3Port,
            pop3Security = pop3Security,
            pop3UseSpa = pop3UseSpa,
            smtpHost = smtpHost,
            smtpPort = smtpPort,
            smtpSecurity = smtpSecurity,
            smtpAuth = smtpAuth,
            smtpUseSpa = smtpUseSpa,
            trustSelfSigned = trustSelfSigned,
            fetchLimit = fetchLimit,
            incomingProtocol = incomingProtocol,
            allowLegacyTls = allowLegacyTls,
            imapReadOnly = imapReadOnly
        )
    }

    fun parseSendMailPayload(json: JSONObject): SendMailPayload {
        val attachments = mutableListOf<ComposeAttachmentPayload>()
        val arr = json.optJSONArray("attachments")
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                val base64 = item.optString("base64Content", "")
                if (base64.isEmpty()) continue
                attachments.add(
                    ComposeAttachmentPayload(
                        filename = item.optString("filename", "attachment-${i + 1}"),
                        contentType = item.optString("contentType", "application/octet-stream"),
                        base64Content = base64,
                        size = item.optInt("size", 0)
                    )
                )
            }
        }

        val references = mutableListOf<String>()
        val refsArr = json.optJSONArray("references")
        if (refsArr != null) {
            for (i in 0 until refsArr.length()) {
                val r = refsArr.optString(i, "").trim()
                if (r.isNotEmpty()) references.add(r)
            }
        }

        return SendMailPayload(
            to = json.optString("to", ""),
            cc = json.optString("cc", "").ifBlank { null },
            bcc = json.optString("bcc", "").ifBlank { null },
            subject = json.optString("subject", ""),
            body = json.optString("body", ""),
            inReplyTo = json.optString("inReplyTo", "").ifBlank { null },
            references = references.ifEmpty { null },
            attachments = attachments
        )
    }

    fun parseRecipientList(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return emptyList()
        return raw.split(Regex("[,;，；\\s]+"))
            .map { it.trim() }
            .filter { it.isNotEmpty() }
    }

    fun isValidEmailAddress(addr: String): Boolean = EMAIL_SIMPLE_REGEX.matches(addr)

    fun sanitizeDownloadFilename(name: String?): String {
        val cleaned = (name ?: "attachment")
            .replace(Regex("[\\r\\n\\u0000\\\\/:*?\"<>|]"), "_")
            .trim()
        return cleaned.take(180).ifEmpty { "attachment" }
    }

    fun formatFriendlyNetworkError(err: Throwable, protocol: String, port: Int): Pair<String, String?> {
        val raw = err.message ?: err.javaClass.simpleName
        val lower = raw.lowercase(Locale.ROOT)

        if (lower.contains("auth") || lower.contains("invalid") || lower.contains("535") ||
            lower.contains("login") || lower.contains("logon") || lower.contains("password") ||
            lower.contains("驗證失敗")
        ) {
            return "$protocol 帳號或密碼驗證失敗（$raw）" to
                "請確認帳號與密碼是否正確；若為企業 AD / Exchange 伺服器，請確認「安全密碼驗證 (SPA)」設定是否符合伺服器要求。"
        }
        if (lower.contains("econnrefused") || lower.contains("connection refused")) {
            return "$protocol 伺服器拒絕連線（連接埠 $port）" to
                "請檢查主機名稱與連接埠是否正確（常見埠口：POP3 110/995、IMAP 143/993、SMTP 587/465）。"
        }
        if (lower.contains("etimedout") || lower.contains("逾時") || lower.contains("timeout") ||
            lower.contains("timed out")
        ) {
            val hint = if (protocol == "SMTP" && port == 25) {
                "部分網路可能封鎖對外 25 埠，建議改用 587 埠並啟用安全密碼驗證（SPA / NTLM）。"
            } else {
                "請確認手機網路連線正常且目標伺服器允許連線，或調整連接埠與加密方式。"
            }
            return "$protocol 連線逾時（連接埠 $port）" to hint
        }
        if (lower.contains("unknownhost") || lower.contains("enotfound") || lower.contains("unable to resolve") ||
            lower.contains("解析")
        ) {
            return "找不到 $protocol 伺服器主機（$raw）" to
                "請確認主機名稱拼字是否正確以及手機網路連線狀態。"
        }
        if (lower.contains("certificate") || lower.contains("ssl") || lower.contains("tls") ||
            lower.contains("handshake") || lower.contains("protocol")
        ) {
            return "$protocol TLS/SSL 加密交握失敗（$raw）" to
                "若為老舊企業郵件主機，請勾選「相容舊版 TLS 1.0 / 1.1」與「信任自簽憑證」，或改用「無加密 + 安全密碼驗證（SPA）」。"
        }
        return "$protocol 錯誤：$raw" to null
    }
}
