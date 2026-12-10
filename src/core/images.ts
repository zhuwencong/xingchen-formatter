import type { ImageAsset, ArticleDraft, RenderPurpose } from '../types'
import { canonicalDocument, visitImages } from './editor'
import { httpUrl } from './sanitize'

const objectUrls = new Map<string, { blob: Blob; url: string }>()
export const maxImageBytes = 20 * 1024 * 1024
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

export function newId(): string { return crypto.randomUUID() }

export function assertImage(blob: Blob): void {
  if (!imageTypes.includes(blob.type)) throw new Error('请选择 PNG、JPG、WebP 或 GIF 图片。')
  if (blob.size > maxImageBytes) throw new Error('单张图片请控制在 20 MB 以内。')
}

export function assetFromFile(file: Blob, name = '图片'): ImageAsset {
  assertImage(file)
  return { id: newId(), name, alt: '', originalSrc: '', status: 'local', blob: file }
}

export function previewUrl(asset: ImageAsset): string {
  if (asset.blob) {
    const existing = objectUrls.get(asset.id)
    if (existing?.blob === asset.blob) return existing.url
    if (existing) URL.revokeObjectURL(existing.url)
    const url = URL.createObjectURL(asset.blob)
    objectUrls.set(asset.id, { blob: asset.blob, url })
    return url
  }
  return httpUrl(asset.publishedSrc) || httpUrl(asset.originalSrc) || ''
}

export function releaseUnusedAssets(ids: Set<string>): void {
  objectUrls.forEach((entry, id) => {
    if (!ids.has(id)) { URL.revokeObjectURL(entry.url); objectUrls.delete(id) }
  })
}

export function extensionFor(blob: Blob): string {
  return ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' } as Record<string, string>)[blob.type] ?? 'png'
}

export function imageFilename(asset: ImageAsset, order: number): string {
  return `图${String(order).padStart(2, '0')}-${asset.id.slice(0, 8)}.${extensionFor(asset.blob ?? new Blob())}`
}

export function resolveImageSrc(asset: ImageAsset, purpose: RenderPurpose, path?: string): string {
  if (purpose === 'preview') return previewUrl(asset)
  if (purpose === 'archive' && path) return `../${path}`
  if (purpose === 'sync' && path && /^data:image\/(png|jpeg|gif|webp);base64,/i.test(path)) return path
  // A page-local blob URL never goes into cross-site clipboard or archive output.
  return httpUrl(asset.publishedSrc) || httpUrl(asset.originalSrc) || ''
}

export function editorDocument(draft: ArticleDraft) {
  const content = canonicalDocument(draft.document)
  visitImages(content, node => {
    const asset = draft.assets.find(item => item.id === node.attrs?.assetId)
    node.attrs = { ...node.attrs, src: asset ? previewUrl(asset) : '', alt: asset?.alt || node.attrs?.alt || '待补充图片' }
  })
  return content
}

export function usedAssets(draft: ArticleDraft): ImageAsset[] {
  const result: ImageAsset[] = []
  visitImages(draft.document, node => {
    const asset = draft.assets.find(item => item.id === node.attrs?.assetId)
    if (asset && !result.some(item => item.id === asset.id)) result.push(asset)
  })
  return result
}

export async function fetchRemoteImage(asset: ImageAsset): Promise<Blob> {
  const src = httpUrl(asset.publishedSrc) || httpUrl(asset.originalSrc)
  if (!src) throw new Error('这张图片没有可读取的公网地址，请选择原图。')
  const response = await fetch(src, { credentials: 'omit', signal: AbortSignal.timeout(12000), referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error('图片来源未允许读取，请选择原图补充。')
  if (Number(response.headers.get('content-length')) > maxImageBytes) throw new Error('图片超过 20 MB，请选择较小的原图。')
  const reader = response.body?.getReader()
  if (!reader) throw new Error('无法读取图片文件，请选择原图。')
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const part = await reader.read()
    if (part.done) break
    size += part.value.byteLength
    if (size > maxImageBytes) { await reader.cancel(); throw new Error('图片超过 20 MB。') }
    chunks.push(part.value)
  }
  const blob = new Blob(chunks, { type: response.headers.get('content-type')?.split(';')[0] || '' })
  assertImage(blob)
  return blob
}

export function dataImage(src: string): Blob | null {
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z0-9+/=\s]+)$/i.exec(src)
  if (!match) return null
  try {
    if (match[2]!.length > maxImageBytes * 1.4) throw new Error('图片过大')
    const binary = atob(match[2]!.replace(/\s/g, ''))
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0))
    const blob = new Blob([bytes], { type: match[1]!.toLowerCase() })
    assertImage(blob)
    return blob
  } catch { return null }
}
