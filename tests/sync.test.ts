import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDB } from 'idb'
import { emptyDraft } from '../src/core/sample'
import { htmlToDocument } from '../src/core/editor'
import { qie } from '../src/profiles/qie'
import { assetFromFile } from '../src/core/images'
import { prepareSyncPost } from '../src/sync/prepare'
import { validateSyncTransfer } from '../src/sync/preflight'
import { checkTargetAccount, checkTargetAccounts, interpretUpdate, sendDraftBatch } from '../src/sync/bridge'
import { hasDraftIdentity, officialDraftUrl, redactDraftUrl, syncTargets } from '../src/sync/targets'
import { existingDelivery, recentSyncRuns, reserveSyncRun, saveSyncRun } from '../src/sync/history'
import type { ConnectedAccount, SyncPost, SyncRun, WechatSyncApi } from '../src/sync/types'

const target = syncTargets[0]!
const account: ConnectedAccount = { type: 'weixin', title: '测试账号', uid: 'test-id', displayName: target.name, home: target.home, supportTypes: ['html'] }
const post: SyncPost = { title: '测试', content: '<p>正文</p>', markdown: '正文', thumb: '', draftOnly: true, isAutoPublish: false }
function api(overrides: Partial<WechatSyncApi> = {}): WechatSyncApi {
  return { getAccounts: () => {}, magicCall: (_data, callback) => callback({ result: { isAuthenticated: true, userId: account.uid, username: account.title } }), addTask: () => {}, ...overrides }
}

