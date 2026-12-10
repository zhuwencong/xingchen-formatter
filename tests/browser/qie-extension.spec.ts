import { test, expect, chromium, type BrowserContext, type Page, type Worker } from '@playwright/test'
import { build } from 'vite'
import path from 'node:path'
import fs from 'node:fs/promises'

const runtimeRoot = path.resolve('.runtime/qie-qa')
let bundle = ''
let context: BrowserContext
let worker: Worker
let app: Page
let profile = ''
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5CkAAAAASUVORK5CYII='
let mode = 'saved'
const editorPages: Page[] = []
const replies: unknown[] = []

test.beforeAll(async () => {
  const output = await build({ configFile: false, logLevel: 'silent', build: { write: false, minify: false, lib: { entry: path.resolve('tests/fixtures/qie-editor.ts'), name: 'QieFixture', formats: ['iife'] } } })
  const first = Array.isArray(output) ? output[0]! : output
  if (!('output' in first)) throw new Error('测试编辑器没有生成可执行内容。')
  const chunk = first.output.find(item => item.type === 'chunk')
  if (!chunk || chunk.type !== 'chunk') throw new Error('测试编辑器没有生成脚本。')
  bundle = chunk.code
})

test.beforeEach(async ({ baseURL }) => {
  mode = 'saved'; editorPages.length = 0
  profile = path.join(runtimeRoot, crypto.randomUUID())
  const extensionPath = path.resolve('extensions/xingchen-qie')
  context = await chromium.launchPersistentContext(profile, { executablePath: process.env.XINGCHEN_CHROMIUM_PATH, channel: 'chromium', headless: true, args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`], viewport: { width: 1200, height: 900 } })
  worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  await worker.evaluate(() => {
    const original = fetch
    self.fetch = async (input, options) => String(input).includes('/maccountsetting/basicinfo/') ? new Response(JSON.stringify({ response: { code: 0 }, data: { cpInfo: { mediaId: 'qie-qa-account', mediaName: '模拟企鹅号', mobile: 'NEVER_RETURN_THIS' } } }), { headers: { 'Content-Type': 'application/json' } }) : original(input, options)
    // Let the test controller attach before the first navigation so all official
    // requests are intercepted. Production tabs.create is not changed.
    const chromeApi = (self as any).chrome
    const createTab = chromeApi.tabs.create.bind(chromeApi.tabs)
    chromeApi.tabs.create = async (options: { url: string; active: boolean }) => {
      ;(self as any).__qaPageAttached = false
      const tab = await createTab({ ...options, url: 'about:blank' })
      const deadline = Date.now() + 5000
      while (!(self as any).__qaPageAttached && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50))
      return chromeApi.tabs.update(tab.id, { url: options.url })
    }
  })
  await context.route('https://om.qq.com/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/main/creation/article') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="zh"><meta charset="utf-8"><body><h1>企鹅号模拟编辑器 · 自动测试</h1><div id="omEditorTitle"><span contenteditable="true" data-placeholder="请输入标题（5-64个字）"></span></div><div id="body"></div><ul><li><button class="omui-button" id="publish">发布</button></li><li><button class="omui-button" id="save">存草稿</button></li></ul><script>window.__qieMode=${JSON.stringify(mode)}</script><script src="/qa-bundle.js"></script></body></html>` })
    if (url.pathname === '/qa-bundle.js') return route.fulfill({ contentType: 'text/javascript', body: bundle })
    if (url.pathname === '/maccountsetting/basicinfo/') return route.fulfill({ json: { response: { code: 0 }, data: { cpInfo: { mediaId: mode === 'changed-at-save' ? 'different' : 'qie-qa-account' } } } })
    if (url.pathname === '/article/upload') return route.fulfill({ json: { url: 'https://om.qq.com/qa-images/test.png' } })
    if (url.pathname === '/qa-images/test.png') return route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') })
    if (url.pathname === '/article/save') return route.fulfill({ json: { response: { code: 0 }, data: mode === 'no-id' ? {} : { articleId: 'qa-draft-123' } } })
    return route.abort()
  })
  context.on('page', page => { editorPages.push(page); if (app) void worker.evaluate(() => { (self as any).__qaPageAttached = true }).catch(() => {}) })
  app = await context.newPage()
  await app.route('**/__qie_qa.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><p>星辰企鹅号扩展隔离测试</p>' }))
  await app.goto(new URL('/__qie_qa.html', baseURL).href)
  await expect.poll(async () => (await request('PING') as { ok?: boolean }).ok).toBe(true)
  editorPages.length = 0
})

test.afterEach(async () => {
  await context?.close()
  // The random test profile is always verified inside this task's own QA directory.
  const resolved = path.resolve(profile)
  if (resolved.startsWith(runtimeRoot + path.sep)) await fs.rm(resolved, { recursive: true, force: true, maxRetries: 3 })
})
test.afterAll(async () => {
  await fs.mkdir('test-results/verification', { recursive: true })
  await fs.writeFile('test-results/verification/qie-extension-simulation_20261118.json', JSON.stringify({ date: '2026-11-18', realExtensionLoaded: true, editor: 'Simulated official page with real ProseMirror', backend: 'Simulated responses, no real account or platform writes', results: replies }, null, 2))
})

