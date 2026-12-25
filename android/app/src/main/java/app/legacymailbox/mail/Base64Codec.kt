package app.legacymailbox.mail

import java.io.ByteArrayOutputStream

/**
 * Pure RFC 4648 Base64 codec that works identically on Android API 23+ and JVM unit tests
 * without relying on android.util.Base64 or java.util.Base64 (API 26+).
 */
object Base64Codec {
    private val ENCODE_TABLE =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".toCharArray()

    private val DECODE_TABLE = IntArray(256) { -1 }.apply {
        for (i in ENCODE_TABLE.indices) {
            this[ENCODE_TABLE[i].code] = i
        }
        // URL-safe aliases just in case
        this['-'.code] = 62
        this['_'.code] = 63
    }

    fun encode(data: ByteArray): String {
        if (data.isEmpty()) return ""
        val out = StringBuilder(((data.size + 2) / 3) * 4)
        var i = 0
        while (i < data.size) {
            val b0 = data[i++].toInt() and 0xFF
            val hasB1 = i < data.size
            val b1 = if (hasB1) data[i++].toInt() and 0xFF else 0
            val hasB2 = i < data.size
            val b2 = if (hasB2) data[i++].toInt() and 0xFF else 0

            val triple = (b0 shl 16) or (b1 shl 8) or b2
            out.append(ENCODE_TABLE[(triple ushr 18) and 0x3F])
            out.append(ENCODE_TABLE[(triple ushr 12) and 0x3F])
            out.append(if (hasB1) ENCODE_TABLE[(triple ushr 6) and 0x3F] else '=')
            out.append(if (hasB2) ENCODE_TABLE[triple and 0x3F] else '=')
        }
        return out.toString()
    }

    fun decode(input: String): ByteArray {
        if (input.isEmpty()) return ByteArray(0)
        val out = ByteArrayOutputStream((input.length * 3) / 4)
        val quad = IntArray(4)
        var qLen = 0
        for (ch in input) {
            val code = ch.code
            if (ch == '=') {
                break
            }
            if (code >= 256) continue
            val v = DECODE_TABLE[code]
            if (v < 0) continue
            quad[qLen++] = v
            if (qLen == 4) {
                val triple = (quad[0] shl 18) or (quad[1] shl 12) or (quad[2] shl 6) or quad[3]
                out.write((triple ushr 16) and 0xFF)
                out.write((triple ushr 8) and 0xFF)
                out.write(triple and 0xFF)
                qLen = 0
            }
        }
        when (qLen) {
            2 -> {
                val triple = (quad[0] shl 18) or (quad[1] shl 12)
                out.write((triple ushr 16) and 0xFF)
            }
            3 -> {
                val triple = (quad[0] shl 18) or (quad[1] shl 12) or (quad[2] shl 6)
                out.write((triple ushr 16) and 0xFF)
                out.write((triple ushr 8) and 0xFF)
            }
        }
        return out.toByteArray()
    }
}
