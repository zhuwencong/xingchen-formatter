import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import Placeholder from '@tiptap/extension-placeholder'
import { generateHTML, generateJSON, type JSONContent } from '@tiptap/vue-3'

export const AssetImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      assetId: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('data-asset-id'),
        renderHTML: (attributes: Record<string, unknown>) => attributes.assetId ? { 'data-asset-id': attributes.assetId } : {},
      },
    }
  },
})

export function editorExtensions() {
  return [
    StarterKit.configure({ link: { openOnClick: false, autolink: false } }),
    AssetImage.configure({ allowBase64: false }),
    TableKit.configure({ table: { resizable: false } }),
    Placeholder.configure({ placeholder: '把 Word、公众号或网页里的文章粘贴到这里，开始整理。' }),
  ]
}

export function documentToHtml(content: JSONContent): string {
  return generateHTML(content, editorExtensions())
}

export function htmlToDocument(html: string): JSONContent {
  return generateJSON(html, editorExtensions())
}

export function visitImages(content: JSONContent, visit: (node: JSONContent) => void): void {
  if (content.type === 'image') visit(content)
  content.content?.forEach(node => visitImages(node, visit))
}

/** Only asset IDs are persisted; object URLs belong to a single page lifetime. */
export function canonicalDocument(content: JSONContent): JSONContent {
  const result = JSON.parse(JSON.stringify(content)) as JSONContent
  visitImages(result, node => {
    if (node.attrs?.assetId) node.attrs.src = ''
  })
  return result
}
