// A simulated platform using real ProseMirror. It never contacts a real backend.
import { Schema, DOMParser } from '@tiptap/pm/model'
import { EditorState, Plugin } from '@tiptap/pm/state'
import { EditorView } from '@tiptap/pm/view'

declare global {
  interface Window {
    __qieMode: string
    __qieFixture: { saved: number; published: number; images: { name: string; type: string; size: number }[]; savedHtml?: string; fileBytes?: number[] }
  }
}
const schema = new Schema({
  nodes: {
    doc: { content: 'block+' }, text: { group: 'inline' },
    paragraph: { content: 'inline*', group: 'block', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
    heading: { attrs: { level: { default: 2 } }, content: 'inline*', group: 'block', parseDOM: [{ tag: 'h2', attrs: { level: 2 } }, { tag: 'h3', attrs: { level: 3 } }], toDOM: node => [`h${node.attrs.level}`, 0] },
    image: { inline: true, group: 'inline', attrs: { src: {} }, parseDOM: [{ tag: 'img[src]', getAttrs: node => ({ src: node.getAttribute('src') }) }], toDOM: node => ['img', { src: node.attrs.src }] },
    blockquote: { content: 'block+', group: 'block', parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
    bullet_list: { content: 'list_item+', group: 'block', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
    ordered_list: { content: 'list_item+', group: 'block', parseDOM: [{ tag: 'ol' }], toDOM: () => ['ol', 0] },
    list_item: { content: 'paragraph block*', parseDOM: [{ tag: 'li' }], toDOM: () => ['li', 0] },
    hard_break: { inline: true, group: 'inline', parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
    horizontal_rule: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
  },
  marks: {
    strong: { parseDOM: [{ tag: 'strong' }], toDOM: () => ['strong', 0] },
    em: { parseDOM: [{ tag: 'em' }], toDOM: () => ['em', 0] },
  },
})
window.__qieFixture = { saved: 0, published: 0, images: [] }
const initial = document.createElement('div')
if (window.__qieMode === 'restore-prompt') {
  const prompt = document.createElement('div'); prompt.className = 'omui-countdowntip'; prompt.innerHTML = '<span>上次编辑的草稿</span><a href="#">恢复草稿</a>'; document.body.append(prompt)
}
initial.innerHTML = window.__qieMode === 'restored' ? '<p>已有草稿，请保留</p>' : '<p></p>'
const view = new EditorView(document.querySelector('#body'), {
  state: EditorState.create({
    doc: DOMParser.fromSchema(schema).parse(initial),
    plugins: [new Plugin({ props: {
      handlePaste(editor, event) {
        const file = event.clipboardData?.files[0]
        if (!file) return false
        event.preventDefault()
        window.__qieFixture.images.push({ name: file.name, type: file.type, size: file.size })
        const bookmark = editor.state.selection.getBookmark()
        void file.arrayBuffer().then(async buffer => {
          window.__qieFixture.fileBytes = Array.from(new Uint8Array(buffer))
          const response = await fetch('/article/upload', { method: 'POST', body: new FormData() })
          const result = await response.json()
          const selection = bookmark.resolve(editor.state.doc)
          editor.dispatch(editor.state.tr.setSelection(selection).replaceSelectionWith(schema.nodes.image!.create({ src: result.url })))
        })
        return true
      },
    } })],
  }),
})
document.querySelector('#publish')!.addEventListener('click', () => { window.__qieFixture.published++ })
document.querySelector('#save')!.addEventListener('click', () => {
  window.__qieFixture.saved++
  window.__qieFixture.savedHtml = view.dom.innerHTML
  const body = JSON.stringify({ title: document.querySelector('#omEditorTitle')!.textContent, content: view.dom.innerHTML, status: 'draft' })
  if (window.__qieMode === 'xhr') {
    const request = new XMLHttpRequest(); request.open('POST', '/article/save'); request.setRequestHeader('Content-Type', 'application/json'); request.send(body)
  } else void fetch('/article/save', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } })
})
