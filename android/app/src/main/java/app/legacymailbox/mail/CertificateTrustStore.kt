package app.legacymailbox.mail

import android.content.Context
import android.content.SharedPreferences
import java.security.MessageDigest
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap

/**
 * Trust-On-First-Use (TOFU) SHA-256 certificate pin store for legacy / self-signed mail servers.
 *
 * Unlike an unsafe empty X509TrustManager that silently accepts every certificate, this store
 * pins the leaf certificate's SHA-256 fingerprint per host:port on first opted-in connection and
 * strictly rejects any subsequent certificate change unless the user explicitly clears the pin.
 */
object CertificateTrustStore {
    private const val PREFS_NAME = "legacymailbox_tofu_pins_v1"

    private val memoryPins = ConcurrentHashMap<String, String>()
    @Volatile
    private var prefs: SharedPreferences? = null

    fun init(context: Context) {
        if (prefs != null) return
        val appPrefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs = appPrefs
        appPrefs.all.forEach { (key, value) ->
            if (value is String && value.isNotBlank()) {
                memoryPins[key] = value
            }
        }
    }

    fun hostKey(host: String, port: Int): String = "${host.trim().lowercase()}:$port"

    fun sha256Fingerprint(cert: X509Certificate): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(cert.encoded)
        return digest.joinToString(":") { "%02X".format(it) }
    }

    fun getPinnedFingerprint(host: String, port: Int): String? {
        val key = hostKey(host, port)
        return memoryPins[key] ?: prefs?.getString(key, null)?.also { memoryPins[key] = it }
    }

    fun pinFingerprint(host: String, port: Int, fingerprint: String) {
        val key = hostKey(host, port)
        memoryPins[key] = fingerprint
        prefs?.edit()?.putString(key, fingerprint)?.apply()
    }

    fun clearPin(host: String, port: Int) {
        val key = hostKey(host, port)
        memoryPins.remove(key)
        prefs?.edit()?.remove(key)?.apply()
    }

    fun clearAllPins() {
        memoryPins.clear()
        prefs?.edit()?.clear()?.apply()
    }

    fun listPins(): Map<String, String> = HashMap(memoryPins)
}
