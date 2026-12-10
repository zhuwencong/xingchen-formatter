import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { emptyDraft } from '../src/core/sample'
import { assetFromFile } from '../src/core/images'
import { htmlToDocument, documentToHtml } from '../src/core/editor'
import { buildArticlePackage, restoreArticlePackage } from '../src/core/export'
import { saveDraft, loadDraft } from '../src/core/storage'

function sample() {
  const draft = emptyDraft()
  const asset = { ...assetFromFile(new Blob(['test-image-bytes'], { type: 'image/png' }), '图片.png'), alt: '产品图示' }
  draft.title = '导出恢复测试'; draft.themeId = 'business'; draft.themeOverrides = { fontSize: 18 }
  draft.assets = [asset, { id: 'missing-picture', name: '缺失图', alt: '待补充图', status: 'missing' as const, originalSrc: 'file:///C:/missing.png' }]
  draft.document = htmlToDocument(`<p>正文不会丢失</p><img src="blob:https://local.test/temp" data-asset-id="${asset.id}" alt="产品图示"><img src="" data-asset-id="missing-picture"><p><strong>重点</strong></p>`)
  return draft
}

describe('文章包与草稿存储', () => {
  it('文章包可恢复文字、主题、图片字节和缺图状态', async () => {
    const draft = sample()
    const blob = await buildArticlePackage(draft)
    const restored = await restoreArticlePackage(blob)
    expect(restored.id).not.toBe(draft.id)
    expect(restored.title).toBe(draft.title)
    expect(restored.themeId).toBe('business')
    expect(restored.themeOverrides.fontSize).toBe(18)
    expect(documentToHtml(restored.document)).toContain('正文不会丢失')
    expect(documentToHtml(restored.document)).toContain('<strong>重点</strong>')
    expect(await restored.assets[0]?.blob?.text()).toBe('test-image-bytes')
    expect(restored.assets[1]?.status).toBe('missing')
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const output = await zip.file('outputs/wechat.html')!.async('string')
    expect(output).toContain('../images/')
    expect(output).not.toMatch(/blob:|<style\b|\sclass=|var\(/)
    const markdown = await zip.file('outputs/juejin.md')!.async('string')
    expect(markdown).toContain('../images/')
    expect(await zip.file('图片与处理清单.md')!.async('string')).toContain('缺失，需要选择原图')
  })
  it('本机保存真实图片文件，恢复时不依赖旧临时地址', async () => {
    const draft = sample()
    await saveDraft(draft)
    const loaded = await loadDraft(draft.id)
    expect(loaded?.title).toBe(draft.title)
    expect(await loaded?.assets[0]?.blob?.text()).toBe('test-image-bytes')
    expect(JSON.stringify(loaded?.document)).not.toContain('blob:')
  })
  it('损坏或非本工具的 ZIP 会给出错误', async () => {
    const zip = new JSZip(); zip.file('other.txt', 'hello')
    const blob = new Blob([await zip.generateAsync({ type: 'uint8array' })])
    await expect(restoreArticlePackage(blob)).rejects.toThrow('缺少 article.json')
  })
  it('包内缺少图片文件时保留补图状态', async () => {
    const original = sample()
    const zip = await JSZip.loadAsync(await (await buildArticlePackage(original)).arrayBuffer())
    Object.keys(zip.files).filter(name => name.startsWith('images/') && !zip.files[name]!.dir).forEach(name => zip.remove(name))
    const restored = await restoreArticlePackage(new Blob([await zip.generateAsync({ type: 'uint8array' })]))
    expect(restored.assets[0]?.blob).toBeUndefined()
    expect(restored.assets[0]?.status).toBe('missing')
    expect(restored.assets[0]?.error).toContain('缺少')
  })
})
