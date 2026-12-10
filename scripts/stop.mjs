try {
  const response = await fetch('http://127.0.0.1:5173/__xingchen_health', { signal: AbortSignal.timeout(1500) })
  const health = await response.json()
  if (health.app !== 'xingchen-formatter' || !Number.isInteger(health.pid) || health.pid <= 0 || health.pid === process.pid) throw new Error('当前端口不是本工具。')
  process.kill(health.pid, 'SIGTERM')
  console.log('星辰排版助手已关闭。')
} catch { console.log('没有发现正在运行的星辰排版助手。') }