describe('同步内容准备', () => {
  it('把实际本地图片交给插件，保留外链和主题，强制草稿模式', async () => {
    const draft = emptyDraft(); draft.title = '同步样本'
    const image = assetFromFile(new Blob(['image-bytes'], { type: 'image/png' }))
    draft.assets = [image]
    draft.document = htmlToDocument(`<p>正文<a href="https://example.com/reference">外链</a></p><img src="blob:http://localhost/test" data-asset-id="${image.id}">`)
    const result = await prepareSyncPost(draft, image.id)
    expect(result.post.content).toContain('data:image/png;base64,')
    expect(result.post.content).toContain('href="https://example.com/reference"')
    expect(result.post.content).not.toMatch(/blob:|<style\b|\sclass=|var\(/)
    expect(result.post.thumb).toContain('data:image/png;base64,')
    expect(result.post.draftOnly).toBe(true)
    expect(result.post.isAutoPublish).toBe(false)
    expect(result.fingerprint).toMatch(/^[0-9a-f]{64}$/)
  })
  it('内容相同的指纹稳定，修改文字后变化', async () => {
    const draft = emptyDraft(); draft.title = '同一篇文章'; draft.document = htmlToDocument('<p>内容甲</p>')
    const first = await prepareSyncPost(draft)
    expect((await prepareSyncPost(draft)).fingerprint).toBe(first.fingerprint)
    draft.document = htmlToDocument('<p>内容乙</p>')
    expect((await prepareSyncPost(draft)).fingerprint).not.toBe(first.fingerprint)
  })
  it('缺失的图片会阻止投递，不会悄悄删图', async () => {
    const draft = emptyDraft(); draft.title = '待补图'
    draft.assets = [{ id: 'missing', name: '缺图', alt: '', originalSrc: 'file:///C:/missing.png', status: 'missing' }]
    draft.document = htmlToDocument('<img src="" data-asset-id="missing">')
    await expect(prepareSyncPost(draft)).rejects.toThrow('缺少原图')
  })
  it('文章中解释 blob 或本地路径的文字不被误判成图片地址', async () => {
    const draft = emptyDraft(); draft.title = '技术说明'; draft.document = htmlToDocument('<p>示例地址 blob:example，文件路径 file:///C:/example。</p>')
    expect((await prepareSyncPost(draft)).post.content).toContain('blob:example')
  })
  it('标题与正文缺失时不发出任务', async () => {
    const draft = emptyDraft()
    await expect(prepareSyncPost(draft)).rejects.toThrow('文章标题')
    draft.title = '仅有标题'
    await expect(prepareSyncPost(draft)).rejects.toThrow('正文为空')
  })
  it('企鹅号不传外链占位图，且按企鹅号规则转换表格与代码', async () => {
    const draft = emptyDraft(); draft.title = '企鹅号内容测试'
    draft.assets = [{ id: 'remote', name: '外链', alt: '', originalSrc: 'https://example.com/a.png', status: 'remote' }]
    draft.document = htmlToDocument('<p>正文</p><img src="https://example.com/a.png" data-asset-id="remote">')
    await expect(prepareSyncPost(draft, '', { profile: qie, requireFiles: true })).rejects.toThrow('实际图片文件')
    draft.document = htmlToDocument('<p>正文</p><table><tr><td>甲</td><td>乙</td></tr></table><pre><code>const a = 1</code></pre>')
    const result = await prepareSyncPost(draft, '', { profile: qie, requireFiles: true })
    expect(result.post.content).not.toMatch(/<table|<pre|<code/)
    expect(result.post.content).toContain('const a = 1')
    expect(result.post.markdown).toBe('')
  })
  it('按插件实际转发的图文大小预检，允许超过旧 25 MB 限制的任务', () => {
    const prepare = (sizeMB: number) => {
      const body = 'x'.repeat(sizeMB * 1024 * 1024)
      const transfer = { ...post, content: body, markdown: body }
      return { post: transfer, bytes: Buffer.byteLength(JSON.stringify(transfer)), fingerprint: '', imageCount: 0 }
    }
    expect(() => validateSyncTransfer(prepare(17), null)).not.toThrow()
    expect(() => validateSyncTransfer(prepare(21), null)).toThrow('超过 60 MB')
  })
})

describe('账号检测与草稿链接', () => {
  it('全部平台的检测请求避免落入同一个旧协议随机编号时间窗', async () => {
    vi.useFakeTimers()
    try {
      const launches: number[] = []
      const pending = checkTargetAccounts(api({ magicCall: (_data, callback) => { launches.push(Date.now()); callback({ result: { isAuthenticated: false } }) } }), syncTargets.filter(item => item.provider !== 'xingchen-qie'))
      await vi.runAllTimersAsync()
      expect(await pending).toHaveLength(syncTargets.filter(item => item.provider !== 'xingchen-qie').length)
      expect(launches.slice(1).every((time, index) => time - launches[index]! > 100)).toBe(true)
    } finally { vi.useRealTimers() }
  })
  it('只检测指定平台，并仅返回账号身份字段', async () => {
    const call = vi.fn((_data, callback) => callback({ result: { isAuthenticated: true, userId: 'u1', username: '账号甲', token: 'do-not-return' } }))
    const state = await checkTargetAccount(api({ magicCall: call }), target)
    expect(call).toHaveBeenCalledWith({ methodName: 'checkAuth', account: { type: 'weixin' } }, expect.any(Function))
    expect(state.status).toBe('connected')
    expect(state.account?.uid).toBe('u1')
    expect(JSON.stringify(state)).not.toContain('do-not-return')
  })
  it('兼容错误优先回调，但不将错误当作未登录', async () => {
    const connected = await checkTargetAccount(api({ magicCall: (_data, callback) => callback(null, { result: { isAuthenticated: true, userId: 'u1', username: '账号甲' } }) }), target)
    expect(connected.status).toBe('connected')
    const failed = await checkTargetAccount(api({ magicCall: (_data, callback) => callback({ error: 'Network error' }) }), target)
    expect(failed.status).toBe('error')
  })
  it('区分未登录、缺少适配能力与身份不完整', async () => {
    expect((await checkTargetAccount(api({ magicCall: (_data, callback) => callback({ result: { isAuthenticated: false } }) }), target)).status).toBe('signed-out')
    expect((await checkTargetAccount(api({ magicCall: (_data, callback) => callback({ error: 'Platform not found' }) }), target)).status).toBe('unavailable')
    expect((await checkTargetAccount(api({ magicCall: (_data, callback) => callback({ result: { isAuthenticated: true } }) }), target)).status).toBe('error')
  })
  it('官网首页不作为具体草稿保存证明', () => {
    const result = interpretUpdate(target, account, { type: 'weixin', uid: account.uid, status: 'done', editResp: { draftLink: 'https://mp.weixin.qq.com/' } })
    expect(result?.status).toBe('review')
    expect(hasDraftIdentity(target, 'https://mp.weixin.qq.com/')).toBe(false)
  })
  it('拒绝伪造域名与脚本链接，接受带草稿编号的官方网址', () => {
    expect(officialDraftUrl(target, 'https://mp.weixin.qq.com.evil.example/cgi-bin/appmsg?appmsgid=123')).toBeNull()
    expect(officialDraftUrl(target, 'javascript:alert(1)')).toBeNull()
    const result = interpretUpdate(target, account, { type: 'weixin', uid: account.uid, status: 'done', editResp: { draftLink: 'https://mp.weixin.qq.com/cgi-bin/appmsg?appmsgid=123&token=secret' } })
    expect(result?.status).toBe('saved')
    expect(redactDraftUrl(result!.draftUrl!)).not.toContain('token')
  })
  it('不接收其他平台或其他账号的结果', () => {
    expect(interpretUpdate(target, account, { type: 'toutiao', status: 'done' })).toBeNull()
    expect(interpretUpdate(target, account, { type: 'weixin', uid: 'other', status: 'done' })).toBeNull()
  })
  it.each([
    ['zhihu', 'https://zhuanlan.zhihu.com/p/123456/edit', 'https://zhuanlan.zhihu.com/p/123456'],
    ['juejin', 'https://juejin.cn/editor/drafts/123456', 'https://juejin.cn/editor/drafts'],
    ['csdn', 'https://editor.csdn.net/md?articleId=123456', 'https://editor.csdn.net/md'],
  ])('%s 只把带具体编号的官方编辑地址作为完成证明', (id, good, bad) => {
    const platform = syncTargets.find(item => item.id === id)!
    const identity = { ...account, type: platform.adapterId }
    expect(interpretUpdate(platform, identity, { type: platform.adapterId, uid: identity.uid, status: 'done', editResp: { draftLink: good } })?.status).toBe('saved')
    expect(hasDraftIdentity(platform, bad)).toBe(false)
    expect(hasDraftIdentity(platform, good.replace('.com', '.com.evil.example').replace('.cn/', '.cn.evil.example/').replace('.net/', '.net.evil.example/'))).toBe(false)
  })
})

describe('任务提交与不确定结果', () => {
  let clock = 1800000000000
  beforeEach(() => { clock += 100000; vi.useFakeTimers(); vi.setSystemTime(clock) })
  afterEach(() => { vi.useRealTimers() })
  it('仅收到任务受理回调不会显示已保存，超时后保留待核对状态', async () => {
    const statuses = vi.fn()
    const pending = sendDraftBatch(api({ addTask: (_task, _update, callback) => callback({ success: true }) }), [target], [account], post, statuses, 1000)
    expect(statuses).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect((await pending)[0]?.status).toBe('unknown')
    expect(statuses).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'saved' }))
  })
  it('进度不会覆盖最终结果，任务同时只能提交一次', async () => {
    const statuses = vi.fn()
    let progress: ((task: unknown) => void) | undefined
    const service = api({ addTask: (_task, callback) => { progress = callback } })
    const pending = sendDraftBatch(service, [target], [account], post, statuses, 10000)
    await expect(sendDraftBatch(service, [target], [account], post, statuses, 10000)).rejects.toThrow('上一次同步')
    progress!({ accounts: [{ type: 'weixin', uid: account.uid, status: 'done', editResp: { draftLink: 'https://mp.weixin.qq.com/cgi-bin/appmsg?appmsgid=123' } }] })
    progress!({ accounts: [{ type: 'weixin', uid: account.uid, status: 'uploading' }] })
    expect((await pending)[0]?.status).toBe('saved')
    expect(statuses).toHaveBeenCalledTimes(1)
  })
  it('账号不匹配时，在写入前拒绝任务', async () => {
    const add = vi.fn()
    await expect(sendDraftBatch(api({ addTask: add }), [target], [{ ...account, type: 'wrong' }], post, vi.fn())).rejects.toThrow('账号不匹配')
    expect(add).not.toHaveBeenCalled()
  })
})

