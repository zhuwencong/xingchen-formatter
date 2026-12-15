<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EditorContent, useEditor, type JSONContent } from '@tiptap/vue-3'
import { ArrowDownToLine, ArrowRight, ArrowUpRight, Bold, BookOpen, Check, CheckCheck, ChevronDown, ClipboardPaste, Code2, Copy, Download, FileArchive, FileText, FolderOpen, ImagePlus, Images, Italic, LayoutTemplate, Link2, List, ListOrdered, LoaderCircle, Maximize2, Monitor, PanelLeftClose, Plus, Quote, Redo2, RotateCcw, ShieldCheck, Smartphone, Sparkles, Table2, Underline, Undo2, X, AlertCircle, Info, Settings2 } from 'lucide-vue-next'
import type { ArticleDraft, ImageAsset, RenderResult } from './types'
import { profiles } from './profiles'
import { platformGroups, syncTargets, targetGroup } from './sync/targets'
import { editorExtensions, canonicalDocument } from './core/editor'
import { emptyDraft, createSample } from './core/sample'
import { editorDocument, assetFromFile, previewUrl, usedAssets, fetchRemoteImage, releaseUnusedAssets } from './core/images'
import { themes, resolveTheme } from './core/theme'
import { characterCount } from './core/check'
import { importContent, splitArticleTitle } from './core/import'
import { renderArticle, previewPage, standaloneHtml } from './core/render'
import { httpUrl } from './core/sanitize'
import { loadDraft, listDrafts, saveDraft, draftSnapshot } from './core/storage'
import { buildArticlePackage, restoreArticlePackage, downloadBlob, safeFilename, buildImagePackage } from './core/export'
import { copyRichText, copyText } from './core/clipboard'
import SyncCenter from './components/SyncCenter.vue'
import { bindSourceLayout, canUseSourceLayout, cleanSourceLayout, inspectSourceLayout, isSourceLayout } from './core/source-layout'

const importFileLimitMB = { html: 25, markdown: 3 }
const bytesPerMB = 1024 * 1024

const draft = ref<ArticleDraft>(emptyDraft())
const activePlatform = ref('wechat')
const platform = computed(() => profiles.find(item => item.id === activePlatform.value) ?? profiles[0]!)
const quickProfiles = computed(() => profiles.filter((item, index) => index < 7 || item.id === activePlatform.value))
const profileGroups = platformGroups.map(group => ({ ...group, profiles: profiles.filter(profile => {
  const target = syncTargets.find(item => item.id === profile.id)
  return (target ? targetGroup(target) : 'sites') === group.id
}) }))
const theme = computed(() => resolveTheme(draft.value))
const sourceAvailable = computed(() => canUseSourceLayout(draft.value))
const preservingSource = computed(() => isSourceLayout(draft.value))
const loading = ref(true)
const saveState = ref<'saved' | 'pending' | 'saving' | 'failed'>('pending')
const recentDrafts = ref<ArticleDraft[]>([])
const panel = ref<'images' | 'checks' | 'themes' | 'drafts' | null>(null)
const sidebarVisible = ref(true)
const importOpen = ref(false)
const importMode = ref<'markdown' | 'html' | 'formatted'>('markdown')
const retainLayout = ref(false)
const importFiles = ref<File[]>([])
const importText = ref('')
const importName = ref('')
const importSource = ref('')
const importBusy = ref(false)
const formattedPreview = computed(() => previewPage(cleanSourceLayout(importText.value, importSource.value)))
const sourceInspection = computed(() => inspectSourceLayout(importText.value, importSource.value))
const importError = ref('')
const exportOpen = ref(false)
const sourceOpen = ref(false)
const syncOpen = ref(false)
const linkOpen = ref(false)
const linkUrl = ref('')
const previewWidth = ref<'phone' | 'tablet' | 'full'>('phone')
const previewMode = ref<'layout' | 'copy'>('layout')
const busy = ref('')
const toast = ref<{ text: string; type: 'success' | 'info' | 'error' } | null>(null)
const manualCopy = ref<{ html?: string; text: string } | null>(null)
const manualArea = ref<HTMLElement | HTMLTextAreaElement | null>(null)
const imageInput = ref<HTMLInputElement | null>(null)
const importInput = ref<HTMLInputElement | null>(null)
const replaceId = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined
let saveTimer: ReturnType<typeof setTimeout> | undefined
let saveQueue = Promise.resolve()
let revision = 0

function notify(text: string, type: 'success' | 'info' | 'error' = 'success') {
  toast.value = { text, type }
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = null }, type === 'error' ? 7000 : 4000)
}

const editor = useEditor({
  extensions: editorExtensions(),
  content: draft.value.document,
  editorProps: {
    attributes: { 'aria-label': '文章正文编辑区', class: 'article-editor' },
    handlePaste: (_view, event) => {
      const html = event.clipboardData?.getData('text/html') || ''
      const text = event.clipboardData?.getData('text/plain') || ''
      const files = Array.from(event.clipboardData?.files || [])
      if (!html && !text && !files.length) return false
      void pasteContent(html, text, files)
      return true
    },
    handleDrop: (_view, event, _slice, moved) => {
      if (moved) return false
      const files = Array.from(event.dataTransfer?.files || []).filter(file => file.type.startsWith('image/'))
      if (!files.length) return false
      void insertFiles(files)
      return true
    },
  },
  onUpdate: ({ editor: current }) => { draft.value.document = canonicalDocument(current.getJSON()) },
})

watch([preservingSource, loading, editor], ([preserving, opening, current]) => { current?.setEditable(!preserving && !opening, false) })

