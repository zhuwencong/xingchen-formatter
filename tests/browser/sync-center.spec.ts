import { test, expect, type Page } from '@playwright/test'
import type { SyncPost, ConnectedAccount } from '../../src/sync/types'
import { syncTargets } from '../../src/sync/targets'
import { platformFixtureLinks } from '../fixtures/platform-links'
import JSZip from 'jszip'
import fs from 'node:fs/promises'

const nativeCount = syncTargets.filter(target => target.provider !== 'xingchen-qie').length

declare global {
  interface Window {
    __syncProbe?: { calls: { post: SyncPost; accounts: ConnectedAccount[] }[]; authCalls: number; mode: string }
  }
}

async function installProtocolFixture(page: Page, mode = 'saved') {
  await page.addInitScript(({ fixtureMode, count, links }) => {
    window.__syncProbe = { calls: [], authCalls: 0, mode: fixtureMode }
    window.$syncer = {
      versionNumber: 1001,
      getAccounts(callback) { callback(fixtureMode === 'cms' ? [{ type: 'cms_1800000000000', uid: 'blogger', title: 'blogger', displayName: '我的 WordPress', home: 'https://blog.example.com/' }] : []) },
      magicCall(data, callback) {
        const state = window.__syncProbe!
        state.authCalls++
        const changed = state.mode === 'account-changed' && state.authCalls > count
        if (state.mode === 'unsupported' && data.account.type === 'aliyun') { callback({ error: 'Platform not found' }); return }
        callback({ result: { isAuthenticated: true, userId: `fixture-${data.account.type}${changed ? '-changed' : ''}`, username: `测试账号-${data.account.type}` } })
      },
      addTask(task, onStatus, callback) {
        window.__syncProbe!.calls.push(task)
        callback({ success: true })
        if (window.__syncProbe!.mode === 'ack-only') return
        onStatus({ accounts: task.accounts.map(account => ({ ...account, status: 'uploading', msg: '上传图片 1/3' })) })
        setTimeout(() => onStatus({ accounts: task.accounts.map(account => ({ ...account, status: 'done', editResp: window.__syncProbe!.mode === 'no-link' ? null : { draftLink: links[account.type] } })) }), 150)
      },
    }
  }, { fixtureMode: mode, count: nativeCount, links: platformFixtureLinks })
}

async function openSync(page: Page) {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('button', { name: '同步草稿', exact: true }).click()
  await expect(page.getByRole('heading', { name: '平台草稿箱', exact: true })).toBeVisible()
}

test('没有插件时显示全部官方入口和两个扩展安装入口', async ({ page }) => {
  await openSync(page)
  await expect(page.getByText('还没有连接到同步插件', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '同步到所选草稿箱', exact: true })).toBeDisabled()
  await expect(page.getByRole('link', { name: '打开官方商店' })).toHaveAttribute('href', /chromewebstore\.google\.com/)
  await expect(page.locator('.sync-platform-card')).toHaveCount(syncTargets.length)
  await expect(page.getByRole('link', { name: '下载企鹅号专用扩展' })).toHaveAttribute('href', '/downloads/xingchen-qie.zip')
  await expect(page.locator('.sync-result.saved')).toHaveCount(0)
})

