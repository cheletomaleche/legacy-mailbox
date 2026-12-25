package app.legacymailbox.mail

import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.bouncycastle.jsse.provider.BouncyCastleJsseProvider
import java.net.InetSocketAddress
import java.net.Socket
import java.security.KeyStore
import java.security.Provider
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLParameters
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.TrustManager
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

object MailSocketFactory {
    private val LEGACY_TLS_PROTOCOLS = listOf("TLSv1.3", "TLSv1.2", "TLSv1.1", "TLSv1")

    private val defaultX509TrustManager: X509TrustManager by lazy {
        val tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        tmf.init(null as KeyStore?)
        tmf.trustManagers
            .filterIsInstance<X509TrustManager>()
            .firstOrNull()
            ?: throw IllegalStateException("No platform X509TrustManager available")
    }

    private val defaultTrustManagers: Array<TrustManager> by lazy {
        arrayOf(defaultX509TrustManager)
    }

    // Isolated BouncyCastle provider instances (never installed globally into Security.addProvider)
    // so Android Keystore / Conscrypt stay untouched while legacy TLS 1.0/1.1 works even on Android 14/15+.
    internal val bcProvider: Provider by lazy { BouncyCastleProvider() }
    internal val bcJsseProvider: Provider by lazy { BouncyCastleJsseProvider(bcProvider) }

    /**
     * Play-Store-compliant Trust-On-First-Use (TOFU) TrustManager.
     *
     * 1. Validates the chain via the platform X509TrustManager first.
     * 2. If platform validation fails (e.g., legacy self-signed or expired enterprise cert),
     *    checks the leaf certificate's SHA-256 fingerprint against CertificateTrustStore:
     *    - Matching pinned fingerprint -> trusted.
     *    - No pin yet -> pins on first opted-in connection.
     *    - Different fingerprint than pinned -> throws CertificateException (MITM protection).
     */
    internal class TofuTrustManager(
        private val host: String,
        private val port: Int,
        private val delegate: X509TrustManager = defaultX509TrustManager
    ) : X509TrustManager {

        @Throws(CertificateException::class)
        override fun checkClientTrusted(chain: Array<X509Certificate>?, authType: String?) {
            if (chain.isNullOrEmpty()) {
                throw CertificateException("Empty client certificate chain")
            }
            delegate.checkClientTrusted(chain, authType)
        }

        @Throws(CertificateException::class)
        override fun checkServerTrusted(chain: Array<X509Certificate>?, authType: String?) {
            if (chain.isNullOrEmpty()) {
                throw CertificateException("Empty server certificate chain for $host:$port")
            }
            try {
                delegate.checkServerTrusted(chain, authType)
                return
            } catch (platformError: CertificateException) {
                val leaf = chain[0]
                val actualFingerprint = CertificateTrustStore.sha256Fingerprint(leaf)
                val existingPin = CertificateTrustStore.getPinnedFingerprint(host, port)
                if (existingPin == null) {
                    CertificateTrustStore.pinFingerprint(host, port, actualFingerprint)
                    return
                }
                if (existingPin.equals(actualFingerprint, ignoreCase = true)) {
                    return
                }
                throw CertificateException(
                    "Certificate fingerprint mismatch for $host:$port (expected $existingPin, got $actualFingerprint). " +
                        "If the server renewed its certificate, clear the saved server pin in Settings.",
                    platformError
                )
            }
        }

        override fun getAcceptedIssuers(): Array<X509Certificate> = delegate.acceptedIssuers
    }

    private fun buildSslContext(
        host: String,
        port: Int,
        trustSelfSigned: Boolean,
        allowLegacyTls: Boolean
    ): SSLContext {
        val tm: Array<TrustManager> = if (trustSelfSigned) {
            arrayOf(TofuTrustManager(host, port))
        } else {
            defaultTrustManagers
        }
        return if (allowLegacyTls) {
            try {
                SSLContext.getInstance("TLS", bcJsseProvider).apply {
                    init(null, tm, SecureRandom())
                }
            } catch (_: Throwable) {
                SSLContext.getInstance("TLS").apply {
                    init(null, tm, SecureRandom())
                }
            }
        } else {
            SSLContext.getInstance("TLS").apply {
                init(null, tm, SecureRandom())
            }
        }
    }

