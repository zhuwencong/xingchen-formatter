import type { PlatformProfile } from '../types'
import { allStyles, semanticTags } from './shared'

const markdownBase = {
  output: 'markdown' as const, titleMax: 100, allowedTags: semanticTags, allowedStyles: allStyles,
  links: 'keep' as const, richTheme: false, flattenTables: false, flattenCode: false,
  headingLevels: [1, 2, 3, 4, 5, 6], verification: 'pending' as const,
}
export const juejin: PlatformProfile = { ...markdownBase, id: 'juejin', name: '掘金', shortName: '掘金', color: '#246bf4', description: '复制到 Markdown 编辑器；发布前补充分类和标签。' }
export const csdn: PlatformProfile = { ...markdownBase, id: 'csdn', name: 'CSDN', shortName: 'CSDN', color: '#e75c36', description: '复制到 Markdown 编辑器；发布前补充图片、封面和标签。' }
