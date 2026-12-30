package app.legacymailbox.mail

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class SavedAccountSummary(
    val accountId: String,
    val email: String,
    val username: String,
    val host: String,
    val incomingProtocol: String,
    val isActive: Boolean
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("accountId", accountId)
        put("email", email)
        put("username", username)
        put("host", host)
        put("incomingProtocol", incomingProtocol)
        put("isActive", isActive)
    }
}

/**
 * Encrypts and stores one or more mail accounts locally using an Android Keystore AES-256-GCM key
 * so standalone APK users stay signed in securely and can switch between multiple accounts (e.g.
 * corporate mailbox + Gmail) without external servers.
 */
class SecureSessionStore(context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private data class StoredEnvelope(
        val activeId: String?,
        val accounts: MutableList<MailLoginPayload>
    )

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

    private fun encryptAndStore(ivKey: String, payloadKey: String, jsonText: String) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val plain = jsonText.toByteArray(StandardCharsets.UTF_8)
        val encrypted = cipher.doFinal(plain)
        prefs.edit()
            .putString(ivKey, Base64Codec.encode(iv))
            .putString(payloadKey, Base64Codec.encode(encrypted))
            .apply()
    }

    private fun decryptJson(ivKey: String, payloadKey: String): JSONObject? {
        val ivB64 = prefs.getString(ivKey, null) ?: return null
        val payloadB64 = prefs.getString(payloadKey, null) ?: return null
        return try {
            val iv = Base64Codec.decode(ivB64)
            val encrypted = Base64Codec.decode(payloadB64)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            val plain = cipher.doFinal(encrypted)
            JSONObject(String(plain, StandardCharsets.UTF_8))
        } catch (_: Exception) {
            null
        }
    }

    @Synchronized
    private fun loadEnvelope(): StoredEnvelope {
        val multiJson = decryptJson(KEY_MULTI_IV, KEY_MULTI_PAYLOAD)
        if (multiJson != null) {
            val activeId = multiJson.optString("activeId", "").takeIf { it.isNotBlank() }
            val arr = multiJson.optJSONArray("accounts") ?: JSONArray()
            val list = mutableListOf<MailLoginPayload>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                try {
                    list.add(MailValidation.validateLoginPayload(obj))
                } catch (_: Exception) {
                    // Skip malformed entry
                }
            }
            return StoredEnvelope(activeId, list)
        }

        // Transparently migrate legacy single-account payload if present
        val legacyJson = decryptJson(KEY_IV, KEY_PAYLOAD)
        if (legacyJson != null) {
            try {
                val creds = MailValidation.validateLoginPayload(legacyJson)
                val env = StoredEnvelope(accountIdFor(creds), mutableListOf(creds))
                saveEnvelope(env)
                return env
            } catch (_: Exception) {
                clear()
            }
        }
        return StoredEnvelope(null, mutableListOf())
    }

    @Synchronized
    private fun saveEnvelope(env: StoredEnvelope) {
        if (env.accounts.isEmpty()) {
            clear()
            return
        }
        try {
            val arr = JSONArray()
            for (acc in env.accounts) {
                arr.put(acc.toFullJson())
            }
            val root = JSONObject().apply {
                put("activeId", env.activeId ?: accountIdFor(env.accounts.first()))
                put("accounts", arr)
            }
            encryptAndStore(KEY_MULTI_IV, KEY_MULTI_PAYLOAD, root.toString())
            // Keep legacy keys in sync with active account for smooth downgrade/background worker compatibility
            val active = env.accounts.firstOrNull { accountIdFor(it) == env.activeId } ?: env.accounts.first()
            encryptAndStore(KEY_IV, KEY_PAYLOAD, active.toFullJson().toString())
        } catch (_: Exception) {
            clear()
        }
    }

    @Synchronized
    fun save(creds: MailLoginPayload) {
        val env = loadEnvelope()
        val id = accountIdFor(creds)
        val idx = env.accounts.indexOfFirst { accountIdFor(it) == id }
        if (idx >= 0) {
            env.accounts[idx] = creds
        } else {
            env.accounts.add(creds)
        }
        saveEnvelope(StoredEnvelope(activeId = id, accounts = env.accounts))
    }

    @Synchronized
    fun load(): MailLoginPayload? {
        val env = loadEnvelope()
        if (env.accounts.isEmpty()) return null
        return env.accounts.firstOrNull { accountIdFor(it) == env.activeId } ?: env.accounts.first()
    }

    @Synchronized
    fun listAccounts(): List<SavedAccountSummary> {
        val env = loadEnvelope()
        val activeId = env.activeId ?: env.accounts.firstOrNull()?.let { accountIdFor(it) }
        return env.accounts.map { creds ->
            val id = accountIdFor(creds)
            SavedAccountSummary(
                accountId = id,
                email = creds.email,
                username = creds.username,
                host = creds.pop3Host,
                incomingProtocol = creds.incomingProtocol.name,
                isActive = id == activeId
            )
        }
    }

    @Synchronized
    fun switchTo(accountId: String): MailLoginPayload? {
        val env = loadEnvelope()
        val target = env.accounts.firstOrNull { accountIdFor(it) == accountId } ?: return null
        saveEnvelope(StoredEnvelope(activeId = accountId, accounts = env.accounts))
        return target
    }

    @Synchronized
    fun removeAccount(accountId: String): MailLoginPayload? {
        val env = loadEnvelope()
        env.accounts.removeAll { accountIdFor(it) == accountId }
        if (env.accounts.isEmpty()) {
            clear()
            return null
        }
        val nextActiveId = if (env.activeId == accountId) {
            accountIdFor(env.accounts.first())
        } else {
            env.activeId ?: accountIdFor(env.accounts.first())
        }
        saveEnvelope(StoredEnvelope(activeId = nextActiveId, accounts = env.accounts))
        return env.accounts.firstOrNull { accountIdFor(it) == nextActiveId } ?: env.accounts.first()
    }

    @Synchronized
    fun hasSaved(): Boolean =
        (prefs.contains(KEY_MULTI_PAYLOAD) && prefs.contains(KEY_MULTI_IV)) ||
            (prefs.contains(KEY_PAYLOAD) && prefs.contains(KEY_IV))

    @Synchronized
    fun clear() {
        prefs.edit()
            .remove(KEY_IV)
            .remove(KEY_PAYLOAD)
            .remove(KEY_MULTI_IV)
            .remove(KEY_MULTI_PAYLOAD)
            .apply()
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "legacymailbox_session_aes_gcm_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val PREFS_NAME = "legacymailbox_secure_session_v1"
        private const val KEY_IV = "iv"
        private const val KEY_PAYLOAD = "payload"
        private const val KEY_MULTI_IV = "multi_iv"
        private const val KEY_MULTI_PAYLOAD = "multi_payload"

        fun accountIdFor(creds: MailLoginPayload): String =
            "${creds.email.trim().lowercase()}|${creds.pop3Host.trim().lowercase()}"
    }
}
