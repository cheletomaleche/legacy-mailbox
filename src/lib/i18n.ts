import { createContext, useContext } from 'react';
import type { AppLocale } from './preferences';

export interface Translations {
  appName: string;
  // Folders
  folderInbox: string;
  folderStarred: string;
  folderDrafts: string;
  folderSent: string;
  folderTrash: string;
  folderContacts: string;

  // Sidebar & global actions
  composeNew: string;
  settings: string;
  logout: string;
  logoutTitle: string;
  closeMenu: string;
  openFolderMenu: string;
  restoringSession: string;
  closeNotification: string;
  offlineBanner: string;

  // Sign-in Portal
  signInTitle: string;
  signInSubtitle: string;
  providerLegacy: string;
  providerGmail: string;
  providerCustom: string;
  gmailHelperPrefix: string;
  gmailPopAccess: string;
  gmailHelperMid: string;
  gmailAppPasswordBold: string;
  gmailHelperSuffix: string;
  accountLabel: string;
  emailAccountLabel: string;
  accountPlaceholderLegacy: string;
  accountPlaceholderGmail: string;
  accountPlaceholderCustom: string;
  emailAddressPreview: string;
  passwordLabel: string;
  gmailPasswordLabel: string;
  passwordPlaceholder: string;
  gmailPasswordPlaceholder: string;
  showPassword: string;
  hidePassword: string;
  rememberLoginNative: string;
  passwordSessionOnlyWeb: string;
  serverConnectionSettings: string;
  testConnection: string;
  testing: string;
  signInButton: string;
  verifyingServer: string;
  pop3ReceiveStatus: string;
  imapReceiveStatus: string;
  smtpSendStatus: string;
  statusOk: string;
  statusFailed: string;
  statusUnreachable: string;
  footerReadOnlyNote: string;
  errEnterGmail: string;
  errEnterAccount: string;
  errEnterGmailPass: string;
  errEnterPassTest: string;
  errEnterPass: string;
  errTestFailed: string;
  errLoginFailed: string;

  // Server fields
  quickPresets: string;
  senderEmailOverrideLabel: (host: string) => string;
  incomingProtocolLabel: string;
  pop3ServerTitle: string;
  imapServerTitle: string;
  pop3ReadOnlyBadge: string;
  imapSyncBadge: string;
  imapReadOnlyBadge: string;
  smtpServerTitle: string;
  smtpRecommendedBadge: string;
  serverHostLabel: string;
  portLabel: string;
  encryptionLabel: string;
  secNone: string;
  secStarttls: string;
  secSsl: string;
  pop3SpaLabel: string;
  imapSpaLabel: string;
  smtpAuthLabel: string;
  smtpSpaLabel: string;
  fetchLimitLabel: string;
  messagesUnit: (n: number) => string;
  trustSelfSignedLabel: string;
  allowLegacyTlsLabel: string;
  allowLegacyTlsHint: string;
  imapReadOnlyLabel: string;
  imapReadOnlyHint: string;
  imapServerFoldersSection: string;
  imapSyncFailedToast: string;

  // Mail list
  mailListAria: string;
  refreshInbox: string;
  syncing: string;
  pullToSync: string;
  releaseToSync: string;
  selectedCount: (n: number) => string;
  multiSelect: string;
  selectAll: string;
  deselectAll: string;
  batchForward: string;
  batchMarkRead: string;
  batchMarkUnread: string;
  batchDelete: string;
  batchRestore: string;
  exitSelectionMode: string;
  toastBatchDeleted: (n: number) => string;
  toastBatchRestored: (n: number) => string;
  toastBatchPurged: (n: number) => string;
  toastBatchDraftsDeleted: (n: number) => string;
  toastBatchSentDeleted: (n: number) => string;
  toastBatchMarkedRead: (n: number) => string;
  toastBatchMarkedUnread: (n: number) => string;
  threadGroupToggle: string;
  threadGroupTitle: string;
  threadGroupDesc: string;
  threadExpandAria: string;
  threadCollapseAria: string;
  threadCountLabel: (n: number) => string;
  preparingForward: string;
  forwardBatchFailed: string;
  shortcutsTitle: string;
  shortcutsDesc: string;
  shortcutCompose: string;
  shortcutInbox: string;
  shortcutStarred: string;
  shortcutSearch: string;
  shortcutPinSuccess: (label: string) => string;
  shortcutPinUnsupported: string;
  searchSentPlaceholder: string;
  searchDraftsPlaceholder: string;
  searchInboxPlaceholder: string;
  clearSearch: string;
  filterAll: string;
  filterUnread: string;
  filterAttachments: string;
  trashLocalOnlyBanner: string;
  restoreAll: string;
  retrySync: string;
  checkServerSettings: string;
  noMatchingDrafts: string;
  noSavedDrafts: string;
  tryClearKeyword: string;
  draftsEmptyHint: string;
  draftBadge: string;
  noRecipientYet: string;
  deleteDraft: string;
  noSubject: string;
  draftNoBodyHint: string;
  noSentYet: string;
  sentEmptyHint: string;
  recipientPrefix: string;
  noBody: string;
  noMatchingMail: string;
  noStarredMail: string;
  trashEmpty: string;
  inboxEmpty: string;
  tryClearFilter: string;
  inboxEmptyHint: string;
  trashEmptyHint: string;
  starredEmptyHint: string;
  unreadAria: string;
  hasAttachmentAria: string;
  restoreToInbox: string;
  unstar: string;
  star: string;
  deleteLocalTitle: string;
  deleteLocalAria: string;
  retry: string;
  loadingOlder: string;
  loadOlderBatch: (n: number) => string;
  remainingCount: (n: number) => string;
  allMessagesLoaded: (n: number) => string;
  loadedOfTotal: (loaded: number, total: number) => string;
  readOnlyNoDelete: string;
  updatedAt: (hhmm: string) => string;
  yesterday: string;
  unknownSender: string;

  // Reader
  backToList: string;
  sentRecordTitle: string;
  toLabel: string;
  ccLabel: string;
  bccLabel: string;
  attachedFilesLabel: string;
  selectEmailPrompt: string;
  selectEmailHint: string;
  reply: string;
  replyAll: string;
  forward: string;
  markUnread: string;
  markRead: string;
  localTrashNotice: string;
  attachmentCount: (n: number) => string;
  attachmentBreakdown: (files: number, inline: number) => string;
  allInlineImages: string;
  collapse: string;
  expand: string;
  mailFormat: string;
  htmlView: string;
  plainTextView: string;
  lightPaper: string;
  darkPaper: string;
  tabAllAttachments: (n: number) => string;
  tabFilesOnly: (n: number) => string;
  tabInlineOnly: (n: number) => string;
  inlineImageTag: string;
  reloadBody: string;
  noTextAttachmentsHint: string;
  noTextBody: string;
  standaloneImageGallery: string;
  imageCount: (n: number) => string;
  collapsePreview: string;
  expandPreview: string;
  loadingImage: string;
  download: string;
  downloadOriginal: string;
  closePreview: string;

  // Compose
  composeModeNew: string;
  composeModeReply: string;
  composeModeReplyAll: string;
  composeModeForward: string;
  senderSummary: (email: string, host: string, port: number) => string;
  closeCompose: string;
  unsentPrompt: string;
  saveDraftAndClose: string;
  discardDirectly: string;
  keepEditing: string;
  toPlaceholder: string;
  addCc: string;
  ccPlaceholder: string;
  bccPlaceholder: string;
  clear: string;
  clearBccTitle: string;
  subjectLabel: string;
  subjectPlaceholder: string;
  bodyAria: string;
  bodyPlaceholder: string;
  attachedCountLabel: (n: number) => string;
  removeAttachment: (name: string) => string;
  openSmtpSettings: string;
  attachFiles: string;
  saveDraft: string;
  discard: string;
  sending: string;
  sendEmail: string;
  errNeedRecipient: string;
  errMaxAttachment: string;
  errAttachFailed: string;
  errSmtpFailed: string;
  quoteOriginalHeader: string;
  quoteForwardHeader: string;
  quoteFromLabel: string;
  quoteTimeLabel: string;
  quoteSubjectLabel: string;

  // Contacts
  contactsTitle: string;
  addContact: string;
  searchContactsPlaceholder: string;
  contactsAutoHint: string;
  emailRequiredLabel: string;
  displayNameLabel: string;
  displayNamePlaceholder: string;
  noteOptionalLabel: string;
  notePlaceholder: string;
  errInvalidEmail: string;
  cancel: string;
  saveContact: string;
  noMatchingContacts: string;
  noContactsYet: string;
  tryOtherKeyword: string;
  contactsEmptyHint: string;
  savedManualTag: string;
  contactFreq: (n: number) => string;
  writeTo: string;
  removeContactTitle: string;

  // Settings Modal (Tabs: Appearance / Push / Server)
  settingsModalTitle: string;
  closeSettings: string;
  tabAppearance: string;
  tabPush: string;
  tabServer: string;
  tabAccounts: string;
  accountsSectionTitle: string;
  accountsEmptyHint: string;
  addAccountBtn: string;
  addAccountTitle: string;
  addAccountSubmit: string;
  addAccountAdding: string;
  switchAccountBtn: string;
  accountActiveBadge: string;
  removeAccountBtn: string;
  accountSwitchedToast: (email: string) => string;
  accountAddedToast: (email: string) => string;
  accountRemovedToast: string;
  sidebarAccountsLabel: string;
  addAccountGmailPreset: string;
  addAccountStandardPreset: string;
  addAccountLegacyPreset: string;
  gmailPresetReady: string;
  gmailOpenAppPasswords: string;
  gmailImapGuide: string;

  // Appearance settings
  languageTitle: string;
  languageDesc: string;
  themeTitle: string;
  themeDesc: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  fontSizeTitle: string;
  fontSizeDesc: string;
  fontSm: string;
  fontMd: string;
  fontLg: string;
  fontXl: string;
  fontPreviewTitle: string;
  fontPreviewSample: string;
  fontCambriaNote: string;

