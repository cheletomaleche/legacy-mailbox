package app.legacymailbox.mail

import java.io.ByteArrayInputStream
import java.io.InputStream
import java.nio.charset.Charset
import java.nio.charset.StandardCharsets
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.Properties
import java.util.TimeZone
import javax.mail.Address
import javax.mail.Message
import javax.mail.Multipart
import javax.mail.Part
import javax.mail.Session
import javax.mail.internet.ContentType
import javax.mail.internet.InternetAddress
import javax.mail.internet.MimeMessage
import javax.mail.internet.MimeUtility

/**
 * Parses raw RFC 5322 / MIME email bytes (including Big5/MS950/GBK/UTF-8 corporate emails)
 * into MailSummary, MailDetail, and CachedAttachment collections.
 */
object MimeMailParser {

    data class RawParsedAttachment(
        val filename: String,
        val contentType: String,
        val content: ByteArray,
        val cid: String?,
        val disposition: String,
        val related: Boolean
    )

    data class ParsedEmailResult(
        val from: MailAddress,
        val to: List<MailAddress>,
        val cc: List<MailAddress>,
        val replyTo: MailAddress?,
        val subject: String,
        val dateIso: String,
        val messageId: String?,
        val references: List<String>?,
        val contentTypeHeader: String,
        val textBody: String,
        val sanitizedHtml: String?,
        val snippet: String,
        val attachmentMetas: List<MailAttachmentMeta>,
        val cachedAttachments: List<CachedAttachment>
    )

    data class ParsedSummaryResult(
        val from: MailAddress,
        val to: List<MailAddress>,
        val cc: List<MailAddress>,
        val subject: String,
        val dateIso: String,
        val messageId: String?,
        val contentTypeHeader: String,
        val snippet: String,
        val attachmentCount: Int
    )

    private val WHITESPACE_RE = Regex("\\s+")
    private val UNFOLD_RE = Regex("\\r?\\n[ \\t]+")

    private val mimeSession: Session by lazy {
        val props = Properties().apply {
            setProperty("mail.mime.address.strict", "false")
            setProperty("mail.mime.decodetext.strict", "false")
            setProperty("mail.mime.ignoreunknownencoding", "true")
            setProperty("mail.mime.base64.ignoreerrors", "true")
            setProperty("mail.mime.charset", "UTF-8")
        }
        Session.getInstance(props)
    }

    /**
     * Fast summary-only parser used during inbox listing: avoids Jsoup HTML sanitization,
     * avoids Base64 CID image encoding, and skips reading binary attachment payloads.
     */
    fun parseSummaryOnly(rawBytes: ByteArray): ParsedSummaryResult {
        val msg = MimeMessage(mimeSession, ByteArrayInputStream(rawBytes))

        val fromList = extractAddresses(safeGetHeader(msg, "From"), safeCall { msg.from })
        val from = fromList.firstOrNull() ?: MailAddress(name = "", address = "未知寄件者")
        val to = extractAddresses(
            safeGetHeader(msg, "To"),
            safeCall { msg.getRecipients(Message.RecipientType.TO) }
        )
        val cc = extractAddresses(
            safeGetHeader(msg, "Cc"),
            safeCall { msg.getRecipients(Message.RecipientType.CC) }
        )

        val subject = decodeHeaderValue(safeGetHeader(msg, "Subject") ?: safeCall { msg.subject })
            .trim()
            .ifEmpty { "（無主旨）" }

        val date = safeCall { msg.sentDate } ?: safeCall { msg.receivedDate } ?: Date()
        val dateIso = formatIsoUtc(date)
        val messageId = safeGetHeader(msg, "Message-ID")?.trim()?.ifEmpty { null }
        val contentTypeHeader = (safeGetHeader(msg, "Content-Type") ?: "").lowercase(Locale.ROOT)

        val state = SummaryWalkState()
        collectSummaryParts(msg, state)

        val snippet = when {
            state.firstText.isNotEmpty() ->
                WHITESPACE_RE.replace(state.firstText, " ").trim().take(140)
            state.firstHtml.isNotEmpty() ->
                HtmlSanitizer.fastHtmlToSnippet(state.firstHtml, 140)
            else -> ""
        }.ifEmpty { "（無預覽內容）" }

        return ParsedSummaryResult(
            from = from,
            to = to,
            cc = cc,
            subject = subject,
            dateIso = dateIso,
            messageId = messageId,
            contentTypeHeader = contentTypeHeader,
            snippet = snippet,
            attachmentCount = state.attachmentCount
        )
    }

