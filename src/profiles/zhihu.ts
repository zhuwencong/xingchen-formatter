import type { PlatformProfile } from '../types'
import { allStyles, semanticTags } from './shared'

export const zhihu: PlatformProfile = {
  id: 'zhihu', name: '知乎', shortName: '知乎', color: '#2670e8', output: 'html', titleMax: 100,
  allowedTags: semanticTags.filter(tag => !['h1', 'h4', 'h5', 'h6'].includes(tag)),
  allowedStyles: allStyles.filter(style => !['font-family', 'font-size', 'color', 'background-color'].includes(style)),
  links: 'keep', richTheme: false, flattenTables: false, flattenCode: false,
  headingLevels: [2, 3], description: '保留文章结构、链接、代码和表格，使用平台的正文样式。', verification: 'pending',
}
