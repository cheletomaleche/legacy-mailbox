package app.legacymailbox.mail

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import java.util.Locale
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Pure RFC 1320 MD4 + NTLMv2 (SPA) handshake implementation matching server/ntlm.ts byte-for-byte.
 */
object NtlmAuth {
    private val NTLMSSP_SIGNATURE = byteArrayOf(
        'N'.code.toByte(),
        'T'.code.toByte(),
        'L'.code.toByte(),
        'M'.code.toByte(),
        'S'.code.toByte(),
        'S'.code.toByte(),
        'P'.code.toByte(),
        0
    )

    private const val NTLMSSP_NEGOTIATE_UNICODE = 0x00000001
    private const val NTLMSSP_REQUEST_TARGET = 0x00000004
    private const val NTLMSSP_NEGOTIATE_NTLM = 0x00000200
    private const val NTLMSSP_NEGOTIATE_ALWAYS_SIGN = 0x00008000
    private const val NTLMSSP_NEGOTIATE_EXTENDED_SESSIONSECURITY = 0x00080000
    private const val NTLMSSP_NEGOTIATE_TARGET_INFO = 0x00800000

    private const val TYPE1_FLAGS =
        NTLMSSP_NEGOTIATE_UNICODE or
            NTLMSSP_REQUEST_TARGET or
            NTLMSSP_NEGOTIATE_NTLM or
            NTLMSSP_NEGOTIATE_ALWAYS_SIGN or
            NTLMSSP_NEGOTIATE_EXTENDED_SESSIONSECURITY

    private val secureRandom = SecureRandom()

    data class Type2Challenge(
        val targetName: String,
        val flags: Int,
        val serverChallenge: ByteArray,
        val targetInfo: ByteArray,
        val serverTimestamp: ByteArray?
    )

    fun md4(input: ByteArray): ByteArray {
        val bitLen = input.size.toLong() * 8L
        val padLen = (56 - ((input.size + 1) % 64) + 64) % 64
        val padded = ByteArray(input.size + 1 + padLen + 8)
        System.arraycopy(input, 0, padded, 0, input.size)
        padded[input.size] = 0x80.toByte()
        ByteBuffer.wrap(padded, padded.size - 8, 8)
            .order(ByteOrder.LITTLE_ENDIAN)
            .putLong(bitLen)

        var a0 = 0x67452301
        var b0 = 0xefcdab89.toInt()
        var c0 = 0x98badcfe.toInt()
        var d0 = 0x10325476

        val x = IntArray(16)
        val r1s = intArrayOf(3, 7, 11, 19)
        val r2idx = intArrayOf(0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15)
        val r2s = intArrayOf(3, 5, 9, 13)
        val r3idx = intArrayOf(0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15)
        val r3s = intArrayOf(3, 9, 11, 15)

        var offset = 0
        while (offset < padded.size) {
            val bb = ByteBuffer.wrap(padded, offset, 64).order(ByteOrder.LITTLE_ENDIAN)
            for (i in 0 until 16) {
                x[i] = bb.int
            }

            var a = a0
            var b = b0
            var c = c0
            var d = d0

            for (i in 0 until 16) {
                val s = r1s[i % 4]
                when (i % 4) {
                    0 -> a = rotl(a + f(b, c, d) + x[i], s)
                    1 -> d = rotl(d + f(a, b, c) + x[i], s)
                    2 -> c = rotl(c + f(d, a, b) + x[i], s)
                    else -> b = rotl(b + f(c, d, a) + x[i], s)
                }
            }

            for (i in 0 until 16) {
                val k = r2idx[i]
                val s = r2s[i % 4]
                when (i % 4) {
                    0 -> a = rotl(a + g(b, c, d) + x[k] + 0x5a827999, s)
                    1 -> d = rotl(d + g(a, b, c) + x[k] + 0x5a827999, s)
                    2 -> c = rotl(c + g(d, a, b) + x[k] + 0x5a827999, s)
                    else -> b = rotl(b + g(c, d, a) + x[k] + 0x5a827999, s)
                }
            }

            for (i in 0 until 16) {
                val k = r3idx[i]
                val s = r3s[i % 4]
                when (i % 4) {
                    0 -> a = rotl(a + h(b, c, d) + x[k] + 0x6ed9eba1, s)
                    1 -> d = rotl(d + h(a, b, c) + x[k] + 0x6ed9eba1, s)
                    2 -> c = rotl(c + h(d, a, b) + x[k] + 0x6ed9eba1, s)
                    else -> b = rotl(b + h(c, d, a) + x[k] + 0x6ed9eba1, s)
                }
            }

            a0 += a
            b0 += b
            c0 += c
            d0 += d
            offset += 64
        }

        val out = ByteArray(16)
        ByteBuffer.wrap(out).order(ByteOrder.LITTLE_ENDIAN)
            .putInt(a0)
            .putInt(b0)
            .putInt(c0)
            .putInt(d0)
        return out
    }

