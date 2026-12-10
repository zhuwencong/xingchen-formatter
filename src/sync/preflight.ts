import type { ArticleDraft } from '../types'
import type { SyncPost, SyncTarget } from './types'
import { htmlRoot } from '../core/sanitize'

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
