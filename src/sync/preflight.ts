import type { ArticleDraft } from '../types'
import type { PreparedSyncPost, SyncPost, SyncTarget } from './types'
import { htmlRoot } from '../core/sanitize'

const bytesPerMB = 1024 * 1024
const extensionBudgetMB = 60
const qieContentLimitMB = 25

export function validateSyncTransfer(legacy: PreparedSyncPost | null, qie: PreparedSyncPost | null): void {
  if (legacy) {
    // The extension forwards both content and html. Leave room for the message envelope.
    const extraHtmlBytes = new TextEncoder().encode(JSON.stringify(legacy.post.content)).byteLength
    if (legacy.bytes + extraHtmlBytes > extensionBudgetMB * bytesPerMB) {
      throw new Error(`发给文章同步助手的图文数据超过 ${extensionBudgetMB} MB，请取消所选封面或拆分文章后重试。`)
    }
  }
  if (qie && (qie.post.content.length > qieContentLimitMB * bytesPerMB || qie.bytes > extensionBudgetMB * bytesPerMB)) {
    throw new Error('图文数据超过企鹅号扩展的接收上限，请拆分文章，或取消勾选企鹅号后同步其他平台。')
  }
}

export function validatePlatformLimits(targets: SyncTarget[], post: SyncPost, draft: ArticleDraft): void {
  if (targets.some(target => target.id === 'douyin')) {
    // The upstream adapter clips the uploaded Markdown at 8000 UTF-16 units.
    // Reserve space for uploaded image addresses before any platform write.
    const estimated = post.markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, `![图片](${'x'.repeat(512)})`).length
    if (estimated > 8000) throw new Error('抖音图文内容超过当前接入的完整传输限额，请缩短文章或取消该平台；工具不会把长稿截断后投递。')
  }
  if (targets.some(target => target.id === 'xiaohongshu') && (htmlRoot(post.content).textContent || '').length > 10000) throw new Error('小红书长文超过当前接入的 10000 字参考限额，请缩短文章或取消该平台。')
  if (targets.some(target => target.id === 'qie') && (Array.from(draft.title.trim()).length < 5 || Array.from(draft.title.trim()).length > 64)) throw new Error('企鹅号标题需要 5–64 字，请调整后再同步。')
}
