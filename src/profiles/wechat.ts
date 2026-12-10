import type { PlatformProfile } from '../types'
import { allStyles, semanticTags } from './shared'

export const wechat: PlatformProfile = {
  id: 'wechat', name: '微信公众号', shortName: '公众号', color: '#07a45a', output: 'html', titleMax: 64,
  allowedTags: [...semanticTags, 'section'], allowedStyles: allStyles, links: 'footnote',
  preservedLinkHosts: ['mp.weixin.qq.com'], richTheme: true, flattenTables: false, flattenCode: false,
  headingLevels: [1, 2, 3, 4, 5, 6], description: '保留主题排版，外部链接转为文末来源。图片请在后台核对。', verification: 'pending',
  transform(root) {
    root.querySelectorAll('table').forEach(table => {
      const wrapper = document.createElement('section')
      wrapper.style.overflowX = 'auto'
      table.replaceWith(wrapper)
      wrapper.append(table)
    })
  },
}
