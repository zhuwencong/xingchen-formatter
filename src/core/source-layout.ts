import DOMPurify from 'dompurify'
import type { ArticleDraft, PlatformProfile } from '../types'
import { canonicalDocument, documentToHtml } from './editor'
import { htmlRoot, httpUrl } from './sanitize'
import { semanticTags, allStyles } from '../profiles/shared'

const layoutTags = [...semanticTags, 'div', 'section', 'article', 'header', 'footer', 'figure', 'figcaption']
export const sourceStyles = [...new Set([...allStyles,
  'background', 'background-image', 'background-position', 'background-size', 'background-repeat',
  'text-indent', 'text-transform', 'text-shadow', 'box-shadow', 'box-sizing',
  'min-width', 'min-height', 'max-height', 'border-top', 'border-right', 'border-width', 'border-style',
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
  'flex', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'gap', 'row-gap', 'column-gap',
  'grid-template-columns', 'grid-template-rows', 'list-style-position',
  'background-position-x', 'background-position-y', 'background-origin', 'background-clip', 'background-attachment',
  'text-decoration-line', 'text-decoration-style', 'text-decoration-color', 'text-decoration-thickness',
  'outline', 'outline-width', 'outline-style', 'outline-color', 'outline-offset', 'float', 'clear',
  ...['top', 'right', 'bottom', 'left'].flatMap(side => ['width', 'style', 'color'].map(part => `border-${side}-${part}`)),
])]

/** Keep ordinary inline layout, while rejecting active elements and external CSS resources. */
export function cleanSourceLayout(html: string, sourceUrl = ''): string {
  const safe = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: layoutTags, ALLOWED_ATTR: ['style', 'src', 'data-src', 'data-asset-id', 'alt', 'href', 'title', 'colspan', 'rowspan', 'start'],
    ALLOW_DATA_ATTR: false, ADD_URI_SAFE_ATTR: ['data-asset-id'],
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'svg', 'math', 'video', 'audio'],
    FORBID_CONTENTS: ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'video', 'audio'],
  })
  const root = htmlRoot(safe)
  root.querySelectorAll<HTMLElement>('*').forEach(element => {
    const style = document.createElement('span').style
    for (const property of Array.from(element.style)) {
      const value = element.style.getPropertyValue(property)
      if (sourceStyles.includes(property) && !/[\\@<>]|url\s*\(|image-set\s*\(|expression|var\s*\(|paint\s*\(/i.test(value)) style.setProperty(property, value)
    }
    element.removeAttribute('style')
    if (style.cssText) element.setAttribute('style', style.cssText)
    const href = element.getAttribute('href')
    if (href) {
      const resolved = httpUrl(href, httpUrl(sourceUrl) || undefined)
      if (resolved) element.setAttribute('href', resolved)
      else element.removeAttribute('href')
    }
    if (element.tagName === 'IMG') {
      const src = element.getAttribute('data-src') || element.getAttribute('src') || ''
      const resolved = httpUrl(src, httpUrl(sourceUrl) || undefined)
      if (resolved) element.setAttribute('src', resolved)
    }
  })
  return root.innerHTML
}

/** Explain actual losses before import, without claiming the platform's final rendering is verified. */
export function inspectSourceLayout(html: string, sourceUrl = ''): { characters: number; images: number; warnings: string[] } {
  const raw = htmlRoot(html)
  const warnings: string[] = []
  const unsupported = raw.querySelectorAll('svg,iframe,video,audio,math,object,embed').length
  const backgrounds = Array.from(raw.querySelectorAll<HTMLElement>('[style]')).filter(element => /url\s*\(|image-set\s*\(/i.test(element.style.backgroundImage || element.style.background)).length
  const stylesheets = raw.querySelectorAll('style,link[rel="stylesheet"]').length
  const relative = Array.from(raw.querySelectorAll('a[href],img')).filter(element => {
    const value = element.tagName === 'IMG' ? element.getAttribute('data-src') || element.getAttribute('src') : element.getAttribute('href')
    return !!value?.trim() && !/^[a-z][a-z0-9+.-]*:/i.test(value.trim())
  }).length
  if (unsupported) warnings.push(`${unsupported} 处 SVG、视频或嵌入内容不会带入，请对照原稿核对。`)
  if (backgrounds) warnings.push(`${backgrounds} 处背景图片不会随正文导入；重要图片请在壹伴中改为正文图片。`)
  if (stylesheets) warnings.push(`${stylesheets} 处样式表不会带入，只保留正文里的常见行内样式。`)
  if (relative && !httpUrl(sourceUrl)) warnings.push(`${relative} 处相对链接或图片需要下方的文章来源地址，填写后可重新核对预览。`)
  const clean = htmlRoot(cleanSourceLayout(html, sourceUrl))
  return { characters: Array.from((clean.textContent || '').replace(/\s+/g, '').trim()).length, images: clean.querySelectorAll('img').length, warnings }
}

export function bindSourceLayout(draft: ArticleDraft, html: string, promotedTitle = ''): ArticleDraft['sourceLayout'] {
  const root = htmlRoot(cleanSourceLayout(html))
  if (promotedTitle) {
    const firstHeading = root.querySelector('h1')
    if (firstHeading?.textContent?.trim() === promotedTitle) firstHeading.remove()
  }
  if (root.innerHTML.length > 3 * 1024 * 1024) throw new Error('保留排版的正文过大，请精简装饰内容后再导入。')
  return { html: root.innerHTML, document: JSON.stringify(canonicalDocument(draft.document)) }
}

export function canUseSourceLayout(draft: ArticleDraft): boolean {
  const source = draft.sourceLayout
  if (!source || typeof source.html !== 'string' || source.html.length > 3 * 1024 * 1024 || source.document !== JSON.stringify(canonicalDocument(draft.document))) return false
  const original = htmlRoot(cleanSourceLayout(source.html))
  const current = htmlRoot(documentToHtml(draft.document))
  const text = (root: HTMLElement) => (root.textContent || '').replace(/[\s\u200b-\u200d\ufeff]/g, '')
  const images = (root: HTMLElement) => Array.from(root.querySelectorAll('img')).map(image => image.getAttribute('data-asset-id')).join('|')
  return text(original) === text(current) && images(original) === images(current)
}

export function isSourceLayout(draft: ArticleDraft): boolean { return draft.layoutMode === 'source' && canUseSourceLayout(draft) }

export function sourceProfile(profile: PlatformProfile): PlatformProfile {
  return profile.id === 'wechat' ? { ...profile, allowedTags: layoutTags, allowedStyles: sourceStyles, links: 'keep', transform: undefined } : profile
}
