import type { AccountState, ConnectedAccount, DeliveryResult, LegacyAccountUpdate, SyncPost, SyncTarget, WechatSyncApi } from './types'
import { hasDraftIdentity, officialDraftUrl } from './targets'

export function detectSyncApi(): WechatSyncApi | null {
  const api = window.$syncer || window.$poster
  return api && typeof api.getAccounts === 'function' && typeof api.addTask === 'function' && typeof api.magicCall === 'function' ? api : null
}

export async function waitForSyncApi(timeoutMs = 2500): Promise<WechatSyncApi | null> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const api = detectSyncApi()
    if (api) return api
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return detectSyncApi()
}

function firstReply(args: unknown[]): unknown {
  return args.length > 1 && args[0] == null ? args[1] : args[0]
}
function asRecord(input: unknown): Record<string, unknown> | null {
  return input !== null && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : null
}

/** Legacy request IDs contain a 100 ms random range; space launches to avoid collisions. */
export async function checkTargetAccounts(api: WechatSyncApi, targets: SyncTarget[], onResult?: (state: AccountState) => void): Promise<AccountState[]> {
  const pending: Promise<AccountState>[] = []
  for (const target of targets) {
    pending.push(checkTargetAccount(api, target).then(state => { onResult?.(state); return state }))
    await new Promise(resolve => setTimeout(resolve, 140))
  }
  return Promise.all(pending)
}

/** Read only the requested platform; no Cookie or authentication token is returned to the page. */
export async function checkTargetAccount(api: WechatSyncApi, target: SyncTarget, timeoutMs = 20000): Promise<AccountState> {
  return new Promise(resolve => {
    let settled = false
    const finish = (result: AccountState) => { if (!settled) { settled = true; clearTimeout(timer); resolve({ ...result, checkedAt: Date.now() }) } }
    const timer = setTimeout(() => finish({ targetId: target.id, status: 'error', message: '检测未收到结果，请确认插件已启用后重试。' }), timeoutMs)
    try {
      api.magicCall({ methodName: 'checkAuth', account: { type: target.adapterId } }, (...args) => {
        const reply = asRecord(firstReply(args))
        const error = typeof reply?.error === 'string' ? reply.error : ''
        if (error) {
          finish({ targetId: target.id, status: /not found|不支持|不存在/i.test(error) ? 'unavailable' : 'error', message: /not found|不支持|不存在/i.test(error) ? '当前插件没有提供这个平台的检测能力，可以先使用“排版与复制”。' : '插件未能完成检测，请到官网检查登录状态。' })
          return
        }
        const result = asRecord(reply?.result ?? reply)
        if (typeof result?.isAuthenticated !== 'boolean') { finish({ targetId: target.id, status: 'unavailable', message: '插件返回格式不兼容，请使用新版文章同步助手。' }); return }
        if (!result.isAuthenticated) {
          finish({ targetId: target.id, status: result.error ? 'error' : 'signed-out', message: result.error ? '登录检测未成功，请打开官网核对。' : '尚未检测到登录账号，请在同一浏览器登录官网。' })
          return
        }
        const uid = String(result.userId || '')
        const name = typeof result.username === 'string' ? result.username.trim() : ''
        if (!uid || !name) { finish({ targetId: target.id, status: 'error', message: '插件未返回完整账号信息，请先在官网确认登录，再刷新检测。' }); return }
        finish({ targetId: target.id, status: 'connected', account: { type: target.adapterId, title: name, uid, displayName: target.name, home: target.home, supportTypes: ['html'] } })
      })
    } catch { finish({ targetId: target.id, status: 'error', message: '插件调用失败，请刷新页面重新检测。' }) }
  })
}