function openFormattedImport() {
  importMode.value = 'formatted'; retainLayout.value = true; importText.value = ''; importName.value = ''
  importSource.value = ''; importFiles.value = []; importError.value = ''; importOpen.value = true
}

function pasteFormatted(event: ClipboardEvent) {
  event.preventDefault()
  const html = event.clipboardData?.getData('text/html') || ''
  if (!html) { importError.value = '这次只取得了纯文字，无法保留原排版。请从壹伴编辑后的正文区域重新复制，或选择 HTML 文件导入。'; return }
  if (html.length > importFileLimitMB.html * bytesPerMB) { importError.value = `HTML 内容请控制在 ${importFileLimitMB.html} MB 以内。`; return }
  importText.value = html; importFiles.value = Array.from(event.clipboardData?.files || []); importError.value = ''
}

const output = computed<RenderResult>(() => renderArticle(draft.value, platform.value, previewMode.value === 'copy' ? 'copy' : 'preview'))
const clipboardOutput = computed(() => renderArticle(draft.value, platform.value, 'copy'))
const markdown = computed(() => renderArticle(draft.value, profiles.find(item => item.id === 'juejin')!, 'copy').markdown)
const assets = computed(() => usedAssets(draft.value))
const localOnlyCount = computed(() => assets.value.filter(asset => !httpUrl(asset.publishedSrc) && !httpUrl(asset.originalSrc)).length)
const missingCount = computed(() => assets.value.filter(asset => !asset.blob).length)
const warningCount = computed(() => output.value.checks.filter(item => item.level === 'warning').length)
const wordCount = computed(() => characterCount(editor.value?.getText() || ''))
const titleLength = computed(() => characterCount(draft.value.title))
const saveLabel = computed(() => ({ saved: '已保存到本机', pending: '等待保存', saving: '正在保存', failed: '保存失败，请导出备份' }[saveState.value]))
const previewDocument = computed(() => previewPage(output.value.html))

async function persistCurrent() {
  const ticket = revision
  const snapshot = draftSnapshot(draft.value)
  snapshot.updatedAt = Date.now()
  saveState.value = 'saving'
  saveQueue = saveQueue.catch(() => {}).then(async () => {
    try {
      await saveDraft(snapshot)
      recentDrafts.value = await listDrafts()
      if (draft.value.id === snapshot.id && revision === ticket) {
        saveState.value = 'saved'
        try { localStorage.setItem('xingchen-current-article', snapshot.id) } catch { /* IDB remains the primary storage. */ }
      }
    } catch {
      if (draft.value.id === snapshot.id) saveState.value = 'failed'
      notify('本机保存未成功，请先导出文章包备份。', 'error')
    }
  })
  await saveQueue
}

watch(draft, () => {
  if (loading.value) return
  revision++
  saveState.value = 'pending'
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { void persistCurrent() }, 650)
}, { deep: true })

async function flushSave() { clearTimeout(saveTimer); if (!loading.value) await persistCurrent() }

function syncEditor(preserveSelection = false) {
  const position = editor.value?.state.selection.from || 1
  editor.value?.commands.setContent(editorDocument(draft.value), { emitUpdate: false })
  if (preserveSelection && editor.value) {
    try { editor.value.commands.setTextSelection(Math.min(position, editor.value.state.doc.content.size - 1)) } catch { /* Selection is optional after replacing a node. */ }
  }
  releaseUnusedAssets(new Set(draft.value.assets.map(asset => asset.id)))
}

async function selectDraft(next: ArticleDraft) {
  const savePrevious = !loading.value
  loading.value = true
  clearTimeout(saveTimer)
  if (savePrevious) await persistCurrent()
  draft.value = next
  await nextTick()
  syncEditor()
  loading.value = false
  await persistCurrent()
  panel.value = null
}

async function newArticle() { await selectDraft(emptyDraft()); notify('已新建文章，之前的内容保存在草稿中。') }
async function openSavedDraft(id: string) {
  if (id === draft.value.id) { panel.value = null; return }
  const next = await loadDraft(id)
  if (next) await selectDraft(next)
}

async function loadSample() {
  try { await selectDraft(await createSample()); notify('已打开一篇新的排版示例。') } catch (error) { notify(errorMessage(error), 'error') }
}

function errorMessage(error: unknown) { return error instanceof Error ? error.message : '操作未完成，请重试。' }

function plainHtml(text: string): string {
  const holder = document.createElement('div')
  text.split(/\n\s*\n/).forEach(paragraph => {
    const p = document.createElement('p')
    paragraph.split('\n').forEach((line, index) => { if (index) p.append(document.createElement('br')); p.append(document.createTextNode(line)) })
    holder.append(p)
  })
  return holder.innerHTML
}

async function pasteContent(html: string, text: string, files: File[]) {
  try {
    const result = await importContent(html || plainHtml(text), 'html', draft.value.sourceUrl, files)
    draft.value.assets.push(...result.assets)
    draft.value.importNotes = [...new Set([...draft.value.importNotes, ...result.notes])]
    const fragment = editorDocument({ ...draft.value, document: result.document })
    editor.value?.chain().focus().insertContent(fragment.content || []).run()
    if (result.assets.length) notify(`已导入正文和 ${result.assets.length} 张图片的位置，请核对图片。`, 'info')
  } catch (error) { notify(errorMessage(error), 'error') }
}