  // Optional Push Notification settings
  pushTitle: string;
  pushOptionalBadge: string;
  pushDesc: string;
  pushEnableLabel: string;
  pushEnableHint: string;
  pushIntervalLabel: string;
  pushEveryMinutes: (m: number) => string;
  pushEveryHour: string;
  pushQuietHoursLabel: string;
  pushQuietHoursHint: string;
  pushQuietStart: string;
  pushQuietEnd: string;
  pushLastCheck: string;
  pushNeverChecked: string;
  pushCheckNow: string;
  pushCheckingNow: string;
  pushBatterySettings: string;
  pushBatteryHint: string;
  pushWebOnlyNotice: string;
  pushPermissionDenied: string;
  pushEnabledToast: string;
  pushDisabledToast: string;
  pushBaselineReady: string;
  pushNoNewMail: string;
  pushFoundNewMail: (n: number) => string;

  // Server settings tab
  updatePasswordLabel: string;
  keepSessionPasswordPlaceholder: string;
  pop3ReadOnlyGuarantee: string;
  verifyAndSave: string;
  verifyingAndSaving: string;
  serverVerifiedMsg: (n: number) => string;
  saveSettingsFailed: string;

  // Toasts
  toastSyncedNew: (added: number, loaded: number, total: number) => string;
  toastInboxUpToDate: (total: number) => string;
  toastSyncedLatest: (loaded: number, total: number) => string;
  toastLoadedOlderMore: (loaded: number, remaining: number) => string;
  toastLoadedOlderDone: (loaded: number) => string;
  toastAllServerLoaded: string;
  toastMovedToLocalTrash: string;
  toastRestoredToInbox: string;
  toastRestoredAll: string;
  toastDraftSaved: string;
  toastDraftDeleted: string;
  toastSavedToDownloads: (name: string) => string;
  toastDownloadedAtt: (name: string) => string;
  toastDownloadFailed: string;
  toastSentSuccess: (recipients: string) => string;
  toastQueuedForSend: string;
  toastSendFailedBackground: (subject: string, reason: string) => string;
  outboxSending: string;
  outboxFailed: string;
  outboxRetry: string;
  outboxEditAndRetry: string;
  outboxQueueHeader: string;
  toastContactSaved: (name: string) => string;
  toastContactRemoved: (email: string) => string;
}