    private class SummaryWalkState {
        var firstText: String = ""
        var firstHtml: String = ""
        var attachmentCount: Int = 0
    }

    private fun collectSummaryParts(part: Part, state: SummaryWalkState, depth: Int = 0) {
        if (depth > 16) return

        val rawCt = safeCall { part.contentType } ?: "text/plain"
        val ctObj = safeCall { ContentType(rawCt) }
        val baseType = ctObj?.baseType?.lowercase(Locale.ROOT)
            ?: rawCt.substringBefore(';').trim().lowercase(Locale.ROOT)

        if (baseType.startsWith("multipart/")) {
            val mp = safeCall { part.content as? Multipart }
            if (mp != null) {
                val count = safeCall { mp.count } ?: 0
                for (i in 0 until count) {
                    val bp = safeCall { mp.getBodyPart(i) } ?: continue
                    collectSummaryParts(bp, state, depth + 1)
                }
                return
            }
        }

        val disposition = (safeCall { part.disposition } ?: "").trim().lowercase(Locale.ROOT)
        val rawFileName = extractPartFilename(part, ctObj)
        val cid = safeCall { part.getHeader("Content-ID")?.firstOrNull() }?.trim()
        val isExplicitAttachment = disposition == Part.ATTACHMENT.lowercase(Locale.ROOT) ||
            (!rawFileName.isNullOrBlank() && baseType != "text/plain" && baseType != "text/html") ||
            (!cid.isNullOrBlank() && baseType != "text/plain" && baseType != "text/html")

        if (!isExplicitAttachment && (baseType == "text/plain" || baseType == "text/html")) {
            val charsetName = ctObj?.getParameter("charset")
            if (baseType == "text/plain" && state.firstText.isEmpty()) {
                state.firstText = readPartTextBounded(part, charsetName, 4096).trim()
            } else if (baseType == "text/html" && state.firstText.isEmpty() && state.firstHtml.isEmpty()) {
                state.firstHtml = readPartTextBounded(part, charsetName, 24_576).trim()
            }
            return
        }

        if (baseType == "message/rfc822") {
            val nested = safeCall { part.content as? Part }
            if (nested != null) {
                collectSummaryParts(nested, state, depth + 1)
                return
            }
        }

        // Count attachment without decoding/copying its binary payload
        if (isExplicitAttachment || !rawFileName.isNullOrBlank() || !cid.isNullOrBlank() ||
            (!baseType.startsWith("text/") && !baseType.startsWith("multipart/"))
        ) {
            state.attachmentCount++
        }
    }

    private fun readPartTextBounded(part: Part, rawCharset: String?, maxBytes: Int): String {
        val bytes = try {
            part.inputStream.use { inp ->
                val buf = ByteArray(maxBytes)
                var total = 0
                while (total < maxBytes) {
                    val n = inp.read(buf, total, maxBytes - total)
                    if (n <= 0) break
                    total += n
                }
                if (total == buf.size) buf else buf.copyOf(total)
            }
        } catch (_: Exception) {
            val full = readPartBytes(part)
            if (full.size > maxBytes) full.copyOf(maxBytes) else full
        }
        if (bytes.isEmpty()) return ""
        return String(bytes, resolveCharset(rawCharset))
    }

