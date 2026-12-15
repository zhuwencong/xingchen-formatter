import { describe, expect, it } from 'vitest'
import { importContent, splitArticleTitle } from '../src/core/import'
import { emptyDraft } from '../src/core/sample'
import { profiles } from '../src/profiles'
import { renderArticle } from '../src/core/render'
import { canonicalDocument, documentToHtml, htmlToDocument } from '../src/core/editor'
import { characterCount } from '../src/core/check'
import { assetFromFile } from '../src/core/images'
import { httpUrl } from '../src/core/sanitize'
import type { ArticleDraft } from '../src/types'

async function article(html: string): Promise<ArticleDraft> {
  const imported = await importContent(html, 'html', 'https://example.com/articles/first')
  return { ...emptyDraft(), title: '这是一篇平台排版测试文章', document: imported.document, assets: imported.assets, importNotes: imported.notes }
}
const profile = (id: string) => profiles.find(item => item.id === id)!

describe('输入清理和来源结构', () => {
  it('Markdown 全文导入提升首个一级标题，正文不重复标题', async () => {
    const imported = await importContent('# 新文章标题\n\n**重点**\n\n```python\nprint(1)\n```\n\n| 项目 | 数量 |\n| --- | --- |\n| 样本 | 3 |', 'markdown')
    const result = splitArticleTitle(imported.document)
    expect(result.title).toBe('新文章标题')
    const html = documentToHtml(result.document)
    expect(html).not.toContain('<h1')
    expect(html).toContain('<strong>重点</strong>')
    expect(html).toContain('print(1)')
    expect(html).toContain('<table')
  })
  it('从完整 HTML 页面读取文章标题和正文，去掉预览工具栏', async () => {
    const input = '<!doctype html><html><head><title>公司介绍</title></head><body><nav><button>复制图文排版</button><p>查看预览说明</p></nav><article><p>文章正文</p><img src="https://example.com/cover.png"></article></body></html>'
    const { title, document, sourceHtml, assets } = await importContent(input, 'html')
    expect(title).toBe('公司介绍')
    expect(documentToHtml(document)).toContain('文章正文')
    expect(documentToHtml(document)).not.toMatch(/复制图文排版|查看预览说明/)
    expect(sourceHtml).not.toMatch(/复制图文排版|查看预览说明/)
    expect(assets.map(asset => asset.originalSrc)).toEqual(['https://example.com/cover.png'])
  })
  it('完整 HTML 页面有独立的正文段落时一并导入', async () => {
    const input = '<!doctype html><html><body><p>独立导语</p><article><p>文章正文</p></article><p>附记</p></body></html>'
    const { document } = await importContent(input, 'html')
    const html = documentToHtml(document)
    expect(html).toContain('独立导语')
    expect(html).toContain('文章正文')
    expect(html).toContain('附记')
  })
  it('去掉脚本、事件属性、原样式，保留文字与加粗', async () => {
    const draft = await article('<script>alert(1)</script><p style="position:fixed;color:red" onclick="alert(1)">正文<strong>重点</strong><img src="javascript:alert(1)" onerror="alert(1)"></p><iframe src="https://example.com"></iframe>')
    const html = documentToHtml(draft.document)
    expect(html).toContain('正文')
    expect(html).toContain('<strong>重点</strong>')
    expect(html).not.toMatch(/<script|<iframe|onclick|onerror|position:|javascript:/)
    expect(draft.importNotes.join('')).toContain('嵌入内容')
  })
  it('按来源解析相对图片与链接', async () => {
    const draft = await article('<p><a href="../reference">链接</a></p><img src="../images/a.png" alt="示例">')
    expect(draft.assets[0]?.originalSrc).toBe('https://example.com/images/a.png')
    expect(documentToHtml(draft.document)).toContain('https://example.com/reference')
  })
  it('没有来源时保留缺图记录，不伪造地址', async () => {
    const result = await importContent('<p>之前</p><img src="pictures/a.png"><p>之后</p>', 'html')
    expect(result.assets[0]?.status).toBe('missing')
    expect(documentToHtml(result.document)).toContain('之前')
    expect(documentToHtml(result.document)).toContain('之后')
  })
  it('识别 Word 的列表段落，保留顺序和加粗', async () => {
    const draft = await article('<p style="mso-list:l0 level1 lfo1">1. 第一项<strong>重点</strong></p><p style="mso-list:l0 level1 lfo1">2. 第二项</p>')
    const html = documentToHtml(draft.document)
    expect(html).toContain('<ol')
    expect(html.match(/<li>/g)).toHaveLength(2)
    expect(html).toContain('<strong>重点</strong>')
    expect(html).not.toContain('1. 第一项')
  })
  it('空图片地址不被解析成文章地址', () => { expect(httpUrl('', 'https://example.com/article')).toBeNull() })
  it('拒绝凭据链接及非网页协议', () => {
    expect(httpUrl('https://name:password@example.com/a')).toBeNull()
    expect(httpUrl('javascript:alert(1)')).toBeNull()
    expect(httpUrl('file:///C:/photo.png')).toBeNull()
  })
})

