import type { PlatformProfile } from '../types'

export const allStyles = [
  'font-family', 'font-size', 'line-height', 'color', 'background-color', 'font-weight', 'font-style',
  'text-align', 'text-decoration', 'letter-spacing', 'word-break', 'overflow-wrap', 'white-space',
  'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right', 'padding', 'padding-left',
  'padding-right', 'padding-top', 'padding-bottom', 'border', 'border-left', 'border-bottom',
  'border-color', 'border-radius', 'border-collapse', 'width', 'max-width', 'height', 'display', 'overflow-x',
  'vertical-align', 'list-style-type',
]
export const semanticTags = ['p', 'span', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'img', 'br', 'hr', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']

export function simpleProfile(options: Pick<PlatformProfile, 'id' | 'name' | 'shortName' | 'color' | 'description'> & { titleMin?: number; titleMax: number }): PlatformProfile {
  return {
    ...options,
    output: 'html',
    allowedTags: ['p', 'h2', 'h3', 'strong', 'em', 'u', 's', 'img', 'blockquote', 'ul', 'ol', 'li', 'br', 'hr', 'span'],
    allowedStyles: ['font-weight', 'font-style', 'text-decoration', 'text-align', 'white-space', 'word-break', 'max-width', 'height'],
    links: 'text', richTheme: false, flattenTables: true, flattenCode: true,
    headingLevels: [2, 3], verification: 'pending',
  }
}
