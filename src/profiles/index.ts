import { wechat } from './wechat'
import { zhihu } from './zhihu'
import { toutiao } from './toutiao'
import { baijiahao } from './baijiahao'
import { qie } from './qie'
import { juejin, csdn } from './markdown'
import { syncTargets } from '../sync/targets'
import { simpleProfile } from './shared'

const original = [wechat, zhihu, toutiao, baijiahao, qie, juejin, csdn]
const extended = syncTargets.filter(target => !original.some(profile => profile.id === target.id)).map(target => target.format === 'markdown'
  ? { ...csdn, id: target.id, name: target.name, shortName: target.name, color: target.color, titleMax: undefined, description: target.note || '保留 Markdown 结构，最终效果在官网草稿中核对。' }
  : { ...simpleProfile({ id: target.id, name: target.name, shortName: target.name, color: target.color, titleMax: 100, description: target.note || '采用基础图文结构，最终效果在官网草稿中核对。' }), titleMax: undefined })
export const profiles = [...original, ...extended,
  ...['WordPress', 'Typecho', 'MetaWeblog', 'Hexo', 'Hugo'].map(name => ({ ...csdn, id: name.toLowerCase(), name, shortName: name, color: '#788d69', output: name === 'WordPress' || name === 'Typecho' || name === 'MetaWeblog' ? 'html' as const : 'markdown' as const, titleMax: undefined, description: '独立博客正文；站点草稿与图片需按实际接入方式核对。' })),
]
