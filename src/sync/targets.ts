import type { SyncTarget } from './types'

export const syncTargets: SyncTarget[] = [
  { id: 'wechat', adapterId: 'weixin', name: '微信公众号', color: '#16955d', home: 'https://mp.weixin.qq.com/', draftHosts: ['mp.weixin.qq.com'], draftIdentity: { path: /^\/cgi-bin\/appmsg$/, query: ['appmsgid'] } },
  { id: 'toutiao', adapterId: 'toutiao', name: '今日头条', monogram: '头', color: '#e45a54', home: 'https://mp.toutiao.com/', draftHosts: ['mp.toutiao.com'], draftIdentity: { path: /\/(?:profile_v\d+\/)?(?:graphic\/publish|article\/edit)/, query: ['pgc_id', 'article_id', 'id', 'group_id'] } },
  { id: 'baijiahao', adapterId: 'baijiahao', name: '百家号', color: '#5579c1', home: 'https://baijiahao.baidu.com/', draftHosts: ['baijiahao.baidu.com'], draftIdentity: { path: /^\/builder\/rc\/edit$/, query: ['article_id'] } },
  { id: 'zhihu', adapterId: 'zhihu', name: '知乎', monogram: '知', color: '#2674db', home: 'https://www.zhihu.com/', draftHosts: ['zhuanlan.zhihu.com'], draftIdentity: { path: /^\/p\/\d+\/edit\/?$/, idInPath: /^\/p\/[1-9]\d*\/edit\/?$/ } },
  { id: 'juejin', adapterId: 'juejin', name: '掘金', monogram: '掘', color: '#3474d8', home: 'https://juejin.cn/', draftHosts: ['juejin.cn'], draftIdentity: { path: /^\/editor\/drafts\/\d+\/?$/, idInPath: /^\/editor\/drafts\/[1-9]\d*\/?$/ } },
  { id: 'csdn', adapterId: 'csdn', name: 'CSDN', monogram: 'C', color: '#d96946', home: 'https://editor.csdn.net/md/', draftHosts: ['editor.csdn.net'], draftIdentity: { path: /^\/md\/?$/, query: ['articleId'] } },
  { id: 'qie', adapterId: 'qie', name: '企鹅号', monogram: '企', provider: 'xingchen-qie', color: '#ad873c', home: 'https://om.qq.com/', draftHosts: ['om.qq.com'], draftIdentity: { path: /\/(?:article|creation|main\/modules\/article)/, query: ['articleId', 'article_id', 'id'] } },
  { id: 'jianshu', adapterId: 'jianshu', name: '简书', monogram: '简', group: 'knowledge', color: '#d36b53', home: 'https://www.jianshu.com/writer', draftHosts: ['www.jianshu.com'], draftIdentity: { path: /^\/writer\/?$/, hashPath: /^\/notebooks\/\d+\/notes\/\d+\/?$/ }, note: '写入默认文集，保留未发布状态。' },
  { id: 'weibo', adapterId: 'weibo', name: '微博长文', monogram: '微', group: 'notes', color: '#d56c43', home: 'https://card.weibo.com/article/v5/editor', draftHosts: ['card.weibo.com'], draftIdentity: { path: /^\/article\/v5\/editor\/?$/, hashPath: /^\/draft\/[a-zA-Z0-9_-]+\/?$/ }, note: '使用微博头条文章草稿。' },
  { id: 'xiaohongshu', adapterId: 'xiaohongshu', name: '小红书长文', monogram: '红', group: 'notes', format: 'markdown', color: '#d8616e', home: 'https://creator.xiaohongshu.com/publish/publish?from=menu&target=article', draftHosts: ['creator.xiaohongshu.com'], draftIdentity: {}, draftScope: 'browser', note: '保存到当前浏览器的“长文笔记”草稿，需保留官网标签页。', completionNote: '插件报告写入本浏览器长文草稿，请到小红书“草稿箱 → 长文笔记”核对；这不是跨设备云草稿。' },
  { id: 'douyin', adapterId: 'douyin', name: '抖音图文', monogram: '抖', group: 'notes', format: 'markdown', color: '#546574', home: 'https://creator.douyin.com/creator-micro/content/post/article', draftHosts: ['creator.douyin.com'], draftIdentity: { path: /^\/creator-micro\/content\/post\/article\/?$/, query: ['creation_id'] }, note: '长图文草稿；超过当前接入长度时会先提示。' },
  { id: 'bilibili', adapterId: 'bilibili', name: 'B站专栏', monogram: 'B', group: 'notes', color: '#4fa2be', home: 'https://member.bilibili.com/platform/upload/text', draftHosts: ['member.bilibili.com'], draftIdentity: { path: /^\/platform\/upload\/text\/edit\/?$/, query: ['aid'] }, note: '专栏图文草稿，封面与分区在官网补充。' },
  { id: 'sohu', adapterId: 'sohu', name: '搜狐号', monogram: '搜', group: 'media', color: '#bc923c', home: 'https://mp.sohu.com/', draftHosts: ['mp.sohu.com'], draftIdentity: { path: /^\/mpfe\/v4\/contentManagement\/news\/addarticle\/?$/, query: ['id'] } },
  { id: 'netease', adapterId: 'netease', name: '网易号', monogram: '网', group: 'media', color: '#c86252', home: 'https://mp.163.com/', draftHosts: ['mp.163.com'], draftIdentity: { path: /^\/subscribe_v4\/index.html$/, hashPath: /^\/article-publish\/[a-zA-Z0-9_-]+\/?$/ } },
  { id: 'dayu', adapterId: 'dayu', name: '大鱼号', monogram: '鱼', group: 'media', color: '#d08141', home: 'https://mp.dayu.com/', draftHosts: ['mp.dayu.com'], draftIdentity: { path: /^\/dashboard\/article\/write\/?$/, query: ['draft_id'] } },
  { id: 'yidian', adapterId: 'yidian', name: '一点号', monogram: '点', group: 'media', color: '#b76467', home: 'https://mp.yidianzixun.com/', draftHosts: ['mp.yidianzixun.com'], draftIdentity: { path: /^\/$/, hashPath: /^\/Writing\/[a-zA-Z0-9_-]+\/?$/ } },
  { id: 'douban', adapterId: 'douban', name: '豆瓣日记', monogram: '豆', group: 'knowledge', format: 'markdown', color: '#73965a', home: 'https://www.douban.com/note/create', draftHosts: ['www.douban.com'], draftIdentity: { idInPath: /^\/(?:note|topic)\/\d+\/edit\/?$/ }, note: '请先在官网处理尚未完成的日记；完成后核对未发布草稿。', completionNote: '插件报告完成，请到豆瓣日记编辑页核对未发布的正文和图片。' },
  { id: 'yuque', adapterId: 'yuque', name: '语雀', monogram: '雀', group: 'knowledge', color: '#629973', home: 'https://www.yuque.com/dashboard', draftHosts: ['www.yuque.com'], draftIdentity: { idInPath: /^\/go\/doc\/\d+\/edit\/?$/ }, note: '插件选取首个常用知识库，显示其所属账号；同步前请先在官网确认目标库。' },
  { id: 'woshipm', adapterId: 'woshipm', name: '人人都是产品经理', monogram: '产', group: 'knowledge', color: '#a87b61', home: 'https://www.woshipm.com/writing', draftHosts: ['www.woshipm.com'], draftIdentity: { path: /^\/writing\/?$/, query: ['pid'] } },
  { id: 'cnblogs', adapterId: 'cnblogs', name: '博客园', monogram: '博', group: 'tech', format: 'markdown', color: '#5978a0', home: 'https://i.cnblogs.com/posts/edit', draftHosts: ['i.cnblogs.com'], draftIdentity: { idInPath: /^\/articles\/edit;postId=\d+$/ } },
  { id: '51cto', adapterId: '51cto', name: '51CTO', monogram: '51', group: 'tech', color: '#b96c4e', home: 'https://blog.51cto.com/blogger/publish', draftHosts: ['blog.51cto.com'], draftIdentity: { idInPath: /^\/blogger\/draft\/\d+\/?$/ } },
  { id: 'oschina', adapterId: 'oschina', name: '开源中国', monogram: '开', group: 'tech', format: 'markdown', color: '#68915a', home: 'https://my.oschina.net/', draftHosts: ['my.oschina.net'], draftIdentity: { idInPath: /^\/u\/\d+\/blog\/write\/draft\/\d+\/?$/ } },
  { id: 'segmentfault', adapterId: 'segmentfault', name: '思否 SegmentFault', monogram: 'SF', group: 'tech', format: 'markdown', color: '#5b917d', home: 'https://segmentfault.com/user/draft', draftHosts: ['segmentfault.com'], draftIdentity: { path: /^\/write\/?$/, query: ['draftId'] } },
  { id: 'imooc', adapterId: 'imooc', name: '慕课手记', monogram: '慕', group: 'tech', color: '#bc7868', home: 'https://www.imooc.com/article', draftHosts: ['www.imooc.com'], draftIdentity: { idInPath: /^\/article\/draft\/id\/\d+\/?$/ } },
  { id: 'aliyun', adapterId: 'aliyun', name: '阿里云开发者社区', monogram: '阿', group: 'tech', format: 'markdown', color: '#cb8b45', home: 'https://developer.aliyun.com/article/new', draftHosts: ['developer.aliyun.com'], draftIdentity: { path: /^\/article\/new\/?$/, query: ['edit'] }, note: '需要已包含阿里云适配能力的文章同步助手；以账号检测为准。' },
  { id: 'xueqiu', adapterId: 'xueqiu', name: '雪球', monogram: '雪', group: 'finance', format: 'markdown', color: '#558ba7', home: 'https://mp.xueqiu.com/writeV2', draftHosts: ['mp.xueqiu.com'], draftIdentity: { idInPath: /^\/write\/draft\/[a-zA-Z0-9_-]+\/?$/ } },
  { id: 'eastmoney', adapterId: 'eastmoney', name: '东方财富', monogram: '财', group: 'finance', color: '#be8d42', home: 'https://mp.eastmoney.com/', draftHosts: ['mp.eastmoney.com'], draftIdentity: { path: /^\/collect\/pc_article\/index.html$/, hashQuery: ['id'] } },
  { id: 'smzdm', adapterId: 'smzdm', name: '什么值得买', monogram: '值', group: 'knowledge', color: '#b16c5d', home: 'https://post.smzdm.com/tougao/', draftHosts: ['post.smzdm.com'], draftIdentity: { idInPath: /^\/edit\/\d+\/?$/ } },
  { id: 'sohufocus', adapterId: 'sohufocus', name: '搜狐焦点', monogram: '焦', group: 'media', color: '#a28358', home: 'https://mp.focus.cn/fe/index.html#/info/draft', draftHosts: ['mp.focus.cn'], draftIdentity: { path: /^\/fe\/index.html$/, hashPath: /^\/info\/subinfo\/[a-zA-Z0-9_-]+\/?$/ } },
  { id: 'x', adapterId: 'x', name: 'X 长文', monogram: 'X', group: 'notes', format: 'markdown', color: '#5c6874', home: 'https://x.com/compose/articles', draftHosts: ['x.com'], draftIdentity: { idInPath: /^\/compose\/articles\/edit\/\d+\/?$/ }, note: '需要账号已开通 Articles 长文权限。' },
]

