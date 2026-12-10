import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { importContent, splitArticleTitle } from '../src/core/import'
import { bindSourceLayout, canUseSourceLayout, cleanSourceLayout, inspectSourceLayout } from '../src/core/source-layout'
import { emptyDraft } from '../src/core/sample'
import { htmlToDocument } from '../src/core/editor'
import { renderArticle } from '../src/core/render'
import { wechat } from '../src/profiles/wechat'
import { prepareSyncPost } from '../src/sync/prepare'
import { draftSnapshot, saveDraft, loadDraft } from '../src/core/storage'
import { buildArticlePackage, restoreArticlePackage } from '../src/core/export'
import { htmlRoot } from '../src/core/sanitize'

const sample = '<section style="padding:24px;background-color:#fff4ee;border-left:4px solid #b63e67;border-radius:12px"><h2 style="color:#b63e67;font-size:23px">排版标题</h2><p style="font-size:20px;color:#b63e67;line-height:1.8;text-align:center">已经排好的正文<strong>重点</strong></p><a href="https://example.com/source">原始链接</a></section>'
async function preserved(html = sample) {
  const input = await importContent(html, 'html')
  const draft = emptyDraft(); draft.title = '已排版文章'; draft.document = input.document; draft.assets = input.assets
  draft.sourceLayout = bindSourceLayout(draft, input.sourceHtml); draft.layoutMode = 'source'
  return draft
}

