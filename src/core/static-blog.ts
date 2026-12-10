import JSZip from 'jszip'
import type { ArticleDraft } from '../types'
import { usedAssets, imageFilename } from './images'
import { profiles } from '../profiles'
import { renderArticle } from './render'

export async function buildStaticBlogPackage(draft: ArticleDraft, kind: 'hexo' | 'hugo'): Promise<Blob> {
  if (!draft.title.trim()) throw new Error('请先填写文章标题。')
  const zip = new JSZip()
  const slug = `xingchen-${draft.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8) || 'article'}`
  const paths: Record<string, string> = {}
  const assets = usedAssets(draft)
  for (const [index, asset] of assets.entries()) {
    if (!asset.blob && !/^https?:\/\//i.test(asset.publishedSrc || asset.originalSrc)) throw new Error('有图片缺少原图，请先在图片面板补充。')
    if (!asset.blob) continue
    const file = imageFilename(asset, index + 1)
    paths[asset.id] = `images/${file}`
    zip.file(kind === 'hexo' ? `source/images/${slug}/${file}` : `content/posts/${slug}/${file}`, await asset.blob.arrayBuffer())
  }
  let markdown = renderArticle(draft, profiles.find(profile => profile.id === kind)!, 'archive', paths).markdown
  for (const relative of Object.values(paths)) {
    const file = relative.slice('images/'.length)
    markdown = markdown.replaceAll(`../${relative}`, kind === 'hexo' ? `/images/${slug}/${file}` : file)
  }
  const frontMatter = `---\ntitle: ${JSON.stringify(draft.title.trim())}\ndate: ${new Date(draft.createdAt).toISOString()}\ndraft: true\n---\n\n`
  zip.file(kind === 'hexo' ? `source/_drafts/${slug}.md` : `content/posts/${slug}/index.md`, frontMatter + markdown)
  zip.file('使用说明.txt', `${kind === 'hexo' ? 'Hexo' : 'Hugo'} 草稿包\n\n把本包目录合并到你自己的博客项目后，按该博客的正常流程预览。\n文章保留为草稿，未部署、未公开发布；图片已按文章位置整理。\n只有外链的图片仍引用原链接，正式发布前请核对。\n重要底稿请另外在星辰工具中导出文章包备份。\n`)
  return new Blob([await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })], { type: 'application/zip' })
}
