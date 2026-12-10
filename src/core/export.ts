import JSZip from 'jszip'
import type { ArticleDraft, ImageAsset } from '../types'
import { profiles } from '../profiles'
import { usedAssets, imageFilename, newId, assertImage } from './images'
import { renderArticle, standaloneHtml } from './render'
import { canonicalDocument, documentToHtml, htmlToDocument } from './editor'
import { bindSourceLayout, canUseSourceLayout } from './source-layout'
import { cleanImport, htmlRoot, httpUrl } from './sanitize'

interface PackageAsset extends Omit<ImageAsset, 'blob'> { path?: string; mime?: string }
interface ArticlePackage {
  format: 'xingchen-article'
  schemaVersion: 1
  article: Omit<ArticleDraft, 'assets'>
  assets: PackageAsset[]
}

export function safeFilename(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').slice(0, 70).trim() || '未命名文章'
}

export function imageManifest(draft: ArticleDraft): string {
  return [
    '# 图片与处理清单', '', `文章：${draft.title || '未命名文章'}`, '',
    '图片文件已保存不代表目标平台已经上传。粘贴后请在平台后台核对，并保存、重新打开草稿检查。', '',
    ...usedAssets(draft).flatMap((asset, index) => [
      `## 图${String(index + 1).padStart(2, '0')} ${asset.alt || '未填写说明'}`, '',
      `文件状态：${asset.blob ? '已打包' : httpUrl(asset.publishedSrc) || httpUrl(asset.originalSrc) ? '仅有外链，未取得文件' : '缺失，需要选择原图'}`,
      `文件：${asset.blob ? `images/${imageFilename(asset, index + 1)}` : '未打包'}`,
      `来源：${asset.originalSrc || '本地选择或剪贴板'}`, `可发布链接：${httpUrl(asset.publishedSrc) || '未填写'}`, '平台处理：待在后台核对或补传。', '',
    ]),
    ...(draft.importNotes.length ? ['## 导入时需要核对的项目', '', ...draft.importNotes.map(note => `- ${note}`), ''] : []),
  ].join('\n')
}

export async function buildArticlePackage(draft: ArticleDraft): Promise<Blob> {
  const zip = new JSZip()
  const used = usedAssets(draft)
  const paths: Record<string, string> = {}
  const assets: PackageAsset[] = []
  for (const [index, asset] of used.entries()) {
    const descriptor: PackageAsset = { id: asset.id, name: asset.name, alt: asset.alt, originalSrc: asset.originalSrc, publishedSrc: asset.publishedSrc, status: asset.status }
    if (asset.blob) {
      const path = `images/${imageFilename(asset, index + 1)}`
      paths[asset.id] = path
      zip.file(path, await asset.blob.arrayBuffer())
      descriptor.path = path; descriptor.mime = asset.blob.type
    }
    assets.push(descriptor)
  }
  const packageData: ArticlePackage = { format: 'xingchen-article', schemaVersion: 1, article: { ...draft, document: canonicalDocument(draft.document), assets: undefined } as unknown as Omit<ArticleDraft, 'assets'>, assets }
  // Do not leak blob or page-lifetime URLs into portable files.
  zip.file('article.json', JSON.stringify(packageData, null, 2))
  profiles.forEach(profile => {
    const output = renderArticle(draft, profile, 'archive', paths)
    zip.file(`outputs/${profile.id}.${profile.output === 'markdown' ? 'md' : 'html'}`, profile.output === 'markdown' ? output.markdown : standaloneHtml(output.html, draft.title))
  })
  zip.file('图片与处理清单.md', imageManifest(draft))
  zip.file('使用说明.txt', '这是星辰排版助手的文章包。\n1. 在工具中选择“导入文章包”可恢复编辑。\n2. outputs 为各平台正文；images 为实际取得的图片文件。\n3. 图片不一定能随正文上传，请按清单在平台后台补图。\n4. 平台规则是参考配置，发布前请保存并重新打开后台草稿核对。\n')
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  return new Blob([bytes], { type: 'application/zip' })
}