const ZH_TW: Translations = {
  appName: 'Legacy MailBox',
  folderInbox: '收件匣',
  folderStarred: '已加星號',
  folderDrafts: '草稿',
  folderSent: '已寄出',
  folderTrash: '已刪除',
  folderContacts: '聯絡人',

  composeNew: '撰寫新郵件',
  settings: '設定',
  logout: '登出',
  logoutTitle: '登出並清除工作階段',
  closeMenu: '關閉選單',
  openFolderMenu: '開啟資料夾選單',
  restoringSession: '正在還原信箱登入狀態…',
  closeNotification: '關閉通知',
  offlineBanner: '目前離線 — 仍可檢視本機草稿與聯絡人，恢復連線後即可收發郵件',

  signInTitle: '登入郵件工作台',
  signInSubtitle: '支援 OTO 企業信箱、Gmail 及任何標準 POP3 / SMTP 外部信箱。',
  providerLegacy: '舊版 TLS 信箱',
  providerGmail: 'Gmail',
  providerCustom: '其他外部信箱',
  gmailHelperPrefix: '使用 Gmail 需先於 Gmail 設定開啟 ',
  gmailPopAccess: 'POP 存取',
  gmailHelperMid: '，並於密碼欄填入 Google 帳戶產生的 ',
  gmailAppPasswordBold: '16 碼「應用程式密碼」',
  gmailHelperSuffix: '（非一般登入密碼）。',
  accountLabel: '帳號',
  emailAccountLabel: '電子郵件帳號',
  accountPlaceholderLegacy: '例如 alice',
  accountPlaceholderGmail: 'name@gmail.com',
  accountPlaceholderCustom: 'user@example.com',
  emailAddressPreview: '信箱位址：',
  passwordLabel: '密碼',
  gmailPasswordLabel: 'Google 應用程式密碼',
  passwordPlaceholder: '輸入信箱密碼',
  gmailPasswordPlaceholder: '輸入 16 碼應用程式密碼',
  showPassword: '顯示密碼',
  hidePassword: '隱藏密碼',
  rememberLoginNative: '保持登入狀態（以 Android Keystore 加密儲存於本機，直連郵件伺服器）',
  passwordSessionOnlyWeb: '密碼僅用於本次工作階段連線驗證，不會儲存於瀏覽器本機。',
  serverConnectionSettings: '伺服器連線設定',
  testConnection: '測試連線',
  testing: '測試中',
  signInButton: '登入信箱',
  verifyingServer: '驗證伺服器中…',
  pop3ReceiveStatus: 'POP3 收信：',
  imapReceiveStatus: 'IMAP 收信：',
  smtpSendStatus: 'SMTP 寄信：',
  statusOk: '正常',
  statusFailed: '連線失敗',
  statusUnreachable: '無法連線',
  footerReadOnlyNote: 'POP3 唯讀擷取 · 絕不刪除伺服器郵件',
  errEnterGmail: '請輸入完整 Gmail 信箱（例如 name@gmail.com）',
  errEnterAccount: '請輸入登入帳號（例如 alice）',
  errEnterGmailPass: '請輸入 Google 應用程式密碼（16 碼）',
  errEnterPassTest: '請輸入密碼以進行連線驗證',
  errEnterPass: '請輸入密碼',
  errTestFailed: '連線測試失敗',
  errLoginFailed: '無法登入郵件伺服器',

  quickPresets: '伺服器快速配置',
  senderEmailOverrideLabel: (host) => `寄件電子郵件位址（留空則自動使用「帳號@${host || 'example.com'}」）`,
  incomingProtocolLabel: '收信協定',
  pop3ServerTitle: '收件伺服器（POP3）',
  imapServerTitle: '收件伺服器（IMAP）',
  pop3ReadOnlyBadge: '唯讀擷取 · 不可刪除',
  imapSyncBadge: '雙向同步 · 資料夾',
  imapReadOnlyBadge: '唯讀保護已開啟',
  smtpServerTitle: '寄件伺服器（SMTP）',
  smtpRecommendedBadge: '建議 587（SPA）',
  serverHostLabel: '伺服器',
  portLabel: '連接埠',
  encryptionLabel: '加密方式',
  secNone: '無加密',
  secStarttls: 'STARTTLS',
  secSsl: 'SSL/TLS',
  pop3SpaLabel: 'POP3 使用安全密碼驗證（SPA / NTLM）',
  imapSpaLabel: 'IMAP 使用安全密碼驗證（SPA / NTLM）',
  smtpAuthLabel: 'SMTP 寄信需要帳號密碼驗證',
  smtpSpaLabel: 'SMTP 使用安全密碼驗證（SPA / NTLM）',
  fetchLimitLabel: '每次收信上限',
  messagesUnit: (n) => `${n} 封`,
  trustSelfSignedLabel: '啟用加密時信任伺服器自簽憑證',
  allowLegacyTlsLabel: '相容舊版 TLS 1.0 / 1.1（老舊企業伺服器專用）',
  allowLegacyTlsHint: '適用於新版 Android 無法連線的舊款 Exchange / Dovecot / 企業郵件主機',
  imapReadOnlyLabel: 'IMAP 唯讀保護模式（不修改伺服器已讀、星號與刪除）',
  imapReadOnlyHint: '開啟後所有操作僅保留於本機，適合不想動到公司主機郵件的場景',
  imapServerFoldersSection: '伺服器資料夾',
  imapSyncFailedToast: 'IMAP 伺服器同步失敗，已先更新本機狀態',

  mailListAria: '郵件列表',
  refreshInbox: '收信',
  syncing: '同步中',
  pullToSync: '下拉同步最新郵件',
  releaseToSync: '放開立即同步',
  selectedCount: (n) => `已選 ${n} 封`,
  multiSelect: '多選',
  selectAll: '全選',
  deselectAll: '取消全選',
  batchForward: '轉寄',
  batchMarkRead: '已讀',
  batchMarkUnread: '未讀',
  batchDelete: '刪除',
  batchRestore: '還原',
  exitSelectionMode: '結束選取',
  toastBatchDeleted: (n) => `已將 ${n} 封郵件移至本機垃圾桶`,
  toastBatchRestored: (n) => `已還原 ${n} 封郵件至收件匣`,
  toastBatchPurged: (n) => `已從本機垃圾桶清除 ${n} 封郵件（伺服器原信仍保留）`,
  toastBatchDraftsDeleted: (n) => `已刪除 ${n} 封草稿`,
  toastBatchSentDeleted: (n) => `已移除 ${n} 筆寄件紀錄`,
  toastBatchMarkedRead: (n) => `已將 ${n} 封郵件標示為已讀`,
  toastBatchMarkedUnread: (n) => `已將 ${n} 封郵件標示為未讀`,
  threadGroupToggle: '群組',
  threadGroupTitle: '依主旨合併對話群組',
  threadGroupDesc: '將相同主旨的不同人回覆自動歸類成群組，點擊展開或長按整組選取。',
  threadExpandAria: '展開對話群組',
  threadCollapseAria: '收合對話群組',
  threadCountLabel: (n) => `${n} 封回覆`,
  preparingForward: '正在準備轉寄內容…',
  forwardBatchFailed: '讀取欲轉寄的郵件失敗，請稍後再試',
  shortcutsTitle: '桌面捷徑（類 Gmail）',
  shortcutsDesc: '長按桌面上的 Legacy MailBox 圖示可快速開啟撰寫、收信、星號或搜尋（可直接拖曳到桌面）；也可點下方按鈕直接釘選至主畫面。',
  shortcutCompose: '撰寫郵件',
  shortcutInbox: '收件匣',
  shortcutStarred: '星號郵件',
  shortcutSearch: '搜尋郵件',
  shortcutPinSuccess: (label) => `已送出「${label}」桌面捷徑請求，請於系統提示中確認新增`,
  shortcutPinUnsupported: '目前的桌面啟動器不支援直接釘選，請長按桌面上的 Legacy MailBox 圖示並拖曳捷徑。',
  searchSentPlaceholder: '搜尋收件者或主旨…',
  searchDraftsPlaceholder: '搜尋草稿收件者、主旨或內文…',
  searchInboxPlaceholder: '搜尋主旨、寄件者或內容…',
  clearSearch: '清除搜尋',
  filterAll: '全部',
  filterUnread: '未讀',
  filterAttachments: '含附件',
  trashLocalOnlyBanner: '僅本機隱藏，伺服器郵件不會被刪除',
  restoreAll: '全部還原',
  retrySync: '重試收信',
  checkServerSettings: '檢查伺服器設定',
  noMatchingDrafts: '找不到符合條件的草稿',
  noSavedDrafts: '尚無儲存的草稿',
  tryClearKeyword: '試著清除關鍵字。',
  draftsEmptyHint: '撰寫新郵件若尚未寄出，可點選「存為草稿」保留在此處繼續編輯。',
  draftBadge: '草稿',
  noRecipientYet: '（尚未填寫收件者）',
  deleteDraft: '刪除草稿',
  noSubject: '（無主旨）',
  draftNoBodyHint: '（尚未輸入內容，點擊繼續編輯）',
  noSentYet: '尚無已寄出郵件',
  sentEmptyHint: '透過 SMTP 寄出的郵件會自動記錄於此處。',
  recipientPrefix: '收件者：',
  noBody: '（無內文）',
  noMatchingMail: '找不到符合條件的郵件',
  noStarredMail: '尚未標記任何星號郵件',
  trashEmpty: '本機已刪除是空的',
  inboxEmpty: '收件匣目前沒有郵件',
  tryClearFilter: '試著清除關鍵字或切換篩選條件。',
  inboxEmptyHint: '點選右上角「收信」以重新連線 POP3 伺服器檢查新郵件。',
  trashEmptyHint: '本機刪除的郵件僅從列表隱藏，伺服器上的原始郵件會完整保留。',
  starredEmptyHint: '在郵件列表或閱讀區標記星號的郵件會整理在此。',
  unreadAria: '未讀',
  hasAttachmentAria: '包含附件',
  restoreToInbox: '還原至收件匣',
  unstar: '取消星號',
  star: '加上星號',
  deleteLocalTitle: '本機刪除（保留伺服器郵件）',
  deleteLocalAria: '本機刪除郵件',
  retry: '重試',
  loadingOlder: '正在載入更早的郵件…',
  loadOlderBatch: (n) => `載入更早 ${n} 封`,
  remainingCount: (n) => `· 尚餘 ${n} 封`,
  allMessagesLoaded: (n) => `已載入伺服器全部 ${n} 封郵件`,
  loadedOfTotal: (loaded, total) => `已載入 ${loaded} / 伺服器共 ${total} 封`,
  readOnlyNoDelete: '唯讀擷取 · 不刪除',
  updatedAt: (hhmm) => `更新 ${hhmm}`,
  yesterday: '昨天',
  unknownSender: '未知寄件者',

  backToList: '返回郵件列表',
  sentRecordTitle: '已寄出郵件紀錄',
  toLabel: '收件者',
  ccLabel: '副本',
  bccLabel: '密件副本',
  attachedFilesLabel: '已夾帶附件',
  selectEmailPrompt: '選擇一封郵件開始閱讀',
  selectEmailHint: '點選左側清單即可檢視完整內容、自動預覽郵件圖片、下載附件或回覆寄件者。',
  reply: '回覆',
  replyAll: '全部回覆',
  forward: '轉寄',
  markUnread: '標示為未讀',
  markRead: '標示為已讀',
  localTrashNotice: '此郵件僅於本機移除顯示，伺服器上的原始郵件仍完整保留。',
  attachmentCount: (n) => `${n} 個附件`,
  attachmentBreakdown: (files, inline) => `· ${files} 個附檔 · ${inline} 張內嵌圖`,
  allInlineImages: '· 皆為內嵌圖片',
  collapse: '收合',
  expand: '展開',
  mailFormat: '郵件格式',
  htmlView: '網頁排版',
  plainTextView: '純文字',
  lightPaper: '淺底',
  darkPaper: '深底',
  tabAllAttachments: (n) => `全部 (${n})`,
  tabFilesOnly: (n) => `一般附檔 (${n})`,
  tabInlineOnly: (n) => `內嵌圖 (${n})`,
  inlineImageTag: '· 內嵌圖',
  reloadBody: '重新載入郵件內文',
  noTextAttachmentsHint: '此郵件沒有額外文字說明，請檢視下方圖片預覽或點擊上方附件下載。',
  noTextBody: '（此郵件沒有文字內容）',
  standaloneImageGallery: '獨立圖片附件預覽',
  imageCount: (n) => `· ${n} 張`,
  collapsePreview: '收合預覽',
  expandPreview: '展開預覽',
  loadingImage: '載入圖片中…',
  download: '下載',
  downloadOriginal: '下載原圖',
  closePreview: '關閉預覽',

  composeModeNew: '撰寫新郵件',
  composeModeReply: '回覆郵件',
  composeModeReplyAll: '全部回覆',
  composeModeForward: '轉寄郵件',
  senderSummary: (email, host, port) => `寄件者 ${email} · SMTP ${host}:${port}`,
  closeCompose: '關閉寫信視窗',
  unsentPrompt: '此郵件尚未寄出，要存為草稿以便稍後繼續編輯嗎？',
  saveDraftAndClose: '存為草稿並關閉',
  discardDirectly: '直接捨棄',
  keepEditing: '繼續編輯',
  toPlaceholder: '輸入姓名或信箱（多人請以逗號分隔）',
  addCc: '新增副本',
  ccPlaceholder: '選填，多人以逗號分隔',
  bccPlaceholder: '預設寄件人，可自由修改或清除',
  clear: '清除',
  clearBccTitle: '清除密件副本',
  subjectLabel: '主旨',
  subjectPlaceholder: '輸入郵件主旨',
  bodyAria: '郵件內文',
  bodyPlaceholder: '輸入郵件內容…',
  attachedCountLabel: (n) => `已附加檔案（${n}）`,
  removeAttachment: (name) => `移除附件 ${name}`,
  openSmtpSettings: '開啟 SMTP 伺服器設定',
  attachFiles: '附加檔案',
  saveDraft: '存為草稿',
  discard: '捨棄',
  sending: '寄送中…',
  sendEmail: '寄出郵件',
  errNeedRecipient: '請至少填寫一位收件者',
  errMaxAttachment: '附件總大小上限為 25 MB，部分檔案未加入。',
  errAttachFailed: '附加檔案失敗',
  errSmtpFailed: 'SMTP 寄送失敗',
  quoteOriginalHeader: '--- 原始郵件 ---',
  quoteForwardHeader: '--- 轉寄郵件 ---',
  quoteFromLabel: '寄件者：',
  quoteTimeLabel: '時間：',
  quoteSubjectLabel: '主旨：',

  contactsTitle: '聯絡人記憶',
  addContact: '新增聯絡人',
  searchContactsPlaceholder: '搜尋姓名、信箱或備註…',
  contactsAutoHint: '收信與寄信時會自動記憶往來對象，寫信輸入收件者時自動提示補全。',
  emailRequiredLabel: '電子郵件（必填）',
  displayNameLabel: '顯示名稱',
  displayNamePlaceholder: '例如 王經理',
  noteOptionalLabel: '備註（選填）',
  notePlaceholder: '例如 布料供應商',
  errInvalidEmail: '請輸入有效的電子郵件地址',
  cancel: '取消',
  saveContact: '儲存聯絡人',
  noMatchingContacts: '找不到符合的聯絡人',
  noContactsYet: '目前尚未記憶任何聯絡人',
  tryOtherKeyword: '請嘗試其他關鍵字。',
  contactsEmptyHint: '收取郵件或寄出新信後會自動建立聯絡人，也可以點選右上角手動新增。',
  savedManualTag: '已儲存',
  contactFreq: (n) => `往來 ${n} 次`,
  writeTo: '寫信',
  removeContactTitle: '從聯絡人記憶中移除',

  settingsModalTitle: '偏好與伺服器設定',
  closeSettings: '關閉設定',
  tabAppearance: '外觀與語言',
  tabPush: '新信推播',
  tabServer: '伺服器連線',
  tabAccounts: '多帳號管理',
  accountsSectionTitle: '已加入的信箱帳號',
  accountsEmptyHint: '目前尚未儲存其他帳號，可點下方新增 Gmail 或公司信箱。',
  addAccountBtn: '新增帳號（Gmail / 其他信箱）',
  addAccountTitle: '新增信箱帳號',
  addAccountSubmit: '驗證並加入帳號',
  addAccountAdding: '正在驗證並加入...',
  switchAccountBtn: '切換',
  accountActiveBadge: '使用中',
  removeAccountBtn: '移除',
  accountSwitchedToast: (email) => `已切換至 ${email}`,
  accountAddedToast: (email) => `已新增並切換至 ${email}`,
  accountRemovedToast: '已移除該帳號',
  sidebarAccountsLabel: '信箱帳號',
  addAccountGmailPreset: 'Gmail (IMAP)',
  addAccountStandardPreset: '標準 IMAP/POP3',
  addAccountLegacyPreset: '舊版 TLS',
  gmailPresetReady: '已自動預設 Gmail 伺服器（imap.gmail.com:993 / smtp.gmail.com:465 · SSL），免手動設定！',
  gmailOpenAppPasswords: '前往 Google 取得 16 碼應用程式密碼 ↗',
  gmailImapGuide: '請輸入您的 Gmail 信箱與 Google 16 碼「應用程式密碼」（可直接貼上，系統會自動去除空白）。',

  languageTitle: '介面語言',
  languageDesc: '立即切換全站顯示語系',
  themeTitle: '系統外觀主題',
  themeDesc: '支援深色、淺色或自動跟隨手機系統主題',
  themeSystem: '跟隨系統',
  themeLight: '淺色',
  themeDark: '深色',
  fontSizeTitle: '信匣與閱讀字型大小',
  fontSizeDesc: '調整左側資料夾、郵件列表與內文閱讀字級',
  fontSm: '精簡',
  fontMd: '標準',
  fontLg: '偏大',
  fontXl: '特大',
  fontPreviewTitle: '字型預覽（拉丁文 Cambria）',
  fontPreviewSample: '收件匣 Inbox · Order #2026-TW · alice@example.com',
  fontCambriaNote: '拉丁字母與數字自動套用 Cambria（Android 內嵌離線相容字型 Caladea），中文維持清晰無襯線字體。',

  pushTitle: '背景定時新信推播',
  pushOptionalBadge: '自行選配',
  pushDesc: '預設關閉。開啟後手機會在背景定時直連 POP3（僅檢查 UIDL 增量，不下載附件、不經第三方雲端），收到新信時發送系統通知。',
  pushEnableLabel: '啟用背景定時檢查新信',
  pushEnableHint: '開啟時會自動保存目前登入憑證於 Android Keystore 以供背景檢查使用。',
  pushIntervalLabel: '檢查頻率',
  pushEveryMinutes: (m) => `每 ${m} 分鐘`,
  pushEveryHour: '每 1 小時',
  pushQuietHoursLabel: '啟用夜間勿擾時段',
  pushQuietHoursHint: '勿擾時段內暫停背景檢查與通知提示',
  pushQuietStart: '開始時間',
  pushQuietEnd: '結束時間',
  pushLastCheck: '上次檢查',
  pushNeverChecked: '尚未檢查',
  pushCheckNow: '立即檢查一次',
  pushCheckingNow: '檢查中…',
  pushBatterySettings: '開啟系統電池最佳化設定',
  pushBatteryHint: '若手機省電機制延遲背景檢查，可將 Legacy MailBox 設為「不受限制」。',
  pushWebOnlyNotice: '背景定時推播僅於 Android 獨立 APK 內支援；網頁瀏覽器模式請手動點選「收信」。',
  pushPermissionDenied: '未授與通知權限，請於 Android 系統設定中允許 Legacy MailBox 通知。',
  pushEnabledToast: '已開啟背景定時新信推播',
  pushDisabledToast: '已關閉背景定時新信推播',
  pushBaselineReady: '已建立目前收件匣基準，之後收到新信將主動通知',
  pushNoNewMail: '檢查完成，目前沒有新郵件',
  pushFoundNewMail: (n) => `發現 ${n} 封新郵件並已發送通知`,

  updatePasswordLabel: '更新密碼（若無需變更請留空）',
  keepSessionPasswordPlaceholder: '保留目前工作階段密碼',
  pop3ReadOnlyGuarantee: 'POP3 採嚴格唯讀模式擷取收件匣，系統不提供刪除伺服器郵件的功能，也不會送出 DELE 指令，確保公司伺服器上的所有郵件完整保留。',
  verifyAndSave: '驗證並儲存',
  verifyingAndSaving: '驗證並儲存…',
  serverVerifiedMsg: (n) => `伺服器驗證成功（收件匣共 ${n} 封郵件）`,
  saveSettingsFailed: '儲存伺服器設定失敗',

  toastSyncedNew: (added, loaded, total) => `已同步 ${added} 封新郵件（目前共載入 ${loaded} / ${total} 封）`,
  toastInboxUpToDate: (total) => `收件匣已是最新（伺服器共 ${total} 封）`,
  toastSyncedLatest: (loaded, total) => `已同步最新 ${loaded} 封郵件（伺服器共 ${total} 封）`,
  toastLoadedOlderMore: (loaded, remaining) => `已再載入 ${loaded} 封較早郵件（尚餘 ${remaining} 封）`,
  toastLoadedOlderDone: (loaded) => `已再載入 ${loaded} 封郵件，伺服器郵件已全部載入`,
  toastAllServerLoaded: '已載入伺服器全部郵件',
  toastMovedToLocalTrash: '已移至本機已刪除（伺服器郵件完整保留）',
  toastRestoredToInbox: '已還原至收件匣',
  toastRestoredAll: '已還原全部郵件至收件匣',
  toastDraftSaved: '已儲存至草稿匣',
  toastDraftDeleted: '已刪除草稿',
  toastSavedToDownloads: (name) => `已儲存附件至下載資料夾：${name}`,
  toastDownloadedAtt: (name) => `已下載附件：${name}`,
  toastDownloadFailed: '下載附件失敗',
  toastSentSuccess: (recipients) => `郵件已透過 SMTP 寄出至 ${recipients}`,
  toastQueuedForSend: '已轉入寄件備份，正在背景自動寄出…',
  toastSendFailedBackground: (subject, reason) => `「${subject}」背景寄送失敗：${reason}`,
  outboxSending: '寄送中…',
  outboxFailed: '寄送失敗',
  outboxRetry: '立即重試',
  outboxEditAndRetry: '重新編輯',
  outboxQueueHeader: '背景寄件狀態',
  toastContactSaved: (name) => `已儲存聯絡人：${name}`,
  toastContactRemoved: (email) => `已移除聯絡人：${email}`,
};

