import http from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const packageInfo = JSON.parse(await readFile(path.join(root, '..', 'package.json'), 'utf8'))
const port = Number(process.env.XINGCHEN_PORT || 5173)
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8' }
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url || '/', 'http://localhost')
    if (url.pathname === '/__xingchen_health') {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      response.end(JSON.stringify({ app: 'xingchen-formatter', version: packageInfo.version, pid: process.pid }))
      return
    }
    const pathname = decodeURIComponent(url.pathname)
    const filename = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`)
    if (!filename.startsWith(root + path.sep)) { response.writeHead(403); response.end(); return }
    if (!(await stat(filename)).isFile()) { response.writeHead(404); response.end(); return }
    const content = await readFile(filename)
    response.writeHead(200, { 'Content-Type': mime[path.extname(filename)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' })
    response.end(content)
  } catch { response.writeHead(404); response.end('Not found') }
})
server.on('error', error => { console.error(error.message); process.exitCode = 1 })
server.listen(port, '127.0.0.1', () => console.log(`星辰排版助手：http://localhost:${port}`))
process.on('SIGTERM', () => server.close())
process.on('SIGINT', () => server.close())