describe('平台排版输出', () => {
  it('公众号输出内联样式和代码高亮，不遗留类名、样式表及 CSS 变量', async () => {
    const draft = await article('<h2>标题</h2><p><strong>重点</strong></p><pre><code class="language-javascript">const value = 42;</code></pre><table><tr><th>字段</th></tr><tr><td>内容</td></tr></table>')
    const result = renderArticle(draft, profile('wechat'), 'copy')
    expect(result.html).not.toMatch(/<style\b|\sclass=|var\s*\(/i)
    expect(result.html).toContain('border-collapse: collapse')
    expect(result.html).toContain('padding: 10px 12px')
    expect(result.html).toMatch(/<span style="color:/)
    expect(result.html).toContain('42')
  })
  it('公众号只保留精确匹配的站内链接，并合并重复脚注', async () => {
    const draft = await article('<p><a href="https://mp.weixin.qq.com/s/a">站内</a>、<a href="https://mp.weixin.qq.com.evil.example/a">假站内</a>、<a href="https://example.org/a">参考</a> 与 <a href="https://example.org/a">重复参考</a></p>')
    const html = renderArticle(draft, profile('wechat')).html
    expect(html).toContain('href="https://mp.weixin.qq.com/s/a"')
    expect(html).not.toContain('href="https://mp.weixin.qq.com.evil.example')
    expect(html).toContain('参考来源')
    expect(html.match(/\[2\]/g)).toHaveLength(3)
  })
  it('知乎保留表格各行单元格，去掉自定义字体字号颜色', async () => {
    const draft = await article('<h1>标题</h1><table><tr><th>字段</th><th>数值</th></tr><tr><td>甲</td><td>10</td></tr></table><p><a href="https://example.org/a">资料</a></p>')
    const html = renderArticle(draft, profile('zhihu')).html
    expect(html).toContain('<h2')
    expect(html).toContain('<th')
    expect(html).toContain('<td')
    expect(html).toContain('href=')
    expect(html).not.toMatch(/(?:^|[;" ])(?:font-size|font-family|color):/)
  })
  it.each(['toutiao', 'baijiahao', 'qie'])('%s 去链接但保留文字，将表格与代码完整降级', async id => {
    const draft = await article('<p><a href="https://example.org/a">阅读资料</a></p><table><tr><th>名称</th><th>价格</th></tr><tr><td>A型</td><td>100</td></tr></table><pre><code>a &lt; b\nnext()</code></pre><ul><li><p>列表项</p></li></ul>')
    const result = renderArticle(draft, profile(id), 'copy')
    expect(result.html).not.toMatch(/<a\b|href=|<table\b|<pre\b|<code\b/)
    expect(result.html).toContain('阅读资料')
    expect(result.plainText).toContain('名称：A型；价格：100')
    expect(result.plainText).toContain('a < b\nnext()')
    expect(result.html).toContain('<li')
    expect(result.changes).toHaveLength(3)
  })
  it('切换平台不会改写底稿', async () => {
    const draft = await article('<table><tr><td>不能丢失</td></tr></table>')
    const before = JSON.stringify(draft)
    profiles.forEach(item => renderArticle(draft, item))
    expect(JSON.stringify(draft)).toBe(before)
  })
  it.each(['juejin', 'csdn'])('%s 生成语言围栏、图片和 GFM 表格', async id => {
    const draft = await article('<pre><code class="language-python">print("hello")</code></pre><table><tr><th>项目</th><th>值</th></tr><tr><td>数量</td><td>3</td></tr></table><img src="https://example.com/a.png" alt="图示">')
    const result = renderArticle(draft, profile(id), 'copy')
    expect(result.markdown).toContain('```python\nprint("hello")\n```')
    expect(result.markdown).toMatch(/\| 项目 \| 值 \|/)
    expect(result.markdown).toContain('![图示](<https://example.com/a.png>)')
  })
  it('代码中包含反引号时使用更长的围栏', async () => {
    const draft = await article('<pre><code>const x = "```";</code></pre>')
    expect(renderArticle(draft, profile('juejin')).markdown).toContain('````\nconst x = "```";\n````')
  })
  it('复杂表格转 Markdown 时保留内容并给出提示', async () => {
    const draft = await article('<table><tr><th colspan="2">总览</th></tr><tr><td>甲</td><td>乙</td></tr></table>')
    const result = renderArticle(draft, profile('juejin'))
    expect(result.markdown).toContain('总览')
    expect(result.markdown).toContain('甲 ｜ 乙')
    expect(result.changes.join('')).toContain('合并单元格')
  })
})

describe('标题和本地图片', () => {
  it('标题过长只提示，不截断', () => {
    const draft = emptyDraft(); draft.title = '星'.repeat(35)
    const result = renderArticle(draft, profile('toutiao'))
    expect(result.checks.some(item => item.id === 'title-long')).toBe(true)
    expect(draft.title).toHaveLength(35)
  })
  it('标题过短按平台提示', () => {
    const draft = emptyDraft(); draft.title = '短题'
    expect(renderArticle(draft, profile('baijiahao')).checks.some(item => item.id === 'title-short')).toBe(true)
  })
  it('按可见字符计算 emoji', () => { expect(characterCount('星👨‍👩‍👧‍👦辰')).toBe(3) })
  it('本地文件复制为有编号的补图位置，不泄漏 blob URL', () => {
    const draft = emptyDraft()
    const asset = assetFromFile(new Blob(['png'], { type: 'image/png' }))
    draft.assets = [asset]
    draft.document = htmlToDocument(`<p>开头</p><img src="blob:https://local.test/sensitive" data-asset-id="${asset.id}"><p>结尾</p>`)
    const result = renderArticle(draft, profile('wechat'), 'copy')
    expect(result.html).not.toContain('blob:')
    expect(result.plainText).toContain('[待补图 01：图01]')
    expect(result.plainText).toContain('结尾')
    expect(documentToHtml(canonicalDocument(draft.document))).not.toContain('blob:')
  })
})