const EN: Translations = {
  appName: 'Legacy MailBox',
  folderInbox: 'Inbox',
  folderStarred: 'Starred',
  folderDrafts: 'Drafts',
  folderSent: 'Sent',
  folderTrash: 'Trash',
  folderContacts: 'Contacts',

  composeNew: 'Compose',
  settings: 'Settings',
  logout: 'Sign Out',
  logoutTitle: 'Sign out and clear session',
  closeMenu: 'Close menu',
  openFolderMenu: 'Open folder menu',
  restoringSession: 'Restoring encrypted mailbox session…',
  closeNotification: 'Dismiss notification',
  offlineBanner: 'Offline — you can still browse local drafts and contacts. Reconnect to sync or send.',

  signInTitle: 'Sign in to Legacy MailBox',
  signInSubtitle: 'Supports OTO corporate mail, Gmail, and any standard POP3 / SMTP server.',
  providerLegacy: 'Legacy TLS',
  providerGmail: 'Gmail',
  providerCustom: 'Custom Server',
  gmailHelperPrefix: 'Enable ',
  gmailPopAccess: 'POP access',
  gmailHelperMid: ' in Gmail settings, and enter your 16-character Google ',
  gmailAppPasswordBold: 'App Password',
  gmailHelperSuffix: ' (not your regular password).',
  accountLabel: 'Account',
  emailAccountLabel: 'Email Address',
  accountPlaceholderLegacy: 'e.g. alice',
  accountPlaceholderGmail: 'name@gmail.com',
  accountPlaceholderCustom: 'user@example.com',
  emailAddressPreview: 'Mailbox: ',
  passwordLabel: 'Password',
  gmailPasswordLabel: 'Google App Password',
  passwordPlaceholder: 'Enter mailbox password',
  gmailPasswordPlaceholder: 'Enter 16-character App Password',
  showPassword: 'Show password',
  hidePassword: 'Hide password',
  rememberLoginNative: 'Keep me signed in (encrypted locally with Android Keystore; direct server connection)',
  passwordSessionOnlyWeb: 'Password is only used for this session and is not saved in the browser.',
  serverConnectionSettings: 'Server Connection Settings',
  testConnection: 'Test',
  testing: 'Testing',
  signInButton: 'Sign In',
  verifyingServer: 'Verifying server…',
  pop3ReceiveStatus: 'POP3 Incoming: ',
  imapReceiveStatus: 'IMAP Incoming: ',
  smtpSendStatus: 'SMTP Outgoing: ',
  statusOk: 'OK',
  statusFailed: 'Failed',
  statusUnreachable: 'Unreachable',
  footerReadOnlyNote: 'Read-only POP3 · Server emails are never deleted',
  errEnterGmail: 'Please enter your full Gmail address (e.g. name@gmail.com)',
  errEnterAccount: 'Please enter your account name (e.g. alice)',
  errEnterGmailPass: 'Please enter your 16-character Google App Password',
  errEnterPassTest: 'Please enter your password to test the connection',
  errEnterPass: 'Please enter your password',
  errTestFailed: 'Connection test failed',
  errLoginFailed: 'Failed to sign in to mail server',

  quickPresets: 'Quick Server Presets',
  senderEmailOverrideLabel: (host) => `Sender email override (leave blank for account@${host || 'example.com'})`,
  incomingProtocolLabel: 'Incoming Protocol',
  pop3ServerTitle: 'Incoming Server (POP3)',
  imapServerTitle: 'Incoming Server (IMAP)',
  pop3ReadOnlyBadge: 'Read-only · No DELE',
  imapSyncBadge: '2-way sync · Folders',
  imapReadOnlyBadge: 'Read-only protection ON',
  smtpServerTitle: 'Outgoing Server (SMTP)',
  smtpRecommendedBadge: 'Port 587 (SPA) recommended',
  serverHostLabel: 'Host',
  portLabel: 'Port',
  encryptionLabel: 'Security',
  secNone: 'None',
  secStarttls: 'STARTTLS',
  secSsl: 'SSL/TLS',
  pop3SpaLabel: 'Use Secure Password Authentication (SPA / NTLM) for POP3',
  imapSpaLabel: 'Use Secure Password Authentication (SPA / NTLM) for IMAP',
  smtpAuthLabel: 'SMTP requires authentication',
  smtpSpaLabel: 'Use Secure Password Authentication (SPA / NTLM) for SMTP',
  fetchLimitLabel: 'Messages per sync',
  messagesUnit: (n) => `${n}`,
  trustSelfSignedLabel: 'Trust self-signed server certificates',
  allowLegacyTlsLabel: 'Allow legacy TLS 1.0 / 1.1 (for older mail servers)',
  allowLegacyTlsHint: 'Enables TLS 1.0/1.1 handshakes blocked by modern Android on legacy Exchange / Dovecot hosts',
  imapReadOnlyLabel: 'IMAP read-only protection (do not modify server read/star/delete state)',
  imapReadOnlyHint: 'Keeps all changes local only without writing back to the mail server',
  imapServerFoldersSection: 'Server Folders',
  imapSyncFailedToast: 'IMAP server sync failed; updated locally',

  mailListAria: 'Message list',
  refreshInbox: 'Sync',
  syncing: 'Syncing',
  pullToSync: 'Pull down to sync',
  releaseToSync: 'Release to sync',
  selectedCount: (n) => `${n} selected`,
  multiSelect: 'Select',
  selectAll: 'All',
  deselectAll: 'None',
  batchForward: 'Forward',
  batchMarkRead: 'Read',
  batchMarkUnread: 'Unread',
  batchDelete: 'Delete',
  batchRestore: 'Restore',
  exitSelectionMode: 'Cancel selection',
  toastBatchDeleted: (n) => `Moved ${n} email${n > 1 ? 's' : ''} to local trash`,
  toastBatchRestored: (n) => `Restored ${n} email${n > 1 ? 's' : ''} to inbox`,
  toastBatchPurged: (n) => `Cleared ${n} email${n > 1 ? 's' : ''} from local trash (kept on server)`,
  toastBatchDraftsDeleted: (n) => `Deleted ${n} draft${n > 1 ? 's' : ''}`,
  toastBatchSentDeleted: (n) => `Removed ${n} sent record${n > 1 ? 's' : ''}`,
  toastBatchMarkedRead: (n) => `Marked ${n} email${n > 1 ? 's' : ''} as read`,
  toastBatchMarkedUnread: (n) => `Marked ${n} email${n > 1 ? 's' : ''} as unread`,
  threadGroupToggle: 'Group',
  threadGroupTitle: 'Group replies by subject',
  threadGroupDesc: 'Combine replies from different senders with the same subject into expandable conversation groups.',
  threadExpandAria: 'Expand conversation',
  threadCollapseAria: 'Collapse conversation',
  threadCountLabel: (n) => `${n} messages`,
  preparingForward: 'Preparing emails to forward…',
  forwardBatchFailed: 'Failed to load selected emails for forwarding',
  shortcutsTitle: 'Home Screen Shortcuts',
  shortcutsDesc: 'Long-press the Legacy MailBox app icon on your home screen for quick actions (drag any onto your desktop), or pin standalone shortcuts below.',
  shortcutCompose: 'Compose',
  shortcutInbox: 'Inbox',
  shortcutStarred: 'Starred',
  shortcutSearch: 'Search',
  shortcutPinSuccess: (label) => `Shortcut request sent for "${label}". Confirm in the system prompt.`,
  shortcutPinUnsupported: 'Your launcher does not support direct pinning. Long-press the Legacy MailBox icon instead.',
  searchSentPlaceholder: 'Search recipients or subject…',
  searchDraftsPlaceholder: 'Search drafts…',
  searchInboxPlaceholder: 'Search subject, sender, or content…',
  clearSearch: 'Clear search',
  filterAll: 'All',
  filterUnread: 'Unread',
  filterAttachments: 'Attachments',
  trashLocalOnlyBanner: 'Hidden locally only — server emails stay intact',
  restoreAll: 'Restore all',
  retrySync: 'Retry sync',
  checkServerSettings: 'Server settings',
  noMatchingDrafts: 'No matching drafts',
  noSavedDrafts: 'No saved drafts yet',
  tryClearKeyword: 'Try clearing your search keyword.',
  draftsEmptyHint: 'Save unfinished messages as drafts to continue editing later.',
  draftBadge: 'Draft',
  noRecipientYet: '(No recipient)',
  deleteDraft: 'Delete draft',
  noSubject: '(No subject)',
  draftNoBodyHint: '(Empty draft — tap to continue editing)',
  noSentYet: 'No sent messages yet',
  sentEmptyHint: 'Emails sent via SMTP will appear here.',
  recipientPrefix: 'To: ',
  noBody: '(No content)',
  noMatchingMail: 'No matching messages',
  noStarredMail: 'No starred messages yet',
  trashEmpty: 'Local trash is empty',
  inboxEmpty: 'Your inbox is empty',
  tryClearFilter: 'Try clearing the search query or switching filters.',
  inboxEmptyHint: 'Tap "Sync" to check the POP3 server for new emails.',
  trashEmptyHint: 'Locally deleted emails are only hidden on this device; server copies remain safe.',
  starredEmptyHint: 'Starred messages from your inbox will appear here.',
  unreadAria: 'Unread',
  hasAttachmentAria: 'Has attachments',
  restoreToInbox: 'Restore to Inbox',
  unstar: 'Remove star',
  star: 'Add star',
  deleteLocalTitle: 'Hide locally (keeps server copy)',
  deleteLocalAria: 'Hide message locally',
  retry: 'Retry',
  loadingOlder: 'Loading older messages…',
  loadOlderBatch: (n) => `Load ${n} older`,
  remainingCount: (n) => `· ${n} remaining`,
  allMessagesLoaded: (n) => `All ${n} server messages loaded`,
  loadedOfTotal: (loaded, total) => `${loaded} loaded / ${total} on server`,
  readOnlyNoDelete: 'Read-only · Safe',
  updatedAt: (hhmm) => `Updated ${hhmm}`,
  yesterday: 'Yesterday',
  unknownSender: 'Unknown sender',

  backToList: 'Back to list',
  sentRecordTitle: 'Sent Message',
  toLabel: 'To',
  ccLabel: 'Cc',
  bccLabel: 'Bcc',
  attachedFilesLabel: 'Attachments',
  selectEmailPrompt: 'Select an email to read',
  selectEmailHint: 'Choose a message from the list to view content, preview images, download attachments, or reply.',
  reply: 'Reply',
  replyAll: 'Reply All',
  forward: 'Forward',
  markUnread: 'Mark as unread',
  markRead: 'Mark as read',
  localTrashNotice: 'Hidden locally only. The original email remains intact on your mail server.',
  attachmentCount: (n) => `${n} attachment${n === 1 ? '' : 's'}`,
  attachmentBreakdown: (files, inline) => `· ${files} file${files === 1 ? '' : 's'} · ${inline} inline`,
  allInlineImages: '· Inline images only',
  collapse: 'Hide',
  expand: 'Show',
  mailFormat: 'Format',
  htmlView: 'Rich HTML',
  plainTextView: 'Plain Text',
  lightPaper: 'Light BG',
  darkPaper: 'Dark BG',
  tabAllAttachments: (n) => `All (${n})`,
  tabFilesOnly: (n) => `Files (${n})`,
  tabInlineOnly: (n) => `Inline (${n})`,
  inlineImageTag: '· Inline',
  reloadBody: 'Reload message',
  noTextAttachmentsHint: 'No additional text in this email. View images or download attachments above.',
  noTextBody: '(No text content)',
  standaloneImageGallery: 'Image Attachments',
  imageCount: (n) => `· ${n}`,
  collapsePreview: 'Hide preview',
  expandPreview: 'Show preview',
  loadingImage: 'Loading image…',
  download: 'Download',
  downloadOriginal: 'Download',
  closePreview: 'Close preview',

  composeModeNew: 'New Message',
  composeModeReply: 'Reply',
  composeModeReplyAll: 'Reply All',
  composeModeForward: 'Forward',
  senderSummary: (email, host, port) => `From ${email} · SMTP ${host}:${port}`,
  closeCompose: 'Close composer',
  unsentPrompt: 'Save this unsent email as a draft before closing?',
  saveDraftAndClose: 'Save Draft',
  discardDirectly: 'Discard',
  keepEditing: 'Keep Editing',
  toPlaceholder: 'Name or email (comma-separated)',
  addCc: 'Add Cc',
  ccPlaceholder: 'Optional, comma-separated',
  bccPlaceholder: 'Defaults to your email; edit or clear freely',
  clear: 'Clear',
  clearBccTitle: 'Clear Bcc',
  subjectLabel: 'Subject',
  subjectPlaceholder: 'Enter subject',
  bodyAria: 'Email body',
  bodyPlaceholder: 'Write your message…',
  attachedCountLabel: (n) => `Attachments (${n})`,
  removeAttachment: (name) => `Remove ${name}`,
  openSmtpSettings: 'Open SMTP settings',
  attachFiles: 'Attach',
  saveDraft: 'Save Draft',
  discard: 'Discard',
  sending: 'Sending…',
  sendEmail: 'Send',
  errNeedRecipient: 'Please enter at least one recipient',
  errMaxAttachment: 'Total attachment size limit is 25 MB; some files were skipped.',
  errAttachFailed: 'Failed to attach files',
  errSmtpFailed: 'SMTP send failed',
  quoteOriginalHeader: '--- Original Message ---',
  quoteForwardHeader: '--- Forwarded Message ---',
  quoteFromLabel: 'From: ',
  quoteTimeLabel: 'Date: ',
  quoteSubjectLabel: 'Subject: ',

  contactsTitle: 'Contacts',
  addContact: 'Add Contact',
  searchContactsPlaceholder: 'Search name, email, or note…',
  contactsAutoHint: 'Contacts are remembered automatically when syncing or sending emails.',
  emailRequiredLabel: 'Email (required)',
  displayNameLabel: 'Display Name',
  displayNamePlaceholder: 'e.g. Alex Chen',
  noteOptionalLabel: 'Note (optional)',
  notePlaceholder: 'e.g. Fabric supplier',
  errInvalidEmail: 'Please enter a valid email address',
  cancel: 'Cancel',
  saveContact: 'Save Contact',
  noMatchingContacts: 'No matching contacts',
  noContactsYet: 'No contacts saved yet',
  tryOtherKeyword: 'Try another search keyword.',
  contactsEmptyHint: 'Sync or send emails to populate contacts automatically, or add one manually.',
  savedManualTag: 'Saved',
  contactFreq: (n) => `${n} emails`,
  writeTo: 'Write',
  removeContactTitle: 'Remove contact',

  settingsModalTitle: 'Preferences & Server',
  closeSettings: 'Close settings',
  tabAppearance: 'Display & Language',
  tabPush: 'Notifications',
  tabServer: 'Mail Server',
  tabAccounts: 'Accounts',
  accountsSectionTitle: 'Saved Email Accounts',
  accountsEmptyHint: 'No additional accounts saved yet. Add Gmail or another mailbox below.',
  addAccountBtn: 'Add Account (Gmail / Other)',
  addAccountTitle: 'Add Email Account',
  addAccountSubmit: 'Sign In & Add Account',
  addAccountAdding: 'Verifying & adding...',
  switchAccountBtn: 'Switch',
  accountActiveBadge: 'Active',
  removeAccountBtn: 'Remove',
  accountSwitchedToast: (email) => `Switched to ${email}`,
  accountAddedToast: (email) => `Added & switched to ${email}`,
  accountRemovedToast: 'Account removed',
  sidebarAccountsLabel: 'Accounts',
  addAccountGmailPreset: 'Gmail (IMAP)',
  addAccountStandardPreset: 'Standard IMAP/POP3',
  addAccountLegacyPreset: 'Legacy TLS',
  gmailPresetReady: 'Gmail server pre-configured (imap.gmail.com:993 / smtp.gmail.com:465 · SSL) — ready to sign in!',
  gmailOpenAppPasswords: 'Get a 16-digit Google App Password ↗',
  gmailImapGuide: 'Enter your Gmail address and 16-digit Google App Password (spaces are stripped automatically).',

  languageTitle: 'Interface Language',
  languageDesc: 'Switch app display language instantly',
  themeTitle: 'Appearance Theme',
  themeDesc: 'Choose Light, Dark, or follow system setting',
  themeSystem: 'System',
  themeLight: 'Light',
  themeDark: 'Dark',
  fontSizeTitle: 'Folder & Reading Font Size',
  fontSizeDesc: 'Scale folder labels, message list, and reading view',
  fontSm: 'Compact',
  fontMd: 'Standard',
  fontLg: 'Large',
  fontXl: 'Extra Large',
  fontPreviewTitle: 'Font Preview (Cambria Latin)',
  fontPreviewSample: 'Inbox · Order #2026-TW · alice@example.com',
  fontCambriaNote: 'Latin text uses Cambria (with offline bundled Caladea on Android), while CJK stays crisp sans-serif.',

  pushTitle: 'Background New-Mail Notifications',
  pushOptionalBadge: 'Optional',
  pushDesc: 'Off by default. When enabled, Android periodically checks POP3 directly via lightweight UIDL diff (zero cloud servers, no attachment downloads) and notifies you of new mail.',
  pushEnableLabel: 'Enable periodic background mail check',
  pushEnableHint: 'Saves your current credentials in Android Keystore so background checks can authenticate.',
  pushIntervalLabel: 'Check interval',
  pushEveryMinutes: (m) => `Every ${m} min`,
  pushEveryHour: 'Every 1 hr',
  pushQuietHoursLabel: 'Quiet hours',
  pushQuietHoursHint: 'Pause background checks and notifications during set hours',
  pushQuietStart: 'Start',
  pushQuietEnd: 'End',
  pushLastCheck: 'Last check',
  pushNeverChecked: 'Not checked yet',
  pushCheckNow: 'Check Now',
  pushCheckingNow: 'Checking…',
  pushBatterySettings: 'Battery Optimization Settings',
  pushBatteryHint: 'If your phone delays background checks, set Legacy MailBox to "Unrestricted".',
  pushWebOnlyNotice: 'Background notifications are only available in the standalone Android APK.',
  pushPermissionDenied: 'Notification permission denied. Please enable notifications for Legacy MailBox in Android Settings.',
  pushEnabledToast: 'Background mail notifications enabled',
  pushDisabledToast: 'Background mail notifications disabled',
  pushBaselineReady: 'Mailbox baseline saved — future new emails will trigger notifications',
  pushNoNewMail: 'Check complete — no new emails',
  pushFoundNewMail: (n) => `Found ${n} new email${n === 1 ? '' : 's'} and sent notification`,

  updatePasswordLabel: 'Update password (leave blank to keep current)',
  keepSessionPasswordPlaceholder: 'Keep current session password',
  pop3ReadOnlyGuarantee: 'POP3 runs in strict read-only mode and never issues DELE commands, keeping all emails safely on your mail server.',
  verifyAndSave: 'Verify & Save',
  verifyingAndSaving: 'Verifying…',
  serverVerifiedMsg: (n) => `Server verified (${n} messages in inbox)`,
  saveSettingsFailed: 'Failed to save server settings',

  toastSyncedNew: (added, loaded, total) => `Synced ${added} new (${loaded} / ${total} loaded)`,
  toastInboxUpToDate: (total) => `Inbox is up to date (${total} on server)`,
  toastSyncedLatest: (loaded, total) => `Synced latest ${loaded} emails (${total} on server)`,
  toastLoadedOlderMore: (loaded, remaining) => `Loaded ${loaded} older emails (${remaining} remaining)`,
  toastLoadedOlderDone: (loaded) => `Loaded ${loaded} emails — all server mail loaded`,
  toastAllServerLoaded: 'All server emails loaded',
  toastMovedToLocalTrash: 'Hidden locally (server email preserved)',
  toastRestoredToInbox: 'Restored to Inbox',
  toastRestoredAll: 'All hidden messages restored to Inbox',
  toastDraftSaved: 'Saved to Drafts',
  toastDraftDeleted: 'Draft deleted',
  toastSavedToDownloads: (name) => `Saved to Downloads: ${name}`,
  toastDownloadedAtt: (name) => `Downloaded: ${name}`,
  toastDownloadFailed: 'Failed to download attachment',
  toastSentSuccess: (recipients) => `Email sent via SMTP to ${recipients}`,
  toastQueuedForSend: 'Moved to Sent — sending in background…',
  toastSendFailedBackground: (subject, reason) => `"${subject}" failed to send: ${reason}`,
  outboxSending: 'Sending…',
  outboxFailed: 'Failed',
  outboxRetry: 'Retry now',
  outboxEditAndRetry: 'Edit',
  outboxQueueHeader: 'Background Outbox',
  toastContactSaved: (name) => `Contact saved: ${name}`,
  toastContactRemoved: (email) => `Contact removed: ${email}`,
};

