import { spawn } from 'node:child_process'
import { mkdirSync, openSync, closeSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const url = 'http://localhost:5173'
async function health() {
  try {
    const result = await fetch('http://127.0.0.1:5173/__xingchen_health', { signal: AbortSignal.timeout(1500) })
    return (await result.json()).app === 'xingchen-formatter'
  } catch { return false }
}
if (!existsSync(path.join(project, 'dist', 'index.html'))) {
  console.error('缺少构建文件，请在项目目录运行 pnpm build。')
  process.exit(1)
}
if (!await health()) {
  mkdirSync(path.join(project, '.runtime'), { recursive: true })
  const log = openSync(path.join(project, '.runtime', 'server.log'), 'a')
  const child = spawn(process.execPath, [path.join(project, 'scripts', 'serve.mjs')], { cwd: project, detached: true, windowsHide: true, stdio: ['ignore', log, log] })
  child.unref(); closeSync(log)
  let ready = false
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 250))
    if (await health()) { ready = true; break }
  }
  if (!ready) { console.error('未能打开排版助手，5173 端口可能被占用。详情见 .runtime/server.log。'); process.exit(1) }
}
console.log(url)
if (!process.argv.includes('--no-browser')) {
  const child = process.platform === 'win32'
    ? spawn('cmd.exe', ['/c', 'start', '', url], { windowsHide: true, detached: true, stdio: 'ignore' })
    : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' })
  child.on('error', () => console.log(`请在浏览器打开 ${url}`)); child.unref()
}
