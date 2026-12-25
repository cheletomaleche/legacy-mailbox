# Legacy MailBox — Google Play Store Listing Draft

## App Name (max 30 chars)
- **EN**: `Legacy MailBox`
- **ZH-TW**: `Legacy MailBox — 舊版企業信箱`
- **ES**: `Legacy MailBox`

## Short Description (max 80 chars)
- **EN**: `Direct POP3/IMAP/SMTP email client with TLS 1.0/1.1 & TOFU cert support.`
- **ZH-TW**: `直連企業老舊信箱：支援 TLS 1.0/1.1、POP3/IMAP/SMTP、零雲端中轉。`
- **ES**: `Cliente POP3/IMAP/SMTP directo con soporte TLS 1.0/1.1 y pin TOFU.`

## Full Description (EN)
Can't receive your company, school, or self-hosted emails on modern Android phones because your mail server still runs TLS 1.0/1.1 or a self-signed certificate?

**Legacy MailBox** is a clean, fast, 100% direct-connection POP3, IMAP, and SMTP email client built for Android phones and tablets — with zero cloud proxy, zero ads, and zero tracking.

### Key Features
- **Isolated Legacy TLS 1.0 / 1.1 Compatibility**: Opt-in isolated BouncyCastle JSSE engine lets modern Android devices connect to legacy corporate servers without weakening system security.
- **TOFU Certificate Pinning**: Safely connect to self-signed or expired corporate certificates with Trust-On-First-Use SHA-256 fingerprint pinning.
- **POP3 (Read-Only Safe) & Full IMAP Sync**: Supports POP3 (never deletes mail from your server), IMAP4rev1 folders with bidirectional read/star/move/delete sync, plus an IMAP Read-Only protection mode.
- **NTLM / SPA Authentication**: Built-in support for legacy Windows / Exchange / Active Directory mail servers.
- **Background Outbox Queue**: Tapping Send never freezes your screen — messages send asynchronously in the background with one-tap retry on transient SMTP errors.
- **Tablet 3-Pane Layout & Multi-Select**: Adaptive phone & tablet UI, Dark/Light themes, scalable font sizes, pull-to-refresh, long-press multi-select, and Traditional Chinese / English / Spanish support.
- **100% Private & Open Source**: Credentials are encrypted locally with Android Keystore AES-256-GCM. No third-party servers ever touch your mail.

## Google Play Console — Data Safety Answers
- **Does your app collect or share any of the required user data types?** → **No**
- **Is all of the user data collected by your app encrypted in transit?** → N/A (No user data collected by developer)
- **Privacy Policy URL**: `https://cheletomaleche.github.io/legacy-mailbox/privacy-policy.html` (enable GitHub Pages on `main` → `/docs`)
