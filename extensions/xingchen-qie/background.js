const origins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5174', 'http://127.0.0.1:5174', 'http://localhost:5175', 'http://127.0.0.1:5175'])
const editorUrl = 'https://om.qq.com/main/creation/article'
const jobs = new Map()
let saving = false
function fromApp(sender) {
  try { return sender.frameId === 0 && origins.has(new URL(sender.url).origin) } catch { return false }
}
async function auth() {
  const response = await fetch('https://om.qq.com/maccountsetting/basicinfo/?relogin=1', { credentials: 'include', signal: AbortSignal.timeout(15000) })
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) return { isAuthenticated: false }
  const body = await response.json()
  const info = body?.response?.code === 0 ? body?.data?.cpInfo : null
  return info?.mediaId && info?.mediaName ? { isAuthenticated: true, userId: String(info.mediaId), username: String(info.mediaName) } : { isAuthenticated: false }
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === 'XC_QIE_PROGRESS') {
    if (sender.url?.startsWith('https://om.qq.com/') && jobs.get(message.id)?.tabId === sender.tab?.id) jobs.get(message.id).progress(message.progress)
    return false
  }
  if (!fromApp(sender)) return false
  if (message?.type === 'XC_QIE_PING') { respond({ ok: true, version: chrome.runtime.getManifest().version }); return false }
  if (message?.type === 'XC_QIE_AUTH') { auth().then(result => respond({ ok: true, result })).catch(() => respond({ ok: false })); return true }
  return false
})
chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'XC_QIE_SAVE' || !fromApp(port.sender)) { port.disconnect(); return }
  let started = false
  const send = (kind, data) => { try { port.postMessage({ kind, data }) } catch {} }
  port.onMessage.addListener(async message => {
    if (message.type !== 'SAVE_DRAFT' || started) return
    started = true
    let id = ''
    let ownsSave = false
    try {
      if (saving) throw new Error('另一条企鹅号任务仍在运行，请先核对官网。')
      const payload = message.payload
      id = message.id
      if (!/^[\w-]{10,80}$/.test(id) || !payload?.accountId || payload.post?.draftOnly !== true || payload.post?.isAutoPublish !== false || typeof payload.post?.title !== 'string' || typeof payload.post?.content !== 'string' || payload.post.content.length > 25 * 1024 * 1024) throw new Error('企鹅号草稿任务格式不正确。')
      saving = true; ownsSave = true
      const account = await auth()
      if (!account.isAuthenticated || account.userId !== payload.accountId) throw new Error('企鹅号登录账号发生变化，请返回星辰页面重新检测。')
      send('progress', { stage: 'preparing' })
      // Always use a newly opened editor; never overwrite an existing browser tab.
      const tab = await chrome.tabs.create({ url: editorUrl, active: true })
      jobs.set(id, { tabId: tab.id, progress: data => send('progress', data) })
      const deadline = Date.now() + 35000
      while (Date.now() < deadline) {
        const current = await chrome.tabs.get(tab.id)
        if (current.status === 'complete') break
        await new Promise(resolve => setTimeout(resolve, 300))
      }
      const current = await chrome.tabs.get(tab.id)
      if (!current.url?.startsWith('https://om.qq.com/main/creation/article')) throw new Error('请先在企鹅号官网完成登录，再返回重新检测。')
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: ['qie-engine.js'] })
      const output = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: (data, requestId) => window.__xingchenQieDraft(data, requestId), args: [payload, id] })
      send('result', { ok: true, result: output[0]?.result || { status: 'review', message: '编辑器没有返回最终结果，请在官网核对。' } })
    } catch (error) { send('result', { ok: false, result: { status: 'review', message: error instanceof Error ? error.message : '企鹅号操作未完成，请在官网核对。' } }) }
    finally { if (id) jobs.delete(id); if (ownsSave) saving = false }
  })
})
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: 'http://localhost:5173/' }))