export const platformGroups = [
  { id: 'media', name: '综合媒体' }, { id: 'notes', name: '图文笔记' },
  { id: 'tech', name: '技术社区' }, { id: 'knowledge', name: '知识专栏' },
  { id: 'finance', name: '财经' }, { id: 'sites', name: '独立博客' },
] as const
export function targetGroup(target: SyncTarget): string {
  return target.group || (['juejin', 'csdn'].includes(target.id) ? 'tech' : target.id === 'zhihu' ? 'knowledge' : 'media')
}

export const extensionWebsite = 'https://www.wechatsync.com/'
export const extensionStore = 'https://chromewebstore.google.com/detail/hchobocdmclopcbnibdnoafilagadion'

/** A URL is usable only on the exact platform host. Credentials never go into records. */
export function officialDraftUrl(target: SyncTarget, input: unknown): string | null {
  if (typeof input !== 'string') return null
  try {
    const url = new URL(input)
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !target.draftHosts.includes(url.hostname.toLowerCase())) return null
    return url.href
  } catch { return null }
}

export function hasDraftIdentity(target: SyncTarget, input: string): boolean {
  const safe = officialDraftUrl(target, input)
  if (!safe) return false
  const url = new URL(safe)
  const identity = target.draftIdentity
  if (identity.path && !identity.path.test(url.pathname)) return false
  let hash: URL | null = null
  try { if (url.hash.startsWith('#/')) hash = new URL(url.hash.slice(1), url.origin) } catch {}
  return !!identity.query?.some(key => Boolean(url.searchParams.get(key)?.trim())) || !!identity.idInPath?.test(url.pathname) || !!(hash && identity.hashPath?.test(hash.pathname)) || !!(hash && identity.hashQuery?.some(key => Boolean(hash!.searchParams.get(key)?.trim())))
}

/** Keep login tokens only in the live link; persisted history regenerates them from the official site. */
export function redactDraftUrl(input: string): string {
  const url = new URL(input)
  const sensitive = /token|ticket|secret|auth|session|key|signature/i
  const clear = (value: URL) => {
    for (const key of Array.from(value.searchParams.keys())) if (sensitive.test(key)) value.searchParams.delete(key)
  }
  clear(url)
  if (url.hash.startsWith('#/')) {
    const route = new URL(url.hash.slice(1), url.origin)
    clear(route)
    url.hash = route.pathname + route.search
  } else if (url.hash.includes('=') && sensitive.test(url.hash)) {
    url.hash = ''
  }
  return url.href
}