    private fun rotl(x: Int, s: Int): Int = (x shl s) or (x ushr (32 - s))
    private fun f(x: Int, y: Int, z: Int): Int = (x and y) or (x.inv() and z)
    private fun g(x: Int, y: Int, z: Int): Int = (x and y) or (x and z) or (y and z)
    private fun h(x: Int, y: Int, z: Int): Int = x xor y xor z

    private fun hmacMd5(key: ByteArray, data: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacMD5")
        mac.init(SecretKeySpec(key, "HmacMD5"))
        return mac.doFinal(data)
    }

    fun createType1Base64(): String {
        val buf = ByteArray(32)
        System.arraycopy(NTLMSSP_SIGNATURE, 0, buf, 0, 8)
        val bb = ByteBuffer.wrap(buf).order(ByteOrder.LITTLE_ENDIAN)
        bb.putInt(8, 1) // MessageType = 1 (Negotiate)
        bb.putInt(12, TYPE1_FLAGS)
        return Base64Codec.encode(buf)
    }

    private fun extractMsvAvTimestamp(targetInfo: ByteArray): ByteArray? {
        var offset = 0
        val bb = ByteBuffer.wrap(targetInfo).order(ByteOrder.LITTLE_ENDIAN)
        while (offset + 4 <= targetInfo.size) {
            val avId = bb.getShort(offset).toInt() and 0xFFFF
            val avLen = bb.getShort(offset + 2).toInt() and 0xFFFF
            offset += 4
            if (avId == 0) break // MsvAvEOL
            if (offset + avLen > targetInfo.size) break
            if (avId == 7 && avLen == 8) {
                return targetInfo.copyOfRange(offset, offset + 8)
            }
            offset += avLen
        }
        return null
    }

    fun parseType2Base64(base64Challenge: String): Type2Challenge {
        val buf = Base64Codec.decode(base64Challenge.trim())
        if (buf.size < 32 || !buf.copyOfRange(0, 8).contentEquals(NTLMSSP_SIGNATURE)) {
            throw IllegalArgumentException("伺服器回傳的 NTLM Type 2 挑戰格式無效")
        }
        val bb = ByteBuffer.wrap(buf).order(ByteOrder.LITTLE_ENDIAN)
        val msgType = bb.getInt(8)
        if (msgType != 2) {
            throw IllegalArgumentException("預期的 NTLM Type 2 訊息，但收到類型 $msgType")
        }

        val targetLen = bb.getShort(12).toInt() and 0xFFFF
        val targetOffset = bb.getInt(16)
        val flags = bb.getInt(20)
        val serverChallenge = buf.copyOfRange(24, 32)

        var targetName = ""
        if (targetLen > 0 && targetOffset >= 0 && targetOffset + targetLen <= buf.size) {
            val rawTarget = buf.copyOfRange(targetOffset, targetOffset + targetLen)
            targetName = if ((flags and NTLMSSP_NEGOTIATE_UNICODE) != 0) {
                String(rawTarget, StandardCharsets.UTF_16LE)
            } else {
                String(rawTarget, StandardCharsets.ISO_8859_1)
            }
        }

        var targetInfo = ByteArray(0)
        if ((flags and NTLMSSP_NEGOTIATE_TARGET_INFO) != 0 && buf.size >= 48) {
            val tiLen = bb.getShort(40).toInt() and 0xFFFF
            val tiOffset = bb.getInt(44)
            if (tiLen > 0 && tiOffset >= 0 && tiOffset + tiLen <= buf.size) {
                targetInfo = buf.copyOfRange(tiOffset, tiOffset + tiLen)
            }
        }

        val serverTimestamp = if (targetInfo.isNotEmpty()) extractMsvAvTimestamp(targetInfo) else null

        return Type2Challenge(
            targetName = targetName,
            flags = flags,
            serverChallenge = serverChallenge,
            targetInfo = targetInfo,
            serverTimestamp = serverTimestamp
        )
    }

    private fun writeSecurityBuffer(
        bb: ByteBuffer,
        fieldOffset: Int,
        dataLen: Int,
        dataOffset: Int
    ) {
        bb.putShort(fieldOffset, dataLen.toShort())
        bb.putShort(fieldOffset + 2, dataLen.toShort())
        bb.putInt(fieldOffset + 4, dataOffset)
    }

