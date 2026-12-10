import juice from 'juice/client'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import css from 'highlight.js/lib/languages/css'
import json from 'highlight.js/lib/languages/json'
import xml from 'highlight.js/lib/languages/xml'
import bash from 'highlight.js/lib/languages/bash'
import type { ArticleDraft, PlatformProfile, RenderPurpose, RenderResult } from '../types'
import { documentToHtml } from './editor'
import { cleanOutput, htmlRoot, httpUrl } from './sanitize'
import { resolveTheme, themeCss } from './theme'
import { resolveImageSrc, usedAssets } from './images'
import { htmlToMarkdown } from './markdown'
import { articleChecks } from './check'
import { cleanSourceLayout, isSourceLayout, sourceProfile } from './source-layout'

Object.entries({ javascript, typescript, python, css, json, xml, bash }).forEach(([name, language]) => hljs.registerLanguage(name, language))

function applyLinks(root: HTMLElement, profile: PlatformProfile, changes: string[]) {
  const sources: { text: string; href: string }[] = []
  let count = 0
  root.querySelectorAll<HTMLAnchorElement>('a').forEach(link => {
    const href = httpUrl(link.getAttribute('href') || '')
    if (!href) { link.replaceWith(...link.childNodes); return }
    const host = new URL(href).hostname.toLowerCase()
    const preserve = profile.links === 'keep' || (profile.links === 'footnote' && profile.preservedLinkHosts?.includes(host))
    if (preserve) return
    count++
    if (profile.links === 'footnote') {
      let index = sources.findIndex(item => item.href === href)
      if (index < 0) { sources.push({ text: link.textContent || href, href }); index = sources.length - 1 }
      link.after(document.createTextNode(` [${index + 1}]`))
    }
    link.replaceWith(...link.childNodes)
  })
  if (sources.length) {
    const divider = document.createElement('hr')
    const title = document.createElement('p'); title.textContent = '参考来源'
    root.append(divider, title)
    sources.forEach((source, index) => {
      const p = document.createElement('p'); p.className = 'source-note'; p.textContent = `[${index + 1}] ${source.text}：${source.href}`; root.append(p)
    })
  }
  if (count) changes.push(`${count} 处链接已转为${profile.links === 'footnote' ? '文末来源' : '文字'}`)
}

function flattenStructures(root: HTMLElement, profile: PlatformProfile, changes: string[]) {
  if (profile.flattenTables) {
    const tables = Array.from(root.querySelectorAll('table'))
    tables.forEach(table => {
      const rows = Array.from(table.querySelectorAll('tr'))
      const header = rows[0]?.querySelector('th') ? Array.from(rows[0].cells).map(cell => cell.textContent?.trim() || '') : []
      const group = document.createElement('div')
      rows.slice(header.length ? 1 : 0).forEach((row, rowIndex) => {
        const p = document.createElement('p')
        p.textContent = `第${rowIndex + 1}项：` + Array.from(row.cells).map((cell, index) => `${header[index] || `字段${index + 1}`}：${cell.textContent?.trim() || '（空）'}`).join('；')
        group.append(p)
      })
      // Preserve a header-only table too.
      if (!group.childNodes.length) { const p = document.createElement('p'); p.textContent = table.textContent || ''; group.append(p) }
      table.replaceWith(...group.childNodes)
    })
    if (tables.length) changes.push(`${tables.length} 个表格已转为分项文字`)
  }
  if (profile.flattenCode) {
    const blocks = root.querySelectorAll('pre')
    blocks.forEach(pre => {
      const p = document.createElement('p'); p.className = 'code-fallback'
      // BR is retained even when a platform strips white-space styling.
      ;(pre.textContent || '').split('\n').forEach((line, index) => { if (index) p.append(document.createElement('br')); p.append(document.createTextNode(line)) })
      pre.replaceWith(p)
    })
    root.querySelectorAll('code').forEach(code => code.replaceWith(...code.childNodes))
    if (blocks.length) changes.push(`${blocks.length} 个代码块已转为保留换行的文字`)
  }
  root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6').forEach(heading => {
    const level = Number(heading.tagName[1])
    if (!profile.headingLevels.includes(level)) {
      const replacement = document.createElement(`h${level === 1 ? profile.headingLevels[0] : profile.headingLevels.at(-1)}`)
      replacement.append(...heading.childNodes); heading.replaceWith(replacement)
    }
  })
}