async function insertFiles(files: File[]) {
  try {
    if (preservingSource.value && !replaceId.value) throw new Error('保留来源排版时，请在壹伴中增删图片后重新导入；已有图片可以在这里补充或替换原图。')
    // Validate the complete selection before mutating the article.
    const additions = files.map(file => assetFromFile(file, file.name))
    if (replaceId.value && additions[0]) {
      const asset = draft.value.assets.find(item => item.id === replaceId.value)
      if (asset) Object.assign(asset, { blob: additions[0].blob, status: 'local', originalSrc: '', publishedSrc: undefined, name: additions[0].name, error: undefined })
      syncEditor(true)
      notify('已补充原图，文章中的位置已保留。')
    } else {
      draft.value.assets.push(...additions)
      const content: JSONContent[] = additions.map(asset => ({ type: 'image', attrs: { src: previewUrl(asset), assetId: asset.id, alt: asset.alt } }))
      editor.value?.chain().focus().insertContent(content).run()
      notify(`已添加 ${additions.length} 张图片。`)
    }
  } catch (error) { notify(errorMessage(error), 'error') }
  finally { replaceId.value = ''; if (imageInput.value) imageInput.value.value = '' }
}

function chooseImages(id = '') { replaceId.value = id; if (imageInput.value) { imageInput.value.multiple = !id; imageInput.value.click() } }
async function onImages(event: Event) { await insertFiles(Array.from((event.target as HTMLInputElement).files || [])) }

async function obtainImage(asset: ImageAsset) {
  busy.value = asset.id
  try {
    asset.blob = await fetchRemoteImage(asset); asset.status = 'local'; asset.error = undefined
    syncEditor(true); notify('已获取并保存图片文件。')
  } catch { asset.error = '来源未允许获取，请选择原图补充。'; notify(asset.error, 'info') }
  finally { busy.value = '' }
}

async function importPastedText() {
  importBusy.value = true; importError.value = ''
  try {
    const mode = importMode.value === 'markdown' ? 'markdown' : 'html'
    const result = await importContent(importText.value, mode, importSource.value, importFiles.value)
    await flushSave()
    const next = emptyDraft()
    const separated = splitArticleTitle(result.document)
    next.title = importMode.value === 'formatted' && importName.value.trim() ? importName.value.trim() : separated.title || result.title || importName.value
    next.author = draft.value.author; next.themeId = draft.value.themeId
    next.sourceUrl = importSource.value; next.document = separated.document; next.assets = result.assets; next.importNotes = result.notes
    if (mode === 'html' && (retainLayout.value || importMode.value === 'formatted')) {
      next.sourceLayout = bindSourceLayout(next, result.sourceHtml, separated.title); next.layoutMode = 'source'
      if (!canUseSourceLayout(next)) throw new Error('来源正文与可分发内容没有完整对应，不能确认保留排版。请重新复制完整正文，或取消保留排版后导入。')
      next.importNotes.push('已保留常见行内样式；复杂模板、SVG、背景图片和目标平台限制仍需在官网草稿核对。')
    }
    await selectDraft(next)
    importOpen.value = false; importText.value = ''; importName.value = ''; importFiles.value = []; notify('已导入为新草稿，原文章仍保存在本机。')
  } catch (error) { importError.value = errorMessage(error) }
  finally { importBusy.value = false }
}

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  busy.value = 'import'
  try {
    if (/\.zip$/i.test(file.name)) { await selectDraft(await restoreArticlePackage(file)); notify('文章包已恢复为新草稿。') }
    else {
      const mode = /\.html?$/i.test(file.name) ? 'html' : 'markdown'
      const limit = importFileLimitMB[mode]
      const fileType = mode === 'html' ? 'HTML 文件' : '文本文件'
      if (file.size > limit * bytesPerMB) throw new Error(`${fileType}请控制在 ${limit} MB 以内。`)
      retainLayout.value = importMode.value === 'formatted'
      importMode.value = mode
      importFiles.value = []
      importName.value = file.name.replace(/\.[^.]+$/, '')
      importText.value = await file.text(); importError.value = ''; importOpen.value = true
    }
  } catch (error) { notify(errorMessage(error), 'error') }
  finally { input.value = ''; busy.value = '' }
}

async function exportPackage(imagesOnly = false) {
  exportOpen.value = false; busy.value = 'export'
  try {
    await flushSave()
    const blob = imagesOnly ? await buildImagePackage(draft.value) : await buildArticlePackage(draft.value)
    downloadBlob(blob, `${safeFilename(draft.value.title)}${imagesOnly ? '_图片与清单' : '_文章包'}.zip`)
    notify(missingCount.value ? `已导出，${missingCount.value} 张未取得文件的图片已列入清单。` : '已导出，图片与处理清单已包含在文件中。')
  } catch (error) { notify(errorMessage(error), 'error') }
  finally { busy.value = '' }
}

function exportSingle(format: 'html' | 'markdown') {
  exportOpen.value = false
  const text = format === 'markdown' ? (platform.value.output === 'markdown' ? clipboardOutput.value.markdown : markdown.value) : standaloneHtml(clipboardOutput.value.html, draft.value.title)
  downloadBlob(new Blob([text], { type: format === 'markdown' ? 'text/markdown;charset=utf-8' : 'text/html;charset=utf-8' }), `${safeFilename(draft.value.title)}_${platform.value.shortName}.${format === 'markdown' ? 'md' : 'html'}`)
  if (localOnlyCount.value) notify('本地图已保留补图位置；如需完整图片，请导出文章包。', 'info')
}

async function fallbackCopy(payload: { html?: string; text: string }) {
  manualCopy.value = payload
  await nextTick()
  selectManualCopy()
}

function selectManualCopy() {
  const element = manualArea.value
  if (element instanceof HTMLTextAreaElement) { element.focus(); element.select() }
  else if (element) {
    const range = document.createRange(); range.selectNodeContents(element)
    window.getSelection()?.removeAllRanges(); window.getSelection()?.addRange(range)
  }
}

