import DOMPurify from 'dompurify'
import type { PlatformProfile } from '../types'
import { semanticTags } from '../profiles/shared'

export function httpUrl(value: string | undefined, base?: string): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = base ? new URL(value, base) : new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch { return null }
}

/** Work only on inert template fragments until the import has been sanitized. */
export function htmlRoot(html: string): HTMLDivElement {
  const template = document.createElement('template')
  template.innerHTML = html
  const root = document.createElement('div')
  root.append(template.content.cloneNode(true))
  return root
}

export function cleanImport(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [...semanticTags, 'div', 'section', 'figure', 'figcaption'],
    ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'data-src', 'data-asset-id', 'colspan', 'rowspan', 'start', 'class', 'data-language'],
    ALLOW_DATA_ATTR: false,
    ALLOW_UNKNOWN_PROTOCOLS: false,
    ADD_URI_SAFE_ATTR: ['data-asset-id'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'style', 'form', 'input', 'button', 'svg', 'math', 'video', 'audio'],
    FORBID_CONTENTS: ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'video', 'audio'],
  })
}

export function cleanOutput(html: string, profile: PlatformProfile): string {
  const safe = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: profile.allowedTags,
    ALLOWED_ATTR: ['style', 'href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'start', 'lang'],
    ALLOW_DATA_ATTR: false,
    ALLOW_UNKNOWN_PROTOCOLS: false,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|blob):|data:image\/(?:png|jpeg|gif|webp);base64,|\.\.\/images\/)/i,
  })
  const root = htmlRoot(safe)
  root.querySelectorAll<HTMLElement>('*').forEach(element => {
    const safeStyle = document.createElement('span').style
    for (const property of Array.from(element.style)) {
      const value = element.style.getPropertyValue(property)
      // Imported CSS is never trusted. Only generated, static properties survive.
      if (profile.allowedStyles.includes(property) && !/url\s*\(|expression|var\s*\(|@import|javascript:|[<>]/i.test(value)) {
        safeStyle.setProperty(property, value)
      }
    }
    element.removeAttribute('style')
    if (safeStyle.cssText) element.setAttribute('style', safeStyle.cssText)
    const href = element.getAttribute('href')
    if (href && !httpUrl(href)) element.removeAttribute('href')
    const src = element.getAttribute('src')
    if (src && !httpUrl(src) && !/^data:image\/(png|jpeg|gif|webp);base64,/i.test(src) && !src.startsWith('blob:') && !/^\.\.\/images\/[a-zA-Z0-9_\-\u4e00-\u9fff.]+$/.test(src)) element.removeAttribute('src')
  })
  return root.innerHTML
}