describe('保留已排版正文再分发', () => {
  it('公众号保留来源颜色、字号、间距和边框，不重新加入主题与链接来源', async () => {
    const draft = await preserved()
    expect(canUseSourceLayout(draft)).toBe(true)
    const output = renderArticle(draft, wechat, 'copy')
    const root = htmlRoot(output.html)
    expect(root.querySelector('section')?.style.padding).toBe('24px')
    expect(root.querySelector('section')?.style.borderLeftWidth).toBe('4px')
    expect(root.querySelector('p')?.style.fontSize).toBe('20px')
    expect(root.querySelector('p')?.style.color).toBe('rgb(182, 62, 103)')
    expect(root.querySelector('p')?.style.textAlign).toBe('center')
    expect(output.html).toContain('href="https://example.com/source"')
    expect(output.plainText).not.toContain('参考来源')
  })
  it('普通导入继续使用统一主题，保留来源必须明确选择', async () => {
    const draft = await preserved(); draft.layoutMode = 'theme'
    const root = htmlRoot(renderArticle(draft, wechat).html)
    expect(root.querySelector('p')?.style.fontSize).not.toBe('20px')
    expect(root.querySelector('p')?.style.color).not.toBe('rgb(182, 62, 103)')
  })
  it('来源布局仍受清洗，脚本、事件、外部 CSS 资源和固定定位不进入输出', () => {
    const html = cleanSourceLayout('<section onclick="alert(1)" style="color:red;position:fixed;z-index:999;background-image:url(https://evil.example/bg);padding:12px"><script>bad()</script><iframe src="https://evil.example"></iframe><svg><text>不保留的装饰</text></svg><p>正文</p></section>')
    expect(html).not.toMatch(/onclick|<script|<iframe|<svg|bad\(|evil.example|position:|z-index:/)
    expect(htmlRoot(html).querySelector('section')?.style.padding).toBe('12px')
    expect(html).toContain('正文')
  })
  it('有来源地址时，预览和正式导入一致解析相对链接及懒加载图片', async () => {
    const input = '<section><a href="../reference">参考资料</a><img src="placeholder.png" data-src="images/photo.png" alt="正文图"></section>'
    const base = 'https://source.example/articles/post.html'
    const preview = htmlRoot(cleanSourceLayout(input, base))
    expect(preview.querySelector('a')?.getAttribute('href')).toBe('https://source.example/reference')
    expect(preview.querySelector('img')?.getAttribute('src')).toBe('https://source.example/articles/images/photo.png')
    const imported = await importContent(input, 'html', base)
    expect(imported.assets[0]?.originalSrc).toBe(preview.querySelector('img')?.getAttribute('src'))
    expect(htmlRoot(imported.sourceHtml).querySelector('a')?.getAttribute('href')).toBe(preview.querySelector('a')?.getAttribute('href'))
    expect(cleanSourceLayout('<a href="javascript:alert(1)">正文</a>', base)).not.toContain('href=')
    expect(cleanSourceLayout('<a href="../reference">正文</a>', 'file:///C:/private/post.html')).not.toContain('href=')
  })
  it('导入前检查说明实际丢失的装饰与缺少来源地址，不把图片位置算成已取得原图', () => {
    const input = '<style>.source{color:red}</style><section style="background-image:url(https://source.example/bg.png)"><svg><text>装饰字</text></svg><p>正文内容</p><a href="../reference">参考</a><img data-src="images/photo.png"></section>'
    const result = inspectSourceLayout(input)
    expect(result.characters).toBe(6)
    expect(result.images).toBe(1)
    expect(result.warnings).toHaveLength(4)
    expect(result.warnings.join('\n')).toMatch(/1 处 SVG/)
    expect(result.warnings.join('\n')).toMatch(/1 处背景图片/)
    expect(result.warnings.join('\n')).toMatch(/1 处样式表/)
    expect(result.warnings.join('\n')).toMatch(/2 处相对链接或图片/)
    expect(inspectSourceLayout(input, 'https://source.example/articles/post.html').warnings).toHaveLength(3)
    expect(inspectSourceLayout(input, 'javascript:alert(1)').warnings).toHaveLength(4)
  })
  it('常见行内排版和绝对图片地址不被误报为装饰丢失', () => {
    const result = inspectSourceLayout(sample + '<img src="https://source.example/photo.png">')
    expect(result.warnings).toEqual([])
    expect(result.images).toBe(1)
    expect(result.characters).toBeGreaterThan(0)
  })
  it('同步正文使用原样式，并携带实际图片文件而不是临时链接', async () => {
    const draft = await preserved(sample + '<img src="data:image/png;base64,aW1hZ2UtYnl0ZXM=" alt="样本图">')
    const post = (await prepareSyncPost(draftSnapshot(draft))).post
    expect(htmlRoot(post.content).querySelector('p')?.style.fontSize).toBe('20px')
    expect(post.content).toContain('data:image/png;base64,aW1hZ2UtYnl0ZXM=')
    expect(post.content).not.toMatch(/blob:|data-asset-id=/)
    expect(post.draftOnly).toBe(true)
  })
  it('正文改动后不把旧排版中的旧文字发出去', async () => {
    const draft = await preserved()
    draft.document = htmlToDocument('<p>更新后的正文</p>')
    expect(canUseSourceLayout(draft)).toBe(false)
    const result = renderArticle(draft, wechat)
    expect(result.plainText).toContain('更新后的正文')
    expect(result.plainText).not.toContain('已经排好的正文')
  })
  it('本机草稿和文章包恢复后仍保留来源样式', async () => {
    const draft = await preserved()
    await saveDraft(draft)
    const loaded = (await loadDraft(draft.id))!
    expect(canUseSourceLayout(loaded)).toBe(true)
    const packageBlob = await buildArticlePackage(loaded)
    const zip = await JSZip.loadAsync(await packageBlob.arrayBuffer())
    expect(await zip.file('outputs/wechat.html')!.async('string')).toContain('font-size: 20px')
    const restored = await restoreArticlePackage(packageBlob)
    expect(restored.layoutMode).toBe('source')
    expect(canUseSourceLayout(restored)).toBe(true)
    expect(htmlRoot(renderArticle(restored, wechat).html).querySelector('p')?.style.fontSize).toBe('20px')
  })
  it('全文一级标题提取后，来源正文不会再重复这行标题', async () => {
    const input = await importContent('<section style="padding:20px"><h1>文章标题</h1><p style="color:red">正文</p></section>', 'html')
    const separated = splitArticleTitle(input.document)
    const draft = emptyDraft(); draft.title = separated.title; draft.document = separated.document
    draft.sourceLayout = bindSourceLayout(draft, input.sourceHtml, separated.title); draft.layoutMode = 'source'
    expect(canUseSourceLayout(draft)).toBe(true)
    expect(renderArticle(draft, wechat).plainText).toBe('正文')
  })
})