async function copyCurrent() {
  const value = clipboardOutput.value
  const success = platform.value.output === 'markdown' ? await copyText(value.markdown) : await copyRichText(value.html, value.plainText)
  if (!success) { await fallbackCopy({ text: platform.value.output === 'markdown' ? value.markdown : value.plainText, ...(platform.value.output === 'html' ? { html: value.html } : {}) }); return }
  notify(localOnlyCount.value ? `正文已复制；${localOnlyCount.value} 张图片以补图位置保留，请下载后上传。` : '正文已复制，请到平台后台粘贴并核对。', localOnlyCount.value ? 'info' : 'success')
}

async function copyTitle() {
  if (!draft.value.title.trim()) { notify('请先填写文章标题。', 'info'); return }
  if (await copyText(draft.value.title)) notify('标题已复制。')
  else await fallbackCopy({ text: draft.value.title })
}

async function copyMarkdown() {
  if (await copyText(markdown.value)) notify('Markdown 已复制，本地图请按补图位置上传。')
  else await fallbackCopy({ text: markdown.value })
}

function setHeading(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (value === 'paragraph') editor.value?.chain().focus().setParagraph().run()
  else editor.value?.chain().focus().toggleHeading({ level: Number(value) as 1 | 2 | 3 }).run()
}

function applyLink() {
  const url = httpUrl(linkUrl.value)
  if (!url) { notify('请输入完整的 http 或 https 链接。', 'info'); return }
  editor.value?.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
  linkOpen.value = false; linkUrl.value = ''
}

function openPanel(value: typeof panel.value) { panel.value = panel.value === value ? null : value }
function dateLabel(timestamp: number) { return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(timestamp) }
function visibilitySave() { if (document.visibilityState === 'hidden') void flushSave() }

onMounted(async () => {
  try {
    recentDrafts.value = await listDrafts()
    let currentId = ''
    try { currentId = localStorage.getItem('xingchen-current-article') || '' } catch { /* Readable article storage can still work. */ }
    draft.value = recentDrafts.value.find(item => item.id === currentId) || recentDrafts.value[0] || await createSample()
    await nextTick(); syncEditor()
    loading.value = false
    await persistCurrent()
  } catch { loading.value = false; saveState.value = 'failed'; notify('无法读取本机草稿，当前仍可编辑和导出文章包。', 'info') }
  document.addEventListener('visibilitychange', visibilitySave)
})

onBeforeUnmount(() => {
  clearTimeout(saveTimer); clearTimeout(toastTimer)
  document.removeEventListener('visibilitychange', visibilitySave)
  editor.value?.destroy()
  releaseUnusedAssets(new Set())
})
</script>