    fun parse(rawBytes: ByteArray): ParsedEmailResult {
        val msg = MimeMessage(mimeSession, ByteArrayInputStream(rawBytes))

        val fromList = extractAddresses(safeGetHeader(msg, "From"), safeCall { msg.from })
        val from = fromList.firstOrNull() ?: MailAddress(name = "", address = "未知寄件者")
        val to = extractAddresses(
            safeGetHeader(msg, "To"),
            safeCall { msg.getRecipients(Message.RecipientType.TO) }
        )
        val cc = extractAddresses(
            safeGetHeader(msg, "Cc"),
            safeCall { msg.getRecipients(Message.RecipientType.CC) }
        )
        val replyTo = extractAddresses(
            safeGetHeader(msg, "Reply-To"),
            safeCall { msg.replyTo }
        ).firstOrNull()

        val subject = decodeHeaderValue(safeGetHeader(msg, "Subject") ?: safeCall { msg.subject })
            .trim()
            .ifEmpty { "（無主旨）" }

        val date = safeCall { msg.sentDate } ?: safeCall { msg.receivedDate } ?: Date()
        val dateIso = formatIsoUtc(date)

        val messageId = safeGetHeader(msg, "Message-ID")?.trim()?.ifEmpty { null }
        val references = safeGetHeader(msg, "References")
            ?.trim()
            ?.split(WHITESPACE_RE)
            ?.filter { it.isNotEmpty() }
            ?.ifEmpty { null }

        val contentTypeHeader = (safeGetHeader(msg, "Content-Type") ?: "").lowercase(Locale.ROOT)

        val textParts = mutableListOf<String>()
        val htmlParts = mutableListOf<String>()
        val rawAttachments = mutableListOf<RawParsedAttachment>()

        collectParts(msg, isInsideRelated = false, textParts = textParts, htmlParts = htmlParts, attachments = rawAttachments)

        val rawText = textParts.joinToString("\n\n").trim()
        val rawHtml = htmlParts.joinToString("\n").trim().ifEmpty { null }

        val matchedInlineIndexes = mutableSetOf<Int>()
        var sanitizedHtml = rawHtml?.let { HtmlSanitizer.sanitizeEmailHtml(it) }

        if (sanitizedHtml != null && rawAttachments.isNotEmpty()) {
            val cidMap = HashMap<String, HtmlSanitizer.CidEntry>()
            rawAttachments.forEachIndexed { idx, att ->
                val rawCid = (att.cid ?: "").removePrefix("<").removeSuffix(">").trim()
                val mime = att.contentType.lowercase(Locale.ROOT).substringBefore(';').trim()
                if (mime in HtmlSanitizer.SAFE_INLINE_IMAGE_MIMES &&
                    att.content.isNotEmpty() &&
                    att.content.size <= HtmlSanitizer.MAX_INLINE_CID_IMAGE_BYTES
                ) {
                    val entry = HtmlSanitizer.CidEntry(
                        dataUri = "data:$mime;base64,${Base64Codec.encode(att.content)}",
                        index = idx
                    )
                    if (rawCid.isNotEmpty()) {
                        cidMap[rawCid.lowercase(Locale.ROOT)] = entry
                        val atIdx = rawCid.indexOf('@')
                        if (atIdx > 0) {
                            cidMap[rawCid.substring(0, atIdx).lowercase(Locale.ROOT)] = entry
                        }
                    }
                    if (att.filename.isNotBlank()) {
                        cidMap[att.filename.trim().lowercase(Locale.ROOT)] = entry
                    }
                }
            }
            if (cidMap.isNotEmpty()) {
                sanitizedHtml = HtmlSanitizer.replaceCidImages(sanitizedHtml, cidMap, matchedInlineIndexes)
            }
        }

        val textBody = rawText.ifEmpty {
            rawHtml?.let { HtmlSanitizer.htmlToPlainText(it) } ?: ""
        }

        val snippet = WHITESPACE_RE.replace(textBody, " ")
            .trim()
            .take(140)
            .ifEmpty { "（無預覽內容）" }

        val attachmentMetas = mutableListOf<MailAttachmentMeta>()
        val cachedAttachments = mutableListOf<CachedAttachment>()

        rawAttachments.forEachIndexed { idx, att ->
            val safeFilename = MailValidation.sanitizeDownloadFilename(
                att.filename.ifBlank { "attachment-${idx + 1}" }
            )
            val isInline = idx in matchedInlineIndexes ||
                att.related ||
                att.disposition.equals("inline", ignoreCase = true)

            attachmentMetas.add(
                MailAttachmentMeta(
                    index = idx,
                    filename = safeFilename,
                    contentType = att.contentType.ifBlank { "application/octet-stream" },
                    size = att.content.size,
                    isInline = isInline
                )
            )
            cachedAttachments.add(
                CachedAttachment(
                    filename = safeFilename,
                    contentType = att.contentType.ifBlank { "application/octet-stream" },
                    content = att.content
                )
            )
        }

        return ParsedEmailResult(
            from = from,
            to = to,
            cc = cc,
            replyTo = replyTo,
            subject = subject,
            dateIso = dateIso,
            messageId = messageId,
            references = references,
            contentTypeHeader = contentTypeHeader,
            textBody = textBody,
            sanitizedHtml = sanitizedHtml?.takeIf { it.isNotBlank() },
            snippet = snippet,
            attachmentMetas = attachmentMetas,
            cachedAttachments = cachedAttachments
        )
    }

