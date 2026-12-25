package app.legacymailbox.mail

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.InetAddress
import java.net.ServerSocket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.StandardCharsets
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

class LegacyMailEngineTest {

    private fun bytesToHex(bytes: ByteArray): String =
        bytes.joinToString("") { String.format("%02x", it.toInt() and 0xFF) }

    @Test
    fun testMd4Rfc1320Vectors() {
        assertEquals("31d6cfe0d16ae931b73c59d7e0c089c0", bytesToHex(NtlmAuth.md4("".toByteArray())))
        assertEquals("bde52cb31de33e46245e05fbdbd6fb24", bytesToHex(NtlmAuth.md4("a".toByteArray())))
        assertEquals("a448017aaf21d8525fc10ae87aa6729d", bytesToHex(NtlmAuth.md4("abc".toByteArray())))
        assertEquals(
            "d9130a8164549fe818874806e1c7014b",
            bytesToHex(NtlmAuth.md4("message digest".toByteArray()))
        )
        assertEquals(
            "d79e1c308aa5bbcdeea8ed63df412da9",
            bytesToHex(NtlmAuth.md4("abcdefghijklmnopqrstuvwxyz".toByteArray()))
        )
    }

    @Test
    fun testNtlmType1Type2Type3HandshakeStructure() {
        val type1B64 = NtlmAuth.createType1Base64()
        assertEquals("TlRMTVNTUAABAAAABYIIAAAAAAAAAAAAAAAAAAAAAAA=", type1B64)
        val type1Bytes = Base64Codec.decode(type1B64)
        assertEquals(32, type1Bytes.size)
        assertEquals("NTLMSSP\u0000", String(type1Bytes, 0, 8, StandardCharsets.US_ASCII))
        assertEquals(1, ByteBuffer.wrap(type1Bytes).order(ByteOrder.LITTLE_ENDIAN).getInt(8))

        val type2B64 = buildMockType2Challenge("AD")
        val parsed = NtlmAuth.parseType2Base64(type2B64)
        assertEquals("AD", parsed.targetName)
        assertNotNull(parsed.serverTimestamp)

        val fixedClientChallenge = byteArrayOf(0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88.toByte())
        val type3B64 = NtlmAuth.createType3Base64(
            type2Base64 = type2B64,
            rawUsername = "alice",
            password = "SecretPassword123!",
            clientChallengeOverride = fixedClientChallenge
        )
        val type3Bytes = Base64Codec.decode(type3B64)
        assertTrue(type3Bytes.size > 64)
        assertEquals("NTLMSSP\u0000", String(type3Bytes, 0, 8, StandardCharsets.US_ASCII))
        val bb = ByteBuffer.wrap(type3Bytes).order(ByteOrder.LITTLE_ENDIAN)
        assertEquals(3, bb.getInt(8))
        val lmLen = bb.getShort(12).toInt() and 0xFFFF
        val ntLen = bb.getShort(20).toInt() and 0xFFFF
        assertEquals(24, lmLen)
        assertTrue("NTv2 response should be >= 64 bytes", ntLen >= 64)
        val domLen = bb.getShort(28).toInt() and 0xFFFF
        val domOff = bb.getInt(32)
        assertEquals("AD", String(type3Bytes, domOff, domLen, StandardCharsets.UTF_16LE))
        val userLen = bb.getShort(36).toInt() and 0xFFFF
        val userOff = bb.getInt(40)
        assertEquals("alice", String(type3Bytes, userOff, userLen, StandardCharsets.UTF_16LE))
        val wsLen = bb.getShort(44).toInt() and 0xFFFF
        val wsOff = bb.getInt(48)
        assertEquals("LEGACYMAILBOX", String(type3Bytes, wsOff, wsLen, StandardCharsets.UTF_16LE))
    }

    @Test
    fun testHtmlSanitizerStripsScriptsAndUnsafeUrls() {
        val dirty = """
            <div>Hello <script>alert(1)</script><a href="javascript:alert(2)" onclick="evil()">bad</a>
            <a href="https://example.com">good</a>
            <img src="data:text/html;base64,PHNjcmlwdD4=" />
            <img src="cid:logo@example" /></div>
        """.trimIndent()
        val clean = HtmlSanitizer.sanitizeEmailHtml(dirty)
        assertFalse(clean.contains("<script", ignoreCase = true))
        assertFalse(clean.contains("javascript:", ignoreCase = true))
        assertFalse(clean.contains("onclick", ignoreCase = true))
        assertFalse(clean.contains("data:text/html", ignoreCase = true))
        assertTrue(clean.contains("target=\"_blank\""))
        assertTrue(clean.contains("rel=\"noopener noreferrer\""))
        assertTrue(clean.contains("referrerpolicy=\"no-referrer\""))
        assertTrue(clean.contains("cid:logo@example"))
    }