<template>
  <div class="workspace" :class="{ 'sidebar-hidden': !sidebarVisible }">
    <aside class="sidebar">
      <a class="brand" href="#" @click.prevent="panel = null"><span class="brand-mark"><Sparkles :size="23" :stroke-width="1.7" /></span><span>星辰<span class="brand-sub">排版助手</span></span></a>
      <div class="sidebar-label">内容工作台</div>
      <button class="nav-item active" @click="panel = null"><LayoutTemplate :size="18" />文章排版<span class="nav-dot"></span></button>
      <button class="nav-item" :class="{ selected: panel === 'drafts' }" @click="openPanel('drafts')"><FolderOpen :size="18" />本机草稿<span class="nav-number">{{ recentDrafts.length }}</span></button>
      <button class="nav-item" :class="{ selected: panel === 'images' }" @click="openPanel('images')"><Images :size="18" />文章图片<span class="nav-number">{{ assets.length }}</span></button>
      <button class="nav-item" :class="{ selected: syncOpen }" @click="syncOpen = true"><ArrowUpRight :size="18" />平台草稿箱</button>
      <div class="sidebar-divider"></div>
      <div class="sidebar-label">排版主题 <button class="icon-button tiny" title="调整主题" @click="openPanel('themes')"><Settings2 :size="14" /></button></div>
      <button v-for="preset in themes" :key="preset.id" class="theme-nav" :class="{ selected: draft.themeId === preset.id }" @click="draft.layoutMode = 'theme'; draft.themeId = preset.id; draft.themeOverrides = {}"><span class="theme-dot" :style="{ background: preset.accent }"></span>{{ preset.name }}<Check v-if="draft.themeId === preset.id" :size="15" /></button>
      <div class="sidebar-tip"><BookOpen :size="19" /><p>把精力留给内容</p><span>从一份底稿，整理出<br>适合不同平台的正文。</span><button @click="loadSample">打开排版示例 <ArrowUpRight :size="14" /></button></div>
      <div class="local-note"><ShieldCheck :size="17" /><div>内容保存在这台电脑<span>导出文章包，随时备份</span></div></div>
      <div class="sidebar-footer"><span class="company-avatar">星</span><div>创客星辰<span>内部内容工具 · V0.4.1</span></div></div>
    </aside>

    <main class="main-area">
      <header class="topbar"><div class="breadcrumb"><button class="icon-button" title="收起或展开侧栏" @click="sidebarVisible = !sidebarVisible"><PanelLeftClose :size="18" /></button><span>内容工作台</span><span class="breadcrumb-slash">/</span><strong>文章排版</strong></div><div class="topbar-right"><span class="save-state" :class="saveState"><LoaderCircle v-if="saveState === 'saving'" class="spin" :size="14" /><CheckCheck v-else-if="saveState === 'saved'" :size="15" /><AlertCircle v-else-if="saveState === 'failed'" :size="15" /><span v-else class="status-dot"></span>{{ saveLabel }}</span><button class="button secondary small" :disabled="loading" @click="newArticle"><Plus :size="16" />新建文章</button></div></header>
      <div class="main-content">
        <section class="page-heading"><div><div class="eyebrow">让表达有序，让内容出彩</div><h1>一篇内容，各有好版式<span class="heading-star">✦</span></h1><p>粘贴文章，整理一次，再把合适的正文带到每个平台。</p></div><div class="heading-actions"><button class="button primary" @click="syncOpen = true"><ArrowUpRight :size="16" />同步草稿</button><button class="button secondary" @click="importOpen = true; importError = ''"><ArrowDownToLine :size="16" />导入文章</button><button class="button secondary" @click="openFormattedImport"><ClipboardPaste :size="16" />导入壹伴排版</button><div class="export-wrap"><button class="button primary" :disabled="busy === 'export'" @click="exportPackage()"><LoaderCircle v-if="busy === 'export'" class="spin" :size="16" /><FileArchive v-else :size="16" />导出文章包</button><button class="button primary export-chevron" title="更多导出方式" @click="exportOpen = !exportOpen"><ChevronDown :size="15" /></button><div v-if="exportOpen" class="dropdown export-menu"><button @click="exportSingle(platform.output === 'markdown' ? 'markdown' : 'html')"><FileText :size="16" />下载当前平台正文</button><button @click="exportSingle('markdown')"><Code2 :size="16" />下载 Markdown</button><button @click="exportPackage(true)"><Images :size="16" />下载图片与清单</button></div></div></div></section>

        <div class="workflow-strip"><span><b>01</b> 粘贴与整理</span><ArrowRight :size="14" /><span><b>02</b> 选择平台</span><ArrowRight :size="14" /><span><b>03</b> 复制正文 · 后台核对</span><span class="workflow-note">一份底稿，多平台图文分发</span></div>

        <section class="article-meta"><div class="meta-main"><label for="article-title">文章标题</label><input id="article-title" v-model="draft.title" :disabled="loading" placeholder="给这篇文章起个标题" maxlength="500" /><div class="title-meta"><span>{{ titleLength }} 字</span><span class="separator">·</span><span>标题独立复制，正文不会重复添加</span></div></div><button class="button text-button" @click="copyTitle"><Copy :size="15" />复制标题</button></section>

        <div v-if="draft.sourceLayout" class="source-mode-bar"><strong>排版方式</strong><button :class="{ active: preservingSource }" :disabled="!sourceAvailable" @click="draft.layoutMode = 'source'">保留来源排版</button><button :class="{ active: !preservingSource }" @click="draft.layoutMode = 'theme'">星辰主题排版</button><span>{{ preservingSource ? '正文按原排版分发，修改请在壹伴完成后重新导入。' : sourceAvailable ? '当前可以修改正文与主题。' : '正文已改动，需重新导入才能沿用原排版。' }}</span></div><div class="editor-grid">
          <section class="editor-panel panel-card">
            <div class="panel-header"><div class="panel-title"><span class="panel-icon"><FileText :size="17" /></span><strong>原稿编辑</strong><span class="subtle-tag">统一底稿</span></div><button class="icon-button" title="查看 Markdown" @click="sourceOpen = true"><Code2 :size="18" /></button></div>
            <p v-if="preservingSource" class="source-editor-notice">已保留导入排版。左侧仅核对正文，右侧查看版式；可以修改标题、补充原图，再同步草稿。</p><div v-if="!preservingSource" class="editor-toolbar" role="toolbar" aria-label="正文格式工具栏">
              <select aria-label="段落样式" @change="setHeading"><option value="paragraph">正文</option><option value="1">一级标题</option><option value="2">二级标题</option><option value="3">三级标题</option></select><span class="toolbar-divider"></span>
              <button :class="{ 'is-active': editor?.isActive('bold') }" title="加粗" aria-label="加粗" @mousedown.prevent @click="editor?.chain().focus().toggleBold().run()"><Bold :size="16" /></button><button :class="{ 'is-active': editor?.isActive('italic') }" title="斜体" aria-label="斜体" @mousedown.prevent @click="editor?.chain().focus().toggleItalic().run()"><Italic :size="16" /></button><button :class="{ 'is-active': editor?.isActive('underline') }" title="下划线" aria-label="下划线" @mousedown.prevent @click="editor?.chain().focus().toggleUnderline().run()"><Underline :size="16" /></button><span class="toolbar-divider"></span>
              <button title="无序列表" aria-label="无序列表" @mousedown.prevent @click="editor?.chain().focus().toggleBulletList().run()"><List :size="17" /></button><button title="有序列表" aria-label="有序列表" @mousedown.prevent @click="editor?.chain().focus().toggleOrderedList().run()"><ListOrdered :size="17" /></button><button title="引用" aria-label="引用" @mousedown.prevent @click="editor?.chain().focus().toggleBlockquote().run()"><Quote :size="16" /></button><span class="toolbar-divider"></span>
              <button title="插入链接" aria-label="插入链接" @mousedown.prevent @click="linkOpen = !linkOpen; linkUrl = editor?.getAttributes('link').href || ''"><Link2 :size="16" /></button><button title="插入图片" aria-label="插入图片" @mousedown.prevent @click="chooseImages()"><ImagePlus :size="17" /></button><button title="插入表格" aria-label="插入表格" @mousedown.prevent @click="editor?.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run()"><Table2 :size="16" /></button><button title="代码块" aria-label="代码块" @mousedown.prevent @click="editor?.chain().focus().toggleCodeBlock().run()"><Code2 :size="16" /></button><span class="toolbar-divider"></span>
              <button title="撤销" aria-label="撤销" @mousedown.prevent @click="editor?.chain().focus().undo().run()"><Undo2 :size="16" /></button><button title="重做" aria-label="重做" @mousedown.prevent @click="editor?.chain().focus().redo().run()"><Redo2 :size="16" /></button>
              <form v-if="linkOpen" class="link-popover" @submit.prevent="applyLink"><input v-model="linkUrl" aria-label="链接地址" placeholder="https://…" /><button class="button primary small" type="submit">确定</button><button class="icon-button" type="button" @click="linkOpen = false"><X :size="15" /></button></form>
            </div>
            <div class="editor-scroll" :style="{ '--article-accent': theme.accent }"><div v-if="loading" class="loading-state"><LoaderCircle class="spin" :size="26" />正在打开草稿…</div><EditorContent v-show="!loading" :editor="editor" /></div>
            <div class="panel-footer"><span><span class="small-green-dot"></span>可直接粘贴 Word / 网页内容</span><span>{{ wordCount.toLocaleString() }} 字 <span class="footer-divider">|</span> {{ assets.length }} 张图</span></div>
          </section>

          <section class="preview-panel panel-card">
            <div class="panel-header"><div class="panel-title"><span class="panel-icon"><LayoutTemplate :size="17" /></span><strong>平台预览</strong></div><button class="button text-button compact" @click="openPanel('themes')"><span class="tiny-color" :style="{ background: theme.accent }"></span>{{ preservingSource ? '保留来源排版' : theme.name }}<Settings2 :size="14" /></button></div>
            <div class="all-platform-picker"><label for="all-platforms">全部图文平台</label><select id="all-platforms" v-model="activePlatform" aria-label="选择全部图文平台"><optgroup v-for="group in profileGroups" :key="group.id" :label="group.name"><option v-for="item in group.profiles" :key="item.id" :value="item.id">{{ item.name }}</option></optgroup></select><span>{{ profiles.length }} 种输出</span></div>
            <div class="platform-tabs" role="tablist" aria-label="目标平台"><button v-for="item in quickProfiles" :key="item.id" role="tab" :aria-selected="activePlatform === item.id" :class="{ active: activePlatform === item.id }" @click="activePlatform = item.id"><span class="platform-dot" :style="{ background: item.color }"></span>{{ item.shortName }}</button></div>
            <div class="preview-tools"><div class="segmented"><button :class="{ active: previewMode === 'layout' }" @click="previewMode = 'layout'">排版效果</button><button :class="{ active: previewMode === 'copy' }" @click="previewMode = 'copy'">粘贴内容</button></div><div class="width-tools"><button :class="{ active: previewWidth === 'phone' }" title="手机宽度 375" aria-label="手机宽度" @click="previewWidth = 'phone'"><Smartphone :size="15" /></button><button :class="{ active: previewWidth === 'tablet' }" title="平板宽度 768" aria-label="平板宽度" @click="previewWidth = 'tablet'"><Monitor :size="16" /></button><button :class="{ active: previewWidth === 'full' }" title="适应宽度" aria-label="适应宽度" @click="previewWidth = 'full'"><Maximize2 :size="15" /></button></div></div>
            <div class="preview-scroll"><div class="preview-paper" :class="previewWidth"><div class="paper-caption"><span :style="{ color: platform.color }">{{ platform.name }}</span><span>{{ previewMode === 'copy' ? '待粘贴正文' : '排版效果' }}</span></div><iframe :key="draft.id" title="当前平台正文预览" sandbox="allow-same-origin" referrerpolicy="no-referrer" :srcdoc="previewDocument"></iframe></div></div>
            <div class="copy-area"><div class="copy-context"><span class="reference-badge">参考适配</span><span>{{ output.changes[0] || (platform.output === 'markdown' ? '保留代码围栏与基础表格' : '正文按当前平台格式整理') }}</span></div><button class="button copy-button" @click="copyCurrent"><Copy :size="17" />{{ platform.output === 'markdown' ? `复制 ${platform.shortName} Markdown` : `复制到${platform.shortName}` }}<ArrowUpRight :size="17" /></button><p><template v-if="localOnlyCount">{{ localOnlyCount }} 张本地图以补图位置复制，<button @click="exportPackage(true)">下载图片后上传</button>。</template><template v-else>粘贴后请在平台后台保存草稿并核对。</template></p></div>
          </section>
        </div>

        <section class="check-summary"><div class="check-summary-icon" :class="{ warning: warningCount }"><AlertCircle v-if="warningCount" :size="19" /><CheckCheck v-else :size="19" /></div><div><strong>{{ warningCount ? `${warningCount} 项需要留意` : '本地格式检查已完成' }}</strong><p>{{ output.checks.find(item => item.level === 'warning')?.text || '复制、导出前可以查看格式变化和图片状态。' }}</p></div><button class="button text-button" @click="openPanel('checks')">查看检查 <ArrowRight :size="15" /></button></section>
        <footer class="page-footer"><span>星辰排版助手 <span>·</span> 整理内容，也整理工作节奏</span><span>平台后台粘贴效果待实测</span></footer>
      </div>
    </main>

    <input ref="imageInput" class="hidden-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple @change="onImages" />
    <input ref="importInput" class="hidden-input" type="file" accept=".md,.markdown,.txt,.html,.htm,.zip" @change="onImportFile" />

    <SyncCenter :open="syncOpen" :article="draft" @close="syncOpen = false" @images="syncOpen = false; panel = 'images'" @preview="id => { activePlatform = id.startsWith('cms_') ? 'metaweblog' : id; syncOpen = false }" />

    <div v-if="panel" class="drawer-backdrop" @click.self="panel = null"><aside class="drawer"><header><div><span class="eyebrow">文章工作台</span><h2>{{ { images: '图片与素材', checks: '格式检查', themes: '主题与阅读样式', drafts: '本机草稿' }[panel] }}</h2></div><button class="icon-button" aria-label="关闭侧面板" @click="panel = null"><X :size="20" /></button></header>
      <template v-if="panel === 'images'"><p class="drawer-intro">图片按文章中的顺序排列。保存图片文件后，仍需在目标平台核对是否上传成功。</p><div class="drawer-actions"><button class="button primary small" @click="chooseImages()"><ImagePlus :size="16" />添加图片</button><button class="button secondary small" @click="exportPackage(true)"><Download :size="15" />图片与清单</button></div><div v-if="!assets.length" class="empty-state"><Images :size="32" /><p>这篇文章还没有图片</p><span>插入图片，或直接粘贴带图的文章。</span></div><article v-for="(asset, index) in assets" :key="asset.id" class="asset-card"><div class="asset-top"><strong>图{{ String(index + 1).padStart(2, '0') }}</strong><span :class="['asset-status', asset.blob ? 'local' : asset.status]">{{ asset.blob ? '已保存文件' : asset.status === 'remote' ? '仅有链接' : '需要补图' }}</span></div><div class="asset-preview"><img v-if="previewUrl(asset)" :src="previewUrl(asset)" :alt="asset.alt || `图${index + 1}`" referrerpolicy="no-referrer" @error="($event.target as HTMLImageElement).classList.add('image-failed')" /><span><Images :size="24" />图片预览</span></div><label>图片说明<input v-model="asset.alt" placeholder="补充这张图的说明" /></label><label>可发布图片链接（可选）<input v-model="asset.publishedSrc" type="url" placeholder="图片已上传后的 https:// 链接" /></label><p class="asset-source" :title="asset.originalSrc">{{ asset.originalSrc || asset.name }}</p><p v-if="asset.error" class="inline-warning">{{ asset.error }}</p><div class="asset-actions"><button class="button secondary small" @click="chooseImages(asset.id)">选择原图</button><button v-if="!asset.blob && (httpUrl(asset.publishedSrc) || httpUrl(asset.originalSrc))" class="button text-button small" :disabled="busy === asset.id" @click="obtainImage(asset)"><LoaderCircle v-if="busy === asset.id" class="spin" :size="14" />获取外链图片</button></div></article></template>
      <template v-if="panel === 'checks'"><p class="drawer-intro">{{ platform.name }} · 标题 {{ titleLength }} 字。长度规则为参考配置，最终以平台后台提示为准。</p><div class="check-list"><div v-for="item in output.checks" :key="item.id" class="check-item" :class="item.level"><AlertCircle v-if="item.level === 'warning'" :size="18" /><Info v-else :size="18" /><p>{{ item.text }}</p></div></div><button class="button secondary" @click="panel = 'images'">核对文章图片 <ArrowRight :size="15" /></button></template>
      <template v-if="panel === 'themes'"><p class="drawer-intro">{{ preservingSource ? '当前保留来源排版。选择下方预设会切换为星辰主题；正文未改动时仍可切回。' : '调整统一主题。平台不支持的样式会在输出时简化。星辰青绿为初始主题，可按公司物料修改。' }}</p><button v-for="preset in themes" :key="preset.id" class="theme-card" :class="{ active: draft.themeId === preset.id }" @click="draft.themeId = preset.id; draft.themeOverrides = {}"><span class="theme-swatch" :style="{ color: preset.accent, background: preset.background }">Aa</span><div><strong>{{ preset.name }}</strong><span>{{ preset.description }}</span></div><Check v-if="draft.themeId === preset.id" :size="18" /></button><div class="theme-controls"><label>主题颜色<input :value="theme.accent" type="color" @input="draft.themeOverrides.accent = ($event.target as HTMLInputElement).value" /></label><label>正文字号 <strong>{{ theme.fontSize }} px</strong><input :value="theme.fontSize" type="range" min="12" max="22" step="1" @input="draft.themeOverrides.fontSize = Number(($event.target as HTMLInputElement).value)" /></label><label>正文行距 <strong>{{ theme.lineHeight.toFixed(2) }}</strong><input :value="theme.lineHeight" type="range" min="1.3" max="2.4" step="0.05" @input="draft.themeOverrides.lineHeight = Number(($event.target as HTMLInputElement).value)" /></label><label>作者或署名<input v-model="draft.author" placeholder="可选，仅用于存档" /></label><label>文章来源地址<input v-model="draft.sourceUrl" placeholder="可选，用来解析导入时的相对图片地址" /></label><button class="button text-button" @click="draft.themeOverrides = {}"><RotateCcw :size="14" />恢复这套主题的默认值</button></div></template>
      <template v-if="panel === 'drafts'"><p class="drawer-intro">草稿保存在当前浏览器。导出文章包后，可以在其他电脑重新导入。</p><div class="drawer-actions"><button class="button primary small" @click="newArticle"><Plus :size="15" />新建文章</button><button class="button secondary small" @click="importInput?.click()"><FolderOpen :size="15" />导入文章包</button></div><button v-for="item in recentDrafts" :key="item.id" class="draft-card" :class="{ active: draft.id === item.id }" @click="openSavedDraft(item.id)"><FileText :size="22" /><div><strong>{{ item.title || '未命名文章' }}</strong><span>{{ dateLabel(item.updatedAt) }} · {{ item.assets.length }} 张图</span></div><Check v-if="draft.id === item.id" :size="17" /></button></template>
    </aside></div>

    <div v-if="importOpen" class="modal-backdrop" @click.self="importOpen = false">
      <section class="modal import-modal" role="dialog" aria-modal="true" aria-labelledby="import-heading">
        <header><div><span class="eyebrow">把内容带进来</span><h2 id="import-heading">导入文章</h2></div><button class="icon-button" aria-label="关闭导入窗口" @click="importOpen = false"><X :size="20" /></button></header>
        <div class="import-tabs"><button :class="{ active: importMode === 'formatted' }" @click="importMode = 'formatted'; retainLayout = true">壹伴／已排版正文</button><button :class="{ active: importMode === 'markdown' }" @click="importMode = 'markdown'">Markdown</button><button :class="{ active: importMode === 'html' }" @click="importMode = 'html'">HTML 内容</button><button class="file-import-button" @click="importInput?.click()"><FolderOpen :size="15" />选择文件或文章包</button></div>
        <template v-if="importMode === 'formatted'">
          <p class="drawer-intro">先在壹伴中排版，复制完整正文，在下面按 Ctrl + V。导入后保留常见字号、颜色、间距和边框，不再套用星辰主题。请核对右侧预览及官网草稿。</p>
          <label class="source-label">文章标题 <span>也可导入后填写</span><input v-model="importName" placeholder="填写这篇文章的标题" /></label>
          <div class="formatted-paste-zone" role="textbox" aria-label="粘贴已排版正文" contenteditable="true" @paste="pasteFormatted"><ClipboardPaste :size="22" /><span>{{ importText ? '正文已读取；可在此重新粘贴替换' : '点击这里，然后粘贴壹伴排好版的正文' }}</span></div>
          <p v-if="importText" class="formatted-import-status">已读取排版正文，下方为导入前预览。</p>
          <div v-if="importText" class="source-inspection" aria-label="来源排版检查"><strong>已读取 {{ sourceInspection.characters }} 字 · {{ sourceInspection.images }} 处图片位置</strong><p v-if="!sourceInspection.warnings.length">常见样式已读取。请继续核对下方预览，最终效果以官网草稿为准。</p><ul v-else><li v-for="warning in sourceInspection.warnings" :key="warning">{{ warning }}</li></ul></div>
          <iframe v-if="importText" class="formatted-import-preview" title="来源排版预览" :srcdoc="formattedPreview" sandbox="allow-same-origin"></iframe>
        </template>
        <template v-else>
          <div class="paste-guide"><ClipboardPaste :size="22" /><div><strong>直接粘贴到左侧会统一重排</strong><p>已经用壹伴精排的稿件，请选择“壹伴／已排版正文”。普通 Word 或文字稿可按原方式粘贴。</p></div></div>
          <textarea v-model="importText" :aria-label="importMode === 'markdown' ? '待导入 Markdown' : '待导入 HTML'" placeholder="把 Markdown 或 HTML 内容粘贴到这里…"></textarea>
          <label v-if="importMode === 'html'" class="retain-layout-option"><input v-model="retainLayout" type="checkbox" />保留来源排版，用于分发已排好的文章</label>
        </template>
        <p v-if="importMode === 'formatted' || retainLayout && importMode === 'html'" class="source-import-limit">复杂 SVG、背景图片与外部样式不保证保留；不同平台仍会按自身规则处理。</p>
        <label class="source-label">文章来源地址 <span>可选，用于解析相对图片与链接</span><input v-model="importSource" placeholder="https://…" /></label>
        <p v-if="importError" class="inline-warning">{{ importError }}</p>
        <footer><span>导入为新草稿，原文章仍会保留。</span><button class="button primary" :disabled="!importText.trim() || importBusy" @click="importPastedText"><LoaderCircle v-if="importBusy" class="spin" :size="16" />导入新草稿</button></footer>
      </section>
    </div>

    <div v-if="sourceOpen" class="modal-backdrop" @click.self="sourceOpen = false"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="markdown-heading"><header><div><span class="eyebrow">辅助格式</span><h2 id="markdown-heading">Markdown 正文</h2></div><button class="icon-button" aria-label="关闭 Markdown 窗口" @click="sourceOpen = false"><X :size="20" /></button></header><p class="drawer-intro">从统一底稿生成。未取得可发布地址的本地图会保留补图位置。</p><textarea class="source-textarea" :value="markdown" readonly aria-label="Markdown 正文"></textarea><footer><button class="button secondary" @click="exportSingle('markdown')"><Download :size="15" />下载 .md</button><button class="button primary" @click="copyMarkdown"><Copy :size="15" />复制 Markdown</button></footer></section></div>

    <div v-if="manualCopy" class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="manual-heading"><header><div><span class="eyebrow">手动复制</span><h2 id="manual-heading">请按 Ctrl + C 复制正文</h2></div><button class="icon-button" aria-label="关闭手动复制窗口" @click="manualCopy = null"><X :size="20" /></button></header><p class="drawer-intro">浏览器没有完成一键复制。下方已选中内容，可重新选中后手动复制。</p><div v-if="manualCopy.html" ref="manualArea" class="manual-copy-area" contenteditable="true" v-html="manualCopy.html"></div><textarea v-else ref="manualArea" class="source-textarea" readonly :value="manualCopy.text"></textarea><footer><button class="button secondary" @click="selectManualCopy">重新选中内容</button><button class="button primary" @click="manualCopy = null">关闭</button></footer></section></div>

    <Transition name="toast"><div v-if="toast" class="toast" :class="toast.type" role="status"><AlertCircle v-if="toast.type === 'error'" :size="18" /><Info v-else-if="toast.type === 'info'" :size="18" /><CheckCheck v-else :size="18" />{{ toast.text }}<button class="icon-button" aria-label="关闭消息" @click="toast = null"><X :size="15" /></button></div></Transition>
  </div>
</template>