/** Accept only the accounts selected for this run; terminal states never regress. */
export function interpretUpdate(target: SyncTarget, account: ConnectedAccount, update: LegacyAccountUpdate): DeliveryResult | null {
  if (update.type !== target.adapterId || (update.uid != null && String(update.uid) !== account.uid)) return null
  const base = { targetId: target.id, accountName: account.title, accountId: account.uid, updatedAt: Date.now() }
  if (update.status === 'failed') return { ...base, status: 'failed', message: '插件报告同步失败，请先核对官网草稿箱，再决定是否重试。' }
  if (update.status === 'done') {
    const url = officialDraftUrl(target, update.editResp?.draftLink)
    if (target.draftScope === 'browser' || target.provider === 'wechatsync-cms') return { ...base, status: 'review', message: target.completionNote || '插件报告完成，请在官网核对草稿。', ...(url ? { draftUrl: url } : {}) }
    if (!url || !hasDraftIdentity(target, url)) return { ...base, status: 'review', message: '插件报告完成，但未返回可确认的具体草稿地址，请到官网核对。', ...(url ? { draftUrl: url } : {}) }
    return { ...base, status: 'saved', message: '插件已返回具体草稿地址，请打开核对图文。', draftUrl: url }
  }
  if (update.status === 'pending' || update.status === 'uploading') {
    const message = typeof update.msg === 'string' ? update.msg : ''
    const images = /上传图片\s*(\d+)\s*\/\s*(\d+)/.exec(message)
    return { ...base, status: 'working', message: images ? `正在上传图片 ${images[1]} / ${images[2]}` : /保存|saving/i.test(message) ? '正在保存草稿…' : '插件正在处理正文和图片…' }
  }
  return null
}

let activeRequest = false
let cooldownUntil = 0

export function isSyncBridgeBusy(): boolean { return activeRequest || Date.now() < cooldownUntil }

/** Use one batch: the upstream legacy bridge has only one global progress callback. */
export async function sendDraftBatch(
  api: WechatSyncApi,
  targets: SyncTarget[],
  accounts: ConnectedAccount[],
  post: SyncPost,
  onProgress: (result: DeliveryResult) => void,
  timeoutMs = 12 * 60 * 1000,
): Promise<DeliveryResult[]> {
  if (isSyncBridgeBusy()) throw new Error('上一次同步仍在结束，请稍后再试。')
  if (!targets.length || targets.length !== accounts.length || !post.draftOnly || post.isAutoPublish !== false) throw new Error('草稿任务配置不正确。')
  if (targets.some((target, index) => accounts[index]?.type !== target.adapterId)) throw new Error('所选平台和账号不匹配，请重新检测。')
  activeRequest = true
  return new Promise(resolve => {
    let settled = false
    const results = new Map<string, DeliveryResult>()
    targets.forEach((target, index) => results.set(target.id, { targetId: target.id, accountName: accounts[index]!.title, accountId: accounts[index]!.uid, status: 'queued', message: '等待插件处理…', updatedAt: Date.now() }))
    const terminal = new Set(['saved', 'review', 'failed', 'unknown'])
    const finish = () => {
      if (settled) return
      settled = true; clearTimeout(timer); activeRequest = false; cooldownUntil = Date.now() + 1500
      resolve(targets.map(target => results.get(target.id)!))
    }
    const unknown = (message: string) => {
      targets.forEach(target => {
        const previous = results.get(target.id)!
        if (!terminal.has(previous.status)) {
          const result: DeliveryResult = { ...previous, status: 'unknown', message, updatedAt: Date.now() }
          results.set(target.id, result); onProgress(result)
        }
      })
      finish()
    }
    const timer = setTimeout(() => unknown('长时间未收到最终结果。插件可能仍在运行，请先查看插件和官网草稿箱，避免重复投递。'), timeoutMs)
    try {
      api.addTask({ post, accounts }, task => {
        if (settled) return
        const list = asRecord(task)?.accounts
        if (!Array.isArray(list)) return
        for (const candidate of list) {
          const update = asRecord(candidate) as LegacyAccountUpdate | null
          if (!update) continue
          targets.forEach((target, index) => {
            if (terminal.has(results.get(target.id)!.status)) return
            const result = interpretUpdate(target, accounts[index]!, update)
            if (result) { results.set(target.id, result); onProgress(result) }
          })
        }
        if (targets.every(target => terminal.has(results.get(target.id)!.status))) finish()
      }, (...args) => {
        // Some versions acknowledge task submission; that is never a save confirmation.
        const reply = asRecord(firstReply(args))
        if (reply?.error) unknown('插件未接受或未确认任务，请先到官网检查是否已产生草稿。')
      })
    } catch { unknown('未能确认任务是否已提交，请先查看官网草稿箱后再操作。') }
  })
}
