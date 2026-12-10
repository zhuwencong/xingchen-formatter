export interface SyncTarget {
  id: string
  adapterId: string
  name: string
  color: string
  home: string
  draftHosts: string[]
  draftIdentity: { path?: RegExp; query?: string[]; idInPath?: RegExp; hashPath?: RegExp; hashQuery?: string[] }
  provider?: 'wechatsync' | 'xingchen-qie' | 'wechatsync-cms'
  monogram?: string
  group?: 'media' | 'notes' | 'tech' | 'knowledge' | 'finance' | 'sites'
  format?: 'html' | 'markdown'
  note?: string
  draftScope?: 'cloud' | 'browser'
  completionNote?: string
}

export interface ConnectedAccount {
  type: string
  title: string
  uid: string
  displayName: string
  home: string
  supportTypes: string[]
}

export type AuthStatus = 'unchecked' | 'checking' | 'connected' | 'signed-out' | 'unavailable' | 'error'
export interface AccountState {
  targetId: string
  status: AuthStatus
  account?: ConnectedAccount
  message?: string
  checkedAt?: number
}

export interface LegacyAccountUpdate {
  type?: unknown
  uid?: unknown
  title?: unknown
  status?: unknown
  msg?: unknown
  error?: unknown
  editResp?: { draftLink?: unknown }
  [key: string]: unknown
}

export interface SyncPost {
  title: string
  content: string
  markdown: string
  thumb: string
  draftOnly: true
  isAutoPublish: false
}

/** Protocol boundary only. No third-party source is bundled in this application. */
export interface WechatSyncApi {
  versionNumber?: number
  getAccounts: (callback: (...args: unknown[]) => void) => void
  magicCall: (data: { methodName: string; account: { type: string } }, callback: (...args: unknown[]) => void) => void
  addTask: (task: { post: SyncPost; accounts: ConnectedAccount[] }, onStatus: (task: unknown) => void, callback: (...args: unknown[]) => void) => void
}

declare global {
  interface Window { $syncer?: WechatSyncApi; $poster?: WechatSyncApi }
}

export type DeliveryStatus = 'queued' | 'working' | 'saved' | 'review' | 'failed' | 'unknown'
export interface DeliveryResult {
  targetId: string
  accountName: string
  accountId: string
  status: DeliveryStatus
  message: string
  draftUrl?: string
  updatedAt: number
  userReviewedAt?: number
  draftId?: string
  fingerprint?: string
}

export interface SyncRun {
  id: string
  articleId: string
  title: string
  fingerprint: string
  startedAt: number
  finishedAt?: number
  results: DeliveryResult[]
}

export interface PreparedSyncPost {
  post: SyncPost
  fingerprint: string
  imageCount: number
  bytes: number
}
