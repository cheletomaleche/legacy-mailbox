# Legacy MailBox

**Open-source, privacy-first Android POP3 / IMAP / SMTP email client built to connect modern Android devices to legacy enterprise mail servers (TLS 1.0 / 1.1, NTLM/SPA, self-signed certificates) with zero cloud proxy.**

## Why Legacy MailBox?

Modern Android (Android 10–16) disables TLS 1.0 and TLS 1.1 at the OS level, causing mainstream email apps (Gmail, Outlook, Samsung Mail, Thunderbird/K-9) to fail when connecting to older corporate, factory, university, or self-hosted mail servers.

**Legacy MailBox** solves this cleanly:
- **Opt-in Isolated Legacy TLS 1.0 / 1.1**: Uses an isolated BouncyCastle JSSE provider (`bcprov-jdk18on` + `bctls-jdk18on`) strictly per opted-in connection — never modifying global Android security providers.
- **Google Play–Compliant TOFU Certificate Pinning**: Self-signed or expired corporate certificates are pinned by SHA-256 fingerprint on first opted-in connection (`CertificateTrustStore` + `TofuTrustManager`), rejecting unexpected certificate changes.
- **POP3 & IMAP4rev1 + SMTP**:
  - POP3 read-only safety (never issues `DELE` on the server)
  - Full IMAP4rev1 folder listing (Modified UTF-7), bidirectional `\Seen` / `\Flagged` / move / delete sync, and optional IMAP Read-Only protection
  - NTLM / SPA authentication for Windows / Active Directory mail servers
  - Non-blocking background Outbox queue with automatic pre-DATA transient retry and one-tap manual retry
- **100% Direct & Private**: Zero cloud relay servers, zero ads, zero telemetry. Saved credentials use Android Keystore AES-256-GCM encryption.
- **Phone & Tablet Ready**: Responsive 3-pane tablet layout, Dark/Light themes, scalable fonts, pull-to-refresh, long-press multi-select, and Traditional Chinese / English / Spanish UI.

## Building Locally

```bash
npm ci
npm run lint
npm run build
npx cap sync android
cd android
./gradlew testDebugUnitTest assembleDebug
```

### Signed Release APK & Play Store AAB

Provide your own release keystore via environment variables or Gradle properties:

```bash
export ANDROID_KEYSTORE_PATH="/path/to/release.p12"
export ANDROID_KEYSTORE_PASSWORD="..."
export ANDROID_KEY_ALIAS="..."
export ANDROID_KEY_PASSWORD="..."
./gradlew assembleRelease bundleRelease -PappVersionCode=101 -PappVersionName=1.0.1
```

## Privacy Policy & Play Store Docs

- Privacy Policy: [`docs/privacy-policy.html`](docs/privacy-policy.html)
- Google Play Store Listing Draft: [`docs/PLAY_STORE_LISTING.md`](docs/PLAY_STORE_LISTING.md)

## License

MIT
