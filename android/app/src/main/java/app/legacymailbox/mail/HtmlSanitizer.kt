package app.legacymailbox.mail

import org.jsoup.Jsoup
import org.jsoup.nodes.Document
import org.jsoup.safety.Cleaner
import org.jsoup.safety.Safelist
import java.net.URLDecoder
import java.util.Locale

/**
 * Jsoup-based email HTML sanitizer matching server/security.ts's sanitizeEmailHtml allowlist,
 * plus cid: inline image replacement after sanitization.
 */
object HtmlSanitizer {
    private const val MAX_EMAIL_HTML_CHARS = 500_000
    private val SAFE_DATA_IMAGE_RE =
        Regex("^data:image/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$", RegexOption.IGNORE_CASE)

    val SAFE_INLINE_IMAGE_MIMES = setOf(
        "image/png",
        "image/jpeg",
        "image/jpg",
        "image/gif",
        "image/webp"
    )

    const val MAX_INLINE_CID_IMAGE_BYTES = 4 * 1024 * 1024

    private val EMAIL_SAFELIST: Safelist = Safelist.none().apply {
        addTags(
            "a", "abbr", "b", "blockquote", "br", "caption", "center", "code",
            "col", "colgroup", "dd", "del", "div", "dl", "dt", "em", "font",
            "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "ins",
            "li", "ol", "p", "pre", "q", "s", "small", "span", "strong",
            "sub", "sup", "table", "tbody", "td", "tfoot", "th", "thead",
            "tr", "u", "ul"
        )
        addAttributes("a", "href", "title")
        addAttributes("img", "src", "alt", "width", "height", "title")
        addAttributes("td", "colspan", "rowspan", "align", "valign", "width", "bgcolor")
        addAttributes("th", "colspan", "rowspan", "align", "valign", "width", "bgcolor")
        addAttributes("table", "width", "cellpadding", "cellspacing", "border", "align")
        addAttributes("font", "color", "size")
        addAttributes(":all", "dir", "lang")
        addProtocols("a", "href", "http", "https", "mailto")
        addProtocols("img", "src", "http", "https", "cid", "data")
    }

    fun sanitizeEmailHtml(rawHtml: String): String {
        val bounded = if (rawHtml.length > MAX_EMAIL_HTML_CHARS) {
            rawHtml.substring(0, MAX_EMAIL_HTML_CHARS)
        } else {
            rawHtml
        }

        val dirty = Jsoup.parseBodyFragment(bounded)
        val clean = Cleaner(EMAIL_SAFELIST).clean(dirty)
        clean.outputSettings(
            Document.OutputSettings()
                .prettyPrint(false)
        )

        for (a in clean.select("a")) {
            val href = a.attr("href").trim()
            if (href.startsWith("//")) {
                a.removeAttr("href")
            }
            a.attr("target", "_blank")
            a.attr("rel", "noopener noreferrer")
        }

        for (img in clean.select("img")) {
            val src = img.attr("src").trim()
            if (src.startsWith("//")) {
                img.removeAttr("src")
            } else if (src.lowercase(Locale.ROOT).startsWith("data:") && !SAFE_DATA_IMAGE_RE.matches(src)) {
                img.removeAttr("src")
            }
            img.attr("referrerpolicy", "no-referrer")
            img.attr("loading", "eager")
        }

        return clean.body().html()
    }

    data class CidEntry(val dataUri: String, val index: Int)

    private val CID_REF_RE = Regex("cid:([^\"'\\s<>)]+)", RegexOption.IGNORE_CASE)
    private val HEAD_BLOCK_RE = Regex("<head[\\s\\S]*?</head>", RegexOption.IGNORE_CASE)
    private val STYLE_BLOCK_RE = Regex("<style[\\s\\S]*?</style>", RegexOption.IGNORE_CASE)
    private val SCRIPT_BLOCK_RE = Regex("<script[\\s\\S]*?</script>", RegexOption.IGNORE_CASE)
    private val COMMENT_RE = Regex("<!--[\\s\\S]*?-->")
    private val BR_TAG_RE = Regex("<br\\s*/?>", RegexOption.IGNORE_CASE)
    private val BLOCK_CLOSE_RE = Regex("</(p|div|tr|li|h[1-6]|blockquote)>", RegexOption.IGNORE_CASE)
    private val ANY_TAG_RE = Regex("<[^>]+>")
    private val NUMERIC_ENTITY_RE = Regex("&#(x?[0-9a-fA-F]+);")
    private val TRAILING_WS_RE = Regex("[ \\t]+\\n")
    private val MULTI_NL_RE = Regex("\\n{3,}")
    private val MULTI_WS_RE = Regex("\\s+")

