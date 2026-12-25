package app.legacymailbox.mail

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed Android Keystore AES-256-GCM encrypted LRU disk cache for raw RFC 5322 emails.
 * Makes re-opening emails and opening prefetched inbox items sub-50ms across app restarts,
 * while remaining completely private to the app (allowBackup=false) and wiped on logout.
 */
class SecureMailDiskCache(context: Context) : RawMailDiskCache {

    private val rootDir = File(context.cacheDir, CACHE_DIR_NAME).apply { mkdirs() }
    private val ioLock = Any()

    @Volatile
    private var cachedKey: SecretKey? = null

    private fun getOrCreateKey(): SecretKey {
        cachedKey?.let { return it }
        synchronized(this) {
            cachedKey?.let { return it }
            val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            val existing = keyStore.getKey(KEY_ALIAS, null)
            if (existing is SecretKey) {
                cachedKey = existing
                return existing
            }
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
            val created = keyGenerator.generateKey()
            cachedKey = created
            return created
        }
    }

    private fun sha256Hex(value: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(StandardCharsets.UTF_8))
        val sb = StringBuilder(64)
        for (b in digest) {
            sb.append(String.format("%02x", b.toInt() and 0xFF))
        }
        return sb.toString()
    }

    private fun accountDir(accountKey: String): File {
        return File(rootDir, sha256Hex(accountKey.trim().lowercase())).apply { mkdirs() }
    }

    private fun entryFile(accountKey: String, uid: String): File {
        return File(accountDir(accountKey), "${sha256Hex(uid)}.enc")
    }

    override fun contains(accountKey: String, uid: String): Boolean {
        if (accountKey.isBlank() || uid.isBlank()) return false
        return try {
            val f = entryFile(accountKey, uid)
            f.exists() && f.length() > IV_LEN_BYTES
        } catch (_: Throwable) {
            false
        }
    }

    override fun get(accountKey: String, uid: String): ByteArray? {
        if (accountKey.isBlank() || uid.isBlank()) return null
        return try {
            val file = entryFile(accountKey, uid)
            if (!file.exists() || file.length() <= IV_LEN_BYTES) return null
            val packed = synchronized(ioLock) {
                if (!file.exists()) return null
                file.readBytes()
            }
            if (packed.size <= IV_LEN_BYTES) return null
            val iv = packed.copyOfRange(0, IV_LEN_BYTES)
            val cipherText = packed.copyOfRange(IV_LEN_BYTES, packed.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            val plain = cipher.doFinal(cipherText)
            try {
                file.setLastModified(System.currentTimeMillis())
            } catch (_: Throwable) {
            }
            plain
        } catch (_: Throwable) {
            try {
                entryFile(accountKey, uid).delete()
            } catch (_: Throwable) {
            }
            null
        }
    }

    override fun put(accountKey: String, uid: String, rawBytes: ByteArray) {
        if (accountKey.isBlank() || uid.isBlank() || rawBytes.isEmpty()) return
        if (rawBytes.size > MAX_SINGLE_ENTRY_BYTES) return
        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val iv = cipher.iv
            if (iv.size != IV_LEN_BYTES) return
            val encrypted = cipher.doFinal(rawBytes)
            val packed = ByteArray(IV_LEN_BYTES + encrypted.size)
            System.arraycopy(iv, 0, packed, 0, IV_LEN_BYTES)
            System.arraycopy(encrypted, 0, packed, IV_LEN_BYTES, encrypted.size)

            synchronized(ioLock) {
                val dir = accountDir(accountKey)
                val target = File(dir, "${sha256Hex(uid)}.enc")
                val tmp = File(dir, "${target.name}.tmp")
                tmp.writeBytes(packed)
                if (!tmp.renameTo(target)) {
                    target.writeBytes(packed)
                    tmp.delete()
                }
                evictIfNeeded(dir)
            }
        } catch (_: Throwable) {
            // Disk cache is strictly best-effort
        }
    }

    override fun clearAccount(accountKey: String) {
        if (accountKey.isBlank()) return
        synchronized(ioLock) {
            try {
                accountDir(accountKey).deleteRecursively()
            } catch (_: Throwable) {
            }
        }
    }

    override fun clearAll() {
        synchronized(ioLock) {
            try {
                rootDir.listFiles()?.forEach { it.deleteRecursively() }
            } catch (_: Throwable) {
            }
        }
    }

    private fun evictIfNeeded(dir: File) {
        val files = dir.listFiles { f -> f.isFile && f.name.endsWith(".enc") } ?: return
        var totalBytes = 0L
        for (f in files) totalBytes += f.length()
        if (files.size <= MAX_ENTRIES_PER_ACCOUNT && totalBytes <= MAX_TOTAL_BYTES_PER_ACCOUNT) {
            return
        }
        val sortedOldestFirst = files.sortedBy { it.lastModified() }
        var remainingCount = files.size
        var remainingBytes = totalBytes
        for (f in sortedOldestFirst) {
            if (remainingCount <= MAX_ENTRIES_PER_ACCOUNT && remainingBytes <= MAX_TOTAL_BYTES_PER_ACCOUNT) {
                break
            }
            val len = f.length()
            if (f.delete()) {
                remainingCount--
                remainingBytes -= len
            }
        }
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "legacymailbox_disk_cache_aes_gcm_v1"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val CACHE_DIR_NAME = "legacymailbox_raw_cache_v1"
        private const val IV_LEN_BYTES = 12
        private const val MAX_SINGLE_ENTRY_BYTES = 1_500_000 // 1.5 MB per email
        private const val MAX_ENTRIES_PER_ACCOUNT = 150
        private const val MAX_TOTAL_BYTES_PER_ACCOUNT = 25L * 1024L * 1024L // 25 MB cap
    }
}