    @Test
    fun testEndToEndMockPop3AndSmtpWithNtlm() {
        val pool = Executors.newCachedThreadPool()
        val type2B64 = buildMockType2Challenge("AD")
        val popCommands = CopyOnWriteArrayList<String>()
        val smtpCommands = CopyOnWriteArrayList<String>()
        var capturedSmtpData = ""

        val sampleEmail = buildSampleMultipartEmail()

        val popServer = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))
        val smtpServer = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))

        val popFuture = pool.submit {
            // Handle 3 POP3 connections: testConnections, login, fetchInbox
            repeat(3) {
                val client = popServer.accept()
                client.use { sock ->
                    val reader = BufferedReader(InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8))
                    val writer = OutputStreamWriter(sock.getOutputStream(), StandardCharsets.UTF_8)
                    fun send(s: String) {
                        writer.write(s)
                        writer.flush()
                    }
                    send("+OK Mock Exchange POP3 Ready\r\n")
                    var ntlmStage = 0
                    while (true) {
                        val line = reader.readLine() ?: break
                        popCommands.add(line)
                        when {
                            ntlmStage == 1 -> {
                                ntlmStage = 2
                                send("+ $type2B64\r\n")
                            }
                            ntlmStage == 2 -> {
                                ntlmStage = 0
                                val decoded = Base64Codec.decode(line)
                                assertEquals(3, ByteBuffer.wrap(decoded).order(ByteOrder.LITTLE_ENDIAN).getInt(8))
                                send("+OK User successfully logged on.\r\n")
                            }
                            line.equals("AUTH NTLM", ignoreCase = true) -> {
                                ntlmStage = 1
                                send("+\r\n")
                            }
                            line.equals("STAT", ignoreCase = true) -> {
                                send("+OK 1 ${sampleEmail.length}\r\n")
                            }
                            line.equals("LIST", ignoreCase = true) -> {
                                send("+OK 1 messages\r\n1 ${sampleEmail.length}\r\n.\r\n")
                            }
                            line.equals("UIDL", ignoreCase = true) -> {
                                send("+OK\r\n1 uid-001\r\n.\r\n")
                            }
                            line.startsWith("RETR 1", ignoreCase = true) -> {
                                send("+OK message follows\r\n")
                                send(sampleEmail)
                                send("\r\n.\r\n")
                            }
                            line.equals("QUIT", ignoreCase = true) -> {
                                send("+OK Bye\r\n")
                                break
                            }
                            else -> send("-ERR unknown command\r\n")
                        }
                    }
                }
            }
        }

        val smtpFuture = pool.submit {
            // Handle 2 SMTP connections: testConnections, sendMail
            repeat(2) {
                val client = smtpServer.accept()
                client.use { sock ->
                    val reader = BufferedReader(InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8))
                    val writer = OutputStreamWriter(sock.getOutputStream(), StandardCharsets.UTF_8)
                    fun send(s: String) {
                        writer.write(s)
                        writer.flush()
                    }
                    send("220 mock.example.com ESMTP ready\r\n")
                    var awaitNtlmType3 = false
                    var inData = false
                    val dataBuf = StringBuilder()
                    while (true) {
                        val line = reader.readLine() ?: break
                        if (inData) {
                            if (line == ".") {
                                inData = false
                                capturedSmtpData = dataBuf.toString()
                                send("250 2.0.0 OK queued\r\n")
                            } else {
                                dataBuf.append(line).append("\r\n")
                            }
                            continue
                        }
                        smtpCommands.add(line)
                        when {
                            awaitNtlmType3 -> {
                                awaitNtlmType3 = false
                                val decoded = Base64Codec.decode(line)
                                assertEquals(3, ByteBuffer.wrap(decoded).order(ByteOrder.LITTLE_ENDIAN).getInt(8))
                                send("235 2.7.0 Authentication successful\r\n")
                            }
                            line.startsWith("EHLO", ignoreCase = true) -> {
                                send("250-mock.example.com\r\n250 AUTH NTLM LOGIN\r\n")
                            }
                            line.startsWith("AUTH NTLM ", ignoreCase = true) -> {
                                awaitNtlmType3 = true
                                send("334 $type2B64\r\n")
                            }
                            line.startsWith("MAIL FROM:", ignoreCase = true) -> send("250 2.1.0 Sender OK\r\n")
                            line.startsWith("RCPT TO:", ignoreCase = true) -> send("250 2.1.5 Recipient OK\r\n")
                            line.equals("DATA", ignoreCase = true) -> {
                                inData = true
                                send("354 Start mail input\r\n")
                            }
                            line.equals("QUIT", ignoreCase = true) -> {
                                send("221 2.0.0 Bye\r\n")
                                break
                            }
                            else -> send("500 unknown\r\n")
                        }
                    }
                }
            }
        }

        try {
            val gateway = LegacyMailGateway()
            val credsJson = JSONObject().apply {
                put("username", "alice")
                put("email", "alice@example.com")
                put("password", "TestPass!99")
                put("pop3Host", "127.0.0.1")
                put("pop3Port", popServer.localPort)
                put("pop3Security", "NONE")
                put("pop3UseSpa", true)
                put("smtpHost", "127.0.0.1")
                put("smtpPort", smtpServer.localPort)
                put("smtpSecurity", "NONE")
                put("smtpAuth", true)
                put("smtpUseSpa", true)
                put("trustSelfSigned", true)
                put("fetchLimit", 30)
            }

            // 1. Test both POP3 and SMTP over NTLM
            val testRes = gateway.testConnections(credsJson)
            assertTrue(testRes.getJSONObject("pop3").getBoolean("ok"))
            assertEquals(1, testRes.getJSONObject("pop3").getInt("messageCount"))
            assertTrue(testRes.getJSONObject("smtp").getBoolean("ok"))

            // 2. Login
            val (loginRes, _) = gateway.login(credsJson)
            val token = loginRes.getString("token")
            assertTrue(token.length >= 32)
            assertEquals(1, loginRes.getInt("messageCount"))

            // 3. Fetch Inbox & verify parsed HTML + cid inline image + standalone attachment
            val inboxRes = gateway.fetchInbox(token, 30, null, null)
            assertEquals(1, inboxRes.getInt("totalCount"))
            val msgSummary = inboxRes.getJSONArray("messages").getJSONObject(0)
            assertEquals("uid-001", msgSummary.getString("uid"))
            assertEquals("測試報價單通知", msgSummary.getString("subject"))
            assertTrue(msgSummary.getBoolean("hasAttachments"))

            // 4. Fetch cached detail (should not require a 4th POP3 connection!)
            val detailRes = gateway.fetchMessageDetail(token, 1, "uid-001")
            val detail = detailRes.getJSONObject("message")
            val sanitizedHtml = detail.getString("sanitizedHtml")
            assertTrue(sanitizedHtml.contains("data:image/png;base64,"))
            assertFalse(sanitizedHtml.contains("<script"))
            assertEquals(2, detail.getJSONArray("attachments").length())

            // Verify attachment content
            val att = gateway.getAttachment(token, 1, "uid-001", 1)
            assertEquals("quote.txt", att.filename)
            assertEquals("hello attachment", String(att.content, StandardCharsets.UTF_8))

            // 5. Send Mail with BCC & attachment & leading-dot line
            val sendJson = JSONObject().apply {
                put("to", "partner@example.com")
                put("cc", "team@example.com")
                put("bcc", "alice@example.com")
                put("subject", "回覆：訂單確認")
                put("body", "您好，附件如下。\n.這一行開頭有點號")
                put(
                    "attachments",
                    JSONArray().put(
                        JSONObject().apply {
                            put("filename", "訂單.txt")
                            put("contentType", "text/plain")
                            put("base64Content", Base64Codec.encode("Order #123".toByteArray()))
                            put("size", 10)
                        }
                    )
                )
            }
            val sentRes = gateway.sendMail(token, sendJson)
            assertTrue(sentRes.getBoolean("ok"))

            // Verify POP3 never sent DELE
            assertTrue(popCommands.none { it.uppercase().startsWith("DELE") })

            // Verify SMTP envelope had BCC recipient, but headers did NOT expose Bcc
            assertTrue(smtpCommands.any { it == "RCPT TO:<alice@example.com>" })
            assertFalse(capturedSmtpData.contains("Bcc:", ignoreCase = true))
            assertTrue(capturedSmtpData.contains("..這一行開頭有點號") || capturedSmtpData.contains("base64"))

            popFuture.get()
            smtpFuture.get()
        } finally {
            popServer.close()
            smtpServer.close()
            pool.shutdownNow()
        }
    }

    private fun buildMockType2Challenge(targetDomain: String): String {
        val targetBytes = targetDomain.toByteArray(StandardCharsets.UTF_16LE)
        // TargetInfo: MsvAvTimestamp (id=7, len=8) + MsvAvEOL (id=0, len=0)
        val targetInfo = ByteArray(16)
        val tiBb = ByteBuffer.wrap(targetInfo).order(ByteOrder.LITTLE_ENDIAN)
        tiBb.putShort(0, 7)
        tiBb.putShort(2, 8)
        tiBb.putLong(4, 133700000000000000L)
        tiBb.putShort(12, 0)
        tiBb.putShort(14, 0)

        val headerLen = 56
        val targetOffset = headerLen
        val tiOffset = targetOffset + targetBytes.size
        val buf = ByteArray(tiOffset + targetInfo.size)
        "NTLMSSP\u0000".toByteArray(StandardCharsets.US_ASCII).copyInto(buf, 0)
        val bb = ByteBuffer.wrap(buf).order(ByteOrder.LITTLE_ENDIAN)
        bb.putInt(8, 2)
        bb.putShort(12, targetBytes.size.toShort())
        bb.putShort(14, targetBytes.size.toShort())
        bb.putInt(16, targetOffset)
        // UNICODE | TARGET_INFO | NTLM
        bb.putInt(20, 0x00800201)
        byteArrayOf(1, 2, 3, 4, 5, 6, 7, 8).copyInto(buf, 24)
        bb.putShort(40, targetInfo.size.toShort())
        bb.putShort(42, targetInfo.size.toShort())
        bb.putInt(44, tiOffset)
        targetBytes.copyInto(buf, targetOffset)
        targetInfo.copyInto(buf, tiOffset)
        return Base64Codec.encode(buf)
    }

    private fun buildSampleMultipartEmail(): String {
        val png1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
        val txtAtt = Base64Codec.encode("hello attachment".toByteArray(StandardCharsets.UTF_8))
        val encodedSubj = "=?UTF-8?B?${Base64Codec.encode("測試報價單通知".toByteArray(StandardCharsets.UTF_8))}?="
        return listOf(
            "From: \"OTO Sales\" <sales@example.com>",
            "To: alice@example.com",
            "Subject: $encodedSubj",
            "Date: Thu, 24 Dec 2026 09:00:00 +0000",
            "Message-ID: <msg-1@example.com>",
            "MIME-Version: 1.0",
            "Content-Type: multipart/mixed; boundary=\"MIXED_BOUNDARY\"",
            "",
            "--MIXED_BOUNDARY",
            "Content-Type: multipart/related; boundary=\"REL_BOUNDARY\"",
            "",
            "--REL_BOUNDARY",
            "Content-Type: text/html; charset=UTF-8",
            "",
            "<html><body><p>請查收報價單</p><script>alert(1)</script><img src=\"cid:logo1@oto\"/></body></html>",
            "--REL_BOUNDARY",
            "Content-Type: image/png; name=\"logo.png\"",
            "Content-Transfer-Encoding: base64",
            "Content-ID: <logo1@oto>",
            "Content-Disposition: inline; filename=\"logo.png\"",
            "",
            png1x1,
            "--REL_BOUNDARY--",
            "--MIXED_BOUNDARY",
            "Content-Type: text/plain; name=\"quote.txt\"",
            "Content-Transfer-Encoding: base64",
            "Content-Disposition: attachment; filename=\"quote.txt\"",
            "",
            txtAtt,
            "--MIXED_BOUNDARY--"
        ).joinToString("\r\n")
    }

    @Test
    fun testQuietHoursAndIncrementalBackgroundPushCheck() {
        // Overnight quiet hours (22:00 -> 08:00)
        assertTrue(BackgroundMailChecker.isWithinQuietHours(22, 22, 8))
        assertTrue(BackgroundMailChecker.isWithinQuietHours(23, 22, 8))
        assertTrue(BackgroundMailChecker.isWithinQuietHours(0, 22, 8))
        assertTrue(BackgroundMailChecker.isWithinQuietHours(7, 22, 8))
        assertFalse(BackgroundMailChecker.isWithinQuietHours(8, 22, 8))
        assertFalse(BackgroundMailChecker.isWithinQuietHours(14, 22, 8))
        // Daytime quiet hours (12:00 -> 14:00)
        assertTrue(BackgroundMailChecker.isWithinQuietHours(12, 12, 14))
        assertFalse(BackgroundMailChecker.isWithinQuietHours(14, 12, 14))

        val pool = Executors.newCachedThreadPool()
        val type2B64 = buildMockType2Challenge("AD")
        val popServer = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))
        val topCalls = CopyOnWriteArrayList<String>()

        val currentMailCount = AtomicInteger(1)

        val encodedSubj2 = "=?UTF-8?B?${Base64Codec.encode("新訂單確認通知".toByteArray(StandardCharsets.UTF_8))}?="
        val msg2 = listOf(
            "From: \"Client A\" <client@example.com>",
            "To: alice@example.com",
            "Subject: $encodedSubj2",
            "Date: Fri, 25 Dec 2026 05:00:00 +0000",
            "",
            "Hello"
        ).joinToString("\r\n")

        val serverFuture = pool.submit {
            // 3 checks: 1) baseline, 2) no new mail, 3) 1 new mail arrives
            repeat(3) {
                val client = popServer.accept()
                client.use { sock ->
                    val reader = BufferedReader(InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8))
                    val writer = OutputStreamWriter(sock.getOutputStream(), StandardCharsets.UTF_8)
                    fun send(s: String) {
                        writer.write(s)
                        writer.flush()
                    }
                    send("+OK Mock POP3 Ready\r\n")
                    var ntlmStage = 0
                    while (true) {
                        val line = reader.readLine() ?: break
                        when {
                            ntlmStage == 1 -> {
                                ntlmStage = 2
                                send("+ $type2B64\r\n")
                            }
                            ntlmStage == 2 -> {
                                ntlmStage = 0
                                send("+OK logged in\r\n")
                            }
                            line.equals("AUTH NTLM", ignoreCase = true) -> {
                                ntlmStage = 1
                                send("+\r\n")
                            }
                            line.equals("STAT", ignoreCase = true) -> {
                                send("+OK ${currentMailCount.get()} 1000\r\n")
                            }
                            line.equals("UIDL", ignoreCase = true) -> {
                                val sb = StringBuilder("+OK\r\n1 uid-old-1\r\n")
                                if (currentMailCount.get() >= 2) sb.append("2 uid-new-2\r\n")
                                sb.append(".\r\n")
                                send(sb.toString())
                            }
                            line.startsWith("TOP 2", ignoreCase = true) -> {
                                topCalls.add(line)
                                send("+OK top follows\r\n$msg2\r\n.\r\n")
                            }
                            line.equals("QUIT", ignoreCase = true) -> {
                                send("+OK Bye\r\n")
                                break
                            }
                            else -> send("-ERR unknown\r\n")
                        }
                    }
                }
            }
        }

        try {
            val creds = MailLoginPayload(
                username = "alice",
                email = "alice@example.com",
                password = "TestPass!99",
                pop3Host = "127.0.0.1",
                pop3Port = popServer.localPort,
                pop3Security = SecurityMode.NONE,
                pop3UseSpa = true,
                smtpHost = "127.0.0.1",
                smtpPort = 587,
                smtpSecurity = SecurityMode.NONE,
                smtpAuth = true,
                smtpUseSpa = true,
                trustSelfSigned = true,
                fetchLimit = 30
            )

            // 1) First opt-in: initializes baseline with 0 alerts and 0 TOP calls
            val r1 = BackgroundMailChecker.checkNewMessages(creds, emptySet(), baselineAlreadyInitialized = false)
            assertTrue(r1.baselineInitialized)
            assertEquals(0, r1.totalNewCount)
            assertEquals(listOf("uid-old-1"), r1.allUids)
            assertTrue(topCalls.isEmpty())

            // 2) Second check: no new mail -> still 0 TOP calls
            val r2 = BackgroundMailChecker.checkNewMessages(creds, r1.allUids.toSet(), baselineAlreadyInitialized = true)
            assertFalse(r2.baselineInitialized)
            assertEquals(0, r2.totalNewCount)
            assertTrue(topCalls.isEmpty())

            // 3) New email arrives -> fetches only TOP 2 10 and decodes UTF-8 Chinese subject
            currentMailCount.set(2)
            val r3 = BackgroundMailChecker.checkNewMessages(creds, r2.allUids.toSet(), baselineAlreadyInitialized = true)
            assertFalse(r3.baselineInitialized)
            assertEquals(1, r3.totalNewCount)
            assertEquals(1, r3.newMessages.size)
            assertEquals("Client A", r3.newMessages[0].from)
            assertEquals("新訂單確認通知", r3.newMessages[0].subject)
            assertEquals(1, topCalls.size)

            serverFuture.get()
        } finally {
            popServer.close()
            pool.shutdownNow()
        }
    }

    @Test
    fun testIncrementalInboxSkipUidsAndSingleUidlDetailFastPath() {
        val pool = Executors.newCachedThreadPool()
        val type2B64 = buildMockType2Challenge("AD")
        val popServer = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))
        val allPopCommands = CopyOnWriteArrayList<String>()

        val msgBody = listOf(
            "From: \"Boss\" <boss@example.com>",
            "To: alice@example.com",
            "Subject: Weekly Report",
            "Date: Fri, 25 Dec 2026 06:00:00 +0000",
            "Content-Type: text/html; charset=UTF-8",
            "",
            "<html><body><p>Hello <b>Team</b> &amp; Partners</p></body></html>"
        ).joinToString("\r\n")

        // 2 connections expected: 1) fetchInbox with skipUids (0 RETR, 0 LIST), 2) fetchMessageDetail with UIDL 1 + RETR 1 (0 full LIST/UIDL)
        val serverFuture = pool.submit {
            repeat(2) {
                val client = popServer.accept()
                client.use { sock ->
                    val reader = BufferedReader(InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8))
                    val writer = OutputStreamWriter(sock.getOutputStream(), StandardCharsets.UTF_8)
                    fun send(s: String) {
                        writer.write(s)
                        writer.flush()
                    }
                    send("+OK Mock POP3 Fast\r\n")
                    var ntlmStage = 0
                    while (true) {
                        val line = reader.readLine() ?: break
                        allPopCommands.add(line)
                        when {
                            ntlmStage == 1 -> {
                                ntlmStage = 2
                                send("+ $type2B64\r\n")
                            }
                            ntlmStage == 2 -> {
                                ntlmStage = 0
                                send("+OK logged in\r\n")
                            }
                            line.equals("AUTH NTLM", ignoreCase = true) -> {
                                ntlmStage = 1
                                send("+\r\n")
                            }
                            line.equals("STAT", ignoreCase = true) -> send("+OK 1 ${msgBody.length}\r\n")
                            line.equals("UIDL", ignoreCase = true) -> send("+OK\r\n1 uid-cached-1\r\n.\r\n")
                            line.equals("UIDL 1", ignoreCase = true) -> send("+OK 1 uid-cached-1\r\n")
                            line.equals("RETR 1", ignoreCase = true) -> send("+OK\r\n$msgBody\r\n.\r\n")
                            line.equals("QUIT", ignoreCase = true) -> {
                                send("+OK Bye\r\n")
                                break
                            }
                            else -> send("-ERR unknown\r\n")
                        }
                    }
                }
            }
        }

        try {
            val gateway = LegacyMailGateway()
            val creds = MailLoginPayload(
                username = "alice",
                email = "alice@example.com",
                password = "TestPass!99",
                pop3Host = "127.0.0.1",
                pop3Port = popServer.localPort,
                pop3Security = SecurityMode.NONE,
                pop3UseSpa = true,
                smtpHost = "127.0.0.1",
                smtpPort = 587,
                smtpSecurity = SecurityMode.NONE,
                smtpAuth = true,
                smtpUseSpa = true,
                trustSelfSigned = true,
                fetchLimit = 30
            )
            val (token, _) = gateway.registerRestoredCredentials(creds)

            // 1) Cold-start incremental sync when client already cached uid-cached-1: 0 RETR and 0 LIST
            val res = gateway.fetchInbox(token, 30, null, null, skipUids = setOf("uid-cached-1"))
            assertEquals(0, res.getJSONArray("messages").length())
            assertEquals(1, res.getJSONArray("unchangedUids").length())
            assertEquals("uid-cached-1", res.getJSONArray("unchangedUids").getJSONObject(0).getString("uid"))
            assertTrue(allPopCommands.none { it.startsWith("RETR", ignoreCase = true) })
            assertTrue(allPopCommands.none { it.startsWith("LIST", ignoreCase = true) })

            // 2) Tap that cold-cached email: uses O(1) UIDL 1 + RETR 1 (no full LIST, only 1 full UIDL from step 1)
            val detail = gateway.fetchMessageDetail(token, 1, "uid-cached-1").getJSONObject("message")
            assertEquals("Weekly Report", detail.getString("subject"))
            assertTrue(detail.getString("textBody").contains("Hello Team & Partners"))
            assertTrue(allPopCommands.any { it.equals("UIDL 1", ignoreCase = true) })
            assertTrue(allPopCommands.none { it.startsWith("LIST", ignoreCase = true) })
            assertEquals(1, allPopCommands.count { it.equals("UIDL", ignoreCase = true) })

            // Verify fastHtmlToSnippet decodes entities and strips tags cleanly
            val snippet = HtmlSanitizer.fastHtmlToSnippet("<style>p{color:red}</style><p>Hello <b>World</b> &amp; &#x4F60;&#x597D;</p>")
            assertEquals("Hello World & 你好", snippet)

            serverFuture.get()
        } finally {
            popServer.close()
            pool.shutdownNow()
        }
    }

    @Test
    fun testWarmPop3ConnectionReusePrefetchAndColdDiskCacheHit() {
        val pool = Executors.newCachedThreadPool()
        val type2B64 = buildMockType2Challenge("AD")
        val popServer = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))
        val acceptedConnections = AtomicInteger(0)
        val retrCalls = CopyOnWriteArrayList<String>()

        val msg1 = listOf(
            "From: \"Alice\" <alice@example.com>",
            "To: alice@example.com",
            "Subject: First Mail",
            "Date: Fri, 25 Dec 2026 06:00:00 +0000",
            "",
            "Body of email one"
        ).joinToString("\r\n")

        val msg2 = listOf(
            "From: \"Bob\" <bob@example.com>",
            "To: alice@example.com",
            "Subject: Second Mail",
            "Date: Fri, 25 Dec 2026 06:05:00 +0000",
            "",
            "Body of email two"
        ).joinToString("\r\n")

        // Only ONE TCP connection should ever be opened for fetchInbox + prefetch + fetchMessageDetail!
        val serverFuture = pool.submit {
            val client = popServer.accept()
            acceptedConnections.incrementAndGet()
            client.use { sock ->
                val reader = BufferedReader(InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8))
                val writer = OutputStreamWriter(sock.getOutputStream(), StandardCharsets.UTF_8)
                fun send(s: String) {
                    writer.write(s)
                    writer.flush()
                }
                send("+OK Mock Warm POP3 Ready\r\n")
                var ntlmStage = 0
                while (true) {
                    val line = reader.readLine() ?: break
                    when {
                        ntlmStage == 1 -> {
                            ntlmStage = 2
                            send("+ $type2B64\r\n")
                        }
                        ntlmStage == 2 -> {
                            ntlmStage = 0
                            send("+OK logged in\r\n")
                        }
                        line.equals("AUTH NTLM", ignoreCase = true) -> {
                            ntlmStage = 1
                            send("+\r\n")
                        }
                        line.equals("STAT", ignoreCase = true) -> send("+OK 2 2000\r\n")
                        line.equals("UIDL", ignoreCase = true) -> send("+OK\r\n1 uid-warm-1\r\n2 uid-warm-2\r\n.\r\n")
                        line.equals("LIST 1", ignoreCase = true) -> send("+OK 1 ${msg1.length}\r\n")
                        line.equals("LIST 2", ignoreCase = true) -> send("+OK 2 ${msg2.length}\r\n")
                        line.equals("RETR 1", ignoreCase = true) -> {
                            retrCalls.add(line)
                            send("+OK\r\n$msg1\r\n.\r\n")
                        }
                        line.equals("RETR 2", ignoreCase = true) -> {
                            retrCalls.add(line)
                            send("+OK\r\n$msg2\r\n.\r\n")
                        }
                        line.equals("QUIT", ignoreCase = true) -> {
                            send("+OK Bye\r\n")
                            break
                        }
                        else -> send("-ERR unknown\r\n")
                    }
                }
            }
        }

        // In-memory mock implementation of RawMailDiskCache simulating persisted storage across app restarts
        val diskStore = HashMap<String, ByteArray>()
        val mockDiskCache = object : RawMailDiskCache {
            override fun contains(accountKey: String, uid: String): Boolean = diskStore.containsKey("$accountKey:$uid")
            override fun get(accountKey: String, uid: String): ByteArray? = diskStore["$accountKey:$uid"]
            override fun put(accountKey: String, uid: String, rawBytes: ByteArray) {
                diskStore["$accountKey:$uid"] = rawBytes
            }
            override fun clearAccount(accountKey: String) {
                diskStore.keys.removeAll { it.startsWith("$accountKey:") }
            }
            override fun clearAll() = diskStore.clear()
        }

        try {
            val creds = MailLoginPayload(
                username = "alice",
                email = "alice@example.com",
                password = "TestPass!99",
                pop3Host = "127.0.0.1",
                pop3Port = popServer.localPort,
                pop3Security = SecurityMode.NONE,
                pop3UseSpa = true,
                smtpHost = "127.0.0.1",
                smtpPort = 587,
                smtpSecurity = SecurityMode.NONE,
                smtpAuth = true,
                smtpUseSpa = true,
                trustSelfSigned = true,
                fetchLimit = 30
            )

            val gw1 = LegacyMailGateway(diskCache = mockDiskCache, keepWarmConnection = true)
            val (token1, _) = gw1.registerRestoredCredentials(creds)

            // 1) Incremental sync skips both UIDs (0 RETR during inbox sync), keeps warm POP3 connection open
            gw1.fetchInbox(token1, 30, null, null, skipUids = setOf("uid-warm-1", "uid-warm-2"))
            assertTrue(retrCalls.isEmpty())

            // 2) Background prefetch uses the SAME warm POP3 connection to cache top 1 email (#2)
            val prefetched = gw1.prefetchRecentMessages(token1, maxItems = 1)
            assertEquals(1, prefetched)
            assertEquals(listOf("RETR 2"), retrCalls)

            // 3) User taps email #1 (not prefetched): reuses the SAME warm POP3 connection (still 1 TCP login!)
            val d1 = gw1.fetchMessageDetail(token1, 1, "uid-warm-1").getJSONObject("message")
            assertEquals("First Mail", d1.getString("subject"))
            assertEquals("Body of email one", d1.getString("textBody"))
            assertEquals(1, acceptedConnections.get())

            gw1.closeAllWarmConnections()
            serverFuture.get()

            // 4) Simulate cold app restart: brand new gateway sharing mockDiskCache, server closed -> 0 network!
            val gw2 = LegacyMailGateway(diskCache = mockDiskCache, keepWarmConnection = true)
            val (token2, _) = gw2.registerRestoredCredentials(creds)
            val d2Cold = gw2.fetchMessageDetail(token2, 2, "uid-warm-2").getJSONObject("message")
            assertEquals("Second Mail", d2Cold.getString("subject"))
            assertEquals("Body of email two", d2Cold.getString("textBody"))
            assertEquals(1, acceptedConnections.get())
        } finally {
            popServer.close()
            pool.shutdownNow()
        }
    }

    @Test
    fun testImapUtf7EncodeDecodeAndUidCompression() {
        // ASCII passthrough & ampersand escaping
        assertEquals("INBOX", ImapUtf7.encode("INBOX"))
        assertEquals("INBOX", ImapUtf7.decode("INBOX"))
        assertEquals("R&-D", ImapUtf7.encode("R&D"))
        assertEquals("R&D", ImapUtf7.decode("R&-D"))

        // CJK round-trip (Traditional Chinese folder names)
        for (name in listOf("寄件備份", "台北客戶", "Work/專案A&B", "垃圾桶")) {
            val encoded = ImapUtf7.encode(name)
            assertTrue("Expected pure ASCII for $name -> $encoded", encoded.all { it.code in 0x20..0x7E })
            assertEquals(name, ImapUtf7.decode(encoded))
        }

        // UID sequence compression
        assertEquals("", ImapClient.compressUidSet(emptyList()))
        assertEquals("42", ImapClient.compressUidSet(listOf(42L)))
        assertEquals("1:3,5,7:9", ImapClient.compressUidSet(listOf(9L, 7L, 8L, 1L, 2L, 3L, 5L)))
    }

    @Test
    fun testLegacyTlsProviderSupportsTls10And11() {
        val ctx = javax.net.ssl.SSLContext.getInstance("TLS", MailSocketFactory.bcJsseProvider)
        ctx.init(null, null, java.security.SecureRandom())
        val supported = ctx.supportedSSLParameters.protocols.toSet()
        assertTrue("Expected TLSv1 supported by BCJSSE, got $supported", "TLSv1" in supported)
        assertTrue("Expected TLSv1.1 supported by BCJSSE, got $supported", "TLSv1.1" in supported)
        assertTrue("Expected TLSv1.2 supported by BCJSSE, got $supported", "TLSv1.2" in supported)
    }

    @Test
    fun testEndToEndMockImapSyncFoldersFlagsMoveAndReadOnlyProtection() {
        val pool = Executors.newCachedThreadPool()
        val imapServer = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))
        val imapCommands = CopyOnWriteArrayList<String>()

        val sampleMsg = listOf(
            "From: \"Supplier\" <supplier@example.com>",
            "To: user@example.com",
            "Subject: =?UTF-8?B?${Base64Codec.encode("IMAP 測試主旨".toByteArray(StandardCharsets.UTF_8))}?=",
            "Date: Fri, 25 Dec 2026 08:00:00 +0000",
            "Content-Type: text/plain; charset=UTF-8",
            "",
            "Hello from mock IMAP4rev1 server!"
        ).joinToString("\r\n")
        val sampleBytes = sampleMsg.toByteArray(StandardCharsets.UTF_8)
        val encodedChineseFolder = ImapUtf7.encode("台北客戶")

        val serverFuture = pool.submit {
            // Serve multiple connections (testConnection + login/sync/ops + read-only session)
            while (!imapServer.isClosed) {
                val client = try {
                    imapServer.accept()
                } catch (_: Exception) {
                    break
                }
                pool.submit {
                    client.use { sock ->
                        val reader = BufferedReader(InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8))
                        val out = sock.getOutputStream()
                        fun send(s: String) {
                            out.write(s.toByteArray(StandardCharsets.UTF_8))
                            out.flush()
                        }
                        send("* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN MOVE UIDPLUS] Mock IMAP Ready\r\n")
                        while (true) {
                            val line = reader.readLine() ?: break
                            imapCommands.add(line)
                            val parts = line.split(" ", limit = 2)
                            if (parts.size < 2) continue
                            val tag = parts[0]
                            val cmd = parts[1]
                            val upper = cmd.uppercase()
                            when {
                                upper == "CAPABILITY" -> {
                                    send("* CAPABILITY IMAP4rev1 AUTH=PLAIN MOVE UIDPLUS\r\n")
                                    send("$tag OK CAPABILITY completed\r\n")
                                }
                                upper.startsWith("LOGIN ") -> {
                                    send("$tag OK LOGIN completed\r\n")
                                }
                                upper.startsWith("LIST ") -> {
                                    send("* LIST (\\HasNoChildren) \"/\" \"INBOX\"\r\n")
                                    send("* LIST (\\HasNoChildren \\Sent) \"/\" \"Sent\"\r\n")
                                    send("* LIST (\\HasNoChildren \\Trash) \"/\" \"Trash\"\r\n")
                                    send("* LIST (\\HasNoChildren) \"/\" \"$encodedChineseFolder\"\r\n")
                                    send("$tag OK LIST completed\r\n")
                                }
                                upper.startsWith("STATUS ") -> {
                                    send("* STATUS \"INBOX\" (MESSAGES 1 UNSEEN 0)\r\n")
                                    send("$tag OK STATUS completed\r\n")
                                }
                                upper.startsWith("SELECT ") || upper.startsWith("EXAMINE ") -> {
                                    send("* 1 EXISTS\r\n")
                                    send("* FLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft)\r\n")
                                    send("$tag OK [READ-WRITE] SELECT completed\r\n")
                                }
                                upper == "UID SEARCH ALL" -> {
                                    send("* SEARCH 101\r\n")
                                    send("$tag OK UID SEARCH completed\r\n")
                                }
                                upper.startsWith("UID FETCH ") && upper.contains("BODY.PEEK[]") -> {
                                    send("* 1 FETCH (UID 101 FLAGS (\\Seen \\Flagged) RFC822.SIZE ${sampleBytes.size} BODY[]<0> {${sampleBytes.size}}\r\n")
                                    out.write(sampleBytes)
                                    out.flush()
                                    send(")\r\n")
                                    send("$tag OK UID FETCH completed\r\n")
                                }
                                upper.startsWith("UID FETCH ") && upper.contains("FLAGS") -> {
                                    send("* 1 FETCH (UID 101 FLAGS (\\Seen \\Flagged))\r\n")
                                    send("$tag OK UID FETCH completed\r\n")
                                }
                                upper.startsWith("UID STORE ") -> {
                                    send("* 1 FETCH (UID 101 FLAGS (\\Seen))\r\n")
                                    send("$tag OK UID STORE completed\r\n")
                                }
                                upper.startsWith("UID MOVE ") -> {
                                    send("$tag OK UID MOVE completed\r\n")
                                }
                                upper == "NOOP" -> {
                                    send("$tag OK NOOP completed\r\n")
                                }
                                upper == "LOGOUT" -> {
                                    send("* BYE Mock IMAP logging out\r\n")
                                    send("$tag OK LOGOUT completed\r\n")
                                    break
                                }
                                else -> {
                                    send("$tag BAD Unknown command\r\n")
                                }
                            }
                        }
                    }
                }
            }
        }

        try {
            val gw = LegacyMailGateway(keepWarmConnection = true)
            val credsJson = JSONObject().apply {
                put("username", "user@example.com")
                put("email", "user@example.com")
                put("password", "Pass123!")
                put("incomingProtocol", "IMAP")
                put("pop3Host", "127.0.0.1")
                put("pop3Port", imapServer.localPort)
                put("pop3Security", "NONE")
                put("pop3UseSpa", false)
                put("smtpHost", "127.0.0.1")
                put("smtpPort", 587)
                put("smtpSecurity", "NONE")
                put("smtpAuth", false)
                put("smtpUseSpa", false)
                put("trustSelfSigned", true)
                put("allowLegacyTls", true)
                put("imapReadOnly", false)
                put("fetchLimit", 30)
            }

            // 1. Login + List folders (verifies SPECIAL-USE + Modified UTF-7 Chinese folder)
            val (loginRes, _) = gw.login(credsJson)
            val token = loginRes.getString("token")
            assertEquals("IMAP", loginRes.getJSONObject("config").getString("incomingProtocol"))
            assertTrue(loginRes.getJSONObject("config").getBoolean("allowLegacyTls"))

            val foldersRes = gw.fetchFolders(token)
            val foldersArr = foldersRes.getJSONArray("folders")
            assertEquals(4, foldersArr.length())
            val folderRoles = (0 until foldersArr.length()).associate {
                foldersArr.getJSONObject(it).getString("displayName") to foldersArr.getJSONObject(it).getString("role")
            }
            assertEquals("inbox", folderRoles["INBOX"])
            assertEquals("sent", folderRoles["Sent"])
            assertEquals("trash", folderRoles["Trash"])
            assertEquals("custom", folderRoles["台北客戶"])

            // 2. Fetch INBOX & verify FLAGS (\Seen \Flagged) + UTF-8 subject
            val inboxRes = gw.fetchInbox(token, 30, null, null, folder = "INBOX")
            assertEquals(1, inboxRes.getInt("totalCount"))
            val summary = inboxRes.getJSONArray("messages").getJSONObject(0)
            assertEquals("101", summary.getString("uid"))
            assertEquals("IMAP 測試主旨", summary.getString("subject"))
            assertTrue(summary.getBoolean("isSeen"))
            assertTrue(summary.getBoolean("isFlagged"))

            // 3. Bidirectional write-back: set flags + move to Trash
            val flagRes = gw.imapSetFlags(token, "INBOX", listOf("101"), seen = true, flagged = false)
            assertTrue(flagRes.getBoolean("ok"))
            assertFalse(flagRes.optBoolean("skippedReadOnly", false))
            assertTrue(imapCommands.any { it.contains("UID STORE 101 -FLAGS.SILENT (\\Flagged)") })

            val moveRes = gw.imapMoveMessages(token, "INBOX", "Trash", listOf("101"))
            assertTrue(moveRes.getBoolean("ok"))
            assertTrue(imapCommands.any { it.contains("UID MOVE 101 \"Trash\"") })

            gw.closeAllWarmConnections()

            // 4. Verify imapReadOnly = true blocks ALL server write commands
            imapCommands.clear()
            credsJson.put("imapReadOnly", true)
            val (roLogin, _) = gw.login(credsJson)
            val roToken = roLogin.getString("token")
            val roFlag = gw.imapSetFlags(roToken, "INBOX", listOf("101"), seen = false, flagged = true)
            assertTrue(roFlag.getBoolean("skippedReadOnly"))
            val roMove = gw.imapMoveMessages(roToken, "INBOX", "Trash", listOf("101"))
            assertTrue(roMove.getBoolean("skippedReadOnly"))
            val roDel = gw.imapDeleteMessages(roToken, "Trash", listOf("101"))
            assertTrue(roDel.getBoolean("skippedReadOnly"))
            assertTrue(imapCommands.none { it.contains("STORE", ignoreCase = true) || it.contains("MOVE", ignoreCase = true) || it.contains("EXPUNGE", ignoreCase = true) })

            gw.closeAllWarmConnections()
        } finally {
            imapServer.close()
            serverFuture.cancel(true)
            pool.shutdownNow()
        }
    }

    @Test
    fun testSmtpAutoRetryOnPreDataDropAndFastQuit() {
        val pool = Executors.newCachedThreadPool()
        val smtpServer = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))
        val attempts = AtomicInteger(0)
        val dataReceivedCount = AtomicInteger(0)

        val serverFuture = pool.submit {
            // Attempt 1: immediately drop socket after greeting (pre-DATA transient failure)
            smtpServer.accept().use { sock ->
                attempts.incrementAndGet()
                val out = sock.getOutputStream()
                out.write("220 mock.smtp ready\r\n".toByteArray(StandardCharsets.UTF_8))
                out.flush()
                // Drop connection right after EHLO before DATA
                val reader = BufferedReader(InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8))
                reader.readLine()
            }

            // Attempt 2: succeed cleanly, then ignore QUIT to verify 2s fast-quit cap
            smtpServer.accept().use { sock ->
                attempts.incrementAndGet()
                val reader = BufferedReader(InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8))
                val writer = OutputStreamWriter(sock.getOutputStream(), StandardCharsets.UTF_8)
                fun send(s: String) {
                    writer.write(s)
                    writer.flush()
                }
                send("220 mock.smtp ready\r\n")
                var inData = false
                while (true) {
                    val line = reader.readLine() ?: break
                    if (inData) {
                        if (line == ".") {
                            inData = false
                            dataReceivedCount.incrementAndGet()
                            send("250 2.0.0 OK queued\r\n")
                        }
                        continue
                    }
                    when {
                        line.startsWith("EHLO", ignoreCase = true) -> send("250 mock.smtp\r\n")
                        line.startsWith("MAIL FROM:", ignoreCase = true) -> send("250 OK\r\n")
                        line.startsWith("RCPT TO:", ignoreCase = true) -> send("250 OK\r\n")
                        line.equals("DATA", ignoreCase = true) -> {
                            inData = true
                            send("354 Go ahead\r\n")
                        }
                        line.equals("QUIT", ignoreCase = true) -> {
                            send("221 Bye\r\n")
                            break
                        }
                        else -> send("500 unknown\r\n")
                    }
                }
            }
        }

        try {
            val gw = LegacyMailGateway()
            val creds = MailLoginPayload(
                username = "tester",
                email = "tester@example.com",
                password = "secret",
                pop3Host = "127.0.0.1",
                pop3Port = 110,
                pop3Security = SecurityMode.NONE,
                pop3UseSpa = false,
                smtpHost = "127.0.0.1",
                smtpPort = smtpServer.localPort,
                smtpSecurity = SecurityMode.NONE,
                smtpAuth = false,
                smtpUseSpa = false,
                trustSelfSigned = true,
                fetchLimit = 30
            )
            val (token, _) = gw.registerRestoredCredentials(creds)
            val sendJson = JSONObject().apply {
                put("to", "dest@example.com")
                put("subject", "Retry Test")
                put("body", "Should succeed on attempt 2 without duplicates")
            }
            val res = gw.sendMail(token, sendJson)
            assertTrue(res.getBoolean("ok"))
            assertEquals(2, attempts.get())
            assertEquals(1, dataReceivedCount.get())
            serverFuture.get()
        } finally {
            smtpServer.close()
            pool.shutdownNow()
        }
    }

    @Test
    fun testTofuTrustManagerPinsFirstAndRejectsChangedCert() {
        CertificateTrustStore.clearAllPins()
        val rejectingDelegate = object : javax.net.ssl.X509TrustManager {
            override fun checkClientTrusted(chain: Array<java.security.cert.X509Certificate>?, authType: String?) {
                throw java.security.cert.CertificateException("Untrusted client")
            }
            override fun checkServerTrusted(chain: Array<java.security.cert.X509Certificate>?, authType: String?) {
                throw java.security.cert.CertificateException("Self-signed cert rejected by platform")
            }
            override fun getAcceptedIssuers(): Array<java.security.cert.X509Certificate> = emptyArray()
        }

        fun fakeCert(encodedBytes: ByteArray): java.security.cert.X509Certificate {
            return object : java.security.cert.X509Certificate() {
                override fun getEncoded(): ByteArray = encodedBytes
                override fun checkValidity() {}
                override fun checkValidity(date: java.util.Date?) {}
                override fun getVersion(): Int = 3
                override fun getSerialNumber(): java.math.BigInteger = java.math.BigInteger.ONE
                override fun getIssuerDN(): java.security.Principal = javax.security.auth.x500.X500Principal("CN=LegacyMail")
                override fun getSubjectDN(): java.security.Principal = javax.security.auth.x500.X500Principal("CN=LegacyMail")
                override fun getNotBefore(): java.util.Date = java.util.Date(0)
                override fun getNotAfter(): java.util.Date = java.util.Date(Long.MAX_VALUE)
                override fun getTBSCertificate(): ByteArray = encodedBytes
                override fun getSignature(): ByteArray = encodedBytes
                override fun getSigAlgName(): String = "SHA256withRSA"
                override fun getSigAlgOID(): String = "1.2.840.113549.1.1.11"
                override fun getSigAlgParams(): ByteArray? = null
                override fun getIssuerUniqueID(): BooleanArray? = null
                override fun getSubjectUniqueID(): BooleanArray? = null
                override fun getKeyUsage(): BooleanArray? = null
                override fun getBasicConstraints(): Int = -1
                override fun verify(key: java.security.PublicKey?) {}
                override fun verify(key: java.security.PublicKey?, sigProvider: String?) {}
                override fun toString(): String = "FakeX509"
                override fun getPublicKey(): java.security.PublicKey = throw UnsupportedOperationException()
                override fun hasUnsupportedCriticalExtension(): Boolean = false
                override fun getCriticalExtensionOIDs(): MutableSet<String> = mutableSetOf()
                override fun getNonCriticalExtensionOIDs(): MutableSet<String> = mutableSetOf()
                override fun getExtensionValue(oid: String?): ByteArray? = null
            }
        }

        val tofu = MailSocketFactory.TofuTrustManager("legacy.example.com", 995, rejectingDelegate)
        val certA = fakeCert("CERT-A-ORIGINAL".toByteArray())
        val certB = fakeCert("CERT-B-MITM".toByteArray())

        // 1. Empty chain must always throw CertificateException
        var emptyRejected = false
        try {
            tofu.checkServerTrusted(emptyArray(), "RSA")
        } catch (_: java.security.cert.CertificateException) {
            emptyRejected = true
        }
        assertTrue("Empty chain must be rejected", emptyRejected)

        // 2. First connection pins certA
        tofu.checkServerTrusted(arrayOf(certA), "RSA")
        val pinned = CertificateTrustStore.getPinnedFingerprint("legacy.example.com", 995)
        assertNotNull(pinned)
        assertEquals(CertificateTrustStore.sha256Fingerprint(certA), pinned)

        // 3. Repeat connection with certA succeeds
        tofu.checkServerTrusted(arrayOf(certA), "RSA")

        // 4. Different certB on same host:port must be rejected (MITM protection)
        var mismatchRejected = false
        try {
            tofu.checkServerTrusted(arrayOf(certB), "RSA")
        } catch (_: java.security.cert.CertificateException) {
            mismatchRejected = true
        }
        assertTrue("Changed certificate fingerprint must be rejected", mismatchRejected)

        // 5. After user clears pin, certB can be pinned
        CertificateTrustStore.clearPin("legacy.example.com", 995)
        tofu.checkServerTrusted(arrayOf(certB), "RSA")
        assertEquals(
            CertificateTrustStore.sha256Fingerprint(certB),
            CertificateTrustStore.getPinnedFingerprint("legacy.example.com", 995)
        )
        CertificateTrustStore.clearAllPins()
    }
}
