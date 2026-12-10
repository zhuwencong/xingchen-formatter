import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'
import { htmlRoot } from './sanitize'

export function htmlToMarkdown(html: string): string {
  const converter = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced', fence: '```', emDelimiter: '*', strongDelimiter: '**' })
  converter.use(gfm)
  // Editor tables can contain COLGROUP and block paragraphs. Serialize cells
  // explicitly rather than letting a plugin keep the entire table as raw HTML.
  converter.addRule('structuredTable', {
    filter: 'table',
    replacement: (_content, node) => {
      const rows = Array.from((node as HTMLTableElement).rows)
      if (!rows.length) return ''
      const width = Math.max(...rows.map(row => row.cells.length))
      const line = (row: HTMLTableRowElement) => '| ' + Array.from({ length: width }, (_, index) => {
        const cell = row.cells[index]
        return cell ? converter.turndown(cell.innerHTML).trim().replace(/\|/g, '\\|').replace(/\n+/g, '<br>') : ''
      }).join(' | ') + ' |'
      return '\n\n' + [line(rows[0]!), '| ' + Array(width).fill('---').join(' | ') + ' |', ...rows.slice(1).map(line)].join('\n') + '\n\n'
    },
  })
  converter.addRule('codeFences', {
    filter: node => node.nodeName === 'PRE',
    replacement: (_content, node) => {
      const element = node as HTMLElement
      const code = element.querySelector('code')
      const text = code?.textContent ?? element.textContent ?? ''
      const language = code?.getAttribute('data-language') || code?.getAttribute('lang') || /language-([\w+-]+)/.exec(code?.className ?? '')?.[1] || ''
      const runs = text.match(/`+/g) ?? []
      const fence = '`'.repeat(Math.max(3, ...runs.map(run => run.length + 1)))
      return `\n\n${fence}${language}\n${text.replace(/\n$/, '')}\n${fence}\n\n`
    },
  })
  converter.addRule('imageAlt', {
    filter: 'img',
    replacement: (_content, node) => {
      const image = node as HTMLImageElement
      const src = image.getAttribute('src') || ''
      const alt = (image.getAttribute('alt') || '').replace(/[\[\]\n]/g, ' ')
      return src ? `\n\n![${alt}](<${src.replace(/[<>\n]/g, '')}>)\n\n` : `\n\n[待补图：${alt || '图片'}]\n\n`
    },
  })
  const root = htmlRoot(html)
  root.querySelectorAll('table').forEach(table => {
    // GFM cannot express merged cells. Preserve every cell as labeled text instead.
    if (table.querySelector('[colspan]:not([colspan="1"]),[rowspan]:not([rowspan="1"])')) {
      const block = document.createElement('div')
      table.querySelectorAll('tr').forEach((row, index) => {
        const p = document.createElement('p')
        p.textContent = `第${index + 1}行：${Array.from(row.cells).map(cell => cell.textContent ?? '').join(' ｜ ')}`
        block.append(p)
      })
      table.replaceWith(block)
    } else {
      // Word may have no explicit header row. The first row becomes the GFM header.
      const first = table.querySelector('tr')
      if (first && !first.querySelector('th')) Array.from(first.cells).forEach(cell => {
        const th = document.createElement('th'); th.innerHTML = cell.innerHTML; cell.replaceWith(th)
      })
    }
  })
  return converter.turndown(root.innerHTML).trim() + '\n'
}