export async function buildImagePackage(draft: ArticleDraft): Promise<Blob> {
  const zip = new JSZip()
  for (const [index, asset] of usedAssets(draft).entries()) {
    if (asset.blob) zip.file(`images/${imageFilename(asset, index + 1)}`, await asset.blob.arrayBuffer())
  }
  zip.file('图片与处理清单.md', imageManifest(draft))
  return new Blob([await zip.generateAsync({ type: 'uint8array' })], { type: 'application/zip' })
}

export async function restoreArticlePackage(file: Blob): Promise<ArticleDraft> {
  if (file.size > 100 * 1024 * 1024) throw new Error('文章包过大，请控制在 100 MB 以内。')
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  if (Object.keys(zip.files).length > 350) throw new Error('文章包中的文件过多。')
  const manifest = zip.file('article.json')
  if (!manifest) throw new Error('这不是星辰排版助手的文章包，缺少 article.json。')
  const manifestText = await manifest.async('string')
  if (manifestText.length > 3 * 1024 * 1024) throw new Error('底稿内容过大。')
  const data = JSON.parse(manifestText) as ArticlePackage
  if (data.format !== 'xingchen-article' || data.schemaVersion !== 1 || !data.article || !Array.isArray(data.assets)) throw new Error('文章包格式或版本不受支持。')
  if (data.assets.length > 200 || typeof data.article.title !== 'string' || !data.article.document || data.article.document.type !== 'doc') throw new Error('文章包内容不完整。')
  const assets: ImageAsset[] = []
  let totalBytes = 0
  for (const descriptor of data.assets) {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(descriptor.id) || assets.some(asset => asset.id === descriptor.id)) throw new Error('文章包素材编号不正确。')
    const asset: ImageAsset = { id: descriptor.id, name: String(descriptor.name || '图片'), alt: String(descriptor.alt || ''), originalSrc: String(descriptor.originalSrc || ''), publishedSrc: typeof descriptor.publishedSrc === 'string' ? descriptor.publishedSrc : undefined, status: descriptor.status === 'remote' ? 'remote' : 'missing' }
    if (descriptor.path) {
      if (!/^images\/[a-zA-Z0-9_\-\u4e00-\u9fff.]+$/.test(descriptor.path)) throw new Error('文章包图片路径不正确。')
      const image = zip.file(descriptor.path)
      if (!image) asset.error = '文章包中缺少这张图片，请补充原图。'
      else {
        const bytes = await image.async('uint8array')
        totalBytes += bytes.byteLength
        if (totalBytes > 120 * 1024 * 1024) throw new Error('解压后的图片总量超过 120 MB。')
        const blob = new Blob([bytes], { type: descriptor.mime || '' })
        assertImage(blob)
        asset.blob = blob; asset.status = 'local'
      }
    }
    assets.push(asset)
  }
  let content
  try {
    const root = htmlRoot(cleanImport(documentToHtml(data.article.document)))
    root.querySelectorAll('img').forEach(image => {
      const asset = assets.find(item => item.id === image.getAttribute('data-asset-id'))
      if (asset) image.setAttribute('src', '')
      else {
        const p = document.createElement('p'); p.textContent = '[待补图：文章包缺少对应素材]'; image.replaceWith(p)
      }
    })
    content = canonicalDocument(htmlToDocument(root.innerHTML))
  } catch { throw new Error('无法恢复文章正文，文章包可能已损坏。') }
  const now = Date.now()
  const restored: ArticleDraft = {
    id: newId(), title: data.article.title, author: String(data.article.author || ''), sourceUrl: String(data.article.sourceUrl || ''),
    document: content, assets, themeId: String(data.article.themeId || 'xingchen'),
    themeOverrides: data.article.themeOverrides && typeof data.article.themeOverrides === 'object' ? data.article.themeOverrides : {},
    importNotes: Array.isArray(data.article.importNotes) ? data.article.importNotes.filter(note => typeof note === 'string').slice(0, 100) : [],
    createdAt: now, updatedAt: now,
  }
  if (data.article.sourceLayout && canUseSourceLayout(data.article as ArticleDraft)) {
    restored.sourceLayout = bindSourceLayout(restored, data.article.sourceLayout.html)
    restored.layoutMode = data.article.layoutMode === 'source' ? 'source' : 'theme'
  }
  return restored
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