const ES: Translations = {
  appName: 'Legacy MailBox',
  folderInbox: 'Bandeja de entrada',
  folderStarred: 'Destacados',
  folderDrafts: 'Borradores',
  folderSent: 'Enviados',
  folderTrash: 'Papelera',
  folderContacts: 'Contactos',

  composeNew: 'Redactar',
  settings: 'Ajustes',
  logout: 'Salir',
  logoutTitle: 'Cerrar sesión y borrar datos temporales',
  closeMenu: 'Cerrar menú',
  openFolderMenu: 'Abrir carpetas',
  restoringSession: 'Restaurando sesión cifrada…',
  closeNotification: 'Cerrar aviso',
  offlineBanner: 'Sin conexión — puedes ver borradores y contactos locales.',

  signInTitle: 'Iniciar sesión en Legacy MailBox',
  signInSubtitle: 'Compatible con correo OTO, Gmail y cualquier servidor POP3 / SMTP.',
  providerLegacy: 'TLS Antiguo',
  providerGmail: 'Gmail',
  providerCustom: 'Otro servidor',
  gmailHelperPrefix: 'Activa el ',
  gmailPopAccess: 'acceso POP',
  gmailHelperMid: ' en Gmail e ingresa tu ',
  gmailAppPasswordBold: 'Contraseña de aplicación (16 dígitos)',
  gmailHelperSuffix: ' de Google.',
  accountLabel: 'Cuenta',
  emailAccountLabel: 'Correo electrónico',
  accountPlaceholderLegacy: 'ej. alice',
  accountPlaceholderGmail: 'nombre@gmail.com',
  accountPlaceholderCustom: 'usuario@ejemplo.com',
  emailAddressPreview: 'Buzón: ',
  passwordLabel: 'Contraseña',
  gmailPasswordLabel: 'Contraseña de aplicación',
  passwordPlaceholder: 'Ingresa tu contraseña',
  gmailPasswordPlaceholder: 'Contraseña de 16 caracteres',
  showPassword: 'Mostrar contraseña',
  hidePassword: 'Ocultar contraseña',
  rememberLoginNative: 'Mantener sesión iniciada (cifrado local con Android Keystore)',
  passwordSessionOnlyWeb: 'La contraseña solo se usa en esta sesión y no se guarda en el navegador.',
  serverConnectionSettings: 'Configuración del servidor',
  testConnection: 'Probar',
  testing: 'Probando',
  signInButton: 'Entrar',
  verifyingServer: 'Verificando servidor…',
  pop3ReceiveStatus: 'POP3 Entrada: ',
  imapReceiveStatus: 'IMAP Entrada: ',
  smtpSendStatus: 'SMTP Salida: ',
  statusOk: 'Correcto',
  statusFailed: 'Error',
  statusUnreachable: 'Sin acceso',
  footerReadOnlyNote: 'POP3 solo lectura · Nunca elimina correos del servidor',
  errEnterGmail: 'Ingresa tu dirección completa de Gmail',
  errEnterAccount: 'Ingresa tu cuenta (ej. alice)',
  errEnterGmailPass: 'Ingresa tu contraseña de aplicación de 16 caracteres',
  errEnterPassTest: 'Ingresa la contraseña para probar la conexión',
  errEnterPass: 'Ingresa tu contraseña',
  errTestFailed: 'Error en la prueba de conexión',
  errLoginFailed: 'No se pudo iniciar sesión',

  quickPresets: 'Perfiles rápidos',
  senderEmailOverrideLabel: (host) => `Correo remitente (vacío usa cuenta@${host || 'example.com'})`,
  incomingProtocolLabel: 'Protocolo de entrada',
  pop3ServerTitle: 'Servidor entrante (POP3)',
  imapServerTitle: 'Servidor entrante (IMAP)',
  pop3ReadOnlyBadge: 'Solo lectura · Sin DELE',
  imapSyncBadge: 'Sincronización bidireccional',
  imapReadOnlyBadge: 'Protección solo lectura',
  smtpServerTitle: 'Servidor saliente (SMTP)',
  smtpRecommendedBadge: 'Puerto 587 (SPA) recomendado',
  serverHostLabel: 'Servidor',
  portLabel: 'Puerto',
  encryptionLabel: 'Seguridad',
  secNone: 'Ninguna',
  secStarttls: 'STARTTLS',
  secSsl: 'SSL/TLS',
  pop3SpaLabel: 'Usar autenticación segura (SPA / NTLM) en POP3',
  imapSpaLabel: 'Usar autenticación segura (SPA / NTLM) en IMAP',
  smtpAuthLabel: 'SMTP requiere autenticación',
  smtpSpaLabel: 'Usar autenticación segura (SPA / NTLM) en SMTP',
  fetchLimitLabel: 'Correos por sincronización',
  messagesUnit: (n) => `${n}`,
  trustSelfSignedLabel: 'Confiar en certificados autofirmados',
  allowLegacyTlsLabel: 'Permitir TLS 1.0 / 1.1 heredado (servidores antiguos)',
  allowLegacyTlsHint: 'Compatible con servidores Exchange / Dovecot antiguos bloqueados en Android moderno',
  imapReadOnlyLabel: 'Modo IMAP solo lectura (no modifica leído/destacado/eliminado en el servidor)',
  imapReadOnlyHint: 'Mantiene los cambios solo localmente sin escribir en el servidor',
  imapServerFoldersSection: 'Carpetas del servidor',
  imapSyncFailedToast: 'Error al sincronizar IMAP; actualizado localmente',

  mailListAria: 'Lista de correos',
  refreshInbox: 'Actualizar',
  syncing: 'Sincronizando',
  pullToSync: 'Desliza hacia abajo para sincronizar',
  releaseToSync: 'Suelta para sincronizar',
  selectedCount: (n) => `${n} sel.`,
  multiSelect: 'Sel.',
  selectAll: 'Todo',
  deselectAll: 'Ninguno',
  batchForward: 'Reenviar',
  batchMarkRead: 'Leído',
  batchMarkUnread: 'No leído',
  batchDelete: 'Eliminar',
  batchRestore: 'Restaurar',
  exitSelectionMode: 'Cancelar selección',
  toastBatchDeleted: (n) => `${n} correo(s) movido(s) a la papelera local`,
  toastBatchRestored: (n) => `${n} correo(s) restaurado(s) a Recibidos`,
  toastBatchPurged: (n) => `${n} correo(s) quitado(s) de papelera local (conservados en servidor)`,
  toastBatchDraftsDeleted: (n) => `${n} borrador(es) eliminado(s)`,
  toastBatchSentDeleted: (n) => `${n} registro(s) enviado(s) eliminado(s)`,
  toastBatchMarkedRead: (n) => `${n} correo(s) marcado(s) como leído(s)`,
  toastBatchMarkedUnread: (n) => `${n} correo(s) marcado(s) como no leído(s)`,
  threadGroupToggle: 'Grupos',
  threadGroupTitle: 'Agrupar respuestas por asunto',
  threadGroupDesc: 'Combina las respuestas de distintos remitentes con el mismo asunto en grupos desplegables.',
  threadExpandAria: 'Desplegar conversación',
  threadCollapseAria: 'Contraer conversación',
  threadCountLabel: (n) => `${n} mensajes`,
  preparingForward: 'Preparando correos para reenviar…',
  forwardBatchFailed: 'Error al cargar los correos para reenviar',
  shortcutsTitle: 'Accesos directos en inicio',
  shortcutsDesc: 'Mantén pulsado el ícono de Legacy MailBox en tu pantalla de inicio (puedes arrastrarlos), o fija accesos directos aquí.',
  shortcutCompose: 'Redactar',
  shortcutInbox: 'Recibidos',
  shortcutStarred: 'Destacados',
  shortcutSearch: 'Buscar',
  shortcutPinSuccess: (label) => `Solicitud enviada para fijar "${label}". Confírmala en el aviso del sistema.`,
  shortcutPinUnsupported: 'Tu lanzador no admite fijar directamente. Mantén pulsado el ícono de Legacy MailBox.',
  searchSentPlaceholder: 'Buscar destinatario o asunto…',
  searchDraftsPlaceholder: 'Buscar borradores…',
  searchInboxPlaceholder: 'Buscar asunto, remitente o texto…',
  clearSearch: 'Limpiar búsqueda',
  filterAll: 'Todos',
  filterUnread: 'No leídos',
  filterAttachments: 'Adjuntos',
  trashLocalOnlyBanner: 'Solo oculto localmente — el servidor conserva todo',
  restoreAll: 'Restaurar todo',
  retrySync: 'Reintentar',
  checkServerSettings: 'Ajustes del servidor',
  noMatchingDrafts: 'Sin borradores coincidentes',
  noSavedDrafts: 'No hay borradores',
  tryClearKeyword: 'Intenta limpiar el texto buscado.',
  draftsEmptyHint: 'Guarda correos sin enviar como borrador para continuarlos después.',
  draftBadge: 'Borrador',
  noRecipientYet: '(Sin destinatario)',
  deleteDraft: 'Eliminar borrador',
  noSubject: '(Sin asunto)',
  draftNoBodyHint: '(Vacío — toca para editar)',
  noSentYet: 'Sin correos enviados',
  sentEmptyHint: 'Los correos enviados por SMTP aparecerán aquí.',
  recipientPrefix: 'Para: ',
  noBody: '(Sin contenido)',
  noMatchingMail: 'No se encontraron correos',
  noStarredMail: 'Sin correos destacados',
  trashEmpty: 'La papelera local está vacía',
  inboxEmpty: 'Bandeja de entrada vacía',
  tryClearFilter: 'Prueba limpiar la búsqueda o cambiar el filtro.',
  inboxEmptyHint: 'Toca "Actualizar" para revisar correos nuevos.',
  trashEmptyHint: 'Los correos borrados aquí solo se ocultan en este dispositivo.',
  starredEmptyHint: 'Los correos con estrella aparecerán aquí.',
  unreadAria: 'No leído',
  hasAttachmentAria: 'Con adjuntos',
  restoreToInbox: 'Restaurar',
  unstar: 'Quitar estrella',
  star: 'Destacar',
  deleteLocalTitle: 'Ocultar localmente (conserva copia en servidor)',
  deleteLocalAria: 'Ocultar localmente',
  retry: 'Reintentar',
  loadingOlder: 'Cargando correos anteriores…',
  loadOlderBatch: (n) => `Cargar ${n} más antiguos`,
  remainingCount: (n) => `· quedan ${n}`,
  allMessagesLoaded: (n) => `Todos los ${n} correos cargados`,
  loadedOfTotal: (loaded, total) => `${loaded} cargados / ${total} en servidor`,
  readOnlyNoDelete: 'Solo lectura',
  updatedAt: (hhmm) => `Act. ${hhmm}`,
  yesterday: 'Ayer',
  unknownSender: 'Remitente desconocido',

  backToList: 'Volver a la lista',
  sentRecordTitle: 'Correo enviado',
  toLabel: 'Para',
  ccLabel: 'CC',
  bccLabel: 'CCO',
  attachedFilesLabel: 'Adjuntos',
  selectEmailPrompt: 'Selecciona un correo',
  selectEmailHint: 'Elige un mensaje de la lista para leerlo, ver imágenes, descargar adjuntos o responder.',
  reply: 'Responder',
  replyAll: 'Responder a todos',
  forward: 'Reenviar',
  markUnread: 'Marcar no leído',
  markRead: 'Marcar leído',
  localTrashNotice: 'Solo oculto en este dispositivo. El servidor conserva el correo original.',
  attachmentCount: (n) => `${n} adjunto${n === 1 ? '' : 's'}`,
  attachmentBreakdown: (files, inline) => `· ${files} archivo${files === 1 ? '' : 's'} · ${inline} en línea`,
  allInlineImages: '· Solo imágenes en línea',
  collapse: 'Ocultar',
  expand: 'Ver',
  mailFormat: 'Formato',
  htmlView: 'HTML',
  plainTextView: 'Texto',
  lightPaper: 'Fondo claro',
  darkPaper: 'Fondo oscuro',
  tabAllAttachments: (n) => `Todos (${n})`,
  tabFilesOnly: (n) => `Archivos (${n})`,
  tabInlineOnly: (n) => `En línea (${n})`,
  inlineImageTag: '· En línea',
  reloadBody: 'Recargar mensaje',
  noTextAttachmentsHint: 'Sin texto adicional. Revisa las imágenes o adjuntos arriba.',
  noTextBody: '(Sin texto)',
  standaloneImageGallery: 'Galería de imágenes adjuntas',
  imageCount: (n) => `· ${n}`,
  collapsePreview: 'Ocultar',
  expandPreview: 'Mostrar',
  loadingImage: 'Cargando imagen…',
  download: 'Descargar',
  downloadOriginal: 'Descargar',
  closePreview: 'Cerrar vista previa',

  composeModeNew: 'Nuevo correo',
  composeModeReply: 'Responder',
  composeModeReplyAll: 'Responder a todos',
  composeModeForward: 'Reenviar',
  senderSummary: (email, host, port) => `De ${email} · SMTP ${host}:${port}`,
  closeCompose: 'Cerrar redacción',
  unsentPrompt: '¿Guardar este correo como borrador antes de cerrar?',
  saveDraftAndClose: 'Guardar borrador',
  discardDirectly: 'Descartar',
  keepEditing: 'Seguir editando',
  toPlaceholder: 'Nombre o correo (separados por coma)',
  addCc: 'Añadir CC',
  ccPlaceholder: 'Opcional, separados por coma',
  bccPlaceholder: 'Por defecto tu correo; puedes borrarlo',
  clear: 'Limpiar',
  clearBccTitle: 'Limpiar CCO',
  subjectLabel: 'Asunto',
  subjectPlaceholder: 'Escribe el asunto',
  bodyAria: 'Cuerpo del correo',
  bodyPlaceholder: 'Escribe tu mensaje…',
  attachedCountLabel: (n) => `Adjuntos (${n})`,
  removeAttachment: (name) => `Quitar ${name}`,
  openSmtpSettings: 'Abrir ajustes SMTP',
  attachFiles: 'Adjuntar',
  saveDraft: 'Borrador',
  discard: 'Descartar',
  sending: 'Enviando…',
  sendEmail: 'Enviar',
  errNeedRecipient: 'Ingresa al menos un destinatario',
  errMaxAttachment: 'El límite total de adjuntos es 25 MB.',
  errAttachFailed: 'Error al adjuntar archivo',
  errSmtpFailed: 'Error al enviar por SMTP',
  quoteOriginalHeader: '--- Mensaje original ---',
  quoteForwardHeader: '--- Mensaje reenviado ---',
  quoteFromLabel: 'De: ',
  quoteTimeLabel: 'Fecha: ',
  quoteSubjectLabel: 'Asunto: ',

  contactsTitle: 'Contactos',
  addContact: 'Añadir contacto',
  searchContactsPlaceholder: 'Buscar nombre, correo o nota…',
  contactsAutoHint: 'Los contactos se guardan automáticamente al recibir o enviar correos.',
  emailRequiredLabel: 'Correo (obligatorio)',
  displayNameLabel: 'Nombre',
  displayNamePlaceholder: 'ej. Carlos Ruiz',
  noteOptionalLabel: 'Nota (opcional)',
  notePlaceholder: 'ej. Proveedor',
  errInvalidEmail: 'Ingresa un correo electrónico válido',
  cancel: 'Cancelar',
  saveContact: 'Guardar',
  noMatchingContacts: 'Sin contactos coincidentes',
  noContactsYet: 'Aún no hay contactos',
  tryOtherKeyword: 'Prueba otra palabra clave.',
  contactsEmptyHint: 'Sincroniza o envía correos para guardar contactos automáticamente.',
  savedManualTag: 'Guardado',
  contactFreq: (n) => `${n} correos`,
  writeTo: 'Escribir',
  removeContactTitle: 'Eliminar contacto',

  settingsModalTitle: 'Preferencias y servidor',
  closeSettings: 'Cerrar ajustes',
  tabAppearance: 'Pantalla e idioma',
  tabPush: 'Notificaciones',
  tabServer: 'Servidor',
  tabAccounts: 'Cuentas',
  accountsSectionTitle: 'Cuentas guardadas',
  accountsEmptyHint: 'Aún no hay otras cuentas guardadas. Agrega Gmail u otro correo abajo.',
  addAccountBtn: 'Agregar cuenta (Gmail / Otro)',
  addAccountTitle: 'Agregar cuenta de correo',
  addAccountSubmit: 'Iniciar sesión y agregar',
  addAccountAdding: 'Verificando y agregando...',
  switchAccountBtn: 'Cambiar',
  accountActiveBadge: 'Activa',
  removeAccountBtn: 'Quitar',
  accountSwitchedToast: (email) => `Cambiado a ${email}`,
  accountAddedToast: (email) => `Cuenta agregada: ${email}`,
  accountRemovedToast: 'Cuenta eliminada',
  sidebarAccountsLabel: 'Cuentas',
  addAccountGmailPreset: 'Gmail (IMAP)',
  addAccountStandardPreset: 'IMAP/POP3',
  addAccountLegacyPreset: 'TLS Antiguo',
  gmailPresetReady: 'Servidor Gmail preconfigurado (imap.gmail.com:993 / smtp.gmail.com:465 · SSL) — ¡listo para entrar!',
  gmailOpenAppPasswords: 'Obtener contraseña de aplicación de Google (16 dígitos) ↗',
  gmailImapGuide: 'Ingresa tu correo Gmail y tu Contraseña de aplicación de 16 dígitos (los espacios se quitan automáticamente).',

  languageTitle: 'Idioma de la interfaz',
  languageDesc: 'Cambia el idioma inmediatamente',
  themeTitle: 'Tema de color',
  themeDesc: 'Elige Claro, Oscuro o seguir el sistema',
  themeSystem: 'Sistema',
  themeLight: 'Claro',
  themeDark: 'Oscuro',
  fontSizeTitle: 'Tamaño de letra',
  fontSizeDesc: 'Ajusta carpetas, lista de correos y lectura',
  fontSm: 'Compacto',
  fontMd: 'Normal',
  fontLg: 'Grande',
  fontXl: 'Extra grande',
  fontPreviewTitle: 'Vista previa (Cambria Latino)',
  fontPreviewSample: 'Bandeja · Orden #2026-TW · alice@example.com',
  fontCambriaNote: 'El texto latino usa Cambria (con Caladea sin conexión en Android) y el texto chino mantiene sans-serif.',

  pushTitle: 'Notificaciones en segundo plano',
  pushOptionalBadge: 'Opcional',
  pushDesc: 'Desactivado por defecto. Al activarlo, Android revisa POP3 periódicamente por UIDL directo (sin servidores externos) y avisa si llegan correos nuevos.',
  pushEnableLabel: 'Activar revisión periódica en segundo plano',
  pushEnableHint: 'Guarda tus credenciales cifradas en Android Keystore para la revisión automática.',
  pushIntervalLabel: 'Frecuencia',
  pushEveryMinutes: (m) => `Cada ${m} min`,
  pushEveryHour: 'Cada 1 h',
  pushQuietHoursLabel: 'Horario de silencio nocturno',
  pushQuietHoursHint: 'Pausa las revisiones y alertas durante este horario',
  pushQuietStart: 'Inicio',
  pushQuietEnd: 'Fin',
  pushLastCheck: 'Última revisión',
  pushNeverChecked: 'Aún sin revisar',
  pushCheckNow: 'Revisar ahora',
  pushCheckingNow: 'Revisando…',
  pushBatterySettings: 'Ajustes de batería del sistema',
  pushBatteryHint: 'Si tu teléfono retrasa las alertas, pon Legacy MailBox como "Sin restricciones".',
  pushWebOnlyNotice: 'Las notificaciones en segundo plano solo están disponibles en la app APK de Android.',
  pushPermissionDenied: 'Permiso de notificaciones denegado. Actívalo en los ajustes de Android.',
  pushEnabledToast: 'Notificaciones en segundo plano activadas',
  pushDisabledToast: 'Notificaciones en segundo plano desactivadas',
  pushBaselineReady: 'Referencia guardada — los próximos correos nuevos generarán alerta',
  pushNoNewMail: 'Revisión completa — sin correos nuevos',
  pushFoundNewMail: (n) => `${n} correo${n === 1 ? '' : 's'} nuevo${n === 1 ? '' : 's'} encontrado${n === 1 ? '' : 's'}`,

  updatePasswordLabel: 'Actualizar contraseña (dejar vacío para conservar)',
  keepSessionPasswordPlaceholder: 'Conservar contraseña actual',
  pop3ReadOnlyGuarantee: 'POP3 funciona en modo solo lectura y nunca envía comandos DELE.',
  verifyAndSave: 'Verificar y guardar',
  verifyingAndSaving: 'Verificando…',
  serverVerifiedMsg: (n) => `Servidor verificado (${n} correos en bandeja)`,
  saveSettingsFailed: 'Error al guardar la configuración',

  toastSyncedNew: (added, loaded, total) => `${added} nuevos (${loaded} / ${total} cargados)`,
  toastInboxUpToDate: (total) => `Bandeja al día (${total} en servidor)`,
  toastSyncedLatest: (loaded, total) => `Últimos ${loaded} correos sincronizados (${total} en servidor)`,
  toastLoadedOlderMore: (loaded, remaining) => `${loaded} correos más antiguos cargados (quedan ${remaining})`,
  toastLoadedOlderDone: (loaded) => `${loaded} correos cargados — bandeja completa`,
  toastAllServerLoaded: 'Todos los correos del servidor cargados',
  toastMovedToLocalTrash: 'Oculto localmente (conservado en servidor)',
  toastRestoredToInbox: 'Restaurado a la bandeja',
  toastRestoredAll: 'Todos los correos restaurados',
  toastDraftSaved: 'Guardado en borradores',
  toastDraftDeleted: 'Borrador eliminado',
  toastSavedToDownloads: (name) => `Guardado en Descargas: ${name}`,
  toastDownloadedAtt: (name) => `Descargado: ${name}`,
  toastDownloadFailed: 'Error al descargar adjunto',
  toastSentSuccess: (recipients) => `Correo enviado por SMTP a ${recipients}`,
  toastQueuedForSend: 'Movido a Enviados — enviando en segundo plano…',
  toastSendFailedBackground: (subject, reason) => `Error al enviar "${subject}": ${reason}`,
  outboxSending: 'Enviando…',
  outboxFailed: 'Error al enviar',
  outboxRetry: 'Reintentar',
  outboxEditAndRetry: 'Editar',
  outboxQueueHeader: 'Cola de envío',
  toastContactSaved: (name) => `Contacto guardado: ${name}`,
  toastContactRemoved: (email) => `Contacto eliminado: ${email}`,
};

export const DICTIONARIES: Record<AppLocale, Translations> = {
  'zh-TW': ZH_TW,
  en: EN,
  es: ES,
};

export function getTranslations(locale: AppLocale): Translations {
  return DICTIONARIES[locale] || ZH_TW;
}

export interface I18nContextValue {
  locale: AppLocale;
  t: Translations;
}

export const I18nContext = createContext<I18nContextValue>({
  locale: 'zh-TW',
  t: ZH_TW,
});

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
