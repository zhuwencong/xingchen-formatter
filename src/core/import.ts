import { marked } from 'marked'
import type { ImageAsset } from '../types'
import { cleanImport, htmlRoot, httpUrl } from './sanitize'
import { assetFromFile, dataImage, newId } from './images'
import { canonicalDocument, htmlToDocument } from './editor'
import type { JSONContent } from '@tiptap/vue-3'
import { cleanSourceLayout } from './source-layout'

/** An explicit full-article import can promote its first H1 to the title field. */
export function splitArticleTitle(content: JSONContent): { title: string; document: JSONContent } {
  const copy = canonicalDocument(content)
  const first = copy.content?.[0]
  if (first?.type !== 'heading' || first.attrs?.level !== 1) return { title: '', document: copy }
  const textOf = (node: JSONContent): string => node.text || node.content?.map(textOf).join('') || ''
  const title = textOf(first).trim()
  if (title) copy.content!.shift()
  if (!copy.content?.length) copy.content = [{ type: 'paragraph' }]
  return { title, document: copy }
}

function removePrefix(element: Element, count: number): void {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  let remaining = count
  while (remaining > 0) {
    const node = walker.nextNode()
    if (!node) break
    const text = node.textContent ?? ''
    const take = Math.min(text.length, remaining)
    node.textContent = text.slice(take)
    remaining -= take
  }
}

/** Word often serializes lists as styled paragraphs rather than list elements. */
function normalizeWordLists(root: HTMLElement, notes: string[]): void {
  let previousList: HTMLOListElement | HTMLUListElement | null = null
  let previousParent: Node | null = null
  let lastLevel = 1
  root.querySelectorAll<HTMLElement>('p').forEach(paragraph => {
    if (!/mso-list\s*:/i.test(paragraph.getAttribute('style') ?? '')) { previousList = null; return }
    const text = (paragraph.textContent ?? '').replace(/\u00a0/g, ' ')
    const marker = /^\s*(?:(\d+)[.)、]|[•·●○▪\-o])\s*/.exec(text)
    if (!marker) { notes.push('部分 Word 列表未能识别层级，请核对列表顺序。'); previousList = null; return }
    const level = Number(/level(\d+)/i.exec(paragraph.getAttribute('style') ?? '')?.[1] ?? 1)
    const tag = marker[1] ? 'ol' : 'ul'
    let list = previousList
    const contiguous = list?.nextSibling === paragraph && previousParent === paragraph.parentNode && level === lastLevel && list.tagName.toLowerCase() === tag
    if (!contiguous) {
      list = document.createElement(tag)
      if (marker[1] && Number(marker[1]) !== 1) list.setAttribute('start', marker[1])
      paragraph.before(list)
      if (level > 1) notes.push('Word 的多层列表已保留文字顺序，请核对缩进层级。')
    }
    removePrefix(paragraph, marker[0].length)
    const li = document.createElement('li')
    li.append(...paragraph.childNodes)
    list!.append(li)
    previousParent = paragraph.parentNode
    paragraph.remove()
    previousList = list
    lastLevel = level
  })
}

