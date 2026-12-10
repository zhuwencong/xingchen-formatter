(() => {
  document.addEventListener('xingchen-qie-progress', event => {
    const detail = event.detail
    if (!detail || !/^[\w-]{10,80}$/.test(detail.id) || !['preparing', 'uploading', 'saving'].includes(detail.stage)) return
    chrome.runtime.sendMessage({ type: 'XC_QIE_PROGRESS', id: detail.id, progress: { stage: detail.stage, current: Number(detail.current) || 0, total: Number(detail.total) || 0 } }).catch(() => {})
  })
})()