    private fun collectParts(
        part: Part,
        isInsideRelated: Boolean,
        textParts: MutableList<String>,
        htmlParts: MutableList<String>,
        attachments: MutableList<RawParsedAttachment>,
        depth: Int = 0
    ) {
        if (depth > 16) return

        val rawCt = safeCall { part.contentType } ?: "text/plain"
        val ctObj = safeCall { ContentType(rawCt) }
        val baseType = ctObj?.baseType?.lowercase(Locale.ROOT)
            ?: rawCt.substringBefore(';').trim().lowercase(Locale.ROOT)

        if (baseType.startsWith("multipart/")) {
            val relatedHere = isInsideRelated || baseType == "multipart/related"
            val mp = safeCall { part.content as? Multipart }
            if (mp != null) {
                val count = safeCall { mp.count } ?: 0
                for (i in 0 until count) {
                    val bp = safeCall { mp.getBodyPart(i) } ?: continue
                    collectParts(bp, relatedHere, textParts, htmlParts, attachments, depth + 1)
                }
                return
            }
        }

        val disposition = (safeCall { part.disposition } ?: "").trim().lowercase(Locale.ROOT)
        val rawFileName = extractPartFilename(part, ctObj)
        val cid = safeCall { part.getHeader("Content-ID")?.firstOrNull() }?.trim()
        val isExplicitAttachment = disposition == Part.ATTACHMENT.lowercase(Locale.ROOT) ||
            (!rawFileName.isNullOrBlank() && baseType != "text/plain" && baseType != "text/html") ||
            (!cid.isNullOrBlank() && baseType != "text/plain" && baseType != "text/html")

        if (!isExplicitAttachment && (baseType == "text/plain" || baseType == "text/html")) {
            val charsetName = ctObj?.getParameter("charset")
            val text = readPartText(part, charsetName)
            if (text.isNotEmpty()) {
                if (baseType == "text/html") {
                    htmlParts.add(text)
                } else {
                    textParts.add(text)
                }
            }
            return
        }

        if (baseType == "message/rfc822") {
            val nested = safeCall { part.content as? Part }
            if (nested != null) {
                collectParts(nested, isInsideRelated, textParts, htmlParts, attachments, depth + 1)
                return
            }
        }

        // Binary or named attachment (including inline cid images)
        val bytes = readPartBytes(part)
        if (bytes.isEmpty() && rawFileName.isNullOrBlank() && cid.isNullOrBlank()) return

        val fallbackExt = when (baseType) {
            "image/png" -> ".png"
            "image/jpeg", "image/jpg" -> ".jpg"
            "image/gif" -> ".gif"
            "image/webp" -> ".webp"
            "application/pdf" -> ".pdf"
            else -> ""
        }
        val filename = rawFileName?.takeIf { it.isNotBlank() }
            ?: "attachment-${attachments.size + 1}$fallbackExt"

        attachments.add(
            RawParsedAttachment(
                filename = filename,
                contentType = baseType.ifBlank { "application/octet-stream" },
                content = bytes,
                cid = cid,
                disposition = disposition,
                related = isInsideRelated && !cid.isNullOrBlank()
            )
        )
    }

    private fun extractPartFilename(part: Part, ctObj: ContentType?): String? {
        val direct = safeCall { part.fileName }
        if (!direct.isNullOrBlank()) {
            return decodeHeaderValue(direct)
        }
        val ctName = ctObj?.getParameter("name")
        if (!ctName.isNullOrBlank()) {
            return decodeHeaderValue(ctName)
        }
        return null
    }