test('协议模拟验证：批量草稿、实际图片数据、结果链接、重复投递和刷新记录', async ({ page }) => {
  await installProtocolFixture(page)
  await openSync(page)
  await expect(page.locator('.sync-auth-status.connected')).toHaveCount(nativeCount)
  await page.getByRole('checkbox', { name: '选择微信公众号', exact: true }).check()
  await page.getByRole('checkbox', { name: '选择今日头条', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.saved')).toHaveCount(2)
  const calls = await page.evaluate(() => window.__syncProbe!.calls)
  expect(calls).toHaveLength(1)
  expect(calls[0]!.accounts.map(account => account.type)).toEqual(['weixin', 'toutiao'])
  expect(calls[0]!.post.draftOnly).toBe(true)
  expect(calls[0]!.post.isAutoPublish).toBe(false)
  expect(calls[0]!.post.content).toContain('data:image/png;base64,')
  expect(calls[0]!.post.content).not.toContain('blob:')
  await expect(page.getByRole('button', { name: '同步到所选草稿箱', exact: true })).toHaveText('同步到所选草稿箱')
  await page.getByRole('checkbox', { name: '选择微信公众号', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('已有本篇相同版本')
  expect(await page.evaluate(() => window.__syncProbe!.calls.length)).toBe(1)
  await page.reload()
  await page.getByRole('button', { name: '同步草稿', exact: true }).click()
  await expect(page.locator('.sync-result.saved')).toHaveCount(2)
  await expect(page.locator('.sync-result.saved a').first()).not.toHaveAttribute('href', /token=/)
})

test('协议模拟验证：任务受理不等于保存，刷新后标为结果待核对', async ({ page }) => {
  await installProtocolFixture(page, 'ack-only')
  await openSync(page)
  await page.getByRole('checkbox', { name: '选择微信公众号', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.getByRole('button', { name: '正在同步草稿', exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__syncProbe!.calls.length)).toBe(1)
  await expect(page.locator('.sync-result.saved')).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: '同步草稿', exact: true }).click()
  await expect(page.locator('.sync-result.unknown')).toHaveCount(1)
  await expect(page.locator('.sync-result.unknown')).toContainText('页面曾中断')
})

test('协议模拟验证：没有具体草稿地址时需要核对，用户可记录核对后再投递', async ({ page }) => {
  await installProtocolFixture(page, 'no-link')
  await openSync(page)
  await page.getByRole('checkbox', { name: '选择百家号', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.review')).toHaveCount(1)
  await expect(page.locator('.sync-result.saved')).toHaveCount(0)
  await page.getByRole('button', { name: '核对后重试', exact: true }).click()
  await expect(page.getByRole('button', { name: '记录核对结果，允许重试', exact: true })).toBeDisabled()
  await page.getByRole('checkbox', { name: '我已核对官网并确认原任务已结束，需要重新投递', exact: true }).check()
  await page.getByRole('button', { name: '记录核对结果，允许重试', exact: true }).click()
  await expect(page.locator('.sync-result.failed')).toContainText('用户已检查官网')
})

test('协议模拟验证：提交前账号变更时停止，不发给另一个账号', async ({ page }) => {
  await installProtocolFixture(page, 'account-changed')
  await openSync(page)
  await page.getByRole('checkbox', { name: '选择微信公众号', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('登录状态或账号发生变化')
  expect(await page.evaluate(() => window.__syncProbe!.calls.length)).toBe(0)
})

test('窄屏下全部官网入口与草稿操作可以使用', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openSync(page)
  await expect(page.getByText('还没有连接到同步插件', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await expect(page.getByRole('link', { name: '打开官网登录', exact: true })).toHaveCount(syncTargets.length)
  await page.screenshot({ path: 'test-results/verification/sync-all-mobile_20261118.png', fullPage: true })
})

test('协议模拟验证：知乎、掘金和 CSDN 加入同一草稿批次并识别具体地址', async ({ page }) => {
  await installProtocolFixture(page)
  await openSync(page)
  await expect(page.locator('.sync-auth-status.connected')).toHaveCount(nativeCount)
  for (const name of ['知乎', '掘金', 'CSDN']) await page.getByRole('checkbox', { name: `选择${name}`, exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.saved')).toHaveCount(3)
  expect(await page.evaluate(() => window.__syncProbe!.calls[0]!.accounts.map(item => item.type))).toEqual(['zhihu', 'juejin', 'csdn'])
  await page.screenshot({ path: 'test-results/verification/sync-all-protocol_20261118.png', fullPage: true })
})

async function installQieProtocolFixture(page: Page, mode: 'saved' | 'no-id' = 'saved') {
  await page.addInitScript(({ fixtureMode }) => {
    window.addEventListener('message', event => {
      if (event.source !== window || event.data?.source !== 'xingchen-qie-page') return
      const request = event.data
      const result = request.method === 'AUTH' ? { isAuthenticated: true, userId: 'qie-fixture', username: '企鹅号模拟账号' } : request.method === 'SAVE_DRAFT' ? { status: 'saved', receipt: 'qie-save-response', ...(fixtureMode === 'saved' ? { draftId: 'qie-fixture-001' } : {}) } : undefined
      window.postMessage({ source: 'xingchen-qie-extension', id: request.id, kind: 'result', data: { ok: true, result } }, location.origin)
    })
  }, { fixtureMode: mode })
}

test('协议模拟验证：只有企鹅号扩展时可独立同步，保存回执和编号留在记录', async ({ page }) => {
  await installQieProtocolFixture(page)
  await openSync(page)
  await expect(page.getByText('企鹅号专用扩展已连接', { exact: true })).toBeVisible()
  await expect(page.getByText('还没有连接到同步插件', { exact: true })).toBeVisible()
  await page.getByRole('checkbox', { name: '选择企鹅号', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.saved')).toContainText('qie-fixture-001')
  await expect(page.locator('.sync-result.saved a')).toHaveText('官网核对')
})

test('协议模拟验证：企鹅号缺少草稿编号时不显示已保存', async ({ page }) => {
  await installQieProtocolFixture(page, 'no-id')
  await openSync(page)
  await page.getByRole('checkbox', { name: '选择企鹅号', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.review')).toHaveCount(1)
  await expect(page.locator('.sync-result.saved')).toHaveCount(0)
})

test('协议模拟验证：两种插件可在一批任务中分别返回结果', async ({ page }) => {
  await installProtocolFixture(page)
  await installQieProtocolFixture(page, 'no-id')
  await openSync(page)
  await expect(page.locator('.sync-auth-status.connected')).toHaveCount(nativeCount + 1)
  for (const name of ['知乎', '企鹅号']) await page.getByRole('checkbox', { name: `选择${name}`, exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.saved')).toContainText('知乎')
  await expect(page.locator('.sync-result.review')).toContainText('企鹅号')
})

test('平台分类和搜索保留跨分类选择，可向新平台批量投递', async ({ page }) => {
  await installProtocolFixture(page)
  await openSync(page)
  await expect(page.locator('.sync-auth-status.connected')).toHaveCount(nativeCount)
  await page.getByRole('searchbox', { name: '搜索图文平台' }).fill('小红书')
  await expect(page.locator('.sync-platform-card')).toHaveCount(1)
  await expect(page.locator('.sync-local-badge')).toHaveText('本浏览器草稿')
  await page.getByRole('searchbox', { name: '搜索图文平台' }).fill('')
  await page.getByRole('button', { name: /^技术社区 / }).click()
  for (const name of ['博客园', '开源中国']) await page.getByRole('checkbox', { name: `选择${name}`, exact: true }).check()
  await page.getByRole('button', { name: /^综合媒体 / }).click()
  for (const name of ['搜狐号', '网易号', '大鱼号']) await page.getByRole('checkbox', { name: `选择${name}`, exact: true }).check()
  await expect(page.locator('.sync-catalog-heading')).toContainText('已选 5 个')
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.saved')).toHaveCount(5)
  expect(new Set(await page.evaluate(() => window.__syncProbe!.calls[0]!.accounts.map(account => account.type)))).toEqual(new Set(['cnblogs', 'oschina', 'sohu', 'netease', 'dayu']))
  await page.getByRole('button', { name: /^全部 / }).click()
  await page.locator('.sync-modal').evaluate(node => { node.scrollTop = 0 })
  await page.screenshot({ path: 'test-results/verification/sync-catalog-protocol_20261118.png', fullPage: true })
})

test('小红书本机长文和豆瓣通用入口保留核对状态', async ({ page }) => {
  await installProtocolFixture(page)
  await openSync(page)
  for (const name of ['小红书长文', '豆瓣日记']) await page.getByRole('checkbox', { name: `选择${name}`, exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.review')).toHaveCount(2)
  await expect(page.locator('.sync-result.saved')).toHaveCount(0)
  await expect(page.locator('.sync-result.review').filter({ hasText: '小红书长文' })).toContainText('本浏览器长文草稿')
  await expect(page.locator('.sync-result.review a').first()).toHaveText('官网核对')
})

test('抖音超长内容在投递前停止，不调用插件截断正文', async ({ page }) => {
  await installProtocolFixture(page)
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.locator('.tiptap').fill('长'.repeat(8100))
  await page.getByRole('button', { name: '同步草稿', exact: true }).click()
  await page.getByRole('checkbox', { name: '选择抖音图文', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('不会把长稿截断')
  expect(await page.evaluate(() => window.__syncProbe!.calls.length)).toBe(0)
})

test('当前插件缺少阿里云时不勾选该平台，其他平台仍能投递', async ({ page }) => {
  await installProtocolFixture(page, 'unsupported')
  await openSync(page)
  await expect(page.locator('.sync-auth-status.connected')).toHaveCount(nativeCount - 1)
  await expect(page.getByRole('checkbox', { name: '选择阿里云开发者社区', exact: true })).toBeDisabled()
  await page.getByRole('checkbox', { name: '只看已登录', exact: true }).check()
  await expect(page.locator('.sync-platform-card')).toHaveCount(nativeCount - 1)
  await page.getByRole('checkbox', { name: '选择微信公众号', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.saved')).toHaveCount(1)
})

test('独立博客读取配置、补齐图片链接后投递并恢复记录', async ({ page }) => {
  await installProtocolFixture(page, 'cms')
  await openSync(page)
  await expect(page.locator('.sync-auth-status.connected')).toHaveCount(nativeCount)
  await page.getByRole('button', { name: /^独立博客 / }).click()
  await page.getByRole('button', { name: '读取已配置的网站', exact: true }).click()
  await expect(page.getByRole('heading', { name: '我的 WordPress', exact: true })).toBeVisible()
  await page.getByRole('checkbox', { name: '选择我的 WordPress', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('图片面板补充已上传的图片链接')
  expect(await page.evaluate(() => window.__syncProbe!.calls.length)).toBe(0)
  await page.getByRole('button', { name: '关闭平台草稿箱', exact: true }).click()
  await page.locator('.sidebar').getByRole('button', { name: /文章图片/ }).click()
  const links = page.getByLabel('可发布图片链接（可选）', { exact: true })
  await expect(links).toHaveCount(3)
  for (let index = 0; index < 3; index++) await links.nth(index).fill(`https://blog.example.com/uploads/image-${index + 1}.png`)
  await page.locator('.drawer').getByRole('button', { name: /关闭/ }).click()
  await page.getByRole('button', { name: '同步草稿', exact: true }).click()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.review')).toContainText('我的 WordPress')
  const calls = await page.evaluate(() => window.__syncProbe!.calls)
  expect(calls).toHaveLength(1)
  expect(calls[0]!.accounts[0]!.type).toBe('cms_1800000000000')
  expect(calls[0]!.post.content).toContain('https://blog.example.com/uploads/image-1.png')
  expect(calls[0]!.post.content).not.toMatch(/data:image|blob:/)
  await page.reload()
  await page.getByRole('button', { name: '同步草稿', exact: true }).click()
  await expect(page.locator('.sync-result.review')).toContainText('我的 WordPress')
})

test('不安装插件也能下载 Hexo 和 Hugo 的独立草稿包', async ({ page }) => {
  await openSync(page)
  await page.getByRole('button', { name: /^独立博客 / }).click()
  for (const name of ['Hexo', 'Hugo']) {
    const pending = page.waitForEvent('download')
    await page.getByRole('button', { name: `下载 ${name} 草稿包`, exact: true }).click()
    const download = await pending
    const path = `test-results/verification/星辰排版助手_${name}示例草稿包_20261118.zip`
    await download.saveAs(path)
    const zip = await JSZip.loadAsync(await fs.readFile(path))
    const file = Object.keys(zip.files).find(file => file.endsWith('.md'))!
    expect(await zip.file(file)!.async('string')).toContain('draft: true')
  }
})

test('工作台可以选择新增平台，并生成相应正文', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('combobox', { name: '选择全部图文平台' }).selectOption('segmentfault')
  await expect(page.getByRole('button', { name: '复制 思否 SegmentFault Markdown', exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: '选择全部图文平台' }).selectOption('weibo')
  await expect(page.getByRole('button', { name: '复制到微博长文', exact: true })).toBeVisible()
})

test('缺少自动接入能力的平台可直接转到对应排版复制', async ({ page }) => {
  await installProtocolFixture(page, 'unsupported')
  await openSync(page)
  await expect(page.locator('.sync-auth-status.connected')).toHaveCount(nativeCount - 1)
  await page.getByRole('searchbox', { name: '搜索图文平台' }).fill('阿里云')
  await expect(page.locator('.sync-platform-card')).toHaveCount(1)
  await expect(page.locator('.sync-auth-status.unavailable')).toHaveText('当前插件未支持')
  await page.getByRole('button', { name: '排版与复制', exact: true }).click()
  await expect(page.getByRole('heading', { name: '平台草稿箱', exact: true })).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: '选择全部图文平台' })).toHaveValue('aliyun')
  await expect(page.getByRole('button', { name: '复制 阿里云开发者社区 Markdown', exact: true })).toBeVisible()
})
