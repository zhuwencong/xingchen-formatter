import type { ArticleDraft } from '../types'
import { newId, assetFromFile } from './images'
import { htmlToDocument } from './editor'

export function emptyDraft(): ArticleDraft {
  const now = Date.now()
  return { id: newId(), title: '', author: '', sourceUrl: '', document: { type: 'doc', content: [{ type: 'paragraph' }] }, assets: [], themeId: 'xingchen', themeOverrides: {}, importNotes: [], createdAt: now, updatedAt: now }
}

async function diagram(index: number): Promise<Blob> {
  const canvas = document.createElement('canvas'); canvas.width = 1000; canvas.height = 460
  const ctx = canvas.getContext('2d')!
  const palettes = [['#e7efe9', '#285c50'], ['#f1eae0', '#93663b'], ['#e8edf4', '#3e6383']]
  const [background, ink] = palettes[index]!
  ctx.fillStyle = background!; ctx.fillRect(0, 0, 1000, 460)
  ctx.fillStyle = ink!; ctx.font = '18px "Microsoft YaHei",sans-serif'; ctx.fillText('星辰排版助手  /  排版示例', 56, 60)
  ctx.font = 'bold 38px "Microsoft YaHei",sans-serif'
  ctx.fillText(['把内容，整理成清晰的表达。', '从一份底稿，到多个平台。', '每一张图片，都有明确去向。'][index]!, 56, 132)
  const labels = [['内容', '结构', '排版'], ['导入', '整理', '输出'], ['获取原图', '保存素材', '后台核对']][index]!
  labels.forEach((label, order) => {
    const x = 56 + order * 300
    ctx.fillStyle = '#ffffffbb'; ctx.beginPath(); ctx.roundRect(x, 200, 270, 160, 12); ctx.fill()
    ctx.fillStyle = ink!; ctx.globalAlpha = .4; ctx.font = '18px sans-serif'; ctx.fillText(`0${order + 1}`, x + 24, 240); ctx.globalAlpha = 1
    ctx.font = 'bold 26px "Microsoft YaHei",sans-serif'; ctx.fillText(label, x + 24, 300)
    if (order < 2) { ctx.font = '24px sans-serif'; ctx.fillText('→', x + 276, 287) }
  })
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('示例图片生成失败')), 'image/png'))
}

export async function createSample(): Promise<ArticleDraft> {
  const draft = emptyDraft()
  draft.title = '把一篇好文章，整理成适合每个平台的样子'
  draft.author = '星辰编辑部'
  draft.assets = await Promise.all([0, 1, 2].map(async index => ({ ...assetFromFile(await diagram(index), `排版示例${index + 1}.png`), alt: ['内容整理示意', '多平台输出示意', '图片核对流程示意'][index]! })))
  const image = (index: number) => `<img src="" data-asset-id="${draft.assets[index]!.id}" alt="${draft.assets[index]!.alt}">`
  draft.document = htmlToDocument(`
    <p>好内容值得被认真呈现。从一段文字、一张图片开始，把表达整理得更清楚，让读者自然地读下去。</p>
    <p>这是一篇<strong>排版验收示例</strong>，包含图片、列表、引用、表格和代码。你可以直接编辑，也可以新建文章，把自己的稿件粘贴进来。</p>
    <h2>01　先把内容的骨架搭好</h2>
    <p>标题说明这一节讲什么，段落承接一个完整的意思。把重点留给内容，让间距、字号和颜色安静地发挥作用。</p>
    ${image(0)}
    <blockquote><p>一次整理底稿，再按平台生成合适的正文。</p></blockquote>
    <h2>02　让不同平台各得其所</h2>
    <p>同样的文字，在不同的编辑器里会有不同表现。切换右侧平台，观察链接、代码和表格的变化。</p>
    <ul><li><p><strong>公众号：</strong>突出主题与阅读节奏。</p></li><li><p><strong>资讯平台：</strong>保持基础结构，复杂格式转成文字。</p></li><li><p><strong>技术社区：</strong>保留 Markdown、代码围栏与表格。</p></li></ul>
    ${image(1)}
    <table><tbody><tr><th><p>内容</p></th><th><p>处理方式</p></th></tr><tr><td><p>正文段落</p></td><td><p>统一整理，分别输出</p></td></tr><tr><td><p>图片素材</p></td><td><p>保存原图，后台核对</p></td></tr></tbody></table>
    <h3>一个简短的代码示例</h3>
    <pre><code class="language-javascript">const article = { title: '一份底稿', platforms: 7 };\nconsole.log(article.title);</code></pre>
    <p>参考阅读：<a href="https://developer.mozilla.org/zh-CN/docs/Web/API/Clipboard_API">浏览器剪贴板说明</a>；<a href="https://www.markdownguide.org/basic-syntax/">Markdown 基础语法</a>。</p>
    <h2>03　把最后一步交给核对</h2>
    ${image(2)}
    <p>复制正文后，按图片编号补传素材。保存平台草稿并重新打开，确认文字与图片仍然完整，再进行发布。</p>
    <hr><p><em>本文为功能示例，可用来检查排版与导出结果。</em></p>
  `)
  return draft
}
