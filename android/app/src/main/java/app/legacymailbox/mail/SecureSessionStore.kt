package app.legacymailbox.mail

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Encrypts and stores mail credentials locally using an Android Keystore AES-256-GCM key
 * so standalone APK users stay signed in securely across app restarts without external servers.
 */
class SecureSessionStore(context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = keyStore.getKey(KEY_ALIAS, null)
        if (existing is SecretKey) return existing

        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    fun save(creds: MailLoginPayload) {
        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val iv = cipher.iv
            val plain = creds.toFullJson().toString().toByteArray(StandardCharsets.UTF_8)
            val encrypted = cipher.doFinal(plain)
            prefs.edit()
                .putString(KEY_IV, Base64Codec.encode(iv))
                .putString(KEY_PAYLOAD, Base64Codec.encode(encrypted))
                .apply()
        } catch (_: Exception) {
            // If Keystore is temporarily unavailable, clear partial state cleanly
            clear()
        }
    }

    fun load(): MailLoginPayload? {
        val ivB64 = prefs.getString(KEY_IV, null) ?: return null
        val payloadB64 = prefs.getString(KEY_PAYLOAD, null) ?: return null
        return try {
            val iv = Base64Codec.decode(ivB64)
            val encrypted = Base64Codec.decode(payloadB64)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            val plain = cipher.doFinal(encrypted)
            val json = JSONObject(String(plain, StandardCharsets.UTF_8))
            MailValidation.validateLoginPayload(json)
        } catch (_: Exception) {
            clear()
            null
        }
    }

    fun hasSaved(): Boolean = prefs.contains(KEY_PAYLOAD) && prefs.contains(KEY_IV)

    fun clear() {
        prefs.edit().remove(KEY_IV).remove(KEY_PAYLOAD).apply()
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "legacymailbox_session_aes_gcm_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val PREFS_NAME = "legacymailbox_secure_session_v1"
        private const val KEY_IV = "iv"
        private const val KEY_PAYLOAD = "payload"
    }
}
