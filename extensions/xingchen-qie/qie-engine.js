/* Runs only in the newly opened official editor. No publish action is exposed. */
(() => {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
  const normalize = text => String(text || '').normalize('NFC').replace(/[\s\u200b-\u200d\ufeff]/g, '')
  async function until(read, timeout = 20000) {
    const end = Date.now() + timeout
    do { const value = read(); if (value) return value; await pause(150) } while (Date.now() < end)
    return null
  }
  function linear(root) {
    let text = ''
    const walk = node => {
      if (node.nodeType === Node.TEXT_NODE) { text += node.textContent; return }
      if (!(node instanceof Element) || /^(SCRIPT|STYLE|BUTTON)$/.test(node.tagName) || node.classList.contains('ProseMirror-separator')) return
      if (node.tagName === 'IMG') { text += '[IMAGE]'; return }
      if (node.getAttribute('contenteditable') === 'false' && !node.querySelector('img')) return
      for (const child of node.childNodes) walk(child)
    }
    walk(root)
    return normalize(text)
  }
  function sourceHtml(html, requestId) {
    const source = new DOMParser().parseFromString(html, 'text/html').body
    source.querySelectorAll('script,style,iframe,object,embed,form,input,button,svg,math').forEach(node => node.remove())
    source.querySelectorAll('*').forEach(node => {
      for (const attr of Array.from(node.attributes)) if (!['src', 'alt', 'href', 'style', 'colspan', 'rowspan'].includes(attr.name)) node.removeAttribute(attr.name)
      const href = node.getAttribute('href')
      if (href && !/^https?:\/\//i.test(href)) node.removeAttribute('href')
      const style = node.getAttribute('style')
      if (style && /url\s*\(|expression|@import|behavior/i.test(style)) node.removeAttribute('style')
    })
    const expected = linear(source)
    const images = Array.from(source.querySelectorAll('img'))
    if (images.length > 12) throw new Error('企鹅号单次接入最多处理 12 张正文图片，请拆分文章后重试。')
    const files = images.map((image, index) => {
      const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(image.getAttribute('src') || '')
      if (!match) throw new Error('企鹅号需要实际图片文件，请先在星辰的图片面板获取或补充所有原图。')
      const binary = atob(match[2])
      const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
      if (bytes.length > 16 * 1024 * 1024) throw new Error('企鹅号图片过大，请先压缩图片。')
      const marker = `XCIMAGE${requestId.replace(/-/g, '')}N${index}END`
      const file = new File([bytes], `xingchen-${index + 1}.${match[1].split('/')[1]}`, { type: match[1] })
      image.replaceWith(document.createTextNode(marker))
      return { file, marker }
    })
    return { html: source.innerHTML, expected, files }
  }
  function editorView(element) {
    const view = element.pmViewDesc?.view
    return view?.dom === element && typeof view.pasteHTML === 'function' ? view : null
  }
  function selectContents(element) {
    element.focus()
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    selection.removeAllRanges(); selection.addRange(range)
  }
  function pasteHtml(element, html) {
    selectContents(element)
    const view = editorView(element)
    if (view) { view.pasteHTML(html); return }
    const transfer = new DataTransfer()
    transfer.setData('text/html', html)
    transfer.setData('text/plain', new DOMParser().parseFromString(html, 'text/html').body.textContent || '')
    const accepted = !element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: transfer }))
    if (!accepted) document.execCommand('insertHTML', false, html)
    element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
  }
  function putTitle(element, title) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const proto = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, title)
      element.dispatchEvent(new Event('input', { bubbles: true })); element.dispatchEvent(new Event('change', { bubbles: true }))
    } else {
      selectContents(element)
      const view = editorView(element)
      if (view && typeof view.pasteText === 'function') view.pasteText(title)
      else document.execCommand('insertText', false, title)
      element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: title }))
    }
  }
  const titleText = element => 'value' in element ? element.value : element.textContent
  function markerRange(root, marker) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let node
    while ((node = walker.nextNode())) {
      const index = node.textContent.indexOf(marker)
      if (index >= 0) {
        const range = document.createRange()
        range.setStart(node, index); range.setEnd(node, index + marker.length)
        return range
      }
    }
    return null
  }
  function bodyDescription(body) {
    if (typeof body === 'string') return body
    if (body instanceof URLSearchParams) return body.toString()
    if (body instanceof FormData) return Array.from(body.entries()).filter(([, value]) => typeof value === 'string').map(([key, value]) => `${key}=${value}`).join('&')
    return ''
  }
  function watchSave(title, timeout = 30000) {
    let finish
    const promise = new Promise(resolve => { finish = resolve })
    const originalFetch = window.fetch
    const originalOpen = XMLHttpRequest.prototype.open
    const originalSend = XMLHttpRequest.prototype.send
    const requests = new WeakMap()
    let done = false
    const settle = result => {
      if (done) return
      done = true; clearTimeout(timer)
      if (window.fetch === observedFetch) window.fetch = originalFetch
      if (XMLHttpRequest.prototype.open === observedOpen) XMLHttpRequest.prototype.open = originalOpen
      if (XMLHttpRequest.prototype.send === observedSend) XMLHttpRequest.prototype.send = originalSend
      finish(result)
    }
    const timer = setTimeout(() => settle(null), timeout)
    const matches = (url, method, body) => {
      try {
        const parsed = new URL(url, location.href)
        if (parsed.origin !== 'https://om.qq.com' || method.toUpperCase() !== 'POST' || !/article|creation|draft|publish/i.test(parsed.pathname) || /upload|image|material|preview|check/i.test(parsed.pathname)) return false
        let decoded = bodyDescription(body)
        try { decoded = decodeURIComponent(decoded.replace(/\+/g, ' ')) } catch {}
        return decoded.includes(title) || bodyDescription(body).includes(title)
      } catch { return false }
    }
    const inspect = (body, url) => {
      const success = body?.response?.code === 0 || body?.code === 0 || body?.ret === 0 || body?.success === true
      if (!success) return
      const data = body.data || body
      const rawId = data.articleId ?? data.article_id ?? data.articleid ?? data.id ?? data.article?.id ?? data.article?.articleId
      if (typeof rawId === 'number' && !Number.isSafeInteger(rawId)) return
      const draftId = String(rawId || '')
      if (!/^[a-zA-Z0-9_-]{1,120}$/.test(draftId)) return
      const result = { status: 'saved', receipt: 'qie-save-response', draftId }
      for (const candidate of [data.editUrl, data.edit_url, data.draftUrl, location.href]) {
        try {
          const link = new URL(candidate)
          if (link.origin === 'https://om.qq.com' && /article|creation/.test(link.pathname) && ['id', 'articleId', 'article_id'].some(key => link.searchParams.get(key) === draftId)) { result.draftUrl = link.href; break }
        } catch {}
      }
      settle(result)
    }
    async function observedFetch(input, options) {
      let requestBody = options?.body
      if (requestBody == null && input instanceof Request) { try { requestBody = await input.clone().text() } catch {} }
      const response = await originalFetch.apply(this, arguments)
      try {
        const url = input instanceof Request ? input.url : String(input)
        const method = options?.method || (input instanceof Request ? input.method : 'GET')
        if (response.ok && matches(url, method, requestBody)) response.clone().json().then(value => inspect(value, url)).catch(() => {})
      } catch {}
      return response
    }
    function observedOpen(method, url) { requests.set(this, { method, url }); return originalOpen.apply(this, arguments) }
    function observedSend(body) {
      const request = requests.get(this)
      if (request && matches(request.url, request.method, body)) this.addEventListener('load', () => {
        if (this.status < 200 || this.status >= 300) return
        try { inspect(this.responseType === 'json' ? this.response : JSON.parse(this.responseText), request.url) } catch {}
      }, { once: true })
      return originalSend.apply(this, arguments)
    }
    window.fetch = observedFetch
    XMLHttpRequest.prototype.open = observedOpen
    XMLHttpRequest.prototype.send = observedSend
    return { promise, cancel: () => settle(null) }
  }

  window.__xingchenQieDraft = async (payload, requestId) => {
    let observer
    const progress = (stage, extra = {}) => document.dispatchEvent(new CustomEvent('xingchen-qie-progress', { detail: { id: requestId, stage, ...extra } }))
    try {
      if (location.origin !== 'https://om.qq.com' || location.pathname !== '/main/creation/article' || payload?.post?.draftOnly !== true || payload.post.isAutoPublish !== false) throw new Error('仅支持企鹅号官方新建图文草稿页面。')
      const title = payload.post.title.trim()
      if (Array.from(title).length < 5 || Array.from(title).length > 64) throw new Error('企鹅号标题需要 5–64 字，请返回星辰页面调整后重试。')
      const source = sourceHtml(payload.post.content, requestId)
      const controls = await until(() => {
        const titleNode = document.querySelector('#omEditorTitle span[data-placeholder], #omEditorTitle input, #omEditorTitle textarea')
        const titleRoot = titleNode?.closest('[contenteditable="true"]') || titleNode
        const body = document.querySelector('div.ProseMirror[contenteditable="true"]:not(#omEditorTitle):not(#omEditorTitle *)')
        return titleRoot && body && !titleRoot.contains(body) ? { title: titleRoot, body } : null
      })
      if (!controls) throw new Error('没有识别到企鹅号图文编辑器，请在已打开的官网页面核对。')
      // A fresh tab can restore another draft. Never clear or overwrite that draft.
      await pause(1000)
      const restorePrompt = document.querySelector('div.omui-countdowntip a')
      if (restorePrompt?.getClientRects().length) throw new Error('官网提示有上次编辑的草稿，本次没有覆盖。请先在官网处理提示后重新投递。')
      if (normalize(titleText(controls.title)) || linear(controls.body)) throw new Error('官网恢复了已有内容，本次没有覆盖。请先处理已有草稿，再重新投递。')
      progress('preparing')
      putTitle(controls.title, title)
      pasteHtml(controls.body, source.html)
      await pause(400)
      if (normalize(titleText(controls.title)) !== normalize(title)) throw new Error('标题未能完整写入，请在企鹅号页面核对。')
      for (const [index, image] of source.files.entries()) {
        progress('uploading', { current: index + 1, total: source.files.length })
        const range = markerRange(controls.body, image.marker)
        if (!range) throw new Error('正文图片位置未能保留，请在企鹅号编辑器核对。')
        controls.body.focus()
        const selection = window.getSelection()
        selection.removeAllRanges(); selection.addRange(range)
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const previousImages = new Set(controls.body.querySelectorAll('img'))
        const transfer = new DataTransfer(); transfer.items.add(image.file)
        controls.body.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: transfer }))
        const uploaded = await until(() => Array.from(controls.body.querySelectorAll('img')).find(node => !previousImages.has(node) && /^https:\/\//i.test(node.getAttribute('src') || '') && node.complete && node.naturalWidth > 0), 18000)
        if (!uploaded || markerRange(controls.body, image.marker)) throw new Error(`第 ${index + 1} 张图片没有确认上传完成，请在官网编辑器补充并核对。`)
      }
      if (linear(controls.body) !== source.expected || Array.from(controls.body.querySelectorAll('img:not(.ProseMirror-separator)')).some(image => !/^https:\/\//i.test(image.getAttribute('src') || ''))) throw new Error('官网正文或图片与原稿不一致，本次没有点击存草稿，请在编辑器核对。')
      const authResponse = await fetch('https://om.qq.com/maccountsetting/basicinfo/?relogin=1', { credentials: 'include', signal: AbortSignal.timeout(12000) })
      const auth = await authResponse.json()
      if (auth?.response?.code !== 0 || String(auth?.data?.cpInfo?.mediaId || '') !== payload.accountId) throw new Error('企鹅号账号发生变化，本次没有点击存草稿，请核对当前账号。')
      const buttons = Array.from(document.querySelectorAll('ul li button.omui-button, button'))
      const save = buttons.find(button => /^(?:存草稿|保存草稿|存为草稿)$/.test(button.textContent.trim()) && !button.disabled && button.getBoundingClientRect().width > 0)
      if (!save) throw new Error('没有找到可用的“存草稿”按钮，请在官网手动核对。')
      progress('saving')
      observer = watchSave(title)
      save.click()
      const receipt = await observer.promise
      return receipt || { status: 'review', message: '已点击官网存草稿，但未取得带草稿编号的保存回执，请先在官网核对。' }
    } catch (error) {
      return { status: 'review', message: error instanceof Error ? error.message : '企鹅号编辑未完成，请在官网核对。' }
    } finally { observer?.cancel() }
  }
})()
