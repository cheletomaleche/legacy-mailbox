package app.legacymailbox.mail

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebSettings
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    @Volatile
    private var pendingShortcutAction: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        // Capacitor 7 requires custom plugins to be registered before super.onCreate()
        registerPlugin(LegacyMailPlugin::class.java)
        super.onCreate(savedInstanceState)
        CertificateTrustStore.init(applicationContext)

        // Disable Android 12+ WebView stretch overscroll and stale HTTP cache across APK upgrades
        bridge?.webView?.apply {
            overScrollMode = View.OVER_SCROLL_NEVER
            settings.cacheMode = WebSettings.LOAD_NO_CACHE
            try {
                val pkgInfo = packageManager.getPackageInfo(packageName, 0)
                val currentCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    pkgInfo.longVersionCode
                } else {
                    @Suppress("DEPRECATION")
                    pkgInfo.versionCode.toLong()
                }
                val prefs = getSharedPreferences("legacy_webview_meta", Context.MODE_PRIVATE)
                val lastCode = prefs.getLong("last_version_code", -1L)
                if (lastCode != currentCode) {
                    clearCache(true)
                    prefs.edit().putLong("last_version_code", currentCode).apply()
                }
            } catch (_: Throwable) {
            }
        }

        extractShortcutAction(intent)?.let { pendingShortcutAction = it }

        applySystemBarStyle(isDark = false)

        // Pad root content by system bars + IME insets so edge-to-edge on Android 15+ never overlaps UI
        val contentView: View? = findViewById(android.R.id.content)
        if (contentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentView) { view, insets ->
                val bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime()
                )
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
            ViewCompat.requestApplyInsets(contentView)
        }

        // Delegate Android Back button to the React workspace for natural navigation
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    val webView = bridge?.webView
                    if (webView != null) {
                        webView.post {
                            webView.evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('legacymailbox:android-back'));",
                                null
                            )
                        }
                    } else {
                        moveTaskToBack(true)
                    }
                }
            }
        )
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)

        val shortcutAction = extractShortcutAction(intent)
        if (shortcutAction != null) {
            pendingShortcutAction = shortcutAction
            val webView = bridge?.webView
            webView?.post {
                val safeAction = shortcutAction.replace("'", "")
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('legacymailbox:shortcut', { detail: { action: '$safeAction' } }));",
                    null
                )
            }
            return
        }

        if (intent.getBooleanExtra(MailPushScheduler.EXTRA_OPEN_INBOX, false)) {
            val webView = bridge?.webView
            webView?.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('legacymailbox:refresh-inbox'));",
                    null
                )
            }
        }
    }

    fun consumePendingShortcut(): String? {
        val action = pendingShortcutAction
        pendingShortcutAction = null
        return action
    }

    private fun extractShortcutAction(intent: Intent?): String? {
        if (intent == null) return null
        val fromExtra = intent.getStringExtra(EXTRA_SHORTCUT_ACTION)?.trim()?.lowercase()
        if (fromExtra in VALID_SHORTCUT_ACTIONS) return fromExtra
        val uri = intent.data
        if (uri != null && uri.scheme.equals("legacymailbox", ignoreCase = true) &&
            uri.host.equals("shortcut", ignoreCase = true)
        ) {
            val seg = uri.lastPathSegment?.trim()?.lowercase()
            if (seg in VALID_SHORTCUT_ACTIONS) return seg
        }
        return null
    }

    fun applySystemBarStyle(isDark: Boolean) {
        runOnUiThread {
            val bgColor = if (isDark) 0xFF0B1120.toInt() else 0xFFF8F9FB.toInt()
            findViewById<View>(android.R.id.content)?.setBackgroundColor(bgColor)
            WindowCompat.getInsetsController(window, window.decorView).apply {
                isAppearanceLightStatusBars = !isDark
                isAppearanceLightNavigationBars = !isDark
            }
        }
    }

    companion object {
        const val EXTRA_SHORTCUT_ACTION = "legacymailbox_shortcut_action"
        private val VALID_SHORTCUT_ACTIONS = setOf("compose", "inbox", "starred", "search")
    }
}