    fun replaceCidImages(
        sanitizedHtml: String,
        cidMap: Map<String, CidEntry>,
        matchedInlineIndexes: MutableSet<Int>
    ): String {
        if (cidMap.isEmpty()) return sanitizedHtml
        return CID_REF_RE.replace(sanitizedHtml) { match ->
            val rawRef = match.groupValues[1].trim()
            val decoded = try {
                URLDecoder.decode(rawRef, "UTF-8")
            } catch (_: Exception) {
                rawRef
            }
            val key = decoded.lowercase(Locale.ROOT)
            val direct = cidMap[key]
            if (direct != null) {
                matchedInlineIndexes.add(direct.index)
                return@replace direct.dataUri
            }
            val atIdx = key.indexOf('@')
            if (atIdx > 0) {
                val prefixMatch = cidMap[key.substring(0, atIdx)]
                if (prefixMatch != null) {
                    matchedInlineIndexes.add(prefixMatch.index)
                    return@replace prefixMatch.dataUri
                }
            }
            match.value
        }
    }

    /**
     * Lightweight, zero-DOM HTML-to-snippet extractor for inbox list previews.
     * Bounds input to 24 KB so huge HTML emails never stall inbox syncing.
     */
    fun fastHtmlToSnippet(html: String, maxChars: Int = 140): String {
        val bounded = if (html.length > 24_576) html.substring(0, 24_576) else html
        val stripped = bounded
            .replace(HEAD_BLOCK_RE, " ")
            .replace(STYLE_BLOCK_RE, " ")
            .replace(SCRIPT_BLOCK_RE, " ")
            .replace(COMMENT_RE, " ")
            .replace(BR_TAG_RE, " ")
            .replace(BLOCK_CLOSE_RE, " ")
            .replace(ANY_TAG_RE, " ")
            .replace("&nbsp;", " ", ignoreCase = true)
            .replace("&amp;", "&", ignoreCase = true)
            .replace("&lt;", "<", ignoreCase = true)
            .replace("&gt;", ">", ignoreCase = true)
            .replace("&quot;", "\"", ignoreCase = true)
            .replace("&#39;", "'", ignoreCase = true)
            .replace("&apos;", "'", ignoreCase = true)
            .replace('\u00A0', ' ')
        val decoded = NUMERIC_ENTITY_RE.replace(stripped) { m ->
            val raw = m.groupValues[1]
            val code = if (raw.startsWith("x", ignoreCase = true)) {
                raw.substring(1).toIntOrNull(16)
            } else {
                raw.toIntOrNull(10)
            }
            if (code != null && code in 32..0x10FFFF) {
                try {
                    String(Character.toChars(code))
                } catch (_: Exception) {
                    " "
                }
            } else {
                " "
            }
        }
        return MULTI_WS_RE.replace(decoded, " ").trim().take(maxChars)
    }

    fun htmlToPlainText(html: String): String {
        val bounded = if (html.length > MAX_EMAIL_HTML_CHARS) {
            html.substring(0, MAX_EMAIL_HTML_CHARS)
        } else {
            html
        }
        val normalized = bounded
            .replace(STYLE_BLOCK_RE, " ")
            .replace(SCRIPT_BLOCK_RE, " ")
            .replace(BR_TAG_RE, "\n")
            .replace(BLOCK_CLOSE_RE, "\n")
        val doc = Jsoup.parseBodyFragment(normalized)
        doc.outputSettings(Document.OutputSettings().prettyPrint(false))
        return doc.wholeText()
            .replace('\u00A0', ' ')
            .replace(TRAILING_WS_RE, "\n")
            .replace(MULTI_NL_RE, "\n\n")
            .trim()
    }
}
