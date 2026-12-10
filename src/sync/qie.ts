import type { AccountState, ConnectedAccount, DeliveryResult, SyncPost } from './types'
import { hasDraftIdentity, officialDraftUrl, syncTargets } from './targets'

const requestSource = 'xingchen-qie-page'
const responseSource = 'xingchen-qie-extension'
const target = syncTargets.find(item => item.id === 'qie')!
export const qieExtensionDownload = '/downloads/xingchen-qie.zip'

interface HelperReply { ok?: boolean; version?: string; error?: string; result?: Record<string, unknown> }

function requestHelper(method: 'PING' | 'AUTH' | 'SAVE_DRAFT', payload?: unknown, onProgress?: (data: Record<string, unknown>) => void, timeoutMs = 20000): Promise<HelperReply> {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID()
    const finish = (error: Error | null, data?: HelperReply) => {
      clearTimeout(timer); window.removeEventListener('message', listener)
      if (error) reject(error); else resolve(data || {})
    }
    const listener = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== location.origin) return
      const message = event.data
      if (!message || message.source !== responseSource || message.id !== id) return
      if (message.kind === 'progress') { if (message.data && typeof message.data === 'object') onProgress?.(message.data); return }
      if (message.kind === 'result') finish(null, message.data)
    }
    const timer = setTimeout(() => finish(new Error('企鹅号扩展未及时返回结果。')), timeoutMs)
    window.addEventListener('message', listener)
    window.postMessage({ source: requestSource, id, method, payload }, location.origin)
  })
}

export async function detectQieHelper(): Promise<boolean> {
  try { const reply = await requestHelper('PING', undefined, undefined, 1600); return reply.ok === true } catch { return false }
}

export async function checkQieAccount(): Promise<AccountState> {
  try {
    const reply = await requestHelper('AUTH')
    const result = reply.result
    if (reply.ok !== true || !result) return { targetId: 'qie', status: 'error', message: '企鹅号账号检测未完成，请打开官网确认登录。', checkedAt: Date.now() }
    if (!result.isAuthenticated) return { targetId: 'qie', status: 'signed-out', message: '请先在同一浏览器登录企鹅号官网。', checkedAt: Date.now() }
    const uid = typeof result.userId === 'string' ? result.userId : ''
    const name = typeof result.username === 'string' ? result.username.trim() : ''
    if (!uid || !name) return { targetId: 'qie', status: 'error', message: '企鹅号未返回完整账号身份，请到官网刷新后重新检测。', checkedAt: Date.now() }
    return { targetId: 'qie', status: 'connected', account: { type: target.adapterId, uid, title: name, displayName: target.name, home: target.home, supportTypes: ['html'] }, checkedAt: Date.now() }
  } catch { return { targetId: 'qie', status: 'unavailable', message: '请安装星辰企鹅号扩展，再刷新本页面。', checkedAt: Date.now() } }
}

export async function sendQieDraft(account: ConnectedAccount, post: SyncPost, onProgress: (result: DeliveryResult) => void): Promise<DeliveryResult> {
  const base = { targetId: 'qie', accountId: account.uid, accountName: account.title }
  try {
    const reply = await requestHelper('SAVE_DRAFT', { post, accountId: account.uid }, progress => {
      const stage = progress.stage
      onProgress({ ...base, status: 'working', message: stage === 'uploading' ? `正在上传图片 ${Number(progress.current) || 0} / ${Number(progress.total) || 0}` : stage === 'saving' ? '正在点击官网的存草稿并等待保存回执…' : '正在准备企鹅号官方编辑器…', updatedAt: Date.now() })
    }, 6 * 60 * 1000)
    const result = reply.result
    const safe = officialDraftUrl(target, result?.draftUrl)
    const url = safe && hasDraftIdentity(target, safe) ? safe : null
    const id = typeof result?.draftId === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(result.draftId) ? result.draftId : ''
    if (reply.ok && result?.status === 'saved' && result.receipt === 'qie-save-response' && id) return { ...base, status: 'saved', draftId: id, message: `企鹅号已返回保存回执，草稿编号 ${id}，请在官网核对。`, ...(url ? { draftUrl: url } : {}), updatedAt: Date.now() }
    return { ...base, status: result?.status === 'failed' ? 'failed' : 'review', message: typeof result?.message === 'string' ? result.message.slice(0, 250) : '专用扩展尚未确认保存，请到企鹅号编辑器核对。', ...(url ? { draftUrl: url } : {}), updatedAt: Date.now() }
  } catch { return { ...base, status: 'unknown', message: '未收到企鹅号最终结果，请先查看已打开的官网编辑器，避免重复投递。', updatedAt: Date.now() } }
}
