import type { JSONContent } from '@tiptap/vue-3'

export interface ImageAsset {
  id: string
  name: string
  alt: string
  originalSrc: string
  publishedSrc?: string
  status: 'local' | 'remote' | 'missing'
  blob?: Blob
  error?: string
}

export interface ArticleDraft {
  id: string
  title: string
  author: string
  sourceUrl: string
  document: JSONContent
  assets: ImageAsset[]
  themeId: string
  themeOverrides: { accent?: string; fontSize?: number; lineHeight?: number }
  importNotes: string[]
  createdAt: number
  updatedAt: number
  layoutMode?: 'theme' | 'source'
  sourceLayout?: { html: string; document: string }
}

export interface ThemeConfig {
  id: string
  name: string
  description: string
  accent: string
  fontSize: number
  lineHeight: number
  background: string
}

export interface PlatformProfile {
  id: string
  name: string
  shortName: string
  color: string
  output: 'html' | 'markdown'
  titleMin?: number
  titleMax?: number
  allowedTags: string[]
  allowedStyles: string[]
  links: 'keep' | 'text' | 'footnote'
  preservedLinkHosts?: string[]
  richTheme: boolean
  flattenTables: boolean
  flattenCode: boolean
  headingLevels: number[]
  description: string
  verification: 'pending'
  transform?: (root: HTMLElement) => void
}

export interface CheckItem {
  id: string
  level: 'warning' | 'info'
  text: string
}

export type RenderPurpose = 'preview' | 'copy' | 'archive' | 'sync'
export interface RenderResult {
  html: string
  markdown: string
  plainText: string
  checks: CheckItem[]
  imageCount: number
  changes: string[]
}