export async function importContent(input: string, mode: 'html' | 'markdown', sourceUrl = '', files: File[] = []) {
  const html = mode === 'markdown' ? await marked.parse(input, { gfm: true, breaks: false }) : input
  const notes: string[] = []
  const raw = htmlRoot(html)
  const standaloneArticle = mode === 'html' && /^\s*<!doctype\s+html[\s>]/i.test(html)
    ? raw.querySelector(':scope > article:only-of-type')
    : null
  let title = ''
  // Read the article separately when the rest of the page is metadata and navigation.
  if (standaloneArticle && Array.from(raw.childNodes).every(node => {
    if (node === standaloneArticle || node.nodeType === Node.COMMENT_NODE) return true
    if (node.nodeType === Node.TEXT_NODE) return !node.textContent?.trim()
    return node instanceof Element && node.matches('base,link,meta,nav,script,style,title')
  })) {
    title = raw.querySelector(':scope > title')?.textContent?.trim() ?? ''
    raw.replaceChildren(standaloneArticle)
  }
  const unsupported = raw.querySelectorAll('iframe,video,audio,svg,math,object,embed').length
  if (unsupported) notes.push(`${unsupported} 个视频、公式或嵌入内容未导入，请对照原稿补充说明。`)
  normalizeWordLists(raw, notes)
  const sourceRoot = htmlRoot(cleanSourceLayout(raw.innerHTML, sourceUrl))
  const root = htmlRoot(cleanImport(raw.innerHTML))
  // Source wrappers and arbitrary source styles do not become article formatting.
  root.querySelectorAll('div,section,figure,figcaption').forEach(element => element.replaceWith(...element.childNodes))
  root.querySelectorAll<HTMLElement>('[class]').forEach(element => {
    const language = /(?:language-|lang-)([\w+-]+)/.exec(element.className)?.[1]
    element.removeAttribute('class')
    if (language && element.tagName === 'CODE') element.className = `language-${language}`
  })
  root.querySelectorAll<HTMLAnchorElement>('a').forEach(link => {
    const resolved = httpUrl(link.getAttribute('href') ?? '', httpUrl(sourceUrl) ?? undefined)
    if (resolved) link.href = resolved
    else link.replaceWith(...link.childNodes)
  })

  const assets: ImageAsset[] = []
  const missing: { image: HTMLImageElement; asset: ImageAsset }[] = []
  root.querySelectorAll<HTMLImageElement>('img').forEach((image, index) => {
    const source = image.getAttribute('data-src') || image.getAttribute('src') || ''
    const blob = dataImage(source)
    const url = httpUrl(source, httpUrl(sourceUrl) ?? undefined)
    const asset: ImageAsset = blob
      ? assetFromFile(blob, `图${String(index + 1).padStart(2, '0')}`)
      : { id: newId(), name: `图${String(index + 1).padStart(2, '0')}`, originalSrc: url || source, alt: '', status: url ? 'remote' : 'missing' }
    asset.alt = image.getAttribute('alt') || ''
    assets.push(asset)
    image.setAttribute('data-asset-id', asset.id)
    image.setAttribute('src', url || '')
    image.removeAttribute('data-src')
    if (!blob && !url) missing.push({ image, asset })
  })
  const supportedFiles = files.filter(file => /^image\//.test(file.type))
  if (missing.length && missing.length === supportedFiles.length) {
    missing.forEach(({ asset }, index) => {
      const local = assetFromFile(supportedFiles[index]!, supportedFiles[index]!.name)
      Object.assign(asset, { blob: local.blob, status: 'local', name: local.name, originalSrc: '' })
    })
  } else if (!assets.length && supportedFiles.length) {
    supportedFiles.forEach(file => {
      const asset = assetFromFile(file, file.name)
      assets.push(asset)
      const image = document.createElement('img')
      image.setAttribute('data-asset-id', asset.id)
      image.setAttribute('src', '')
      root.append(image)
    })
  } else if (missing.length && supportedFiles.length) {
    notes.push('剪贴板图片与正文位置无法一一匹配，请在图片面板逐张补图。')
  }
  if (missing.some(({ asset }) => asset.status === 'missing')) notes.push('导入时有图片仅含本机路径或临时地址，已保留位置；请按图片面板的当前状态核对。')

  sourceRoot.querySelectorAll<HTMLImageElement>('img').forEach((image, index) => {
    const asset = assets[index]
    if (!asset) { image.remove(); return }
    image.setAttribute('data-asset-id', asset.id)
    image.setAttribute('src', '')
    image.removeAttribute('data-src')
  })
  return { title, document: canonicalDocument(htmlToDocument(root.innerHTML || '<p></p>')), assets, notes: [...new Set(notes)], sourceHtml: sourceRoot.innerHTML }
}
