import type { ArticleDraft, ThemeConfig } from '../types'

export const themes: ThemeConfig[] = [
  { id: 'xingchen', name: '星辰青绿', description: '清爽、克制，适合产品与公司文章', accent: '#285c50', fontSize: 16, lineHeight: 1.85, background: '#f1f6f3' },
  { id: 'minimal', name: '留白简洁', description: '黑白层次，让内容成为主角', accent: '#252b35', fontSize: 16, lineHeight: 1.9, background: '#f5f5f4' },
  { id: 'business', name: '沉稳商务', description: '深蓝与清晰结构，适合方案和长文', accent: '#31567d', fontSize: 16, lineHeight: 1.8, background: '#f1f4f8' },
]

export function resolveTheme(draft: ArticleDraft): ThemeConfig {
  const preset = themes.find(theme => theme.id === draft.themeId) ?? themes[0]!
  const overrides = draft.themeOverrides ?? {}
  return {
    ...preset,
    accent: /^#[0-9a-f]{6}$/i.test(overrides.accent ?? '') ? overrides.accent! : preset.accent,
    fontSize: Math.min(22, Math.max(12, Number(overrides.fontSize) || preset.fontSize)),
    lineHeight: Math.min(2.4, Math.max(1.3, Number(overrides.lineHeight) || preset.lineHeight)),
  }
}

export function themeCss(theme: ThemeConfig, rich: boolean): string {
  const main = rich ? theme.accent : '#313842'
  return `
    section.article { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; font-size: ${theme.fontSize}px; line-height: ${theme.lineHeight}; color: #363d42; word-break: break-word; }
    p { margin: 0 0 18px; line-height: ${theme.lineHeight}; }
    h1 { font-size: 26px; line-height: 1.45; margin: 32px 0 18px; color: ${main}; font-weight: 700; }
    h2 { font-size: 21px; line-height: 1.5; margin: 30px 0 16px; color: ${main}; font-weight: 700; ${rich ? `border-left: 3px solid ${main}; padding-left: 12px;` : ''} }
    h3,h4,h5,h6 { font-size: 18px; line-height: 1.6; margin: 24px 0 12px; color: ${main}; font-weight: 650; }
    strong { font-weight: 700; ${rich ? `color: ${main};` : ''} }
    em { font-style: italic; } u { text-decoration: underline; } s { text-decoration: line-through; }
    blockquote { margin: 22px 0; border-left: 3px solid ${main}; padding: 14px 18px; background-color: ${theme.background}; color: #626d72; }
    blockquote p { margin: 0 0 6px; }
    ul,ol { margin: 12px 0 20px; padding-left: 25px; } li { margin-bottom: 7px; } li p { margin-bottom: 6px; }
    img { max-width: 100%; height: auto; display: block; margin: 22px auto; border-radius: 4px; }
    a { color: ${main}; text-decoration: underline; }
    pre { padding: 18px; margin: 20px 0; border-radius: 6px; background-color: #f3f5f4; line-height: 1.65; white-space: pre-wrap; word-break: break-word; font-size: 13px; }
    code { background-color: #f0f3f1; padding: 2px 4px; font-size: 13px; }
    pre code { padding: 0; background-color: #f3f5f4; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px; }
    td,th { border: 1px solid #dbe3df; padding: 10px 12px; text-align: left; vertical-align: top; }
    th { background-color: ${theme.background}; font-weight: 650; }
    hr { margin: 28px 0; border: 0; border-bottom: 1px solid #dce4df; }
    .hljs-keyword,.hljs-literal { color: #9948a2; } .hljs-string,.hljs-attr { color: #2f7752; }
    .hljs-number,.hljs-built_in { color: #b76c30; } .hljs-comment { color: #85938c; font-style: italic; }
    .hljs-title,.hljs-function { color: #366a9b; }
    .image-placeholder { padding: 18px; border: 1px solid #d6ded9; border-radius: 4px; color: #7c857f; background-color: #f7f9f7; text-align: center; }
    .source-note { font-size: 12px; color: #7a827c; word-break: break-all; }
    .code-fallback { white-space: pre-wrap; word-break: break-word; }
  `
}
