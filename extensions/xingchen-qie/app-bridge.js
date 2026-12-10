(() => {
  const origins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5174', 'http://127.0.0.1:5174', 'http://localhost:5175', 'http://127.0.0.1:5175'])
  if (!origins.has(location.origin) || window !== window.top) return
  const respond = (id, kind, data) => window.postMessage({ source: 'xingchen-qie-extension', id, kind, data }, location.origin)
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin) return
    const message = event.data
    if (!message || message.source !== 'xingchen-qie-page' || !/^[\w-]{10,80}$/.test(message.id) || !['PING', 'AUTH', 'SAVE_DRAFT'].includes(message.method)) return
    if (message.method === 'SAVE_DRAFT') {
      const port = chrome.runtime.connect({ name: 'XC_QIE_SAVE' })
      let finished = false
      const heartbeat = setInterval(() => { try { port.postMessage({ type: 'KEEP_ALIVE' }) } catch { clearInterval(heartbeat) } }, 20000)
      port.onMessage.addListener(reply => {
        if (reply.kind === 'result') { finished = true; clearInterval(heartbeat) }
        respond(message.id, reply.kind, reply.data)
        if (finished) port.disconnect()
      })
      port.onDisconnect.addListener(() => {
        clearInterval(heartbeat)
        if (!finished) respond(message.id, 'result', { ok: false, result: { status: 'review', message: '企鹅号扩展连接中断，请先核对官网编辑器。' } })
      })
      port.postMessage({ type: 'SAVE_DRAFT', id: message.id, payload: message.payload })
    } else {
      chrome.runtime.sendMessage({ type: `XC_QIE_${message.method}` }, reply => respond(message.id, 'result', chrome.runtime.lastError ? { ok: false } : reply))
    }
  })
})()
