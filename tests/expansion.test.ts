import { beforeEach, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { syncTargets, hasDraftIdentity, officialDraftUrl, redactDraftUrl } from '../src/sync/targets'
import { platformFixtureLinks } from './fixtures/platform-links'
import { interpretUpdate } from '../src/sync/bridge'
import { configuredSiteAccounts, rememberSiteTargets, savedSiteTargets, siteTarget } from '../src/sync/sites'
import { validatePlatformLimits } from '../src/sync/preflight'
import { emptyDraft } from '../src/core/sample'
import { htmlToDocument } from '../src/core/editor'
import { assetFromFile, resolveImageSrc } from '../src/core/images'
import { prepareSyncPost } from '../src/sync/prepare'
import { buildStaticBlogPackage } from '../src/core/static-blog'
import { buildArticlePackage, restoreArticlePackage } from '../src/core/export'
import { existingDelivery } from '../src/sync/history'
import { profiles } from '../src/profiles'
import { draftSnapshot, loadDraft, saveDraft } from '../src/core/storage'
import type { SyncRun, WechatSyncApi } from '../src/sync/types'

describe('图文平台扩展的草稿边界', () => {
  it('30 个平台身份唯一，每个都有对应的排版输出', () => {
    expect(syncTargets).toHaveLength(30)
    expect(new Set(syncTargets.map(target => target.id)).size).toBe(30)
    expect(syncTargets.every(target => profiles.some(profile => profile.id === target.id))).toBe(true)
    expect(new Set(profiles.map(profile => profile.id)).size).toBe(profiles.length)
  })
  it.each(syncTargets.filter(target => target.provider !== 'xingchen-qie'))('$name 识别官方草稿入口，拒绝伪造域名和无编号地址', target => {
    const link = platformFixtureLinks[target.adapterId]!
    const account = { type: target.adapterId, uid: 'fixture-id', title: '模拟账号', displayName: target.name, home: target.home, supportTypes: ['html'] }
    const result = interpretUpdate(target, account, { type: target.adapterId, uid: account.uid, status: 'done', editResp: { draftLink: link } })
    expect(result?.status).toBe(['xiaohongshu', 'douban'].includes(target.id) ? 'review' : 'saved')
    const fake = new URL(link); fake.hostname += '.evil.example'
    expect(officialDraftUrl(target, fake.href)).toBeNull()
    expect(hasDraftIdentity(target, `${new URL(link).origin}/`)).toBe(false)
  })
  it('列表页或空 hash 不会被当作微博、简书、网易号和东方财富具体草稿', () => {
    for (const [id, url] of [
      ['weibo', 'https://card.weibo.com/article/v5/editor#/draft'],
      ['jianshu', 'https://www.jianshu.com/writer#/notebooks/123/notes'],
      ['netease', 'https://mp.163.com/subscribe_v4/index.html#/article-publish/'],
      ['eastmoney', 'https://mp.eastmoney.com/collect/pc_article/index.html#/'],
    ]) expect(hasDraftIdentity(syncTargets.find(target => target.id === id)!, url!)).toBe(false)
  })
  it('带 hash 路由的草稿记录同样去掉登录参数', () => {
    const link = redactDraftUrl('https://mp.163.com/subscribe_v4/index.html?token=secret#/article-publish/123?option=editDraft&ticket=hidden')
    expect(link).toContain('/article-publish/123?option=editDraft')
    expect(link).not.toMatch(/secret|hidden|token|ticket/)
  })
  it('长抖音稿在外部写入前被拒绝，图片数据不计作文字而预留上传链接长度', async () => {
    const draft = emptyDraft(); draft.title = '图文样本'; draft.document = htmlToDocument('<p>短稿</p>')
    const prepared = await prepareSyncPost(draft)
    const target = syncTargets.find(item => item.id === 'douyin')!
    expect(() => validatePlatformLimits([target], { ...prepared.post, markdown: '字'.repeat(8001) }, draft)).toThrow('不会把长稿截断')
    expect(() => validatePlatformLimits([target], { ...prepared.post, markdown: `短稿\n![图](data:image/png;base64,${'a'.repeat(20000)})` }, draft)).not.toThrow()
  })
})

describe('独立博客的配置与图片', () => {
  beforeEach(() => localStorage.clear())
  const site = { adapterId: 'cms_1800000000000', name: '测试网站', home: 'https://blog.example.com/sub/' }
  it('网站仅保留身份与地址，拒绝混入登录信息和不安全地址', async () => {
    const api = { getAccounts(callback: (...args: unknown[]) => void) { callback(null, [{ type: site.adapterId, title: 'blogger', uid: 'blogger', displayName: site.name, home: site.home, password: 'NEVER_KEEP', token: 'NEVER_KEEP' }, { type: 'cms_1800000000001', uid: 'a', title: 'a', home: 'javascript:alert(1)' }, { type: 'future-unknown', home: 'https://example.com', uid: 'a', title: 'a' }]) } } as WechatSyncApi
    const found = await configuredSiteAccounts(api)
    expect(found.targets).toHaveLength(1)
    expect(found.states[0]?.account?.uid).toBe('blogger')
    rememberSiteTargets(found.targets)
    expect(savedSiteTargets()[0]?.home).toBe(site.home)
    expect(JSON.stringify(found)).not.toContain('NEVER_KEEP')
    expect(localStorage.getItem('xingchen-configured-sites-v1')).not.toContain('NEVER_KEEP')
    expect(siteTarget({ ...site, home: 'http://blog.example.com/' })).toBeNull()
    expect(siteTarget({ ...site, home: 'https://u:p@blog.example.com/' })).toBeNull()
  })
  it('站点草稿地址必须匹配配置的域名与安装目录', () => {
    const target = siteTarget(site)!
    expect(hasDraftIdentity(target, 'https://blog.example.com/sub/wp-admin/post.php?post=123&action=edit')).toBe(true)
    expect(hasDraftIdentity(target, 'https://blog.example.com/sub/admin/write-post.php?cid=123')).toBe(true)
    expect(hasDraftIdentity(target, 'https://blog.example.com/wp-admin/post.php?post=123')).toBe(false)
    expect(hasDraftIdentity(target, 'https://blog.example.com/sub/admin/manage-posts.php')).toBe(false)
    expect(officialDraftUrl(target, 'https://other.example.com/sub/wp-admin/post.php?post=123')).toBeNull()
  })
  it('本地图必须有上传后的链接，公共链接模式不会发送 data 或 blob', async () => {
    const draft = emptyDraft(); draft.title = '独立博客图片'
    const image = assetFromFile(new Blob(['real-bytes'], { type: 'image/png' }))
    draft.assets = [image]; draft.document = htmlToDocument(`<p>正文</p><img src="" data-asset-id="${image.id}">`)
    await expect(prepareSyncPost(draft, '', { imageMode: 'public' })).rejects.toThrow('可访问链接')
    image.publishedSrc = 'https://blog.example.com/uploads/photo.png'
    const result = await prepareSyncPost(draft, '', { imageMode: 'public' })
    expect(result.post.content).toContain(image.publishedSrc)
    expect(result.post.content).not.toMatch(/data:image|blob:/)
    expect(resolveImageSrc(image, 'copy')).toBe(image.publishedSrc)
    const restored = await restoreArticlePackage(await buildArticlePackage(draft))
    expect(restored.assets[0]?.publishedSrc).toBe(image.publishedSrc)
    expect(draftSnapshot(draft).assets[0]?.publishedSrc).toBe(image.publishedSrc)
    await saveDraft(draft)
    expect((await loadDraft(draft.id))?.assets[0]?.publishedSrc).toBe(image.publishedSrc)
  })
  it('分流后的独立站版本独立去重，不影响旧版本记录', () => {
    const result = { targetId: site.adapterId, accountId: 'blogger', accountName: 'blogger', status: 'review' as const, message: '', fingerprint: 'site-version', updatedAt: Date.now() }
    const run: SyncRun = { id: 'run', articleId: 'article', title: '标题', fingerprint: 'source-version', startedAt: Date.now(), results: [result] }
    expect(existingDelivery([run], 'site-version', 'blogger', site.adapterId)).toBe(result)
    expect(existingDelivery([run], 'source-version', 'blogger', site.adapterId)).toBeUndefined()
  })
})

describe('静态博客交付', () => {
  it.each(['hexo', 'hugo'] as const)('%s 草稿包含可移植图片与安全的标题信息', async kind => {
    const draft = emptyDraft(); draft.title = '含有 "引号" 的标题'; draft.document = htmlToDocument('<p>图片前</p>')
    const image = assetFromFile(new Blob(['image-content'], { type: 'image/png' })); draft.assets = [image]
    draft.document = htmlToDocument(`<p>图片前</p><img src="" data-asset-id="${image.id}"><p>图片后</p>`)
    const zip = await JSZip.loadAsync(await (await buildStaticBlogPackage(draft, kind)).arrayBuffer())
    const files = Object.keys(zip.files).filter(key => !zip.files[key]!.dir)
    const markdownPath = files.find(key => key.endsWith('.md'))!
    const markdown = await zip.file(markdownPath)!.async('string')
    expect(markdown).toContain('draft: true')
    expect(markdown).toContain(`title: ${JSON.stringify(draft.title)}`)
    expect(markdown).not.toMatch(/blob:|data:image|\.\.\/images/)
    expect(files.filter(key => key.endsWith('.png'))).toHaveLength(1)
    expect(markdownPath).toMatch(kind === 'hexo' ? /^source\/_drafts\// : /^content\/posts\/.+\/index.md$/)
    expect(markdown).toMatch(/图片前[\s\S]*!\[[\s\S]*图片后/)
  })
})
