import { test, expect, type Page } from '@playwright/test'
import path from 'node:path'
import type { SyncPost } from '../../src/sync/types'

declare global { interface Window { __sourceSent?: SyncPost } }
const html = '<section style="padding:24px;background-color:#fff4ee;border-left:4px solid #b63e67;border-radius:12px"><h2 style="font-size:23px;color:#b63e67">已排版示意正文</h2><p style="font-size:20px;line-height:1.8;color:#b63e67;text-align:center">保留字号、颜色与边框</p><img style="width:32px;height:32px" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==" alt="示意小图"></section>'

async function importFormatted(page: Page) {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('button', { name: '导入壹伴排版', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '导入文章', exact: true })
  await dialog.getByRole('textbox', { name: /文章标题/ }).fill('已排版文章的导入检查')
  await dialog.getByRole('textbox', { name: '粘贴已排版正文', exact: true }).evaluate((element, html) => {
    const transfer = new DataTransfer(); transfer.setData('text/html', html)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  }, html)
  await expect(dialog.getByText('已读取排版正文，下方为导入前预览。')).toBeVisible()
  await dialog.getByRole('button', { name: '导入新草稿', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.tiptap')).toHaveAttribute('contenteditable', 'false')
}

test('保留排版导入、原图同步和本机恢复；模拟插件验证原样式进入草稿任务', async ({ page }) => {
  await page.addInitScript(() => {
    window.$syncer = {
      getAccounts(callback) { callback([]) },
      magicCall(data, callback) { callback({ result: { isAuthenticated: data.account.type === 'weixin', userId: 'wx-source-test', username: '排版模拟账号' } }) },
      addTask(task, progress, callback) {
        window.__sourceSent = task.post
        callback({ success: true })
        progress({ accounts: task.accounts.map(account => ({ ...account, status: 'done', editResp: { draftLink: 'https://mp.weixin.qq.com/cgi-bin/appmsg?appmsgid=source-test-123' } })) })
      },
    }
  })
  await importFormatted(page)
  const preview = page.frameLocator('iframe')
  const body = preview.getByText('保留字号、颜色与边框', { exact: true })
  expect(await body.evaluate(element => getComputedStyle(element).fontSize)).toBe('20px')
  expect(await body.evaluate(element => getComputedStyle(element).color)).toBe('rgb(182, 62, 103)')
  const frame = preview.locator('section').first()
  expect(await frame.evaluate(element => getComputedStyle(element).borderLeftWidth)).toBe('4px')
  expect(await frame.evaluate(element => getComputedStyle(element).borderLeftColor)).toBe('rgb(182, 62, 103)')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.locator('.tiptap')).toHaveAttribute('contenteditable', 'false')
  expect(await page.frameLocator('iframe').getByText('保留字号、颜色与边框', { exact: true }).evaluate(element => getComputedStyle(element).fontSize)).toBe('20px')
  await page.screenshot({ path: 'test-results/verification/yiban-source-layout_20261209.png', fullPage: true })
  await page.getByRole('button', { name: '同步草稿', exact: true }).click()
  await page.getByRole('checkbox', { name: '选择微信公众号', exact: true }).check()
  await page.getByRole('button', { name: '同步到所选草稿箱', exact: true }).click()
  await expect(page.locator('.sync-result.saved')).toHaveCount(1)
  const post = await page.evaluate(() => window.__sourceSent!)
  expect(post.content).toContain('font-size: 20px')
  expect(post.content).toContain('rgb(182, 62, 103)')
  expect(post.content).toContain('data:image/png;base64,')
  expect(post.content).not.toContain('blob:')
  expect(post.draftOnly).toBe(true)
})

test('来源排版的文章包在新浏览器中仍可恢复，切换主题编辑后不沿用旧正文', async ({ page, browser }) => {
  await importFormatted(page)
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出文章包', exact: true }).click()
  const archive = path.resolve('test-results/source-layout-roundtrip.zip')
  await (await downloading).saveAs(archive)
  const fresh = await browser.newContext()
  try {
    const restored = await fresh.newPage()
    await restored.goto('/')
    await expect(restored.getByText('已保存到本机')).toBeVisible()
    await restored.locator('input[type=file][accept^=".md"]').setInputFiles(archive)
    await expect(restored.getByLabel('文章标题', { exact: true })).toHaveValue('已排版文章的导入检查')
    await expect(restored.locator('.tiptap')).toHaveAttribute('contenteditable', 'false')
    expect(await restored.frameLocator('iframe').getByText('保留字号、颜色与边框', { exact: true }).evaluate(element => getComputedStyle(element).fontSize)).toBe('20px')
    await restored.getByRole('button', { name: '星辰主题排版', exact: true }).click()
    await expect(restored.locator('.tiptap')).toHaveAttribute('contenteditable', 'true')
    await restored.locator('.tiptap').fill('修改后的正文不会被旧排版覆盖')
    await expect(restored.locator('.source-mode-bar').getByRole('button', { name: '保留来源排版', exact: true })).toBeDisabled()
    await expect(restored.frameLocator('iframe').getByText('修改后的正文不会被旧排版覆盖', { exact: true })).toBeVisible()
  } finally { await fresh.close() }
})

test('只取得纯文字时不声称保留了壹伴排版', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('button', { name: '导入壹伴排版', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '导入文章', exact: true })
  await dialog.getByRole('textbox', { name: '粘贴已排版正文', exact: true }).evaluate(element => {
    const transfer = new DataTransfer(); transfer.setData('text/plain', '只有文字')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })
  await expect(dialog.getByText(/只取得了纯文字/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: '导入新草稿', exact: true })).toBeDisabled()
})