describe('本机同步记录', () => {
  beforeEach(async () => {
    const db = await openDB('xingchen-sync-v1', 1, { upgrade(database) { database.createObjectStore('runs', { keyPath: 'id' }) } })
    await db.clear('runs'); db.close()
  })
  function run(): SyncRun { const now = Date.now(); return { id: crypto.randomUUID(), articleId: crypto.randomUUID(), title: '测试记录', fingerprint: 'test-hash', startedAt: now, results: [{ targetId: target.id, accountId: account.uid, accountName: account.title, status: 'saved', message: '插件确认', draftUrl: 'https://mp.weixin.qq.com/cgi-bin/appmsg?appmsgid=456&token=secret&ticket=hidden', updatedAt: now }] } }
  it('保存记录时去掉登录参数，保留草稿标识', async () => {
    const item = run(); await saveSyncRun(item)
    const restored = (await recentSyncRuns(item.articleId))[0]!
    expect(restored.results[0]?.draftUrl).toContain('appmsgid=456')
    expect(JSON.stringify(restored)).not.toMatch(/secret|hidden/)
    expect(existingDelivery([restored], item.fingerprint, account.uid, target.id)?.status).toBe('saved')
  })
  it('页面中断的处理中记录恢复为待核对', async () => {
    const item = run(); item.results[0]!.status = 'working'; await saveSyncRun(item)
    expect((await recentSyncRuns(item.articleId))[0]?.results[0]?.status).toBe('unknown')
  })
  it('同版本同账号的重复记录被原子预留检查阻止', async () => {
    const item = run(); await saveSyncRun(item)
    await expect(reserveSyncRun({ ...item, id: crypto.randomUUID() })).rejects.toThrow('相同版本')
  })
  it('并行预留两个任务时只允许一个进入投递', async () => {
    const first = run(); first.results[0]!.status = 'queued'
    const second = run(); second.results[0]!.status = 'queued'
    const results = await Promise.allSettled([reserveSyncRun(first), reserveSyncRun(second)])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
  })
})