    private fun readPartBytes(part: Part): ByteArray {
        return try {
            part.inputStream.use { it.readBytes() }
        } catch (_: Exception) {
            try {
                val c = part.content
                when (c) {
                    is ByteArray -> c
                    is String -> c.toByteArray(StandardCharsets.UTF_8)
                    is InputStream -> c.use { it.readBytes() }
                    else -> ByteArray(0)
                }
            } catch (_: Exception) {
                ByteArray(0)
            }
        }
    }

    private fun readPartText(part: Part, rawCharset: String?): String {
        val bytes = readPartBytes(part)
        if (bytes.isEmpty()) return ""
        val cs = resolveCharset(rawCharset)
        return String(bytes, cs)
    }

    internal fun resolveCharset(rawCharset: String?): Charset {
        val cleaned = (rawCharset ?: "")
            .trim()
            .trim('"', '\'')
            .lowercase(Locale.ROOT)
        if (cleaned.isEmpty()) return StandardCharsets.UTF_8

        val mapped = when (cleaned) {
            "utf8", "utf-8" -> "UTF-8"
            "big5", "big-5", "csbig5", "cp950", "ms950", "x-windows-950" -> "Big5"
            "big5-hkscs", "big5hkscs" -> "Big5-HKSCS"
            "gb2312", "gbk", "cp936", "ms936", "gb18030", "gb_2312-80" -> "GB18030"
            "iso-2022-jp", "csiso2022jp" -> "ISO-2022-JP"
            "shift_jis", "shift-jis", "sjis", "ms932", "windows-31j" -> "Shift_JIS"
            "ks_c_5601-1987", "euc-kr", "cp949" -> "EUC-KR"
            "latin1", "iso8859-1", "iso-8859-1" -> "ISO-8859-1"
            "ascii", "us-ascii" -> "US-ASCII"
            else -> cleaned
        }

        return try {
            Charset.forName(mapped)
        } catch (_: Exception) {
            try {
                Charset.forName(cleaned)
            } catch (_: Exception) {
                StandardCharsets.UTF_8
            }
        }
    }

    private fun decodeHeaderValue(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        val unfolded = UNFOLD_RE.replace(raw, " ").trim()
        return try {
            MimeUtility.decodeText(unfolded)
        } catch (_: Exception) {
            unfolded
        }
    }

    private fun extractAddresses(rawHeader: String?, parsed: Array<Address>?): List<MailAddress> {
        val result = mutableListOf<MailAddress>()
        if (!parsed.isNullOrEmpty()) {
            for (addr in parsed) {
                if (addr is InternetAddress) {
                    val name = decodeHeaderValue(addr.personal).trim()
                    val email = (addr.address ?: "").trim()
                    if (name.isNotEmpty() || email.isNotEmpty()) {
                        result.add(MailAddress(name = name, address = email))
                    }
                } else {
                    val s = addr.toString().trim()
                    if (s.isNotEmpty()) {
                        result.add(MailAddress(name = "", address = s))
                    }
                }
            }
            if (result.isNotEmpty()) return result
        }

        if (!rawHeader.isNullOrBlank()) {
            val decoded = decodeHeaderValue(rawHeader)
            val fallback = safeCall { InternetAddress.parse(decoded, false) }
            if (!fallback.isNullOrEmpty()) {
                for (ia in fallback) {
                    val name = decodeHeaderValue(ia.personal).trim()
                    val email = (ia.address ?: "").trim()
                    if (name.isNotEmpty() || email.isNotEmpty()) {
                        result.add(MailAddress(name = name, address = email))
                    }
                }
            } else if (decoded.isNotBlank()) {
                result.add(MailAddress(name = "", address = decoded.trim()))
            }
        }
        return result
    }

    private fun safeGetHeader(msg: MimeMessage, name: String): String? {
        return try {
            msg.getHeader(name)?.firstOrNull()
        } catch (_: Exception) {
            null
        }
    }

    private inline fun <T> safeCall(block: () -> T): T? {
        return try {
            block()
        } catch (_: Exception) {
            null
        }
    }

    private fun formatIsoUtc(date: Date): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(date)
    }
}