export function renderArticle(draft: ArticleDraft, profile: PlatformProfile, purpose: RenderPurpose = 'preview', paths: Record<string, string> = {}): RenderResult {
  const preserving = isSourceLayout(draft)
  if (preserving) profile = sourceProfile(profile)
  const root = htmlRoot(preserving ? cleanSourceLayout(draft.sourceLayout!.html) : documentToHtml(draft.document))
  const changes: string[] = []
  let imageOrder = 0
  root.querySelectorAll<HTMLImageElement>('img').forEach(image => {
    imageOrder++
    const asset = draft.assets.find(item => item.id === image.getAttribute('data-asset-id'))
    const src = asset ? resolveImageSrc(asset, purpose, paths[asset.id]) : ''
    const alt = asset?.alt || image.getAttribute('alt') || `图${String(imageOrder).padStart(2, '0')}`
    if (!src) {
      const p = document.createElement('p'); p.className = 'image-placeholder'; p.textContent = `[待补图 ${String(imageOrder).padStart(2, '0')}：${alt}]`; image.replaceWith(p)
    } else { image.src = src; image.alt = alt; image.removeAttribute('data-asset-id') }
  })
  applyLinks(root, profile, changes)
  flattenStructures(root, profile, changes)
  profile.transform?.(root)

  const mergedTables = root.querySelectorAll('table [colspan]:not([colspan="1"]),table [rowspan]:not([rowspan="1"])').length
  if (profile.output === 'markdown' && mergedTables) changes.push('合并单元格表格在 Markdown 中转为逐行文字')
  // Capture Markdown before syntax-highlighting and inline CSS are added.
  const markdown = htmlToMarkdown(root.innerHTML)
  root.querySelectorAll<HTMLElement>('pre code').forEach(code => {
    const language = /language-([\w+-]+)/.exec(code.className)?.[1] || ''
    if (language) { code.setAttribute('lang', language); code.setAttribute('data-language', language) }
    const text = code.textContent || ''
    if (language && hljs.getLanguage(language)) code.innerHTML = hljs.highlight(text, { language }).value
    else code.textContent = text
  })
  const theme = resolveTheme(draft)
  const wrapper = `<section class="article">${root.innerHTML}</section>`
  const inlined = preserving ? root.innerHTML : juice.inlineContent(wrapper, themeCss(theme, profile.richTheme), { removeStyleTags: true, preserveMediaQueries: false, preserveFontFaces: false, applyWidthAttributes: false, applyTableAttributes: false })
  const html = cleanOutput(inlined, preserving ? sourceProfile(profile) : profile)
  const checks = articleChecks(draft, profile)
  if (preserving) checks.unshift({ id: 'source-layout', level: 'info', text: '本次沿用来源排版；目标平台仍可能简化样式，必须打开草稿核对。SVG、外部样式与背景图片不保证保留。' })
  changes.forEach((text, index) => checks.unshift({ id: `change-${index}`, level: 'info', text }))
  return { html, markdown, plainText: htmlToPlainText(html), checks, imageCount: usedAssets(draft).length, changes }
}

export function htmlToPlainText(html: string): string {
  const root = htmlRoot(html)
  root.querySelectorAll('br').forEach(br => br.replaceWith('\n'))
  root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,blockquote,li,tr,pre').forEach(element => element.append('\n'))
  return (root.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
}

export function standaloneHtml(html: string, title: string): string {
  const escaped = title.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!))
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escaped}</title></head><body>${html}</body></html>`
}

export function previewPage(html: string): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob: http: https:; style-src 'unsafe-inline'"><style>body{margin:0;padding:28px 24px 44px;color:#363d42;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;font-size:16px;line-height:1.85;overflow-wrap:anywhere}body>:first-child{margin-top:0}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}p{min-height:1px}</style></head><body>${html}</body></html>`
}