async function request(method: string, payload?: unknown): Promise<any> {
  return app.evaluate(({ method, payload }) => new Promise(resolve => {
    const id = crypto.randomUUID()
    const listener = (event: MessageEvent) => {
      if (event.source === window && event.data?.source === 'xingchen-qie-extension' && event.data.id === id && event.data.kind === 'result') { window.removeEventListener('message', listener); clearTimeout(timer); resolve(event.data.data) }
    }
    const timer = setTimeout(() => { window.removeEventListener('message', listener); resolve({ error: 'test-timeout' }) }, 45000)
    window.addEventListener('message', listener)
    window.postMessage({ source: 'xingchen-qie-page', id, method, payload }, location.origin)
  }), { method, payload })
}
function payload(content = '<p>第一段文字</p><h2>正文标题</h2><p>第二段<strong>加粗</strong></p>') {
  return { accountId: 'qie-qa-account', post: { title: '企鹅号草稿接入测试', content, markdown: '', thumb: '', draftOnly: true, isAutoPublish: false } }
}

test('真实扩展隔离测试：账号仅返回身份字段，原图传入真实 ProseMirror 并只存草稿', async () => {
  const auth = await request('AUTH')
  expect(auth.result.userId).toBe('qie-qa-account')
  expect(JSON.stringify(auth)).not.toContain('NEVER_RETURN_THIS')
  const result = await request('SAVE_DRAFT', payload(`<p>图片之前</p><img src="data:image/png;base64,${png}"><p>中间说明</p><img src="data:image/png;base64,${png}"><p>图片之后</p>`))
  replies.push({ case: 'file-image-save', reply: result })
  expect(result.result.status).toBe('saved')
  expect(result.result.receipt).toBe('qie-save-response')
  expect(result.result.draftId).toBe('qa-draft-123')
  const state = await editorPages[0]!.evaluate(() => window.__qieFixture)
  expect(state.saved).toBe(1); expect(state.published).toBe(0)
  expect(state.images[0]?.type).toBe('image/png')
  expect(state.images).toHaveLength(2)
  expect(state.fileBytes).toEqual(Array.from(Buffer.from(png, 'base64')))
  expect(state.savedHtml).toMatch(/图片之前[\s\S]*https:\/\/om.qq.com\/qa-images\/test.png[\s\S]*中间说明[\s\S]*https:\/\/om.qq.com\/qa-images\/test.png[\s\S]*图片之后/)
  expect(state.savedHtml).not.toMatch(/data:image|blob:|XCIMAGE/)
  await editorPages[0]!.screenshot({ path: 'test-results/verification/qie-extension-simulation_20261118.png', fullPage: true })
})

test('真实扩展隔离测试：官网恢复旧稿时停止且不覆盖', async () => {
  mode = 'restored'
  const result = await request('SAVE_DRAFT', payload())
  replies.push({ case: 'restore-guard', reply: result })
  expect(result.result.status).toBe('review')
  expect(result.result.message).toContain('没有覆盖')
  const state = await editorPages[0]!.evaluate(() => ({ ...window.__qieFixture, text: document.querySelector('.ProseMirror')!.textContent }))
  expect(state.text).toBe('已有草稿，请保留'); expect(state.saved).toBe(0); expect(state.published).toBe(0)
})

test('真实扩展隔离测试：官网仍有恢复旧稿提示时不填入新文章', async () => {
  mode = 'restore-prompt'
  const result = await request('SAVE_DRAFT', payload())
  replies.push({ case: 'restore-prompt-guard', reply: result })
  expect(result.result.message).toContain('没有覆盖')
  expect(await editorPages[0]!.evaluate(() => document.querySelector('.ProseMirror')!.textContent)).toBe('')
})

test('真实扩展隔离测试：连续并发任务不会解除正在运行的任务锁', async () => {
  const first = request('SAVE_DRAFT', payload())
  await expect.poll(() => editorPages.length).toBe(1)
  const second = await request('SAVE_DRAFT', payload())
  const third = await request('SAVE_DRAFT', payload())
  expect(second.result.message).toContain('另一条企鹅号任务')
  expect(third.result.message).toContain('另一条企鹅号任务')
  const completed = await first
  expect(completed.result.status).toBe('saved')
  expect(editorPages).toHaveLength(1)
  replies.push({ case: 'concurrent-guard', results: [completed, second, third] })
})

test('真实扩展隔离测试：存稿前账号改变时不点保存或发布', async () => {
  mode = 'changed-at-save'
  const result = await request('SAVE_DRAFT', payload())
  replies.push({ case: 'account-guard', reply: result })
  expect(result.result.status).toBe('review')
  expect(result.result.message).toContain('账号发生变化')
  expect(await editorPages[0]!.evaluate(() => window.__qieFixture.saved + window.__qieFixture.published)).toBe(0)
})

test('真实扩展隔离测试：只返回普通成功但没有草稿编号时保留待核对', async () => {
  mode = 'no-id'
  const result = await request('SAVE_DRAFT', payload())
  replies.push({ case: 'missing-id', reply: result })
  expect(result.result.status).toBe('review')
  expect(result.result.message).toContain('未取得')
  expect(await editorPages[0]!.evaluate(() => window.__qieFixture.published)).toBe(0)
})

test('真实扩展隔离测试：识别 XHR 保存回执，远程外链图不会假装上传完成', async () => {
  mode = 'xhr'
  const saved = await request('SAVE_DRAFT', payload())
  expect(saved.result.status).toBe('saved')
  const blocked = await request('SAVE_DRAFT', payload('<p>原稿</p><img src="https://example.com/remote.png">'))
  replies.push({ case: 'xhr-save', reply: saved }, { case: 'remote-image-guard', reply: blocked })
  expect(blocked.result.status).toBe('review')
  expect(blocked.result.message).toContain('实际图片文件')
})