    fun createType3Base64(
        type2Base64: String,
        rawUsername: String,
        password: String,
        explicitDomain: String? = null,
        workstation: String = "LEGACYMAILBOX",
        clientChallengeOverride: ByteArray? = null,
        nowMillisOverride: Long? = null
    ): String {
        val challenge = parseType2Base64(type2Base64)

        var username = rawUsername.trim()
        var domain = (explicitDomain ?: "").trim()

        if (username.contains("\\")) {
            val parts = username.split("\\", limit = 2)
            domain = parts[0]
            username = parts[1]
        } else if (username.contains("@")) {
            domain = domain.ifEmpty { "" }
        } else if (domain.isEmpty()) {
            domain = challenge.targetName
        }

        // NTOWFv2: HMAC_MD5(MD4(UTF16LE(password)), UTF16LE(UPPER(user) + domain))
        val ntHash = md4(password.toByteArray(StandardCharsets.UTF_16LE))
        val userDomBuf = (username.uppercase(Locale.ROOT) + domain).toByteArray(StandardCharsets.UTF_16LE)
        val responseKeyNt = hmacMd5(ntHash, userDomBuf)

        val clientChallenge = clientChallengeOverride?.copyOf(8)
            ?: ByteArray(8).also { secureRandom.nextBytes(it) }

        val timestampBuf = ByteArray(8)
        if (challenge.serverTimestamp != null) {
            System.arraycopy(challenge.serverTimestamp, 0, timestampBuf, 0, 8)
        } else {
            val nowMs = nowMillisOverride ?: System.currentTimeMillis()
            val fileTime = (nowMs + 11644473600000L) * 10000L
            ByteBuffer.wrap(timestampBuf).order(ByteOrder.LITTLE_ENDIAN).putLong(fileTime)
        }

        val avPairs = if (challenge.targetInfo.isNotEmpty()) {
            challenge.targetInfo
        } else {
            byteArrayOf(0, 0, 0, 0)
        }

        // NTLMv2 client challenge blob (temp)
        val temp = ByteArray(28 + avPairs.size + 4)
        temp[0] = 0x01 // RespType
        temp[1] = 0x01 // HiRespType
        System.arraycopy(timestampBuf, 0, temp, 8, 8)
        System.arraycopy(clientChallenge, 0, temp, 16, 8)
        System.arraycopy(avPairs, 0, temp, 28, avPairs.size)

        val ntProofInput = ByteArray(challenge.serverChallenge.size + temp.size)
        System.arraycopy(challenge.serverChallenge, 0, ntProofInput, 0, challenge.serverChallenge.size)
        System.arraycopy(temp, 0, ntProofInput, challenge.serverChallenge.size, temp.size)
        val ntProofStr = hmacMd5(responseKeyNt, ntProofInput)

        val ntChallengeResponse = ByteArray(ntProofStr.size + temp.size)
        System.arraycopy(ntProofStr, 0, ntChallengeResponse, 0, ntProofStr.size)
        System.arraycopy(temp, 0, ntChallengeResponse, ntProofStr.size, temp.size)

        val lmInput = ByteArray(challenge.serverChallenge.size + clientChallenge.size)
        System.arraycopy(challenge.serverChallenge, 0, lmInput, 0, challenge.serverChallenge.size)
        System.arraycopy(clientChallenge, 0, lmInput, challenge.serverChallenge.size, clientChallenge.size)
        val lmProof = hmacMd5(responseKeyNt, lmInput)

        val lmChallengeResponse = ByteArray(lmProof.size + clientChallenge.size)
        System.arraycopy(lmProof, 0, lmChallengeResponse, 0, lmProof.size)
        System.arraycopy(clientChallenge, 0, lmChallengeResponse, lmProof.size, clientChallenge.size)

        val domainBuf = domain.toByteArray(StandardCharsets.UTF_16LE)
        val userBuf = username.toByteArray(StandardCharsets.UTF_16LE)
        val workstationBuf = workstation.toByteArray(StandardCharsets.UTF_16LE)

        val headerLen = 64
        val domainOffset = headerLen
        val userOffset = domainOffset + domainBuf.size
        val workstationOffset = userOffset + userBuf.size
        val lmOffset = workstationOffset + workstationBuf.size
        val ntOffset = lmOffset + lmChallengeResponse.size
        val sessionKeyOffset = ntOffset + ntChallengeResponse.size
        val totalLen = sessionKeyOffset

        val msg = ByteArray(totalLen)
        System.arraycopy(NTLMSSP_SIGNATURE, 0, msg, 0, 8)
        val bb = ByteBuffer.wrap(msg).order(ByteOrder.LITTLE_ENDIAN)
        bb.putInt(8, 3) // MessageType = 3 (Authenticate)

        writeSecurityBuffer(bb, 12, lmChallengeResponse.size, lmOffset)
        writeSecurityBuffer(bb, 20, ntChallengeResponse.size, ntOffset)
        writeSecurityBuffer(bb, 28, domainBuf.size, domainOffset)
        writeSecurityBuffer(bb, 36, userBuf.size, userOffset)
        writeSecurityBuffer(bb, 44, workstationBuf.size, workstationOffset)
        writeSecurityBuffer(bb, 52, 0, sessionKeyOffset)

        val type3Flags =
            TYPE1_FLAGS or (if (challenge.targetInfo.isNotEmpty()) NTLMSSP_NEGOTIATE_TARGET_INFO else 0)
        bb.putInt(60, type3Flags)

        System.arraycopy(domainBuf, 0, msg, domainOffset, domainBuf.size)
        System.arraycopy(userBuf, 0, msg, userOffset, userBuf.size)
        System.arraycopy(workstationBuf, 0, msg, workstationOffset, workstationBuf.size)
        System.arraycopy(lmChallengeResponse, 0, msg, lmOffset, lmChallengeResponse.size)
        System.arraycopy(ntChallengeResponse, 0, msg, ntOffset, ntChallengeResponse.size)

        return Base64Codec.encode(msg)
    }
}
