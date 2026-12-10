/// <reference types="vite/client" />
declare module 'juice/client' {
  const juice: { inlineContent: (html: string, css: string, options?: Record<string, unknown>) => string }
  export default juice
}
declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown'
  export const gfm: TurndownService.Plugin
}
