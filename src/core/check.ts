import type { ArticleDraft, CheckItem, PlatformProfile } from '../types'
import { usedAssets } from './images'
import { httpUrl } from './sanitize'

export function characterCount(text: string): number {
  return Array.from(new Intl.Segmenter('zh-CN', { granularity: 'grapheme' }).segment(text.trim())).length
}

export function articleChecks(draft: ArticleDraft, profile: PlatformProfile): CheckItem[] {
  const checks: CheckItem[] = []
  const length = characterCount(draft.title)
  if (!length) checks.push({ id: 'title-empty', level: 'warning', text: '还没有填写文章标题。' })
  if (profile.titleMax && length > profile.titleMax) checks.push({ id: 'title-long', level: 'warning', text: `标题为 ${length} 字，超过当前参考上限 ${profile.titleMax} 字；标题没有被截断。` })
  if (profile.titleMin && length && length < profile.titleMin) checks.push({ id: 'title-short', level: 'warning', text: `标题为 ${length} 字，少于当前参考下限 ${profile.titleMin} 字。` })
  const assets = usedAssets(draft)
  const missing = assets.filter(asset => !asset.blob && !httpUrl(asset.publishedSrc) && !httpUrl(asset.originalSrc)).length
  const remote = assets.filter(asset => !asset.blob && (httpUrl(asset.publishedSrc) || httpUrl(asset.originalSrc))).length
  if (missing) checks.push({ id: 'missing-images', level: 'warning', text: `${missing} 张图片需要选择原图补充，复制时会保留补图位置。` })
  if (remote) checks.push({ id: 'remote-images', level: 'warning', text: `${remote} 张图片只有外链，尚未保存文件；可以尝试获取或选择原图。` })
  if (assets.some(asset => !asset.alt.trim())) checks.push({ id: 'image-alt', level: 'info', text: '部分图片没有说明，可在图片面板补充。' })
  if (assets.some(asset => /二维码|qrcode|qr[_\- ]?code/i.test(`${asset.name} ${asset.alt}`))) checks.push({ id: 'qr-hint', level: 'info', text: '有图片名称或说明包含二维码字样，请人工核对目标平台的使用要求。' })
  if (assets.length) checks.push({ id: 'upload', level: 'info', text: '平台接收图片后，请保存并重新打开草稿核对。' })
  draft.importNotes.forEach((note, index) => checks.push({ id: `import-${index}`, level: 'warning', text: note }))
  checks.push({ id: 'verification', level: 'info', text: '平台规则采用需求中的参考配置，实际后台粘贴效果待验证。' })
  return checks
}