    private fun createSslSocketFactory(
        host: String,
        port: Int,
        trustSelfSigned: Boolean,
        allowLegacyTls: Boolean
    ): SSLSocketFactory {
        if (!allowLegacyTls && !trustSelfSigned) {
            return SSLSocketFactory.getDefault() as SSLSocketFactory
        }
        return buildSslContext(host, port, trustSelfSigned, allowLegacyTls).socketFactory
    }

    private fun configureSslSocket(
        sslSocket: SSLSocket,
        host: String,
        trustSelfSigned: Boolean,
        allowLegacyTls: Boolean
    ) {
        if (allowLegacyTls) {
            val supportedProtos = sslSocket.supportedProtocols.orEmpty().toSet()
            val desiredProtos = LEGACY_TLS_PROTOCOLS.filter { it in supportedProtos }
            if (desiredProtos.isNotEmpty()) {
                try {
                    sslSocket.enabledProtocols = desiredProtos.toTypedArray()
                } catch (_: Throwable) {
                }
            }
            val supportedCiphers = sslSocket.supportedCipherSuites.orEmpty()
            val usableCiphers = supportedCiphers.filter { suite ->
                !suite.contains("_NULL_", ignoreCase = true) &&
                    !suite.contains("_anon_", ignoreCase = true) &&
                    !suite.contains("_EXPORT_", ignoreCase = true)
            }
            if (usableCiphers.isNotEmpty()) {
                try {
                    sslSocket.enabledCipherSuites = usableCiphers.toTypedArray()
                } catch (_: Throwable) {
                }
            }
        }

        if (!trustSelfSigned) {
            try {
                val params: SSLParameters = sslSocket.sslParameters
                params.endpointIdentificationAlgorithm = "HTTPS"
                sslSocket.sslParameters = params
            } catch (_: Throwable) {
                // Fallback on Android API 23 where SSLParameters.setEndpointIdentificationAlgorithm is unavailable
            }
        }
    }

    fun openSocket(
        host: String,
        port: Int,
        security: SecurityMode,
        trustSelfSigned: Boolean,
        allowLegacyTls: Boolean = false,
        connectTimeoutMs: Int = 15_000,
        readTimeoutMs: Int = 30_000
    ): Socket {
        val raw = Socket()
        try {
            raw.tcpNoDelay = true
            raw.receiveBufferSize = 64 * 1024
        } catch (_: Exception) {
        }
        raw.connect(InetSocketAddress(host, port), connectTimeoutMs)
        raw.soTimeout = readTimeoutMs

        if (security == SecurityMode.SSL) {
            val factory = createSslSocketFactory(host, port, trustSelfSigned, allowLegacyTls)
            val ssl = factory.createSocket(raw, host, port, true) as SSLSocket
            ssl.soTimeout = readTimeoutMs
            try {
                ssl.tcpNoDelay = true
            } catch (_: Exception) {
            }
            configureSslSocket(ssl, host, trustSelfSigned, allowLegacyTls)
            ssl.startHandshake()
            return ssl
        }
        return raw
    }

    fun upgradeToTls(
        rawSocket: Socket,
        host: String,
        port: Int,
        trustSelfSigned: Boolean,
        allowLegacyTls: Boolean = false,
        readTimeoutMs: Int = 30_000
    ): SSLSocket {
        val factory = createSslSocketFactory(host, port, trustSelfSigned, allowLegacyTls)
        val ssl = factory.createSocket(rawSocket, host, port, true) as SSLSocket
        ssl.soTimeout = readTimeoutMs
        configureSslSocket(ssl, host, trustSelfSigned, allowLegacyTls)
        ssl.startHandshake()
        return ssl
    }
}