test('手填标题优先于原稿一级标题，重新导入不会沿用上篇来源地址', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('button', { name: '导入壹伴排版', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '导入文章', exact: true })
  await dialog.getByRole('textbox', { name: /文章标题/ }).fill('手填的新文章标题')
  await dialog.getByRole('textbox', { name: /文章来源地址/ }).fill('https://source.example/articles/post.html')
  await dialog.getByRole('textbox', { name: '粘贴已排版正文', exact: true }).evaluate(element => {
    const transfer = new DataTransfer()
    transfer.setData('text/html', '<section style="padding:24px"><h1>原稿一级标题</h1><p style="font-size:20px">已排好的正文</p></section>')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })
  await dialog.getByRole('button', { name: '导入新草稿', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('文章标题', { exact: true })).toHaveValue('手填的新文章标题')
  await expect(page.frameLocator('iframe').getByText('已排好的正文', { exact: true })).toBeVisible()
  await expect(page.frameLocator('iframe').getByText('原稿一级标题', { exact: true })).toHaveCount(0)
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('文章标题', { exact: true })).toHaveValue('手填的新文章标题')
  await page.getByRole('button', { name: '导入壹伴排版', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: /文章来源地址/ })).toHaveValue('')
  await expect(dialog.getByRole('textbox', { name: /文章标题/ })).toHaveValue('')
})

test('导入检查展示不支持的装饰，并在填写来源后正确预览懒加载相对图片', async ({ page }) => {
  await page.route('https://source.example/**', route => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64') }))
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('button', { name: '导入壹伴排版', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '导入文章', exact: true })
  await dialog.getByRole('textbox', { name: '粘贴已排版正文', exact: true }).evaluate(element => {
    const transfer = new DataTransfer()
    transfer.setData('text/html', '<section style="background-image:url(https://source.example/bg.png);padding:24px;border-left:4px solid #b63e67"><svg><text>装饰</text></svg><p style="font-size:20px;color:#b63e67">用于导入检查的示意正文</p><a href="../reference">相对参考链接</a><img src="placeholder.png" data-src="images/photo.png" alt="相对图片"></section>')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })
  const inspection = dialog.locator('.source-inspection')
  await expect(inspection).toContainText('1 处图片位置')
  await expect(inspection).toContainText('1 处 SVG、视频或嵌入内容不会带入')
  await expect(inspection).toContainText('1 处背景图片不会随正文导入')
  await expect(inspection).toContainText('2 处相对链接或图片需要下方的文章来源地址')
  await dialog.getByRole('textbox', { name: /文章来源地址/ }).fill('https://source.example/articles/post.html')
  await expect(inspection).not.toContainText('需要下方的文章来源地址')
  const preview = dialog.frameLocator('iframe[title="来源排版预览"]')
  await expect(preview.getByAltText('相对图片')).toHaveAttribute('src', 'https://source.example/articles/images/photo.png')
  await expect(preview.getByRole('link', { name: '相对参考链接' })).toHaveAttribute('href', 'https://source.example/reference')
  await expect(preview.locator('svg')).toHaveCount(0)
  await expect(preview.locator('section').first()).toHaveCSS('background-image', 'none')
  await page.screenshot({ path: 'test-results/verification/yiban-import-check_20261209.png', fullPage: true })
  await dialog.getByRole('button', { name: '导入新草稿', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.tiptap')).toHaveAttribute('contenteditable', 'false')
  await expect(page.frameLocator('iframe').getByRole('link', { name: '相对参考链接' })).toHaveAttribute('href', 'https://source.example/reference')
})
