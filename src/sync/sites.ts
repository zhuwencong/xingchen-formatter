import type { AccountState, ConnectedAccount, SyncTarget, WechatSyncApi } from './types'

const storageKey = 'xingchen-configured-sites-v1'
interface SiteDescription { adapterId: string; name: string; home: string }
export function siteTarget(input: unknown): SyncTarget | null {
  if (!input || typeof input !== 'object') return null
  const item = input as Partial<SiteDescription>
  if (typeof item.adapterId !== 'string' || !/^cms_\d{10,20}$/.test(item.adapterId) || typeof item.home !== 'string') return null
  try {
    const url = new URL(item.home)
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash) return null
    const base = url.pathname.replace(/\/$/, '')
    const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return {
      id: item.adapterId, adapterId: item.adapterId, name: String(item.name || url.hostname).slice(0, 80),
      color: '#788d69', monogram: '站', home: url.href, provider: 'wechatsync-cms', group: 'sites',
      draftHosts: [url.hostname], draftIdentity: { path: new RegExp(`^${escaped}/(?:wp-admin/post\\.php|admin/(?:write-post|manage-posts)\\.php)$`), query: ['post', 'cid'] },
      note: '网站在文章同步助手中配置；图片需先提供可访问链接。',
      completionNote: '插件报告完成，请在自己的站点核对草稿和图片。',
    }
  } catch { return null }
}

export function savedSiteTargets(): SyncTarget[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(storageKey) || '[]')
    return Array.isArray(rows) ? rows.slice(0, 30).map(siteTarget).filter((item): item is SyncTarget => !!item) : []
  } catch { return [] }
}
export function rememberSiteTargets(targets: SyncTarget[]): void {
  localStorage.setItem(storageKey, JSON.stringify(targets.filter(target => target.provider === 'wechatsync-cms').map(({ adapterId, name, home }) => ({ adapterId, name, home }))))
}

/** The legacy API returns CMS identity and URL, never its stored password. */
export async function configuredSiteAccounts(api: WechatSyncApi, timeoutMs = 25000): Promise<{ targets: SyncTarget[]; states: AccountState[] }> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (result?: { targets: SyncTarget[]; states: AccountState[] }, error?: Error) => {
      if (settled) return
      settled = true; clearTimeout(timer)
      if (error) reject(error); else resolve(result!)
    }
    const timer = setTimeout(() => finish(undefined, new Error('读取网站配置超时，请在文章同步助手中确认网站已连接。')), timeoutMs)
    try {
      api.getAccounts((...args) => {
        const reply = args.length > 1 && args[0] == null ? args[1] : args[0]
        const list = Array.isArray(reply) ? reply : reply && typeof reply === 'object' && 'result' in reply ? (reply as { result: unknown }).result : null
        if (!Array.isArray(list)) { finish(undefined, new Error('插件没有返回可用的网站配置。')); return }
        const targets: SyncTarget[] = [], states: AccountState[] = []
        for (const value of list.slice(0, 100)) {
          if (!value || typeof value !== 'object' || typeof value.type !== 'string' || !/^cms_\d{10,20}$/.test(value.type)) continue
          const target = siteTarget({ adapterId: value.type, name: typeof value.displayName === 'string' ? value.displayName : '', home: value.home })
          if (!target || targets.some(item => item.id === target.id)) continue
          const uid = typeof value.uid === 'string' ? value.uid.trim() : ''
          const title = typeof value.title === 'string' ? value.title.trim() : ''
          if (!uid || !title) continue
          const account: ConnectedAccount = { type: target.adapterId, uid, title, displayName: target.name, home: target.home, supportTypes: ['html'] }
          targets.push(target); states.push({ targetId: target.id, status: 'connected', account, checkedAt: Date.now() })
        }
        finish({ targets, states })
      })
    } catch { finish(undefined, new Error('无法读取网站配置，请确认文章同步助手仍已连接。')) }
  })
}
