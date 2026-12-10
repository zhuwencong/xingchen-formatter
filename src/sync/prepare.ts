import type { ArticleDraft, PlatformProfile } from '../types'
import type { PreparedSyncPost } from './types'
import { usedAssets } from '../core/images'
import { visitImages } from '../core/editor'
import { htmlRoot, httpUrl } from '../core/sanitize'
import { renderArticle } from '../core/render'
import { wechat } from '../profiles/wechat'

const imageBudget = 16 * 1024 * 1024
const messageBudget = 25 * 1024 * 1024

async function blobDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768))
  return `data:${blob.type};base64,${btoa(binary)}`
}

/** Build a portable, themed source. Upstream adapters make the final platform-specific conversion. */
export async function prepareSyncPost(draft: ArticleDraft, coverId = '', options: { profile?: PlatformProfile; requireFiles?: boolean; maxImages?: number; imageMode?: 'files' | 'public' } = {}): Promise<PreparedSyncPost> {
  const title = draft.title.trim()
  if (!title) throw new Error('请先填写文章标题。')
  const assets = usedAssets(draft)
  let count = 0
  visitImages(draft.document, () => { count++ })
  if (count !== assets.length) {
    const ids: string[] = []
    visitImages(draft.document, node => { if (node.attrs?.assetId) ids.push(String(node.attrs.assetId)) })
    if (ids.length !== count || ids.some(id => !assets.some(asset => asset.id === id))) throw new Error('正文中有图片缺少素材关联，请在图片面板补充后再同步。')
  }
  const missing = assets.filter(asset => !asset.blob && !httpUrl(asset.publishedSrc) && !httpUrl(asset.originalSrc))
  if (missing.length) throw new Error(`还有 ${missing.length} 张图片缺少原图，请先在图片面板补充。`)
  if (options.requireFiles && assets.some(asset => !asset.blob)) throw new Error('企鹅号需要实际图片文件，请先在图片面板获取或补充所有原图；也可以先只同步其他平台。')
  if (options.maxImages && count > options.maxImages) throw new Error(`企鹅号单次最多处理 ${options.maxImages} 张正文图片，请拆分文章或先只同步其他平台。`)
  if (options.imageMode === 'public' && assets.some(asset => !httpUrl(asset.publishedSrc) && !httpUrl(asset.originalSrc))) throw new Error('独立博客需要图片的可访问链接。请在图片面板补充已上传的图片链接，或先只同步其他平台。')
  const totalImageBytes = assets.reduce((sum, asset) => sum + (asset.blob?.size || 0), 0)
  if (totalImageBytes > imageBudget) throw new Error('本次同步的本地图片合计超过 16 MB，请先压缩图片。')
  const encoded: Record<string, string> = {}
  if (options.imageMode !== 'public') for (const asset of assets) if (asset.blob) encoded[asset.id] = await blobDataUrl(asset.blob)
  // Keep all semantic information in the batch source; the installed extension
  // applies each destination's rules, including image upload and link policies.
  const sourceProfile = options.profile || { ...wechat, links: 'keep' as const, preservedLinkHosts: undefined, transform: undefined }
  const output = renderArticle(draft, sourceProfile, 'sync', encoded)
  if (!output.plainText.trim() && !assets.length) throw new Error('正文为空，请先输入文章内容。')
  if (Array.from(htmlRoot(output.html).querySelectorAll('img')).some(image => /^(?:blob:|file:\/\/)/i.test(image.getAttribute('src') || ''))) throw new Error('正文中还存在临时图片地址，请先补充原图。')
  const cover = assets.find(asset => asset.id === coverId)
  if (coverId && !cover) throw new Error('所选封面已不在正文中，请重新选择封面。')
  const thumb = cover ? encoded[cover.id] || httpUrl(cover.publishedSrc) || httpUrl(cover.originalSrc) || '' : ''
  const post = { title, content: output.html, markdown: output.markdown, thumb, draftOnly: true as const, isAutoPublish: false as const }
  const bytes = new TextEncoder().encode(JSON.stringify(post)).byteLength
  if (bytes > messageBudget) throw new Error('正文与图片的传输数据超过 25 MB，请压缩图片后重试。')
  // Hash actual content and image bytes, not generated IDs or page-lifetime URLs.
  if (!crypto.subtle) throw new Error('请使用本机地址或 HTTPS 页面进行同步。')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ title, html: output.html, thumb })))
  const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  return { post, fingerprint, imageCount: assets.length, bytes }
}
