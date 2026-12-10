import JSZip from 'jszip'
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const root = path.join(project, 'extensions', 'xingchen-qie')
const zip = new JSZip()
for (const file of await readdir(root)) zip.file(`星辰企鹅号草稿助手/${file}`, await readFile(path.join(root, file)))
zip.file('星辰企鹅号草稿助手/LICENSE', await readFile(path.join(project, 'LICENSE')))
const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
await mkdir(path.join(project, 'public', 'downloads'), { recursive: true })
await writeFile(path.join(project, 'public', 'downloads', 'xingchen-qie.zip'), buffer)
console.log('企鹅号专用扩展已整理到页面下载入口。')
